import { validatePolicy } from './validation.mjs';
import { validateShop, plan } from './planner.mjs';
import { gloss, interpret, labelName, labels, reconcile } from './language.mjs';
import { L, count as many } from './lang.mjs';
import {
  audit,
  checkLedger,
  comparePlans,
  delta,
  makeCopy,
  opportunity,
  qty,
  restock,
  yuan,
} from './tools.mjs';

const defaults = { budget: 1200, risk: 0, reserve: 0 };
const money = (n) => yuan(n, 0);
const percent = (n) => qty(n * 100) + '%';
const signed = (n) => (n > 0 ? '+' + yuan(n) : yuan(n));
const line = (text, id = null) => ({ text, id });
const ref = (r, text) => line(r.name + ' · ' + text, r.id);
const available = (r) => L(r.available + ' 件可售', r.available + ' available');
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
  const source = model?.name || L('本地轻量模型', 'Local rules');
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
    throw new Error(L('请输入 1–500 个字符的经营问题。', 'Enter a question of 1–500 characters.'));
  const written = question.trim();
  // Rules below read Chinese. An English question is reworded for them, never for display.
  const ask = gloss(written);
  const base = {
    budget: settings.budget ?? defaults.budget,
    reserve: settings.reserve ?? 0,
    risk: settings.risk ?? 0,
  };
  await tool(
    L('检查商品表', 'Check the product table'),
    () => validateShop(shop),
    (s) =>
      L(
        s.length + ' 款，' + s.reduce((sum, item) => sum + item.arms.length, 0) + ' 个广告档位',
        `${many(s.length, 'product')}, ${s.reduce((sum, item) => sum + item.arms.length, 0)} ad tiers`,
      ),
  );
  const understood = await tool(
    L('匹配商品与参数', 'Match products and settings'),
    () => interpret(written, shop, { id: focus }),
    (r) =>
      [
        r.product?.name,
        ...r.slots.numbers.map((b) => L(b + ' 元', '¥' + b)),
        r.slots.qty != null ? L(r.slots.qty + ' 件', many(r.slots.qty, 'unit')) : null,
        r.slots.reserve != null ? L('预留 ' + r.slots.reserve + ' 件', 'keep ' + r.slots.reserve) : null,
        r.slots.risk != null ? L('稳健系数 ' + r.slots.risk, 'caution factor ' + r.slots.risk) : null,
      ]
        .filter(Boolean)
        .join(' · ') || L('使用当前情景', 'current settings'),
  );
  const { product, slots, candidates } = understood;
  const suggestion = await tool(
    model
      ? L('GGUF 选择工具', 'GGUF model picks a tool')
      : L('本地意图分类', 'Classify the question locally'),
    () => (model ? model.route(written) : understood.intent),
    (k) => (labels[k] ? labelName(k) : '') || L('未知选项', 'unknown option'),
  );
  const holdout = /留出检验|留出样本|样本外|过拟合|留出验证|没见过的数据/.test(ask);
  const intent = holdout ? 'audit' : model ? reconcile(understood, suggestion) : suggestion;
  if (holdout)
    trace.at(-1).summary = L(
      '检验已选预算 · 固定训练档位后独立计价',
      'Test the chosen budget · tiers fixed on training days, priced on the others',
    );
  else if (intent !== suggestion)
    trace.at(-1).summary += L(
      ' → 按商品与参数约束改用' + labels[intent],
      ' → used ' + labelName(intent) + ', as the product and settings require',
    );
  const out = {
    intent,
    question: written,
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
      title: L('再补充一点信息', 'One more detail needed'),
      summary: message,
      lines: ids.slice(0, 4).map((s) => ref(s, s.id)),
    };
  }
  if (intent === 'unknown')
    return clarify(
      L(
        '我可以分配或对比预算、排查经营风险、试算补货、解释单品和拟定商品标题。试试下方的示例。',
        'I can split or compare budgets, check risks, simulate restocking, explain a product and draft product titles. Try one of the examples below.',
      ),
    );
  if (['explain', 'copy'].includes(intent) && !product) {
    return clarify(
      candidates.length
        ? L(
            '有几个候选商品。请写出完整商品名或货号。',
            'Several products match. Give the full name or the SKU.',
          )
        : L('要看哪款商品？请在问题中写出商品名或货号。', 'Which product? Give its name or SKU.'),
      candidates.length ? candidates : shop,
    );
  }
  if (intent === 'stock' && candidates.length > 1)
    return clarify(
      L('找到了多个相似商品，请指定其中一个货号。', 'Several similar products match. Give one SKU.'),
      candidates,
    );
  if (intent === 'copy') {
    const index = await tool(
      L('选择已登记的卖点', 'Pick a recorded selling point'),
      () => (model ? model.fact(written, product.facts) : closestFact(product, written)),
      (n) => L(product.id + ' · 第 ' + (n + 1) + ' 条资料', product.id + ' · fact ' + (n + 1)),
    );
    const pair = await tool(
      L('生成可核对标题', 'Draft titles that can be checked'),
      () => makeCopy(product, index),
      () => L('两种语序，原样引用商品名与资料', 'two orders of words, with name and fact copied exactly'),
    );
    out.copy = pair;
    out.title = L(product.name + '的两版标题', 'Two titles for ' + product.name);
    out.lines = Object.entries(pair.answers).map(([label, text]) => line(label + ' · ' + text, product.id));
    out.summary = L(
      '只使用商品表里的卖点。未记录的性能和承诺不会写进标题。',
      'Only facts from the product table are used. Claims that are not recorded stay out of the title.',
    );
    return { ...out, status: 'ok' };
  }

  const { numbers, qty: quantity, reserve, risk } = slots;
  if (slots.relative && ['allocate', 'compare'].includes(intent))
    return clarify(
      L(
        '使用整数元比较预算。请直接写出调整后的日限额，或说明增加、减少多少元。',
        'Budgets are compared in whole yuan. Give the new daily limit, or how much to add or take away.',
      ),
    );
  if (numbers.some((n) => !Number.isInteger(n) || n < 0 || n > 50000))
    return clarify(
      L(
        '预算和广告档位需要 0 到 50000 之间的整数金额。',
        'Budgets and ad tiers have to be whole amounts from 0 to 50,000.',
      ),
    );
  const config = { ...base };
  if (risk != null) config.risk = risk;
  if (reserve != null) config.reserve = reserve;
  if (numbers.length > 2)
    return clarify(
      L(
        '每次最多比较两个单日预算，请只给出两个整数金额。',
        'Two daily budgets can be compared at a time. Give exactly two whole amounts.',
      ),
    );
  let from;
  if (intent === 'compare') {
    if (!numbers.length)
      return clarify(
        L(
          '需要调整多少预算？可以问“从 800 元加到 1200 元，多赚多少？”',
          'How much should the budget change? You could ask “From 800 to 1200, how much more profit?”',
        ),
      );
    from = numbers.length === 2 ? numbers[0] : base.budget;
    const given = numbers.at(-1);

    config.budget = slots.delta ? from + slots.delta * given : given;
  } else if (intent === 'allocate') {
    if (numbers.length > 1)
      return clarify(
        L(
          '检测到两个金额，请用“对比 800 元和 1200 元”指定比较。',
          'I found two amounts. To compare them, write “Compare 800 and 1200”.',
        ),
      );
    if (numbers.length) config.budget = numbers[0];
  }
  if (config.budget < 0 || config.budget > 50000)
    return clarify(
      L(
        '调整后预算超出 0–50000 元范围，请调整金额。',
        'The new budget is outside 0–50,000. Change the amount.',
      ),
    );
  const p = await tool(
    L('全店预算优化', 'Optimise the shop budget'),
    () => plan(shop, config),
    (r) =>
      L(
        money(r.spend) +
          ' 支出 · ' +
          yuan(r.profit) +
          ' 贡献利润 · 稳健系数 ' +
          r.risk +
          ' · 各留 ' +
          r.reserve +
          ' 件',
        `${money(r.spend)} spent · ${yuan(r.profit)} contribution · caution factor ${r.risk} · ${r.reserve} kept of each`,
      ),
  );
  out.settings = config;
  if (intent === 'allocate') {
    const selected = p.rows.filter((r) => r.spend).sort((a, b) => b.lift - a.lift);
    out.title = selected.length
      ? L(
          '把 ' + money(p.spend) + ' 分给 ' + selected.length + ' 款商品',
          `Split ${money(p.spend)} over ${many(selected.length, 'product')}`,
        )
      : L('保留自然订单，暂不投放', 'Keep the organic orders and do not advertise for now');
    out.summary = L(
      '相比不投广告，预计贡献利润增加 ' +
        yuan(p.lift) +
        '。' +
        (p.remaining
          ? '剩余 ' + money(p.remaining) + '，继续投入不能提高当前估算。'
          : p.budget
            ? '预算刚好用完。'
            : ''),
      `Expected contribution is ${yuan(p.lift)} higher than without ads. ` +
        (p.remaining
          ? `${money(p.remaining)} is left. Spending it would not raise the estimate.`
          : p.budget
            ? 'The budget is used up exactly.'
            : ''),
    );
    if (selected.length > 4)
      out.summary += L(
        ' 按增量列出前 4 款，其余 ' +
          (selected.length - 4) +
          ' 款合计投 ' +
          money(selected.slice(4).reduce((n, r) => n + r.spend, 0)) +
          '。',
        ` The top 4 by gain are listed. Another ${money(selected.slice(4).reduce((n, r) => n + r.spend, 0))} goes to ${many(selected.length - 4, 'other product')}.`,
      );
    out.lines = selected
      .slice(0, 4)
      .map((r) =>
        ref(
          r,
          L(
            '投 ' + money(r.spend) + '，增量 ' + yuan(r.lift),
            `spend ${money(r.spend)}, gain ${yuan(r.lift)}`,
          ),
        ),
      );
    const flags = await tool(
      L('检查经营约束', 'Check the limits'),
      () => audit(shop, p),
      (r) => L(r.length + ' 项待复核', many(r.length, 'item') + ' to review'),
    );
    // Observe → select a single follow-up action → collect new evidence.
    const actions = p.rows
      .filter((r) => r.unit > 0 && r.limited && r.stock <= 99995)
      .sort((a, b) => b.unit * (b.demand - b.orders) - a.unit * (a.demand - a.orders))
      .map((r) => ({
        action: L('补货试算', 'Simulate restocking'),
        id: r.id,
        name: r.name,
        reason: L(
          available(r) + '，需求 ' + qty(r.demand) + ' 单',
          `${available(r)}, demand ${qty(r.demand)}`,
        ),
      }));
    if (selected.length)
      actions.push({
        action: L('机会成本', 'opportunity cost'),
        id: selected[0].id,
        name: selected[0].name,
        reason: L('当前增量最高', 'largest gain right now'),
      });
    if (actions.length) {
      const next = await tool(
        L('选择复核动作', 'Choose what to review'),
        async () => {
          const pick = model && actions.length > 1 ? await model.review(ask, actions.slice(0, 6)) : 0;
          if (!Number.isInteger(pick) || !actions[pick])
            throw Error(L('需要有效的复核动作。', 'A valid review step is needed.'));
          return actions[pick];
        },
        (a) => a.name + ' · ' + a.action + ' · ' + a.reason,
      );
      if (next.action === '补货试算') {
        const [change] = await tool(
          L('补 5 件后重排', 'Restock 5 and plan again'),
          () => restock(shop, p, 5, next.id),
          (r) => L('利润变化 ' + signed(r[0].profit), `profit change ${signed(r[0].profit)}`),
        );
        out.lines.push(
          ref(
            next,
            L(
              '若再备 5 件，预计全店利润变化 ' + signed(change.profit),
              `with 5 more units, shop profit should change by ${signed(change.profit)}`,
            ),
          ),
        );
      } else {
        const options = await tool(
          L('强制撤下投放', 'Plan without this product'),
          () => opportunity(shop, p, next.id),
          (v) => L('净机会成本 ' + yuan(v[0].loss), `net opportunity cost ${yuan(v[0].loss)}`),
        );
        out.lines.push(
          ref(
            next,
            L(
              '撤掉它再重排预算，全店利润少 ' + yuan(options[0].loss),
              `without it, the shop earns ${yuan(options[0].loss)} less after planning again`,
            ),
          ),
        );
      }
    } else if (flags.length) out.lines.push(ref(flags[0], flags[0].detail));
    if (selected.length && p.risk === 0) {
      const stress = await tool(
        L('压力试算', 'Stress test'),
        () => plan(shop, { ...config, risk: 1 }),
        (r) =>
          L('需求扣 1 个标准误 · ' + yuan(r.profit), `demand minus 1 standard error · ${yuan(r.profit)}`),
      );
      const changed = stress.rows.filter((r, i) => r.spend !== p.rows[i].spend);
      out.note = L(
        '需求扣除 1 个标准误重算，' +
          (changed.length ? changed.length + ' 款会换档' : '分配不变') +
          '，情景贡献利润为 ' +
          yuan(stress.profit) +
          '。',
        `With demand lowered by 1 standard error, ${changed.length ? many(changed.length, 'product') + ' would change tier' : 'the split stays the same'} and contribution would be ${yuan(stress.profit)}.`,
      );
    }
  }
  if (intent === 'compare') {
    const other = await tool(
      L('重算对照情景', 'Calculate the comparison case'),
      () => plan(shop, { ...config, budget: from }),
      (r) =>
        L(
          '预算 ' + money(r.budget) + ' · ' + yuan(r.profit),
          `budget ${money(r.budget)} · ${yuan(r.profit)}`,
        ),
    );
    const diff = await tool(
      L('比较调档差异', 'Compare the two plans'),
      () => comparePlans(other, p),
      (r) => L(r.changes.length + ' 款发生变动', many(r.changes.length, 'product') + ' changed'),
    );
    out.title = L(
      '预算 ' + money(from) + ' → ' + money(p.budget),
      `Budget ${money(from)} → ${money(p.budget)}`,
    );
    out.summary = L(
      '实际支出' +
        (diff.spend ? '变动 ' + signed(diff.spend) : '不变') +
        '，预计贡献利润' +
        (diff.profit ? '变动 ' + signed(diff.profit) : '不变') +
        '。',
      `Actual spend ${diff.spend ? 'changes by ' + signed(diff.spend) : 'stays the same'}, expected contribution ${diff.profit ? 'changes by ' + signed(diff.profit) : 'stays the same'}.`,
    );
    out.summary += L(
      ' 支付单量从 ' +
        qty(other.orders) +
        ' 到 ' +
        qty(p.orders) +
        '，贡献利润从 ' +
        yuan(other.profit) +
        ' 到 ' +
        yuan(p.profit) +
        '。',
      ` Paid orders go from ${qty(other.orders)} to ${qty(p.orders)}, contribution from ${yuan(other.profit)} to ${yuan(p.profit)}.`,
    );
    if (diff.changes.length > 8)
      out.summary += L(
        ' 涉及 ' + diff.changes.length + ' 款，下面列出贡献变化最大的 8 款。',
        ` ${diff.changes.length} products change. The 8 largest changes are listed.`,
      );
    out.lines = diff.changes
      .slice(0, 8)
      .map((r) =>
        ref(
          r,
          L(
            money(r.from) + ' → ' + money(r.to) + '，利润 ' + signed(r.diff),
            `${money(r.from)} → ${money(r.to)}, profit ${signed(r.diff)}`,
          ),
        ),
      );
    out.note = diff.changes.length
      ? L(
          '同一套退货、预留和稳健参数。工作台已切到后一档预算。',
          'Both plans use the same returns, stock kept back and caution factor. The workspace now shows the second budget.',
        )
      : L('这段预算内没有更高收益的可用组合。', 'No combination in this budget range earns more.');
    out.comparison = diff;
  }
  if (holdout) {
    if (numbers.length)
      return clarify(
        L(
          '先设置要检查的预算，再点击「留出检验」。',
          'Set the budget to test first, then choose “Hold-out test”.',
        ),
      );
    if (shop.some((s) => s.arms.some((a) => a.orders.length < 4)))
      return clarify(
        L(
          '留出检验需要每款商品的每档数据至少有 4 天记录。',
          'The hold-out test needs at least 4 recorded days for every tier of every product.',
        ),
      );
    const summary = await tool(
      L('留出样本检验', 'Hold-out test'),
      () => validatePolicy(shop, p),
      (v) =>
        L(
          v.rounds + ' 次分组，逐次固定训练档位再算留出利润',
          many(v.rounds, 'split') + ', tiers fixed on the training days, then profit on the days held out',
        ),
    );
    out.validation = summary;
    out.title = L(
      '留出日平均增量 ' + signed(summary.meanLift),
      'Average daily gain on held-out days: ' + signed(summary.meanLift),
    );
    out.summary = L(
      '每档分别留出约三分之一的试验日，至少两天。用其余数据分配预算，在留出日按原档位结算。' +
        summary.positive +
        ' / ' +
        summary.rounds +
        ' 轮优于零投放。',
      `About a third of the test days of each tier are held out, at least two. The budget is split with the rest and settled on the held-out days. ${summary.positive} of ${summary.rounds} rounds beat spending nothing.`,
    );
    out.lines = [...summary.frequency]
      .sort((a, b) => a.hits - b.hits)
      .slice(0, 3)
      .map((r) =>
        ref(
          r,
          L(
            '最常选 ' + money(r.mode) + ' 档，出现 ' + r.hits + ' / ' + summary.rounds + ' 次',
            `most often ${money(r.mode)}, in ${r.hits} of ${summary.rounds} rounds`,
          ),
        ),
      );
    out.note = L(
      '各轮会重复利用观测。这里衡量分配方法的稳定性，无法保证明日的实际利润。',
      'The rounds reuse the same observations. This measures how stable the method is. It does not promise tomorrow’s profit.',
    );
  } else if (intent === 'audit') {
    const flags = await tool(
      L('筛查经营风险', 'Check for risks'),
      () => audit(shop, p),
      (r) => L(r.length + ' 条风险信号', many(r.length, 'warning')),
    );
    if (/退货率.{0,3}(最高|最大|排行)|按退货/.test(ask)) {
      const ranked = [...shop].sort((a, b) => b.returnRate - a.returnRate).slice(0, 5);
      out.title = L('退货率最高的是' + ranked[0].name, 'Highest return rate: ' + ranked[0].name);
      out.summary = L(
        '按商品表登记的退货率从高到低排序。',
        'Sorted by the return rate recorded in the product table.',
      );
      out.lines = ranked.map((item) =>
        ref(item, L('退货率 ' + percent(item.returnRate), 'return rate ' + percent(item.returnRate))),
      );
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
            detail: L(
              '自然需求 ' + qty(r.options[0].demand) + ' 单，可售 ' + r.available + ' 件。',
              `organic demand ${qty(r.options[0].demand)}, ${r.available} available.`,
            ),
          }));
      else if (/亏本|亏一单|不赚钱|负毛利|负贡献/.test(ask) && !/退货/.test(ask))
        selectedFlags = flags.filter((r) => r.code === '负贡献');
      else if (/退货.{0,4}(高|多)/.test(ask) && !/亏|负/.test(ask))
        selectedFlags = flags.filter((r) => r.code === '高退货');
      const ids = new Set(selectedFlags.map((x) => x.id));
      out.title = ids.size
        ? L('优先复核 ' + ids.size + ' 款商品', `Review ${many(ids.size, 'product')} first`)
        : L('未触发复核条件', 'Nothing needs a review');
      out.summary =
        selectedFlags === flags
          ? L(
              '检查单件贡献、库存、退货率和需求波动。退货率从 30% 起提示。',
              'Checks unit contribution, stock, return rate and swings in demand. Return rates are flagged from 30%.',
            )
          : L(
              '已按问题筛选复核项。点商品可以查看各档试验数据。',
              'Filtered by your question. Select a product to see the test data of each tier.',
            );
      out.lines = selectedFlags.slice(0, 8).map((r) => ref(r, r.detail));

      if (selectedFlags.length > 8)
        out.note = L(
          '完整的 ' + flags.length + ' 条信号已记录在分析报告。',
          `All ${flags.length} warnings are in the analysis report.`,
        );
    }
    out.risks = flags;
  }
  if (intent === 'stock') {
    const n = quantity ?? 5;
    const alternatives = await tool(
      L('逐款模拟补货', 'Simulate restocking one product at a time'),
      () => restock(shop, p, n, product?.id),
      (r) =>
        L('每次只增加 1 款，共 ' + r.length + ' 次试算', `one product per run, ${many(r.length, 'run')}`),
    );
    const best = alternatives.find((r) => !r.unavailable);
    out.title =
      best?.profit > 0
        ? L('先看' + best.name, 'Start with ' + best.name)
        : L('补货暂不增加预计利润', 'Restocking would not add expected profit now');
    out.summary = L(
      '同样预算，每次只给一款补 ' +
        n +
        ' 件，然后重排全店广告。' +
        (product ? '' : '以下方案互斥，增量不能相加。'),
      `Same budget, ${n} more units of one product each time, then ads are planned again for the whole shop.` +
        (product ? '' : ' These options exclude each other, so the gains cannot be added up.'),
    );
    out.lines = alternatives
      .slice(0, 4)
      .map((r) =>
        ref(
          r,
          r.unavailable
            ? L('超出库存上限', 'above the stock limit')
            : L(
                '全店利润 ' + signed(r.profit) + '，这款调整后投 ' + money(r.spend),
                `shop profit ${signed(r.profit)}, ${money(r.spend)} spent on this product`,
              ),
        ),
      );
    out.note = L(
      '已计卖出商品的成本，未计新增备货的仓储和资金占用。原库存保持不变。',
      'The cost of goods sold is included. Storage and capital for the extra stock are not. Your stock figures stay unchanged.',
    );
    out.alternatives = alternatives;
  }
  if (intent === 'explain') {
    const row = p.rows.find((r) => r.id === product.id);
    const choices = await tool(
      L('锁档并重排其余预算', 'Fix each tier and plan the rest again'),
      () => opportunity(shop, p, product.id),
      (v) =>
        L(
          v.length + ' 个档位，逐个比较全店总利润',
          many(v.length, 'tier') + ', compared by total shop profit',
        ),
    );
    out.title = L(
      row.name + ' · ' + (row.spend ? '建议投 ' + money(row.spend) : '这次不投广告'),
      row.name + ' · ' + (row.spend ? `spend ${money(row.spend)}` : 'no ads this time'),
    );
    out.summary = L(
      '单件贡献 ' + yuan(row.unit) + '，退货率 ' + percent(product.returnRate) + '，' + available(row) + '。',
      `Contribution per unit ${yuan(row.unit)}, return rate ${percent(product.returnRate)}, ${available(row)}.`,
    );
    // SKU amounts refer to alternative spend tiers, never a new store-wide budget.
    const amounts =
      slots.delta && numbers.length
        ? [
            numbers.length === 2 ? numbers[0] : row.spend,
            (numbers.length === 2 ? numbers[0] : row.spend) + slots.delta * numbers.at(-1),
          ]
        : numbers;
    if (amounts.some((n) => n < 0 || n > 50000))
      return clarify(
        L(
          '调整后的单品广告费应在 0–50000 元内。',
          'The new ad spend of one product has to be between 0 and 50,000.',
        ),
      );
    const alt =
      amounts.length === 2
        ? null
        : amounts.length === 1
          ? choices.find((c) => c.spend === amounts[0])
          : choices.filter((c) => !c.blocked && c.spend !== row.spend).sort((a, b) => a.loss - b.loss)[0];
    const notes = [];
    if (/成本|物流|运费|平台费|扣掉/.test(ask)) {
      notes.push(
        L(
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
          `Price ${yuan(product.price)}, cost ${yuan(product.cost)}, platform fee ${percent(product.feeRate)}, shipping ${yuan(product.shipping)}, plus ${yuan(product.returnShipping)} for each return.`,
        ),
      );
    }
    if (amounts.length === 2) {
      const [a, b] = amounts.map((n) => choices.find((c) => c.spend === n));
      out.title = row.name + ' · ' + money(amounts[0]) + ' → ' + money(amounts[1]);
      out.summary = L(
        '全店预算固定为 ' + money(p.budget) + '。逐次锁定这款的投放，再重排其余预算。',
        `The shop budget stays at ${money(p.budget)}. This product’s spend is fixed tier by tier and the rest is planned again.`,
      );
      for (const n of amounts) {
        const option = row.options.find((o) => o.spend === n);
        const forced = choices.find((o) => o.spend === n);
        if (!option)
          notes.push(
            L(
              '没有 ' + money(n) + ' 的试验档，无法推断收益。',
              `There is no test tier at ${money(n)}, so its result cannot be inferred.`,
            ),
          );
        else if (forced.blocked)
          notes.push(
            L(
              money(n) + ' 档不可用，' + forced.blocked + '。',
              `${money(n)} is not available: ${forced.blocked}.`,
            ),
          );
        else
          notes.push(
            L(
              money(n) +
                ' 档 · 预计 ' +
                qty(option.orders) +
                ' 单，单品贡献 ' +
                yuan(option.profit) +
                '，全店贡献 ' +
                yuan(forced.total) +
                '。',
              `${money(n)} · about ${qty(option.orders)} orders, product contribution ${yuan(option.profit)}, shop contribution ${yuan(forced.total)}.`,
            ),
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
          L(
            '单品贡献变化 ' +
              signed(out.tierComparison.skuDelta) +
              '，全店贡献变化 ' +
              signed(out.tierComparison.shopDelta) +
              '。',
            `Product contribution changes by ${signed(out.tierComparison.skuDelta)}, shop contribution by ${signed(out.tierComparison.shopDelta)}.`,
          ),
        );
      }
    } else if (numbers.length === 1) {
      const chosen = row.options.find((o) => o.spend === numbers[0]);
      if (chosen)
        notes.push(
          L(
            '单品投 ' +
              money(chosen.spend) +
              '，预计 ' +
              qty(chosen.orders) +
              ' 单，比零投放的贡献利润变化 ' +
              signed(chosen.lift) +
              '。' +
              (chosen.reason || ''),
            `With ${money(chosen.spend)} on this product, about ${qty(chosen.orders)} orders are expected. Contribution changes by ${signed(chosen.lift)} against no ads. ` +
              (chosen.reason ? `Note: ${chosen.reason}.` : ''),
          ),
        );
      else
        notes.push(
          L(
            '没有 ' + money(numbers[0]) + ' 的试验档，不能从相邻档推算。',
            `There is no test tier at ${money(numbers[0])}, and its result cannot be read off a neighbouring tier.`,
          ),
        );
    } else if (/逐档|各档|分别|档位/.test(ask)) {
      row.options.forEach((o) =>
        notes.push(
          L(
            money(o.spend) + ' · ' + qty(o.orders) + ' 单 · 利润 ' + yuan(o.profit),
            `${money(o.spend)} · ${qty(o.orders)} orders · profit ${yuan(o.profit)}`,
          ),
        ),
      );
    }
    if (row.unit <= 0)
      notes.push(
        L(
          '单件贡献非正，不建议付费。若某档表面改善仅因为销量下降，不能把少卖当作广告收益。',
          'Each sale loses money or earns nothing, so paid ads are not advised. If a tier only looks better because it sells less, that is not a gain from advertising.',
        ),
      );
    if (!row.available)
      notes.push(
        L('可售库存为零，无法承接新增订单。', 'Nothing is available, so new orders cannot be filled.'),
      );
    else if (row.options[0].limited)
      notes.push(L('自然订单的需求已超过可售库存。', 'Organic demand already exceeds the available stock.'));
    if (alt?.blocked)
      notes.push(
        L('该档不参与本次分配。' + alt.blocked + '。', `This tier is not part of the plan: ${alt.blocked}.`),
      );
    else if (alt?.spend === row.spend)
      notes.push(
        L(
          '这就是当前推荐档位，机会成本为零。',
          'This is the tier already recommended, so the opportunity cost is zero.',
        ),
      );
    else if (alt)
      notes.push(
        L(
          '若改投 ' +
            money(alt.spend) +
            '，其余商品重新分配，全店利润' +
            (alt.loss ? '少 ' + yuan(alt.loss) : '持平') +
            '。',
          `With ${money(alt.spend)} instead and the rest planned again, shop profit ${alt.loss ? 'is ' + yuan(alt.loss) + ' lower' : 'stays the same'}.`,
        ),
      );
    if (!notes.length)
      notes.push(
        row.options.length === 1
          ? L('商品没有付费试验档。', 'The product has no paid test tier.')
          : L('付费档都超过了当前预算。', 'Every paid tier is above the current budget.'),
      );
    out.lines = notes.map((text) => line(text, row.id));
    out.opportunity = choices;
    if (row.limited && row.stock <= 99995) {
      const [more] = await tool(
        L('验证供给瓶颈', 'Check the stock limit'),
        () => restock(shop, p, 5, row.id),
        (r) => L('补 5 件 · 增量 ' + signed(r[0].profit), `5 more units · gain ${signed(r[0].profit)}`),
      );
      out.note = L(
        '若这款多备 5 件，重新分配后的全店利润变化为 ' + signed(more.profit) + '。',
        `With 5 more units of this product, shop profit after planning again changes by ${signed(more.profit)}.`,
      );
    }
  }
  await tool(
    L('逐项对账', 'Check every line'),
    () => checkLedger(p),
    () => L('花费、库存、基线与增量相符', 'spend, stock, baseline and gain all agree'),
  );
  return { ...out, status: 'ok' };
}

export function shortcuts(shop, settings, focus) {
  const item = suggestItem(focus, shop);
  const key = letter.test(item.name) ? item.id : item.name;
  const target =
    settings.budget === 1200
      ? L('预算从 1170 加到 1200 有何变化？', 'What changes from a budget of 1170 to 1200?')
      : settings.budget <= 49500
        ? L('多投 500 元值得吗？', 'Is it worth spending 500 more?')
        : L('少投 500 元会怎样？', 'What if I spend 500 less?');
  return [
    target,
    L('每款分别补 5 件，哪款优先？', 'If each product gets 5 more units, which one comes first?'),
    L('全店有哪些经营风险？', 'What are the risks in the shop?'),
    L('为什么这样投' + key + '？', 'Why this spend for ' + key + '?'),
    L('给' + key + '写两版标题', 'Write two titles for ' + key),
  ];
}
