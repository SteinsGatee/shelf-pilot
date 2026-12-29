import { validatePolicy } from './validation.mjs';
import { validateShop, plan } from './planner.mjs';
import { interpret, labels, reconcile } from './language.mjs';
import { audit, checkLedger, comparePlans, delta, makeCopy, opportunity, qty, restock, yuan } from './tools.mjs';

const defaults = { budget: 1200, risk: 0, reserve: 0 };
const money = (n) => yuan(n, 0);
const percent = (n) => qty(n * 100) + '%';
const signed = (n) => (n > 0 ? '+' + yuan(n) : yuan(n));
const line = (text, id = null) => ({ text, id });
const ref = (r, text) => line(r.name + ' · ' + text, r.id);
const available = (r) => r.available + ' 件可售';
const letter = /[A-Z]/i;
function suggestItem(focus, store) {
  return store.find((s) => s.id === focus) || store[0];
}

function closestFact(item, query) {
  const q = query.toLowerCase();
  const score = (s) => {
    const f = s.toLowerCase();
    let value = 0;
    for (let i = 0; i < f.length - 1; i++) if (f[i].trim() && q.includes(f.slice(i, i + 2))) value += 2;
    return value;
  };
  const scores = item.facts.map(score);
  return scores.indexOf(Math.max(...scores));
}

// Tools record actual measured timings. The trace uses the same JSONL fields as Trace Lens.
export async function runAgent({ shop, question, settings = {}, focus, model = null }) {
  const epoch = performance.now();
  const trace = [];
  const source = model?.name || '本地轻量模型';
  async function tool(name, operation, describe) {
    const entry = { name, start_ms: performance.now() - epoch },
      before = model?.tokens || 0;
    const start = performance.now();
    const value = await operation();
    entry.duration_ms = performance.now() - start;
    entry.status = 'ok';
    entry.summary = describe(value);
    const used = (model?.tokens || 0) - before;
    if (used) entry.tokens = used;
    trace.push(entry);
    return value;
  }
  if (typeof question !== 'string' || !question.trim() || question.length > 500)
    throw new Error('请输入 1–500 个字符的经营问题。');
  const ask = question.trim();
  const base = {
    budget: settings.budget ?? defaults.budget,
    reserve: settings.reserve ?? 0,
    risk: settings.risk ?? 0,
  };
  await tool(
    '检查商品表',
    () => validateShop(shop),
    (s) => s.length + ' 款，' + s.reduce((sum, item) => sum + item.arms.length, 0) + ' 个广告档位',
  );
  const understood = await tool(
    '匹配商品与参数',
    () => interpret(ask, shop, { id: focus }),
    (r) =>
      [
        r.product?.name,
        ...r.slots.numbers.map((b) => b + ' 元'),
        r.slots.qty != null ? r.slots.qty + ' 件' : null,
        r.slots.reserve != null ? '预留 ' + r.slots.reserve + ' 件' : null,
        r.slots.risk != null ? '稳健系数 ' + r.slots.risk : null,
      ]
        .filter(Boolean)
        .join(' · ') || '使用当前情景',
  );
  const { product, slots, candidates } = understood;
  const suggestion = await tool(
    model ? 'GGUF 选择工具' : '本地意图分类',
    () => (model ? model.route(ask) : understood.intent),
    (k) => labels[k] || '未知选项',
  );
  const holdout = /留出检验|留出样本|样本外|过拟合|留出验证|没见过的数据/.test(ask);
  const intent = holdout ? 'audit' : model ? reconcile(understood, suggestion) : suggestion;
  if (holdout) trace.at(-1).summary = '检验已选预算 · 固定训练档位后独立计价';
  else if (intent !== suggestion) trace.at(-1).summary += ' → 按商品与参数约束改用' + labels[intent];
  const out = {
    intent,
    question: ask,
    trace,
    source,
    lines: [],
    title: '',
    summary: '',
    focus: product?.id || null,
  };
  function clarify(message, ids = []) {
    return {
      ...out,
      status: 'clarify',
      title: '再补充一点信息',
      summary: message,
      lines: ids.slice(0, 4).map((s) => ref(s, s.id)),
    };
  }
  if (intent === 'unknown')
    return clarify('我可以分配或对比预算、排查经营风险、试算补货、解释单品和拟定商品标题。试试下方的示例。');
  if (['explain', 'copy'].includes(intent) && !product) {
    return clarify(
      candidates.length
        ? '有几个候选商品。请写出完整商品名或货号。'
        : '要看哪款商品？请在问题中写出商品名或货号。',
      candidates.length ? candidates : shop,
    );
  }
  if (intent === 'stock' && candidates.length > 1)
    return clarify('找到了多个相似商品，请指定其中一个货号。', candidates);
  if (intent === 'copy') {
    const index = await tool(
      '选择已登记的卖点',
      () => (model ? model.fact(ask, product.facts) : closestFact(product, ask)),
      (n) => product.id + ' · 第 ' + (n + 1) + ' 条资料',
    );
    const pair = await tool(
      '生成可核对标题',
      () => makeCopy(product, index),
      () => '两种语序，原样引用商品名与资料',
    );
    out.copy = pair;
    out.title = product.name + '的两版标题';
    out.lines = Object.entries(pair.answers).map(([label, text]) => line(label + ' · ' + text, product.id));
    out.summary = '只使用商品表里的卖点。未记录的性能和承诺不会写进标题。';
    return { ...out, status: 'ok' };
  }

  const { numbers, qty: quantity, reserve, risk } = slots;
  if (slots.relative && ['allocate', 'compare'].includes(intent))
    return clarify('使用整数元比较预算。请直接写出调整后的日限额，或说明增加、减少多少元。');
  if (numbers.some((n) => !Number.isInteger(n) || n < 0 || n > 50000))
    return clarify('预算和广告档位需要 0 到 50000 之间的整数金额。');
  const config = { ...base };
  if (risk != null) config.risk = risk;
  if (reserve != null) config.reserve = reserve;
  if (numbers.length > 2) return clarify('每次最多比较两个单日预算，请只给出两个整数金额。');
  let from;
  if (intent === 'compare') {
    if (!numbers.length) return clarify('需要调整多少预算？可以问“从 800 元加到 1200 元，多赚多少？”');
    from = numbers.length === 2 ? numbers[0] : base.budget;
    const given = numbers.at(-1);

    config.budget = slots.delta ? from + slots.delta * given : given;
  } else if (intent === 'allocate') {
    if (numbers.length > 1) return clarify('检测到两个金额，请用“对比 800 元和 1200 元”指定比较。');
    if (numbers.length) config.budget = numbers[0];
  }
  if (config.budget < 0 || config.budget > 50000) return clarify('调整后预算超出 0–50000 元范围，请调整金额。');
  const p = await tool(
    '全店预算优化',
    () => plan(shop, config),
    (r) =>
      money(r.spend) +
      ' 支出 · ' +
      yuan(r.profit) +
      ' 贡献利润 · 稳健系数 ' +
      r.risk +
      ' · 各留 ' +
      r.reserve +
      ' 件',
  );
  out.settings = config;
  if (intent === 'allocate') {
    const selected = p.rows.filter((r) => r.spend).sort((a, b) => b.lift - a.lift);
    out.title = selected.length
      ? '把 ' + money(p.spend) + ' 分给 ' + selected.length + ' 款商品'
      : '保留自然订单，暂不投放';
    out.summary =
      '相比不投广告，预计贡献利润增加 ' +
      yuan(p.lift) +
      '。' +
      (p.remaining
        ? '剩余 ' + money(p.remaining) + '，继续投入不能提高当前估算。'
        : p.budget
          ? '预算刚好用完。'
          : '');
    if (selected.length > 4)
      out.summary +=
        ' 按增量列出前 4 款，其余 ' +
        (selected.length - 4) +
        ' 款合计投 ' +
        money(selected.slice(4).reduce((n, r) => n + r.spend, 0)) +
        '。';
    out.lines = selected.slice(0, 4).map((r) => ref(r, '投 ' + money(r.spend) + '，增量 ' + yuan(r.lift)));
    const flags = await tool(
      '检查经营约束',
      () => audit(shop, p),
      (r) => r.length + ' 项待复核',
    );
    // Observe → select a single follow-up action → collect new evidence.
    const actions = p.rows
      .filter((r) => r.unit > 0 && r.limited && r.stock <= 99995)
      .sort((a, b) => b.unit * (b.demand - b.orders) - a.unit * (a.demand - a.orders))
      .map((r) => ({
        action: '补货试算',
        id: r.id,
        name: r.name,
        reason: available(r) + '，需求 ' + qty(r.demand) + ' 单',
      }));
    if (selected.length)
      actions.push({ action: '机会成本', id: selected[0].id, name: selected[0].name, reason: '当前增量最高' });
    if (actions.length) {
      const next = await tool(
        '选择复核动作',
        async () => {
          const pick = model && actions.length > 1 ? await model.review(ask, actions.slice(0, 6)) : 0;
          if (!Number.isInteger(pick) || !actions[pick]) throw Error('需要有效的复核动作。');
          return actions[pick];
        },
        (a) => a.name + ' · ' + a.action + ' · ' + a.reason,
      );
      if (next.action === '补货试算') {
        const [change] = await tool(
          '补 5 件后重排',
          () => restock(shop, p, 5, next.id),
          (r) => '利润变化 ' + signed(r[0].profit),
        );
        out.lines.push(ref(next, '若再备 5 件，预计全店利润变化 ' + signed(change.profit)));
      } else {
        const options = await tool(
          '强制撤下投放',
          () => opportunity(shop, p, next.id),
          (v) => '净机会成本 ' + yuan(v[0].loss),
        );
        out.lines.push(ref(next, '撤掉它再重排预算，全店利润少 ' + yuan(options[0].loss)));
      }
    } else if (flags.length) out.lines.push(ref(flags[0], flags[0].detail));
    if (selected.length && p.risk === 0) {
      const stress = await tool(
        '压力试算',
        () => plan(shop, { ...config, risk: 1 }),
        (r) => '需求扣 1 个标准误 · ' + yuan(r.profit),
      );
      const changed = stress.rows.filter((r, i) => r.spend !== p.rows[i].spend);
      out.note =
        '需求扣除 1 个标准误重算，' +
        (changed.length ? changed.length + ' 款会换档' : '分配不变') +
        '，情景贡献利润为 ' +
        yuan(stress.profit) +
        '。';
    }
  }
  if (intent === 'compare') {
    const other = await tool(
      '重算对照情景',
      () => plan(shop, { ...config, budget: from }),
      (r) => '预算 ' + money(r.budget) + ' · ' + yuan(r.profit),
    );
    const diff = await tool(
      '比较调档差异',
      () => comparePlans(other, p),
      (r) => r.changes.length + ' 款发生变动',
    );
    out.title = '预算 ' + money(from) + ' → ' + money(p.budget);
    out.summary =
      '实际支出' +
      (diff.spend ? '变动 ' + signed(diff.spend) : '不变') +
      '，预计贡献利润' +
      (diff.profit ? '变动 ' + signed(diff.profit) : '不变') +
      '。';
    out.summary +=
      ' 支付单量从 ' +
      qty(other.orders) +
      ' 到 ' +
      qty(p.orders) +
      '，贡献利润从 ' +
      yuan(other.profit) +
      ' 到 ' +
      yuan(p.profit) +
      '。';
    if (diff.changes.length > 8)
      out.summary += ' 涉及 ' + diff.changes.length + ' 款，下面列出贡献变化最大的 8 款。';
    out.lines = diff.changes
      .slice(0, 8)
      .map((r) => ref(r, money(r.from) + ' → ' + money(r.to) + '，利润 ' + signed(r.diff)));
    out.note = diff.changes.length
      ? '同一套退货、预留和稳健参数。工作台已切到后一档预算。'
      : '这段预算内没有更高收益的可用组合。';
    out.comparison = diff;
  }
  if (holdout) {
    if (numbers.length) return clarify('先设置要检查的预算，再点击「留出检验」。');
    if (shop.some((s) => s.arms.some((a) => a.orders.length < 4)))
      return clarify('留出检验需要每款商品的每档数据至少有 4 天记录。');
    const summary = await tool(
      '留出样本检验',
      () => validatePolicy(shop, p),
      (v) => v.rounds + ' 次分组，逐次固定训练档位再算留出利润',
    );
    out.validation = summary;
    out.title = '留出日平均增量 ' + signed(summary.meanLift);
    out.summary =
      '每档分别留出约三分之一的试验日，至少两天。用其余数据分配预算，在留出日按原档位结算。' +
      summary.positive +
      ' / ' +
      summary.rounds +
      ' 轮优于零投放。';
    out.lines = [...summary.frequency]
      .sort((a, b) => a.hits - b.hits)
      .slice(0, 3)
      .map((r) => ref(r, '最常选 ' + money(r.mode) + ' 档，出现 ' + r.hits + ' / ' + summary.rounds + ' 次'));
    out.note = '各轮会重复利用观测。这里衡量分配方法的稳定性，无法保证明日的实际利润。';
  } else if (intent === 'audit') {
    const flags = await tool(
      '筛查经营风险',
      () => audit(shop, p),
      (r) => r.length + ' 条风险信号',
    );
    if (/退货率.{0,3}(最高|最大|排行)|按退货/.test(ask)) {
      const ranked = [...shop].sort((a, b) => b.returnRate - a.returnRate).slice(0, 5);
      out.title = '退货率最高的是' + ranked[0].name;
      out.summary = '按商品表登记的退货率从高到低排序。';
      out.lines = ranked.map((item) => ref(item, '退货率 ' + percent(item.returnRate)));
    } else {
      let selectedFlags = flags;
      if (/断货|库存.*没|缺货|无货|没有货|零库存/.test(ask))
        selectedFlags = flags.filter((r) => r.code === '无可售');
      else if (/自然.{0,8}(库存|可售)/.test(ask))
        selectedFlags = p.rows
          .filter((r) => r.options[0].demand >= r.available && r.options[0].demand > 0)
          .map((r) => ({
            id: r.id,
            name: r.name,
            detail: '自然需求 ' + qty(r.options[0].demand) + ' 单，可售 ' + r.available + ' 件。',
          }));
      else if (/亏本|亏一单|不赚钱|负毛利|负贡献/.test(ask) && !/退货/.test(ask))
        selectedFlags = flags.filter((r) => r.code === '负贡献');
      else if (/退货.{0,4}(高|多)/.test(ask) && !/亏|负/.test(ask))
        selectedFlags = flags.filter((r) => r.code === '高退货');
      const ids = new Set(selectedFlags.map((x) => x.id));
      out.title = ids.size ? '优先复核 ' + ids.size + ' 款商品' : '未触发复核条件';
      out.summary =
        selectedFlags === flags
          ? '检查单件贡献、库存、退货率和需求波动。退货率从 30% 起提示。'
          : '已按问题筛选复核项。点商品可以查看各档试验数据。';
      out.lines = selectedFlags.slice(0, 8).map((r) => ref(r, r.detail));

      if (selectedFlags.length > 8) out.note = '完整的 ' + flags.length + ' 条信号已记录在分析报告。';
    }
    out.risks = flags;
  }
  if (intent === 'stock') {
    const n = quantity ?? 5;
    const alternatives = await tool(
      '逐款模拟补货',
      () => restock(shop, p, n, product?.id),
      (r) => '每次只增加 1 款，共 ' + r.length + ' 次试算',
    );
    const best = alternatives.find((r) => !r.unavailable);
    out.title = best?.profit > 0 ? '先看' + best.name : '补货暂不增加预计利润';
    out.summary =
      '同样预算，每次只给一款补 ' +
      n +
      ' 件，然后重排全店广告。' +
      (product ? '' : '以下方案互斥，增量不能相加。');
    out.lines = alternatives
      .slice(0, 4)
      .map((r) =>
        ref(
          r,
          r.unavailable ? '超出库存上限' : '全店利润 ' + signed(r.profit) + '，这款调整后投 ' + money(r.spend),
        ),
      );
    out.note = '已计卖出商品的成本，未计新增备货的仓储和资金占用。原库存保持不变。';
    out.alternatives = alternatives;
  }
  if (intent === 'explain') {
    const row = p.rows.find((r) => r.id === product.id);
    const choices = await tool(
      '锁档并重排其余预算',
      () => opportunity(shop, p, product.id),
      (v) => v.length + ' 个档位，逐个比较全店总利润',
    );
    out.title = row.name + ' · ' + (row.spend ? '建议投 ' + money(row.spend) : '这次不投广告');
    out.summary =
      '单件贡献 ' + yuan(row.unit) + '，退货率 ' + percent(product.returnRate) + '，' + available(row) + '。';
    // SKU amounts refer to alternative spend tiers, never a new store-wide budget.
    const amounts =
      slots.delta && numbers.length
        ? [
            numbers.length === 2 ? numbers[0] : row.spend,
            (numbers.length === 2 ? numbers[0] : row.spend) + slots.delta * numbers.at(-1),
          ]
        : numbers;
    if (amounts.some((n) => n < 0 || n > 50000)) return clarify('调整后的单品广告费应在 0–50000 元内。');
    const alt =
      amounts.length === 2
        ? null
        : amounts.length === 1
          ? choices.find((c) => c.spend === amounts[0])
          : choices.filter((c) => !c.blocked && c.spend !== row.spend).sort((a, b) => a.loss - b.loss)[0];
    const notes = [];
    if (/成本|物流|运费|平台费|扣掉/.test(ask)) {
      notes.push(
        '售价 ' +
          yuan(product.price) +
          '，进价 ' +
          yuan(product.cost) +
          '，平台费率 ' +
          percent(product.feeRate) +
          '，发货 ' +
          yuan(product.shipping) +
          '，每次退货另付 ' +
          yuan(product.returnShipping) +
          '。',
      );
    }
    if (amounts.length === 2) {
      const [a, b] = amounts.map((n) => choices.find((c) => c.spend === n));
      out.title = row.name + ' · ' + money(amounts[0]) + ' → ' + money(amounts[1]);
      out.summary = '全店预算固定为 ' + money(p.budget) + '。逐次锁定这款的投放，再重排其余预算。';
      for (const n of amounts) {
        const option = row.options.find((o) => o.spend === n);
        const forced = choices.find((o) => o.spend === n);
        if (!option) notes.push('没有 ' + money(n) + ' 的试验档，无法推断收益。');
        else if (forced.blocked) notes.push(money(n) + ' 档不可用，' + forced.blocked + '。');
        else
          notes.push(
            money(n) +
              ' 档 · 预计 ' +
              qty(option.orders) +
              ' 单，单品贡献 ' +
              yuan(option.profit) +
              '，全店贡献 ' +
              yuan(forced.total) +
              '。',
          );
      }
      if (a && b && !a.blocked && !b.blocked) {
        const [before, after] = amounts.map((n) => row.options.find((o) => o.spend === n));
        out.tierComparison = {
          id: row.id,
          from: a.spend,
          to: b.spend,
          skuDelta: delta(after.profit, before.profit),
          shopDelta: delta(b.total, a.total),
        };
        notes.push(
          '单品贡献变化 ' +
            signed(out.tierComparison.skuDelta) +
            '，全店贡献变化 ' +
            signed(out.tierComparison.shopDelta) +
            '。',
        );
      }
    } else if (numbers.length === 1) {
      const chosen = row.options.find((o) => o.spend === numbers[0]);
      if (chosen)
        notes.push(
          '单品投 ' +
            money(chosen.spend) +
            '，预计 ' +
            qty(chosen.orders) +
            ' 单，比零投放的贡献利润变化 ' +
            signed(chosen.lift) +
            '。' +
            (chosen.reason || ''),
        );
      else notes.push('没有 ' + money(numbers[0]) + ' 的试验档，不能从相邻档推算。');
    } else if (/逐档|各档|分别|档位/.test(ask)) {
      row.options.forEach((o) =>
        notes.push(money(o.spend) + ' · ' + qty(o.orders) + ' 单 · 利润 ' + yuan(o.profit)),
      );
    }
    if (row.unit <= 0)
      notes.push('单件贡献非正，不建议付费。若某档表面改善仅因为销量下降，不能把少卖当作广告收益。');
    if (!row.available) notes.push('可售库存为零，无法承接新增订单。');
    else if (row.options[0].limited) notes.push('自然订单的需求已超过可售库存。');
    if (alt?.blocked) notes.push('该档不参与本次分配。' + alt.blocked + '。');
    else if (alt?.spend === row.spend) notes.push('这就是当前推荐档位，机会成本为零。');
    else if (alt)
      notes.push(
        '若改投 ' +
          money(alt.spend) +
          '，其余商品重新分配，全店利润' +
          (alt.loss ? '少 ' + yuan(alt.loss) : '持平') +
          '。',
      );
    if (!notes.length) notes.push(row.options.length === 1 ? '商品没有付费试验档。' : '付费档都超过了当前预算。');
    out.lines = notes.map((text) => line(text, row.id));
    out.opportunity = choices;
    if (row.limited && row.stock <= 99995) {
      const [more] = await tool(
        '验证供给瓶颈',
        () => restock(shop, p, 5, row.id),
        (r) => '补 5 件 · 增量 ' + signed(r[0].profit),
      );
      out.note = '若这款多备 5 件，重新分配后的全店利润变化为 ' + signed(more.profit) + '。';
    }
  }
  await tool(
    '逐项对账',
    () => checkLedger(p),
    () => '花费、库存、基线与增量相符',
  );
  return { ...out, status: 'ok' };
}

export function shortcuts(shop, settings, focus) {
  const item = suggestItem(focus, shop);
  const key = letter.test(item.name) ? item.id : item.name;
  const target =
    settings.budget === 1200
      ? '预算从 1170 加到 1200 有何变化？'
      : settings.budget <= 49500
        ? '多投 500 元值得吗？'
        : '少投 500 元会怎样？';
  return [
    target,
    '每款分别补 5 件，哪款优先？',
    '全店有哪些经营风险？',
    '为什么这样投' + key + '？',
    '给' + key + '写两版标题',
  ];
}
