import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { shop } from './shop.mjs';
import { plan } from './planner.mjs';
import { interpret, parseSlots } from './language.mjs';
import { runAgent, shortcuts } from './agent.mjs';
import { opportunity, asCsv, checkLedger, restock, makeCopy, comparePlans } from './tools.mjs';

const ask = (question, extra = {}) => runAgent({ shop, question, ...extra });
const prose = (answer) =>
  [answer.title, answer.summary, ...answer.lines.map((l) => l.text), answer.note].join('\n');
const money = (n) => Math.round(n * 100);

test('relative budgets respect the current plan, including explicit starting amounts', async () => {
  for (const [query, from, to] of [
    ['从 600 调到 900 元，差多少？', 600, 900],
    ['现在花800元，再加200元值得吗？', 800, 1000],
    ['原本投 1300 砍掉 300 元', 1300, 1000],
    ['下调 180 元广告费和现在比', 1200, 1020],
    ['预算从八百加到一千二百会多赚多少？', 800, 1200],
    ['减到 900 元，和现在相比呢？', 1200, 900],
  ]) {
    const r = await ask(query);
    assert.equal(r.comparison?.from, from, query);
    assert.equal(r.comparison?.to, to, query);
  }
  assert.equal((await ask('多投200元值得吗？', { settings: { budget: 700 } })).settings.budget, 900);
  assert.equal((await ask('预算减少50%呢？')).status, 'clarify');
  assert.equal((await ask('少花 1500 元会怎样？')).status, 'clarify');
});

test('store the baseline and compare full reallocation, not only one changed SKU', async () => {
  const r = await ask('对比 1170 和 1200 元的投放');
  assert.equal(r.comparison.profit, 30.82);
  assert.deepEqual(
    r.comparison.changes.map((c) => [c.id, c.from, c.to]),
    [
      ['LAMP2', 150, 280],
      ['SHELL', 100, 0],
    ],
  );
  assert.throws(() => comparePlans(plan(shop), plan(shop, { risk: 1 })));
  assert.match(prose(await ask('全店预算2400元怎么分配？')), /其余 3 款合计投 ¥490/);
});

test('common units, inventory, conservative mode and stock quantity occupy separate slots', async () => {
  for (const [text, n] of [
    ['2千元', 2000],
    ['1.2万', 12000],
    ['1,200元', 1200],
    ['一千二', 1200],
    ['一千零二元', 1002],
  ]) {
    assert.deepEqual(parseSlots(text).numbers, [n], text);
  }
  const a = await ask('最多投 1,200 元，每款预留库存 2 件，按稳健模式');
  assert.deepEqual(a.settings, { budget: 1200, reserve: 2, risk: 1 });
  const b = await ask('暂时不用保守系数，按日均重新分配', { settings: a.settings });
  assert.equal(b.settings.risk, 0);
  assert.equal(b.settings.reserve, 2);
  assert.equal(interpret('再补 3 把椅子', shop).slots.qty, 3);
});

test('specified tier binds the counterfactual, including over-budget and missing tiers', async () => {
  const q = 'TENT2 如果改投 720 元，全店会少赚多少？';
  const a = await ask(q);
  assert.match(prose(a), /改投 ¥720.+少 ¥271.51/);
  assert.doesNotMatch(prose(a), /改投 ¥300/);
  assert.match(prose(await ask(q, { settings: { budget: 450 } })), /超过全店预算/);
  assert.match(prose(await ask('TENT2 投 490 元有何机会成本？')), /机会成本为零/);
  assert.match(prose(await ask('TENT2 投 491 元呢？')), /没有 ¥491/);
  assert.match(prose(await ask('PONCHO 投 30 元划算吗')), /不能把少卖当作广告收益/);
});

test('forced tier totals agree with fresh exclusions and never beat the unconstrained optimum', () => {
  for (const budget of [0, 300, 1200, 1440, 50000])
    for (const risk of [0, 0.5, 2]) {
      const p = plan(shop, { budget, risk, reserve: 1 });
      for (const row of p.rows) {
        const rest = shop.filter((s) => s.id !== row.id);
        for (const forced of opportunity(shop, p, row.id)) {
          if (forced.blocked) continue;
          const chosen = row.options.find((o) => o.spend === forced.spend);
          const other = plan(rest, { ...p, budget: budget - forced.spend });
          assert.equal(money(forced.total), money(chosen.profit) + money(other.profit));
          assert.ok(forced.loss >= 0);
          if (forced.spend === row.spend) assert.equal(forced.loss, 0);
        }
      }
    }
});

test('one-SKU store, zero stock and zero budget', async () => {
  const one = [shop[0]],
    p = plan(one);
  assert.equal(opportunity(one, p, p.rows[0].id).find((c) => c.spend === p.spend).loss, 0);
  const a = await ask('预算0元怎么投？', { shop: one });
  assert.equal(a.settings.budget, 0);
  assert.equal((await ask('给便携炉架补5件有何变化？')).alternatives[0].profit, 135.73);
});

test('each restock alternative uses its own fresh optimum, data stays unchanged', () => {
  const p = plan(shop),
    snapshot = structuredClone(shop);
  const trials = restock(shop, p, 5);
  for (const r of trials) {
    const altered = shop.map((s) => (s.id === r.id ? { ...s, stock: s.stock + 5 } : s));
    assert.equal(money(r.profit), money(plan(altered, p).profit) - money(p.profit));
  }
  assert.deepEqual(snapshot, shop);
  assert.equal(trials[0].id, 'STOVE');
  assert.throws(() => restock(shop, p, 0));
});

test('a tight supply condition triggers another tool, and a stock audit answers only stock', async () => {
  const a = await ask('为什么不给椅子投广告？');
  assert.equal(a.focus, 'CHAIR');
  assert.ok(a.trace.some((t) => t.name === '验证供给瓶颈'));
  const b = await ask('全店哪几款已经断货？');
  assert.deepEqual(
    b.lines.map((l) => l.id),
    ['STOVE'],
  );
  assert.equal((await ask('退货率最高的是哪款')).lines[0].id, 'SHELL');
});

test('catalogue evidence survives follow-up; reject missing or ambiguous products', async () => {
  const question = '给它写两个标题，突出充电';
  assert.equal((await ask(question)).status, 'clarify');
  const r = await ask(question, { focus: 'LAMP2' });
  assert.match(r.copy.answers['名称优先'], /USB-C/);
  assert.throws(() => makeCopy(shop[1], 99));
  assert.doesNotMatch(JSON.stringify((await ask('给冲锋衣写标题，要突出防水')).copy.answers), /防水/);
  assert.equal(
    (await ask('给背包写两版标题', { shop: [shop[0], { ...shop[0], id: 'OTHER' }] })).status,
    'clarify',
  );
});

test('model tools can select evidence but cannot replace the revenue calculation', async () => {
  const model = {
    name: 'test',
    tokens: 0,
    async route() {
      this.tokens += 17;
      return 'copy';
    },
    async review() {
      this.tokens += 8;
      return 0;
    },
  };
  const r = await ask('预算 1200 元，每款预留 0 件，明天怎么投？', { model });
  assert.equal(r.intent, 'allocate');
  assert.equal(
    r.trace.reduce((sum, t) => sum + (t.tokens || 0), 0),
    25,
  );
  assert.ok(r.trace.every((t) => t.duration_ms >= 0 && t.start_ms >= 0 && t.name && t.status === 'ok'));
  assert.equal(r.trace.at(-1).name, '逐项对账');
  assert.match(prose(r), /1,501\.26/);
  await assert.rejects(ask('怎么投？', { model: { route: async () => 'write' } }), /未知工具/);
  await assert.rejects(
    ask('给随行杯写两版标题', { model: { route: async () => 'copy', fact: async () => 900 } }),
    /索引/,
  );
});

test('CSV exports literal user text, balances and rows; reject a mutated ledger', () => {
  const p = plan([{ ...shop[0], name: '=A1,"B2"' }]);
  const csv = asCsv(p);
  assert.match(csv, /"'=A1,""B2"""/);
  assert.equal(csv.split('\r\n').length, 2);
  p.rows[0].profit += 1;
  assert.throws(() => checkLedger(p));
});

test('quick prompts complete with an answer across low, default and high budgets', async () => {
  for (const budget of [0, 1200, 50000])
    for (const q of shortcuts(shop, { budget }, 'MUG45')) {
      assert.equal((await ask(q, { settings: { budget } })).status, 'ok', q);
    }
});

test('regression fixtures cover routing and any specified argument values', async () => {
  for (const file of ['questions.json', 'acceptance.json']) {
    const cases = JSON.parse(await readFile(new URL(file, import.meta.url), 'utf8'));
    for (const { query, intent, ...want } of cases) {
      const a = await ask(query);
      assert.equal(a.intent, intent, query);
      assert.equal(a.status, intent === 'unknown' ? 'clarify' : 'ok', query);
      const got = {
        id: a.focus,
        from: a.comparison?.from,
        budget: a.settings?.budget,
        qty: a.alternatives?.[0]?.added,
        reserve: a.settings?.reserve,
      };
      for (const k of Object.keys(want)) assert.equal(got[k], want[k], query + ' · ' + k);
    }
  }
});

import { partition, validatePolicy } from './validation.mjs';

test('each trial splits observations within tiers without mutating their counts', () => {
  const before = structuredClone(shop);
  const { training, test } = partition(shop, 42);
  for (const [i, item] of shop.entries())
    for (const [j, { orders }] of item.arms.entries()) {
      const train = training[i].arms[j].orders,
        hold = test[i].arms[j].orders;
      assert.equal(hold.length, 2);
      assert.equal(train.length, 6);
      assert.deepEqual([...train, ...hold].sort(), [...orders].sort());
    }
  assert.deepEqual(shop, before);
});

test('holdout chooses only on training days, then prices the identical tiers using raw test means', () => {
  const settings = { risk: 1, reserve: 2, budget: 800 };
  const result = validatePolicy(shop, settings, 9);
  for (const t of result.trials) {
    const { training, test } = partition(shop, t.seed);
    const recommended = plan(training, settings);
    assert.deepEqual(
      t.picks,
      recommended.rows.map((r) => r.spend),
    );
    const seen = plan(test, { ...settings, risk: 0 });
    let total = 0;
    seen.rows.forEach((r, i) => (total += money(r.options.find((o) => o.spend === t.picks[i]).lift)));
    assert.equal(money(t.observedLift), total);
    assert.ok(t.regret >= 0);
    assert.equal(money(t.regret), money(seen.lift) - total);
  }
  assert.deepEqual(validatePolicy(shop, settings, 9), result);
});

test('constant demand has no out-of-sample loss; an unprofitable test tier is not dropped', () => {
  const sample = [
    {
      ...shop[0],
      arms: [
        { spend: 0, orders: [3, 3, 3, 3] },
        { spend: 100, orders: [5, 5, 5, 5] },
      ],
    },
  ];
  assert.equal(validatePolicy(sample).meanRegret, 0);
  sample[0].arms[1].orders = [1, 1, 9, 9];
  const trials = validatePolicy(sample).trials;
  assert.ok(trials.some((r) => r.observedLift < 0 && r.spend === 100 && r.oracleLift === 0));
});

test('the agent explains an insufficient sample and exports a repeatable validation trace', async () => {
  const a = await ask('用留出样本检验当前方案');
  assert.equal(a.validation.meanLift, 964.07);
  assert.ok(a.trace.some((t) => t.name === '留出样本检验'));
  const b = await ask('留出检验', { shop: [{ ...shop[0], arms: [{ spend: 0, orders: [3, 4] }] }] });
  assert.equal(b.status, 'clarify');
  assert.match(b.summary, /4 天/);
});

test('SKU alternatives do not silently reallocate a new overall budget', async () => {
  for (const question of [
    'TENT2 如果从 490 加到 720 元呢',
    '帐篷广告费再加230元怎么样',
    'TENT2 投 490 跟 720 元哪个好？',
  ]) {
    const r = await ask(question);
    assert.equal(r.settings.budget, 1200);
    assert.deepEqual(r.tierComparison, { id: 'TENT2', from: 490, to: 720, skuDelta: 6.74, shopDelta: -271.51 });
  }
  const cup = await ask('随行杯投100元和240元的差别');
  assert.equal(cup.tierComparison.skuDelta, -104.65);
  assert.equal(cup.tierComparison.shopDelta, -275.32);
  assert.equal((await ask('对比 100 和 240 元的全店预算')).settings.budget, 240);
  assert.match(prose(await ask('对比 TENT2 投300元和720元', { settings: { budget: 450 } })), /超过全店预算/);
  assert.match(prose(await ask('对比 TENT2 投300元和719元')), /没有 ¥719/);
});
