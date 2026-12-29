import test from 'node:test';
import assert from 'node:assert/strict';
import { frontier, plan, validateShop } from './planner.mjs';
import { shop } from './shop.mjs';

const arm = (spend, ...orders) => ({ spend, orders });
const item = (overrides = {}) => ({
  id: 'A',
  name: '水壶',
  category: '水具',
  facts: ['容量 1 L'],
  price: 10,
  cost: 0,
  feeRate: 0,
  shipping: 0,
  returnShipping: 0,
  returnRate: 0,
  stock: 100,
  arms: [arm(0, 1, 1), arm(5, 2, 4)],
  ...overrides,
});
const asCents = (amount) => Math.round(amount * 100);
const sum = (rows, fn) => rows.reduce((total, row) => total + fn(row), 0);

function reconcile(result) {
  const { rows, budget, spend, remaining, baseline, lift, profit } = result;
  assert.equal(spend + remaining, budget);
  assert.ok(remaining >= 0);
  assert.equal(
    spend,
    sum(rows, (r) => r.spend),
  );
  assert.equal(
    asCents(profit),
    sum(rows, (r) => asCents(r.profit)),
  );
  assert.equal(
    asCents(baseline),
    sum(rows, (r) => asCents(r.baseline)),
  );
  assert.equal(
    asCents(lift),
    sum(rows, (r) => asCents(r.lift)),
  );
  assert.equal(asCents(lift) + asCents(baseline), asCents(profit));
  assert.ok(Math.abs(sum(rows, (r) => r.orders) - result.orders) < 1e-8);
  assert.ok(Math.abs(sum(rows, (r) => r.options[0].orders) - result.baselineOrders) < 1e-8);
  for (const row of rows) {
    const pick = row.options.find((o) => o.spend === row.spend);
    assert.ok(pick.eligible);
    assert.ok(row.orders <= row.available && row.orders >= 0);
    assert.equal(row.profit, pick.profit);
    assert.equal(row.baseline, row.options[0].profit);
    assert.equal(asCents(row.profit) - asCents(row.baseline), asCents(row.lift));
    assert.ok(row.lift >= 0);
  }
}

// Independent oracle: enumerate every permissible tuple of original arms.
// It never reads planner options and never prunes dominated paid tiers.
// Standard errors use the sum-of-squares identity instead of residuals.
function enumerate(catalog, { budget, reserve = 0, risk = 0 }) {
  const levels = catalog.map((sku) => {
    const kept = 1 - sku.returnRate;
    const income = sku.price * kept;
    const costs = sku.feeRate * income + kept * sku.cost + sku.shipping + sku.returnShipping * sku.returnRate;
    const margin = income - costs;
    return sku.arms
      .filter((a) => a.spend === 0 || margin > 0)
      .map(({ spend, orders }) => {
        const n = orders.length;
        const total = sum(orders, (x) => x);
        const squares = sum(orders, (x) => x * x);
        const se = Math.sqrt((n * squares - total * total) / (n - 1)) / n;
        const paid = Math.max(0, Math.min(sku.stock - reserve, total / n - risk * se));
        const net = paid * margin - spend;
        const cents = Math.sign(net) * Math.floor(Math.abs(net) * 100 + 0.5 + 1e-8);
        return { spend, cents };
      });
  });
  const best = new Map();
  function visit(i, cost, value) {
    if (i === levels.length) {
      if (!best.has(cost) || best.get(cost) < value) best.set(cost, value);
      return;
    }
    for (const { spend, cents } of levels[i]) {
      if (cost + spend <= budget) visit(i + 1, cost + spend, value + cents);
    }
  }
  visit(0, 0, 0);
  const points = [];
  let maximum = -Infinity;
  for (const spend of [...best.keys()].sort((a, b) => a - b)) {
    if (best.get(spend) <= maximum) continue;
    maximum = best.get(spend);
    points.push({ spend, profit: maximum / 100 });
  }
  return points;
}

test('完整样例 · 计划、基线、顺序和穷举得到的全部预算拐点一致', () => {
  const before = structuredClone(shop);
  const result = plan(shop);
  reconcile(result);
  assert.equal(result.profit, 4234.95);
  assert.equal(result.baseline, 2733.69);
  assert.equal(result.lift, 1501.26);
  assert.equal(result.orders, 111.5);
  assert.deepEqual(
    result.rows.map((r) => r.id),
    shop.map((r) => r.id),
  );
  assert.deepEqual(
    result.rows.map((r) => r.spend),
    [330, 280, 100, 0, 0, 0, 0, 0, 490, 0],
  );
  for (const settings of [{ budget: 1200 }, { budget: 1340, risk: 1.3, reserve: 3 }]) {
    assert.deepEqual(frontier(shop, settings), enumerate(shop, settings));
  }
  assert.deepEqual(shop, before);
});

test('零预算保留自然单，超大预算不强行花完，库存全部预留时不投放', () => {
  const natural = plan(shop, { budget: 0 });
  assert.equal(natural.orders, 78.25);
  assert.equal(natural.lift, 0);
  assert.deepEqual(frontier(shop, { budget: 0 }), [{ spend: 0, profit: natural.profit }]);
  const large = plan(shop, { budget: 50_000 });
  assert.equal(large.spend, 2380);
  assert.equal(large.remaining, 47620);
  assert.equal(large.profit, 4889.7);
  const empty = plan(shop, { reserve: 100_000 });
  assert.equal(empty.spend, 0);
  assert.equal(empty.orders, 0);
  assert.equal(empty.profit, 0);
  assert.deepEqual(frontier(shop, { reserve: 100_000 }), [{ spend: 0, profit: 0 }]);
  for (const p of [natural, large, empty]) reconcile(p);
});

test('退款恢复货值与平台费，物流计入成本，退货当天不能再次出售', () => {
  const [row] = plan(
    [
      item({
        price: 100,
        feeRate: 0.1,
        cost: 40,
        shipping: 5,
        returnRate: 0.2,
        returnShipping: 10,
        stock: 4,
        arms: [arm(0, 1, 1), arm(10, 4, 8)],
      }),
    ],
    { reserve: 1 },
  ).rows;
  assert.equal(row.unit, 33);
  assert.equal(row.available, 3);
  assert.equal(row.orders, 3);
  assert.equal(row.limited, true);
  assert.equal(row.profit, 89);
  assert.equal(row.lift, 56);
  const allReturned = plan([item({ returnRate: 1, shipping: 5, returnShipping: 10 })]);
  assert.equal(allReturned.profit, -15);
  assert.equal(allReturned.spend, 0);
});

test('标准误按独立试验日计算，先折减、后截断，保留小数期望单量', () => {
  const catalog = [item({ stock: 3, arms: [arm(0, 0, 2), arm(5, 2, 6)] })];
  const [row] = plan(catalog, { risk: 0.75 }).rows;
  assert.equal(row.mean, 4);
  assert.equal(row.se, 2);
  assert.equal(row.demand, 2.5);
  assert.equal(row.orders, 2.5);
  assert.equal(row.limited, false);
  assert.equal(row.baseline, 2.5);
  assert.equal(row.profit, 20);
  const cautious = plan(catalog, { risk: 2 });
  assert.equal(cautious.orders, 0);
  assert.equal(cautious.spend, 0);
  assert.equal(cautious.rows[0].options[1].profit, -5);
});

test('亏损商品少卖产生的表观利好不得进入投放方案', () => {
  const catalog = [item({ cost: 15, arms: [arm(0, 9, 9), arm(2, 1, 1)] })];
  const result = plan(catalog);
  const paid = result.rows[0].options[1];
  assert.equal(paid.lift, 38);
  assert.equal(paid.eligible, false);
  assert.match(paid.reason, /贡献非正/);
  assert.equal(result.spend, 0);
  assert.equal(result.profit, -45);
  assert.deepEqual(frontier(catalog), [{ spend: 0, profit: -45 }]);
});

test('每款仅选一档，可跨过低效档位，缺货时照扣备选广告费', () => {
  const catalog = [item({ arms: [arm(0, 1, 1), arm(3, 0, 0), arm(4, 2, 2), arm(7, 3, 3), arm(9, 2, 2)] })];
  const result = plan(catalog, { budget: 14 });
  assert.equal(result.spend, 7);
  assert.equal(result.profit, 23);
  assert.deepEqual(
    result.rows[0].options.map((o) => o.eligible),
    [true, false, true, true, false],
  );
  const out = plan([item({ stock: 0 })]).rows[0];
  assert.equal(out.options[1].profit, -5);
  assert.equal(out.spend, 0);
});

test('收益并列留余款，跨商品同额同收益方案稳定', () => {
  const a = item({ id: 'A', arms: [arm(0, 0, 0), arm(10, 2, 2)] });
  const b = item({ id: 'B', arms: [arm(0, 0, 0), arm(5, 1, 2)] });
  const c = { ...b, id: 'C' };
  assert.deepEqual(frontier([a, b], { budget: 10 }), [
    { spend: 0, profit: 0 },
    { spend: 5, profit: 10 },
  ]);
  assert.equal(plan([a, b], { budget: 10 }).remaining, 5);
  assert.deepEqual(
    plan([b, c], { budget: 5 }).rows.map((r) => r.spend),
    [5, 0],
  );
});

test('每商品每档最后一步才舍入到分，正确处理正负半分及负零', () => {
  const catalog = [item({ price: 12.01, cost: 12, arms: [arm(0, 0, 1)] })];
  assert.equal(plan(catalog).profit, 0.01);
  assert.equal(plan([{ ...catalog[0], price: 12, cost: 12.01 }]).profit, -0.01);
  const tinyLoss = plan([item({ price: 12, cost: 12.01, arms: [arm(0, 0, 0, 1)] })]);
  assert.equal(tinyLoss.profit, 0);
  assert.equal(tinyLoss.rows[0].profit, 0);
  const fractional = plan([item({ price: 0.01, feeRate: 0.5, arms: [arm(0, 100, 100)] })]);
  assert.equal(fractional.profit, 0.5);
});

test('临界预算 · 允许重新分配既有开支，稳定性折减可改变入选档位', () => {
  const at = (budget, risk = 0) => plan(shop, { budget, risk });
  const left = at(1170),
    right = at(1200);
  assert.equal(at(1199).spend, 1170);
  assert.equal(asCents(right.profit) - asCents(left.profit), 3082);
  const paid = (result) => Object.fromEntries(result.rows.map((r) => [r.id, r.spend]));
  assert.equal(paid(left).SHELL, 100);
  assert.equal(paid(right).SHELL, 0);
  assert.equal(paid(right).LAMP2 - paid(left).LAMP2, 130);
  assert.equal(paid(at(1200, 1)).TENT2, 300);
});

test('金额越过 32 位范围，预算刚好够最后一档，仍按分对账', () => {
  const big = item({
    price: 100_000,
    stock: 100_000,
    arms: [arm(0, 0, 0), arm(50_000, 100_000, 100_000)],
  });
  const catalog = [big, { ...big, id: 'B', arms: [arm(0, 100_000, 100_000)] }];
  const report = plan(catalog, { budget: 50_000 });
  reconcile(report);
  assert.equal(report.profit, 19_999_950_000);
  assert.equal(plan(catalog, { budget: 49_999 }).spend, 0);
  assert.deepEqual(frontier(catalog, { budget: 50_000 }), [
    { spend: 0, profit: 10_000_000_000 },
    { spend: 50_000, profit: report.profit },
  ]);
});

test('随机小店 · 每一元预算均与独立穷举一致，预算上升时最优利润不下降', () => {
  let seed = 2357;
  const next = (n) => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return Math.floor((seed / 2 ** 32) * n);
  };
  for (let trial = 0; trial < 30; trial++) {
    const catalog = Array.from({ length: 4 }, (_, i) =>
      item({
        id: 'SKU-' + i,
        price: 8 + next(20),
        cost: next(12),
        stock: next(21),
        feeRate: next(3) / 8,
        returnRate: next(4) / 8,
        shipping: next(3),
        returnShipping: next(4),
        arms: [0, 1 + next(5), 6 + next(5), 11 + next(6)].map((spend) =>
          arm(spend, next(15), next(15), next(15), next(15)),
        ),
      }),
    );
    const settings = { budget: 48, reserve: next(5), risk: next(5) / 2 };
    const expected = enumerate(catalog, settings);
    assert.deepEqual(frontier(catalog, settings), expected);
    let previous = -Infinity;
    for (let budget = 0; budget <= settings.budget; budget++) {
      const result = plan(catalog, { ...settings, budget });
      reconcile(result);
      const point = expected.findLast((p) => p.spend <= budget);
      assert.equal(result.spend, point.spend);
      assert.equal(result.profit, point.profit);
      assert.ok(result.profit >= previous);
      previous = result.profit;
    }
  }
});

test('输入检查 · 拒绝无效商品、金额、稀疏观测、非法投放档位与参数', () => {
  assert.equal(validateShop(shop), shop);
  for (const bad of [null, {}, [], [null], Array(65).fill(item()), [item(), item({ id: 'a' })]]) {
    assert.throws(() => validateShop(bad), /商品|重复/);
  }
  const invalid = [
    { id: 'A B' },
    { name: ' ' },
    { category: '' },
    { facts: [] },
    { facts: [null] },
    { price: 0 },
    { price: '19' },
    { cost: 1.234 },
    { shipping: -1 },
    { returnShipping: Infinity },
    { feeRate: 1.1 },
    { returnRate: NaN },
    { stock: 1.2 },
    { stock: 100_001 },
    { arms: [] },
    { arms: [arm(2, 1, 2)] },
    { arms: [arm(0, 1)] },
    { arms: [arm(0, 1, 2), arm(0, 3, 2)] },
    { arms: [arm(0, 1, 2), arm(3.9, 2, 2)] },
    { arms: [arm(0, 1, 2), arm(50_001, 1, 2)] },
    { arms: [arm(0, 2, -1)] },
    { arms: [arm(0, 1.1, 3)] },
    { arms: [{ spend: 0, orders: new Array(3) }] },
    { arms: [{ spend: 0, orders: Array(367).fill(3) }] },
  ];
  for (const record of invalid) assert.throws(() => plan([item(record)]), /[\u4e00-\u9fff]/);
  for (const opts of [
    null,
    [],
    { budget: -1 },
    { budget: 1.2 },
    { budget: 50_001 },
    { reserve: -1 },
    { reserve: 0.4 },
    { risk: 2.01 },
    { risk: '0' },
    { risk: Infinity },
  ]) {
    assert.throws(() => plan(shop, opts), /规划参数|预算|预留|稳健/);
    assert.throws(() => frontier(shop, opts), /规划参数|预算|预留|稳健/);
  }
});
