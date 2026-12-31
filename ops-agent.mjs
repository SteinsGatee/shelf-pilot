import { analyze, productDetail } from './operations.mjs';
import { choices, labels, intentName, interpretOps, shiftDay, quantity } from './ops-language.mjs';
import { L, count as many, inLanguage, locale } from './lang.mjs';

const count = (n) => n.toLocaleString(locale());
const percent = (n) => (n == null ? L('无销售基数', 'no sales to compare with') : (n * 100).toFixed(1) + '%');
const plus = (n) => (n > 0 ? '+' : '');
const low1 = (text) => text[0].toLowerCase() + text.slice(1);
const names = {
  get orders() {
    return L('销售单数', 'Orders');
  },
  get gross() {
    return L('销售额', 'Sales');
  },
  get credit() {
    return L('冲销额', 'Reversals');
  },
  get net() {
    return L('净额', 'Net sales');
  },
  get units() {
    return L('销售件数', 'Units sold');
  },
  get aov() {
    return L('客单价', 'Average order value');
  },
};
// Their values already name the unit: "5,708 units".
const counted = new Set(['orders', 'units']);
const defaultQuestions = () => [
  L('最近 7 天经营简报', 'Briefing for the last 7 days'),
  L('为什么和上期不同？', 'Why did net sales change?'),
  L('最近 14 天有哪些异常？', 'What was unusual in the last 14 days?'),
];
const sorted = (rows, score) => rows.slice().sort((a, b) => score(b) - score(a));

function dimension(q) {
  if (/净销售额|净额|净收入|NET SALES|NET REVENUE/.test(q)) return 'net';
  if (
    /销售件|销量|卖了多少件|件数|热销|畅销|卖得最|热卖|最好卖|好卖|卖最多|\bUNITS?\b|QUANTITY|(BEST|WORST|TOP|SLOWEST)[- ]?SELL|(SOLD|SELLS?|SELLING) (THE )?(MOST|BEST|LEAST|WORST)|HOW MANY (?!ORDERS)/.test(
      q,
    )
  )
    return 'units';
  if (/客单|AOV|ORDER VALUE/.test(q)) return 'aov';
  if (/单量|订单|多少单|订单数|ORDERS/.test(q)) return 'orders';
  if (/净|NET/.test(q)) return 'net';
  if (/成交额|销售额|毛额|GMV|GROSS|SALES/.test(q)) return 'gross';
  return 'net';
}
function changeIntent(q) {
  const falling =
    /拖累|跌|下滑|减少|降|缩水|差劲|DECLIN|DROP|WORST(?![- ]SELL)|FELL|\bFALL|LOSER|\bLOST|LOWER|DECREAS|DOWN/.test(
      q,
    );
  const rising = /增长|增加|涨|拉动|增幅|提升|GROW|GAIN|WINNER|GREW|\bROSE\b|\bRISE|HIGHER|INCREAS/.test(q);
  const compare =
    falling ||
    rising ||
    /变化|环比|变动|差异|增减|增量|比上期|较上期|和上期|与上期|比昨天|CHANGE|DIFFER|COMPAR/.test(q);
  return { falling, rising, compare };
}
function rankRows(rows, q, metric = dimension(q)) {
  const { falling, rising, compare } = changeIntent(q);
  const newOnly = /新品|首售|新款|(NEW|FIRST.SOLD) (PRODUCT|ITEM|SKU)|FIRST SALES?/.test(q);
  const low = /最低|最少|垫底|最差|滞销|末位|BOTTOM|LOWEST|\bLEAST\b|SLOWEST|WORST[- ]SELL/.test(q);
  const requested = quantity(
    q.match(
      /(?:前|TOP|BOTTOM|最[高低多少好差]的?)\s*([一二两三四五六七八九十]|\d{1,3}|(?:ONE|TWO|THREE|FOUR|FIVE|TEN)\b)(?!\d)/i,
    )?.[1],
  );
  const take = Math.min(10, requested || 3);
  const value = (r) => (compare ? r.delta : r.current)[metric];
  const include = (r) =>
    value(r) != null &&
    (!newOnly || r.isNew) &&
    (compare
      ? falling
        ? value(r) < 0
        : rising
          ? value(r) > 0
          : value(r) !== 0
      : metric === 'net'
        ? r.current.gross || r.current.credit
        : r.current.orders > 0);
  const list = sorted(rows.filter(include), (r) =>
    compare ? (falling ? -value(r) : rising ? value(r) : Math.abs(value(r))) : low ? -value(r) : value(r),
  );
  const label = L(
    names[metric] +
      (compare ? (falling ? '减少最多' : rising ? '增加最多' : '变化最大') : low ? '最低' : '最高'),
    (compare
      ? falling
        ? 'largest drop in '
        : rising
          ? 'largest gain in '
          : 'largest change in '
      : counted.has(metric)
        ? low
          ? 'fewest '
          : 'most '
        : low
          ? 'lowest '
          : 'highest ') + low1(names[metric]),
  );
  const direction = compare ? (falling ? '下滑' : rising ? '增长' : '变化') : low ? '最低' : '';
  return { rows: list.slice(0, take), compare, metric, label, direction, newOnly, requested };
}

// Read only the requested time/market slice. Never return receipt identifiers.
function transactions(book, report, visit) {
  const m = report.market === null ? -1 : book.markets.indexOf(report.market);
  for (const { date, rows } of book.days) {
    if (date > report.end) break;
    if (date < report.start) continue;
    for (const [p, b, region, units, amount] of rows)
      if (m === -1 || m === region) visit(date, p, b, region, units, amount);
  }
}

// Two user-chosen products need not be in the global top 20 combinations.
function exactPair(book, report, ids) {
  const [a, b] = ids.map((id) => report.items.find((r) => r.id === id));
  if (!a?.current.orders || !b?.current.orders) return null;
  const seen = new Map();
  transactions(book, report, (date, p, receipt, region, units, amount) => {
    const i = ids.indexOf(book.products[p].id);
    if (i < 0 || amount <= 0) return;
    const key = date + '/' + receipt;
    seen.set(key, (seen.get(key) || 0) | (1 << i));
  });
  const n = [...seen.values()].filter((v) => v === 3).length;
  const left = a.current.orders,
    right = b.current.orders,
    total = report.current.orders;
  return {
    a: { id: a.id, orders: left },
    b: { id: b.id, orders: right },
    count: n,
    support: n / total,
    confidence: n / left,
    reverseConfidence: n / right,
    lift: (n * total) / (left * right),
  };
}

// Match only aggregates by day / SKU / market. Equal sums alone cannot link invoices.
function creditAudit(book, report, id) {
  const grouped = new Map();
  transactions(book, report, (date, p, b, m, units, amount) => {
    if (book.products[p].id !== id) return;
    const key = date + '/' + m;
    const g = grouped.get(key) || {
      date,
      market: book.markets[m],
      gross: 0,
      credit: 0,
      returned: 0,
      units: 0,
      adjustment: 0,
    };
    if (amount < 0) {
      g.credit -= amount;
      g.returned -= units;
      if (!units) g.adjustment -= amount;
    } else {
      g.gross += amount;
      g.units += units;
    }
    grouped.set(key, g);
  });
  return sorted(
    [...grouped.values()].filter((r) => r.credit > 0),
    (r) => r.credit,
  );
}

// Compare two individual trading days instead of attributing an aggregate median
// to specific products. The selected peer always predates the anomalous day.
function peerDrivers(book, report, alert) {
  if (alert.metric === 'orders') return null; // SKU order counts overlap.
  const prior = new Set(book.days.filter((d) => d.date < alert.date && d.rows.length).map((d) => d.date));
  const reference = Array.from({ length: 8 }, (_, i) => shiftDay(alert.date, -7 * (i + 1))).find(
    (d) => prior.has(d) && !book.quality?.partialDates?.includes(d),
  );
  if (!reference) return null;
  const values = new Map();
  transactions(
    book,
    { ...report, start: reference, end: alert.date },
    (date, p, b, region, units, amount) => {
      if (date !== reference && date !== alert.date) return;
      const delta =
        (date === reference ? -1 : 1) * (alert.metric === 'credit' ? Math.max(0, -amount) : amount);
      values.set(p, (values.get(p) || 0) + delta);
    },
  );
  const change = [...values.values()].reduce((s, v) => s + v, 0);
  if (!change) return null;
  const [p, impact] = sorted([...values], ([, v]) => v * Math.sign(change))[0];
  return { reference, change, impact, sku: book.products[p].id };
}

function verify(report) {
  const r = report;
  for (const scope of ['current', 'previous']) {
    for (const k of ['gross', 'credit', 'net', 'units', 'returned']) {
      const sum = (rows) => rows.reduce((s, row) => s + row[scope][k], 0);
      if (sum(r.items) !== r[scope][k] || sum(r.markets) !== r[scope][k])
        throw Error(
          L(
            '商品与市场汇总不一致，请核对账本。',
            'Products and markets do not add up to the same total. Check the ledger.',
          ),
        );
    }
    const s = r[scope];
    if (s.gross - s.credit !== s.net)
      throw Error(L('销售额与冲销未对平。', 'Sales and reversals do not balance.'));
  }
  const { orderEffect, ticketEffect, creditEffect } = r.breakdown;
  if ((orderEffect === null ? r.delta.gross : orderEffect + ticketEffect) + creditEffect !== r.delta.net)
    throw Error(
      L('差异拆解无法与净额变化对平。', 'The breakdown does not add up to the change in net sales.'),
    );
}

function makeTask(signal) {
  const { id: signalId, title, detail, action, severity, sku, market, date } = signal;
  return { signalId, title, detail, action, severity, sku, market, date };
}

export async function runOps({ book, settings = {}, question = '', focus, model = null }) {
  const t0 = performance.now(),
    trace = [];
  const input = String(question ?? '').trim();
  async function use(name, fn, describe) {
    const start = performance.now(),
      before = model?.tokens || 0;
    const value = await fn();
    const entry = {
      name,
      start_ms: +(start - t0).toFixed(3),
      duration_ms: +(performance.now() - start).toFixed(3),
      status: 'ok',
      summary: describe(value),
    };
    const tokens = (model?.tokens || 0) - before;
    if (tokens > 0) entry.tokens = tokens;
    trace.push(entry);
    return value;
  }
  const plan = await use(
    L('识别时间、市场和货号', 'Read the dates, market and SKU'),
    () => interpretOps(book, settings, input, focus),
    (p) =>
      p.error ||
      [
        p.settings.end,
        L(p.settings.span + ' 天', many(p.settings.span, 'day')),
        p.settings.market || L('全部市场', 'All markets'),
        ...p.ids,
      ].join(' · '),
  );
  const output = {
    status: 'ok',
    intent: plan.intent || 'clarify',
    title: '',
    summary: '',
    lines: [],
    tasks: [],
    suggestions: defaultQuestions(),
    settings: plan.settings,
    trace,
    source: model?.name || L('本地交易分析', 'Local analysis'),
  };
  const clarify = (message, intent = 'clarify') =>
    Object.assign(output, {
      status: 'clarify',
      intent,
      title:
        intent === 'unsupported'
          ? L('需要额外数据', 'This needs other data')
          : L('补充查询条件', 'One more detail needed'),
      summary: message,
      focus: focus || null,
      lines: (plan.candidates || []).map((id) => ({ id, text: L('货号 ' + id, 'SKU ' + id) })),
      suggestions: plan.candidates?.length
        ? plan.candidates.slice(0, 3).map((id) => L('分析 SKU ' + id, 'Analyse SKU ' + id))
        : defaultQuestions(),
    });
  if (!input)
    return clarify(
      L(
        '想先了解销售表现、核查冲销，还是找同单组合？',
        'Do you want to see sales, check reversals, or find products bought together?',
      ),
    );
  if (plan.error) return clarify(plan.error, plan.intent);
  const { q, ids } = plan;
  let intent = plan.intent;
  const preferred = ids[0];
  if (model) {
    const choice = await use(
      L('本机模型选择工具', 'Local model picks a tool'),
      () =>
        model.choose(
          '只判断经营查询目的，不计算数值。涉及利润、库存、广告投放或非经营问题时选择需要补充。',
          input.slice(0, 500),
          choices,
        ),
      (key) => String(key),
    );
    if (!Object.hasOwn(choices, choice))
      throw Error(L('模型返回了未定义的运营工具。', 'The model returned a tool that does not exist.'));
    const candidate = Object.keys(labels).find((id) => labels[id] === choice);
    if (!intent) intent = candidate;
    else if (intent !== candidate)
      trace.at(-1).summary += L(
        ' → 按明确查询条件使用' + labels[intent],
        ' → used ' + intentName(intent) + ', as the question states it',
      );
  }
  if (!intent || intent === 'clarify')
    return clarify(
      L(
        '可以查询真实交易、环比、冲销和同单组合。请给出时间段、商品或具体经营问题。',
        'I can look up real transactions, changes between periods, reversals and products bought together. Give me a period, a product or a concrete question.',
      ),
    );
  if (intent === 'product' && !preferred)
    return clarify(L('请输入货号或完整商品名。', 'Enter a SKU or a full product name.'));
  output.intent = intent;
  const currency = new Intl.NumberFormat(locale(), {
    style: 'currency',
    currency: book.currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  const money = (n) => (n == null ? L('无销售单', 'no orders') : currency.format((n || 0) / 100));
  const change = (n) => plus(n) + money(n);
  const value = (m, n) =>
    n == null
      ? L('无销售单', 'no orders')
      : m === 'orders'
        ? L(count(n) + ' 单', many(n, 'order'))
        : m === 'units'
          ? L(count(n) + ' 件', many(n, 'unit'))
          : money(n);
  const link = (text, detail = {}) => output.lines.push({ text, ...detail });
  const notes = [];
  const r = await use(
    L('读取相邻两期交易', 'Read both periods'),
    () => analyze(book, plan.settings),
    (x) =>
      L(
        x.start +
          ' 至 ' +
          x.end +
          ' · ' +
          (x.coverage.observed
            ? count(x.current.orders) + ' 单 · 净额 ' + money(x.current.net)
            : '本期没有来源记录'),
        x.start +
          ' to ' +
          x.end +
          ' · ' +
          (x.coverage.observed
            ? many(x.current.orders, 'order') + ' · net sales ' + money(x.current.net)
            : 'no records in this period'),
      ),
  );
  const { current: c, previous: b, delta: d, coverage } = r;
  if (/本周|这周|THIS WEEK/.test(q))
    notes.push(
      L('本周按当前结束日往前 7 日统计。', 'This week means the 7 days up to the current end date.'),
    );
  const scope = L(
    (r.market || '全部市场') + ' · ' + (r.start === r.end ? r.end : r.start + ' 至 ' + r.end),
    (r.market || 'All markets') + ' · ' + (r.start === r.end ? r.end : r.start + ' to ' + r.end),
  );
  const prior =
    r.comparisonStart === r.comparisonEnd
      ? r.comparisonEnd
      : L(r.comparisonStart + ' 至 ' + r.comparisonEnd, r.comparisonStart + ' to ' + r.comparisonEnd);
  output.title = intentName(intent) + ' · ' + scope;
  if (coverage.observed < r.span || coverage.previous < r.span)
    notes.push(
      L(
        '按有记录的交易汇总。本期 ' +
          coverage.observed +
          '/' +
          r.span +
          ' 天有来源记录，上期 ' +
          coverage.previous +
          '/' +
          r.span +
          ' 天，缺日不等同零成交。',
        `Added up from recorded transactions. This period has records on ${coverage.observed} of ${r.span} days, the previous one on ${coverage.previous} of ${r.span}. A missing day is not the same as zero sales.`,
      ),
    );
  const partial = [...coverage.partialDates, ...coverage.previousPartialDates];
  if (partial.length)
    notes.push(
      L(
        partial.join('、') +
          ' 为不完整日' +
          (partial.includes(book.quality?.lastDate) && book.quality?.lastTime
            ? '，最后记录在 ' + book.quality.lastTime
            : '') +
          '。',
        `Only partly recorded: ${partial.join(', ')}` +
          (partial.includes(book.quality?.lastDate) && book.quality?.lastTime
            ? `, last entry at ${book.quality.lastTime}`
            : '') +
          '.',
      ),
    );
  if (/今天|昨天|前天|今日|昨日|TODAY|YESTERDAY/.test(q))
    notes.push(
      L('相对日期按账本当前结束日计算。', 'Relative dates count from the end date of the ledger view.'),
    );
  if (plan.across && settings.market)
    notes.push(
      L(
        '本次按国家对比，已将范围切回全部市场。',
        'To compare countries, the view was set back to all markets.',
      ),
    );
  if (!coverage.observed) {
    output.note = notes.join(L('', ' '));
    output.suggestions = [
      L('最近 7 天经营简报', 'Briefing for the last 7 days'),
      L('最近 14 天有哪些异常？', 'What was unusual in the last 14 days?'),
    ];
    return clarify(
      L(scope + ' 没有来源记录，请换一个记录日。', scope + ' has no records. Choose a day with records.'),
    );
  }
  const rankingQuery = typeof plan.filter === 'string' ? plan.filter : q;
  if (!coverage.previous) {
    notes.push(
      L('上期没有来源记录，暂不判断增减。', 'The previous period has no records, so no change is judged.'),
    );
    output.note = notes.join(L('', ' '));
    output.suggestions = [
      L('本期经营简报', 'Briefing for this period'),
      L('本期销量前 3', 'Top 3 products by units this period'),
      L('本期冲销明细', 'Reversals in this period'),
    ];
    const subject = {
      ranking: L('商品', 'products'),
      market: L('市场', 'markets'),
      credit: L('冲销', 'reversals'),
      product: L('单品', 'this product'),
    }[intent];
    if (subject && changeIntent(intent === 'ranking' || intent === 'market' ? rankingQuery : q).compare) {
      return clarify(
        L(
          '上期没有来源记录，无法给出' +
            subject +
            '变化' +
            (intent === 'ranking' || intent === 'market' ? '排名' : '') +
            '。',
          `The previous period has no records, so ${subject} cannot be ${intent === 'ranking' || intent === 'market' ? 'ranked by change' : 'compared'}.`,
        ),
      );
    }
  }
  if (!r.items.length && !preferred) {
    output.note = notes.join(L('', ' '));
    return clarify(
      L(
        scope + ' 两期未找到对应交易，请换市场或日期。',
        scope + ': no matching transactions in either period. Try another market or date.',
      ),
    );
  }

  const checked = new Map();
  async function drill(id) {
    if (checked.has(id)) return checked.get(id);
    const detail = await use(
      L('核查单品 ' + id, 'Look up product ' + id),
      () => productDetail(book, r, id),
      (x) =>
        x
          ? L(
              x.current.orders + ' 单 · 净额 ' + money(x.current.net) + ' · 冲销 ' + money(x.current.credit),
              `${many(x.current.orders, 'order')} · net sales ${money(x.current.net)} · reversals ${money(x.current.credit)}`,
            )
          : L('当前选区截至该日没有记录', 'no records in this selection up to that day'),
    );
    checked.set(id, detail);
    return detail;
  }
  const selected = preferred ? await drill(preferred) : null;
  if (preferred && !selected)
    return clarify(
      L(
        scope + ' 截至当日没有货号 ' + preferred + ' 的记录。请核对日期或市场。',
        `${scope} has no record of SKU ${preferred} up to that day. Check the date or the market.`,
      ),
    );
  const attach = (signal) =>
    signal
      ? {
          signalId: signal.id,
          ...(signal.sku ? { id: signal.sku } : {}),
          ...(signal.market ? { market: signal.market } : {}),
          ...(signal.date ? { date: signal.date } : {}),
        }
      : {};
  const addTask = (task) => {
    if (!output.tasks.some((t) => t.title === task.title)) output.tasks.push(task);
  };
  const skuLabel = (row) => row.id + ' · ' + row.name;
  const metrics = (m) =>
    L(
      '销售额 ' + money(m.gross) + '，冲销 ' + money(m.credit) + '，净额 ' + money(m.net) + '。',
      `Sales ${money(m.gross)}, reversals ${money(m.credit)}, net sales ${money(m.net)}.`,
    );
  const detailNumbers = (m) =>
    L(
      count(m.orders) +
        ' 个销售单，售出 ' +
        count(m.units) +
        ' 件' +
        (m.orders ? '，客单价 ' + money(m.aov) : '') +
        '。',
      `${many(m.orders, 'order')}, ${many(m.units, 'unit')} sold` +
        (m.orders ? `, average order value ${money(m.aov)}` : '') +
        '.',
    );
  const periodChange = (metric, delta, base) =>
    L(
      names[metric] +
        '较上期 ' +
        plus(delta) +
        value(metric, delta) +
        (base > 0 && coverage.previous ? '（' + plus(delta) + percent(delta / base) + '）' : ''),
      `${names[metric]} ${plus(delta)}${value(metric, delta)} on the previous period` +
        (base > 0 && coverage.previous ? ` (${plus(delta)}${percent(delta / base)})` : ''),
    );
  const infoSignal = (id) => r.signals.find((s) => s.id === id);
  const rankedSignals = () => r.signals.filter((s) => !preferred || s.sku === preferred);
  let nextSku = preferred,
    filter;
  let chosenSignal;
  function offerSignal(signal, show = true) {
    if (!signal) return;
    if (show)
      link(L(signal.title + '。' + signal.detail, signal.title + '. ' + signal.detail), attach(signal));
    addTask(makeTask(signal));
    chosenSignal ??= signal;
    nextSku ??= signal.sku;
  }
  function showCredit(row, groupTotal) {
    const a = row.current;
    link(
      L(
        skuLabel(row) +
          ' 冲销 ' +
          money(a.credit) +
          '，占所查冲销额 ' +
          percent(a.credit / groupTotal) +
          '，涉及 ' +
          count(a.cancellations) +
          ' 张冲销单。',
        `${skuLabel(row)}: ${money(a.credit)} reversed, ${percent(a.credit / groupTotal)} of the reversals looked at, in ${many(a.cancellations, 'document')}.`,
      ),
      { id: row.id },
    );
  }
  async function inspectCredit(item) {
    const records = await use(
      L('按日期和市场复核冲销', 'Check reversals by date and market'),
      () => creditAudit(book, r, item.id),
      (xs) =>
        L(item.id + ' · ' + xs.length + ' 组冲销记录', `${item.id} · ${many(xs.length, 'reversal group')}`),
    );
    if (records.reduce((sum, x) => sum + x.credit, 0) !== item.current.credit)
      throw Error(
        L('单品冲销明细与汇总不一致。', 'The reversal lines of this product do not match its total.'),
      );
    const peak = records[0];
    if (!peak) return;
    const mirror = peak.gross > 0 && peak.gross === peak.credit && peak.units === peak.returned;
    const anomaly = mirror
      ? L(
          '同日数量和金额相互抵消，仍需按原单核查。',
          ' Units and amounts cancel out on the same day. Check them against the original documents.',
        )
      : peak.adjustment
        ? L(
            '其中 ' + money(peak.adjustment) + ' 没有对应件数。',
            ` ${money(peak.adjustment)} of it has no units.`,
          )
        : '';
    link(
      L(
        peak.date +
          ' · ' +
          peak.market +
          '，' +
          item.id +
          ' 售出 ' +
          count(peak.units) +
          ' 件，金额 ' +
          money(peak.gross) +
          '，冲销 ' +
          count(peak.returned) +
          ' 件，金额 ' +
          money(peak.credit) +
          '。' +
          anomaly,
        `${peak.date} · ${peak.market}: ${item.id} sold ${many(peak.units, 'unit')} for ${money(peak.gross)} and reversed ${many(peak.returned, 'unit')} for ${money(peak.credit)}.${anomaly}`,
      ),
      { id: item.id, date: peak.date, market: peak.market },
    );
    const sig = r.signals.find((s) => s.kind === '冲销压力' && s.sku === item.id);
    addTask({
      title: L('复核 ' + item.id + ' 冲销明细', `Check the ${item.id} reversal lines`),
      sku: item.id,
      market: peak.market,
      date: peak.date,
      detail: L(
        peak.date + ' 冲销 ' + money(peak.credit) + '，同日销售 ' + money(peak.gross) + '。',
        `${money(peak.credit)} reversed on ${peak.date}, ${money(peak.gross)} sold the same day.`,
      ),
      action: L(
        '按原单核对单价、数量与入账日，单列纯金额调整。',
        'Compare price, quantity and booking date with the original documents. List amount-only corrections separately.',
      ),
      severity: sig?.severity || 'medium',
      signalId: sig?.id,
    });
  }
  function showRanks(ranking, byMarket = false) {
    const { rows, metric, compare } = ranking;
    for (const row of rows) {
      const label = byMarket ? row.name : skuLabel(row);
      const x = row.current[metric],
        delta = row.delta[metric];
      const message = L(
        label +
          ' · ' +
          names[metric] +
          ' ' +
          value(metric, x) +
          (delta !== null && coverage.previous ? '，较上期 ' + plus(delta) + value(metric, delta) : '') +
          (ranking.newOnly ? '，首次记录于 ' + row.firstSale : '') +
          '。',
        `${label} · ${counted.has(metric) ? '' : low1(names[metric]) + ' '}${value(metric, x)}` +
          (delta !== null && coverage.previous
            ? `, ${plus(delta)}${value(metric, delta)} on the previous period`
            : '') +
          (ranking.newOnly ? `, first recorded on ${row.firstSale}` : '') +
          '.',
      );
      const signal = r.signals.find((s) =>
        byMarket
          ? s.market === row.name && s.kind.startsWith('市场')
          : s.sku === row.id && s.kind.startsWith('商品'),
      );
      link(message, {
        ...attach(signal),
        ...(byMarket ? { market: row.name, ...(preferred ? { id: preferred } : {}) } : { id: row.id }),
      });
    }
    if (ranking.requested > 10)
      notes.push(L('单次最多展示前 10 项。', 'At most 10 items are shown at a time.'));
    if (compare)
      notes.push(
        L(
          '变化按绝对金额或数量排序，比较期为 ' + prior + '。',
          `Changes are sorted by amount or number, compared with ${prior}.`,
        ),
      );
    if (ranking.newOnly)
      notes.push(
        L('首售只表示本选区首次记录。', 'First sale only means the first record in this selection.'),
      );
  }
  if (
    /大单|大额订单|大的订单|大订单|最大订单|最大一单|最大单|集中度|(LARGEST|BIGGEST|BIG|LARGE) (SINGLE )?ORDER/.test(
      q,
    ) &&
    !selected &&
    intent === 'anomaly'
  ) {
    const days = await use(
      L('核查最大订单贡献', 'Check the largest order'),
      () =>
        sorted(
          r.daily.filter((t) => t.orders),
          (t) => t.largestOrder,
        ),
      (rows) => L(rows.length + ' 个销售日', many(rows.length, 'sales day')),
    );
    if (!days.length)
      output.summary = L('本期没有正向销售订单。', 'There are no sales orders in this period.');
    else {
      const peak = days[0],
        rest = c.net - peak.largestOrder;
      output.summary = L(
        '最大一单在 ' +
          peak.date +
          '，金额 ' +
          money(peak.largestOrder) +
          '，占本期销售额 ' +
          percent(c.largestShare) +
          '。',
        `The largest order was on ${peak.date}, worth ${money(peak.largestOrder)}. That is ${percent(c.largestShare)} of sales this period.`,
      );
      link(
        L(
          '仅剔除该笔销售，净额从 ' + money(c.net) + ' 变为 ' + money(rest) + '。',
          `Without this one sale, net sales go from ${money(c.net)} to ${money(rest)}.`,
        ),
        { date: peak.date },
      );
      if (coverage.previous)
        link(
          L(
            '剔除后净额与上期相差 ' + change(rest - b.net) + '。',
            `Net sales would then differ from the previous period by ${change(rest - b.net)}.`,
          ),
        );
      if (infoSignal('concentration')) offerSignal(infoSignal('concentration'), false);
      output.suggestions = [
        L(peak.date + ' 经营简报', 'Briefing for ' + peak.date),
        L(peak.date + ' 冲销明细', 'Reversals on ' + peak.date),
        coverage.previous
          ? L('上期差异拆解', 'Why did net sales change?')
          : L('先做哪三件事？', 'Which three things should I do first?'),
      ];
      notes.push(
        L(
          '只剔除一笔正向销售，未假定同期冲销对应哪张原单。',
          'Only this one sale is taken out. No reversal is assumed to belong to it.',
        ),
      );
    }
  } else if (intent === 'overview' || intent === 'compare') {
    const compare = intent === 'compare';
    output.summary =
      compare && coverage.previous
        ? L(
            '净额从 ' + money(b.net) + ' 到 ' + money(c.net) + '，变化 ' + change(d.net) + '。',
            `Net sales went from ${money(b.net)} to ${money(c.net)}, a change of ${change(d.net)}.`,
          )
        : metrics(c);
    link(detailNumbers(c));
    if (!c.orders && c.credit)
      notes.push(
        L(
          '本期只有冲销，没有可计算客单价的销售单。',
          'This period only has reversals, so there is no order value to calculate.',
        ),
      );
    if (coverage.previous && !compare)
      link(
        L(
          periodChange('net', d.net, b.net) + '。对比期 ' + prior + '。',
          `${periodChange('net', d.net, b.net)}. Compared with ${prior}.`,
        ),
      );
    if (coverage.previous && compare) {
      const effects = await use(
        L('拆解订单、客单与冲销', 'Split into orders, order value and reversals'),
        () => r.breakdown,
        (x) =>
          L(
            '销售额变化 ' + change(d.gross) + ' · 冲销影响 ' + change(x.creditEffect),
            `sales ${change(d.gross)} · effect of reversals ${change(x.creditEffect)}`,
          ),
      );
      const { orderEffect, ticketEffect, creditEffect } = effects;
      link(
        L(
          '比较期 ' + prior + '，本期' + metrics(c),
          `Compared with ${prior}. This period: ${low1(metrics(c))}`,
        ),
      );
      if (orderEffect !== null) {
        link(
          L(
            '销售单从 ' +
              count(b.orders) +
              ' 到 ' +
              count(c.orders) +
              '，单量带来 ' +
              change(orderEffect) +
              '。',
            `Orders went from ${count(b.orders)} to ${count(c.orders)}, which accounts for ${change(orderEffect)}.`,
          ),
        );
        link(
          L(
            '客单价从 ' +
              money(b.aov) +
              ' 到 ' +
              money(c.aov) +
              '，客单变动带来 ' +
              change(ticketEffect) +
              '。',
            `Average order value went from ${money(b.aov)} to ${money(c.aov)}, which accounts for ${change(ticketEffect)}.`,
          ),
        );
        notes.push(
          L(
            '先按上期未舍入客单价替换单量，再计算客单变动。',
            'The order effect uses the unrounded order value of the previous period. The rest is the change in order value.',
          ),
        );
      } else
        link(
          L(
            '一期没有销售单，直接使用销售额差 ' + change(d.gross) + '。',
            `One period has no orders, so the difference in sales is used directly: ${change(d.gross)}.`,
          ),
        );
      link(
        L(
          '冲销从 ' +
            money(b.credit) +
            ' 到 ' +
            money(c.credit) +
            '，对净额的影响为 ' +
            change(creditEffect) +
            '。',
          `Reversals went from ${money(b.credit)} to ${money(c.credit)}, which moves net sales by ${change(creditEffect)}.`,
        ),
      );
      output.effects = effects;
    }
    if (coverage.previous) {
      const sign = /拖累|跌|下滑|减少|下降|损失|降幅|掉了|DROP|DECLIN|FELL|FALL|DOWN|LOWER/.test(q)
        ? -1
        : d.net < 0
          ? -1
          : 1;
      const key = sign < 0 ? 'down' : 'up',
        driver = infoSignal('sku-' + key);
      if (driver) {
        const item = await drill(driver.sku);
        const impact = item.delta.net;
        link(
          L(
            (sign < 0 ? '拖累' : '拉动') +
              '最大的商品是 ' +
              skuLabel(item) +
              '，净额变化 ' +
              change(impact) +
              '。剔除此款后，其余商品合计变化 ' +
              change(d.net - impact) +
              '。',
            `The product that ${sign < 0 ? 'pulled results down' : 'lifted results'} most is ${skuLabel(item)}, net sales ${change(impact)}. All other products together: ${change(d.net - impact)}.`,
          ),
          attach(driver),
        );
        offerSignal(driver, false);
        if (item.current.credit > 0 && Math.abs(item.delta.credit) > Math.abs(item.delta.gross))
          await inspectCredit(item);
      }
      if (compare && infoSignal('market-' + key)) offerSignal(infoSignal('market-' + key));
    }
    if (!compare && r.anomalies.length) offerSignal(r.signals.find((s) => s.kind.endsWith('异动')));
    if (coverage.previous)
      output.suggestions = compare
        ? [
            L('哪些商品拖累最大？', 'Which products fell the most?'),
            L('按国家看变化', 'Changes by country'),
            L('先做哪三件事？', 'Which three things should I do first?'),
          ]
        : [
            L('拆解上期净额差异', 'Break down the change in net sales'),
            L('最近冲销集中在哪些商品？', 'Which products have the most reversals?'),
            L('下一步先查什么？', 'What should I check next?'),
          ];
  } else if (
    intent === 'credit' &&
    /纯金额|仅金额|只有金额|无件数|不退货退款|(AMOUNT|MONEY)[- ]ONLY|(WITHOUT|NO|ZERO|0) UNITS/.test(q)
  ) {
    const rows = await use(
      L('核对零件数冲销行', 'Check reversal lines without units'),
      () => {
        const result = [];
        transactions(book, r, (date, p, b, m, units, amount) => {
          const id = book.products[p].id;
          if (units === 0 && amount < 0 && (!preferred || id === preferred))
            result.push({ date, id, market: book.markets[m], credit: -amount });
        });
        return sorted(result, (row) => row.credit);
      },
      (rows) => L(rows.length + ' 条零件数冲销', many(rows.length, 'reversal line') + ' without units'),
    );
    const total = rows.reduce((sum, row) => sum + row.credit, 0);
    output.summary = rows.length
      ? L(
          '纯金额冲销共 ' + money(total) + '，涉及 ' + rows.length + ' 行。',
          `Amount-only reversals total ${money(total)} in ${many(rows.length, 'line')}.`,
        )
      : L(
          '当前范围没有标记为 0 件的纯金额冲销。',
          'There are no amount-only reversals (0 units) in this selection.',
        );
    for (const { date, id, market, credit } of rows.slice(0, 5))
      link([date, market, id, money(credit)].join(' · '), { date, id, market });
    notes.push(
      L(
        '只统计件数为零的负金额行。' + (rows.length > 5 ? '按金额列出前 5 行。' : ''),
        'Only negative lines with zero units are counted.' +
          (rows.length > 5 ? ' The five largest are listed.' : ''),
      ),
    );
  } else if (
    intent === 'credit' &&
    plan.across &&
    /占比|占销售额|比例|比率|冲销率|百分比|SHARE|PERCENT|RATIO|\bRATE/.test(q)
  ) {
    const all = (selected || r).markets;
    const low = /最低|最小|最少|LOWEST|SMALLEST|LEAST/.test(q);
    const markets = await use(
      L('按各市场冲销额与销售额的比例排序', 'Sort markets by reversals as a share of sales'),
      () =>
        sorted(
          all.filter((row) => row.current.gross > 0),
          (row) => row.current.creditRate * (low ? -1 : 1),
        ),
      (rows) =>
        L(rows.length + ' 个市场有销售基数', many(rows.length, 'market') + ' with sales to compare with'),
    );
    output.summary = markets.length
      ? L(
          '冲销占比最' +
            (low ? '低' : '高') +
            '的是 ' +
            markets[0].name +
            '，为 ' +
            percent(markets[0].current.creditRate) +
            '。',
          `${markets[0].name} has the ${low ? 'lowest' : 'highest'} share of reversals, at ${percent(markets[0].current.creditRate)}.`,
        )
      : L(
          '所查市场都没有同期销售额，无法计算冲销占比。',
          'None of these markets has sales in the same period, so there is no share to calculate.',
        );
    for (const { name, current: x } of markets.slice(0, 5))
      link(
        L(
          name +
            ' · 冲销 ' +
            money(x.credit) +
            ' ÷ 销售额 ' +
            money(x.gross) +
            ' = ' +
            percent(x.creditRate) +
            '。',
          `${name} · reversals ${money(x.credit)} ÷ sales ${money(x.gross)} = ${percent(x.creditRate)}.`,
        ),
        { market: name, ...(preferred ? { id: preferred } : {}) },
      );
    const excluded = all.filter(({ current: x }) => x.credit && !x.gross);
    if (excluded.length)
      notes.push(
        L(
          excluded.map((x) => x.name).join('、') + ' 有冲销但没有同期销售额，不参与排名。',
          excluded.map((x) => x.name).join(', ') +
            ': reversals but no sales in the same period, so not ranked.',
        ),
      );
    notes.push(
      L(
        '冲销按发生日统计，占比可能超过 100%，不能据此计算订单退货率。',
        'Reversals count on the day they happened, so the share can exceed 100%. It is not an order return rate.',
      ),
    );
  } else if (intent === 'credit' && plan.across) {
    const markets = await use(
      L('核对市场冲销', 'Check reversals by market'),
      () =>
        sorted(
          (selected || r).markets.filter((x) => x.current.credit > 0),
          (x) => x.current.credit,
        ),
      (rows) => L(rows.length + ' 个市场出现冲销', many(rows.length, 'market') + ' with reversals'),
    );
    output.summary = markets.length
      ? L(
          '冲销额最高的是 ' + markets[0].name + '，金额 ' + money(markets[0].current.credit) + '。',
          `${markets[0].name} has the most reversals, at ${money(markets[0].current.credit)}.`,
        )
      : L('本期没有冲销记录。', 'There are no reversals in this period.');
    for (const row of markets.slice(0, 5)) {
      const x = row.current;
      link(
        L(
          row.name +
            ' · 冲销 ' +
            money(x.credit) +
            '，' +
            x.cancellations +
            ' 张冲销单，' +
            (x.gross ? '占当地销售额 ' + percent(x.creditRate) : '没有当地销售基数') +
            '。',
          `${row.name} · ${money(x.credit)} reversed in ${many(x.cancellations, 'document')}, ` +
            (x.gross ? `${percent(x.creditRate)} of local sales` : 'with no local sales to compare with') +
            '.',
        ),
        { market: row.name, ...(preferred ? { id: preferred } : {}) },
      );
    }
    notes.push(
      L(
        '按冲销发生日统计，不能据此计算订单退货率。',
        'Reversals count on the day they happened. This is not an order return rate.',
      ),
    );
  } else if (intent === 'credit') {
    const subject = selected || r,
      x = subject.current;
    const total = x.credit;
    output.summary = L(
      (preferred ? skuLabel(selected) + ' · ' : '') +
        '共冲销 ' +
        money(total) +
        '，' +
        count(x.cancellations) +
        ' 张冲销单，' +
        count(x.returned) +
        ' 件。',
      (preferred ? skuLabel(selected) + ' · ' : '') +
        `${money(total)} reversed in ${many(x.cancellations, 'document')}, ${many(x.returned, 'unit')}.`,
    );
    link(
      L(
        '同期销售额 ' +
          money(x.gross) +
          '，' +
          (x.gross ? '冲销占比 ' + percent(x.creditRate) : '没有销售额可作分母') +
          (coverage.previous ? '，冲销额较上期 ' + change(subject.delta.credit) : '') +
          '。',
        `Sales in the same period ${money(x.gross)}, ` +
          (x.gross
            ? `reversals equal ${percent(x.creditRate)} of them`
            : 'so there is no share to calculate') +
          (coverage.previous ? `. Reversals ${change(subject.delta.credit)} on the previous period` : '') +
          '.',
      ),
      preferred ? { id: preferred } : {},
    );
    notes.push(
      L(
        '按冲销发生日统计，不能据此计算订单退货率。',
        'Reversals count on the day they happened. This is not an order return rate.',
      ),
    );
    const affected = await use(
      L('按商品定位冲销', 'Find the products behind the reversals'),
      () =>
        sorted(
          (selected ? [selected] : r.items).filter((a) => a.current.credit > 0),
          (a) => a.current.credit,
        ),
      (xs) => L(count(xs.length) + ' 个货号有冲销', many(xs.length, 'SKU') + ' with reversals'),
    );
    if (affected.length) {
      if (!selected) for (const row of affected.slice(0, 3)) showCredit(row, total);
      const lead = affected[0];
      nextSku = lead.id;
      await inspectCredit(lead);
    } else if (!total) link(L('本期在此范围内没有冲销记录。', 'There are no reversals in this selection.'));
    output.suggestions = nextSku
      ? [
          L('看这款的销售情况', 'How is this product selling?'),
          L('这款在哪些国家卖？', 'Where does this product sell?'),
          L('列出这款的核查待办', 'List follow-ups for this product'),
        ]
      : defaultQuestions();
  } else if (intent === 'ranking' || intent === 'market') {
    const regional = intent === 'market';
    const group = regional ? L('市场', 'market') : L('商品', 'product');
    const ranking = await use(
      L('按' + group + '排序', `Rank by ${group}`),
      () => rankRows(regional ? (selected || r).markets : r.items, rankingQuery),
      (x) => L(x.label + ' · ' + x.rows.length + ' 项', `${x.label} · ${many(x.rows.length, 'item')}`),
    );
    const first = ranking.rows[0];
    // Carried to the next question and parsed again, so it stays in one language.
    filter = [
      inLanguage('zh', () => names[ranking.metric]),
      ranking.direction,
      ranking.newOnly ? '首售' : '',
      '前' + (ranking.requested || 3),
    ].join(' ');
    if (!first)
      output.summary = L('没有符合所选条件的' + group + '。', `No ${group} meets these conditions.`);
    else {
      output.summary = L(
        (preferred ? '货号 ' + preferred + ' · ' : '') +
          ranking.label +
          '的' +
          group +
          '是 ' +
          (regional ? first.name : first.id) +
          '。',
        (preferred ? `SKU ${preferred} · ` : '') +
          `The ${group} with the ${ranking.label} is ${regional ? first.name : first.id}.`,
      );
      showRanks(ranking, regional);
      if (!regional) {
        nextSku = first.id;
        const detail = await drill(nextSku);
        const lead = detail.markets.find((m) => m.current.gross > 0);
        if (lead && !r.market)
          link(
            L(
              '其中 ' +
                first.id +
                ' 在 ' +
                lead.name +
                ' 净额 ' +
                money(lead.current.net) +
                '，销售单 ' +
                count(lead.current.orders) +
                ' 笔。',
              `${first.id} has net sales of ${money(lead.current.net)} from ${many(lead.current.orders, 'order')} in ${lead.name}.`,
            ),
            { id: first.id, market: lead.name },
          );
      }
      const associated = r.signals.find((s) =>
        regional
          ? s.market === first.name && s.kind.startsWith('市场')
          : s.sku === nextSku && s.kind.startsWith('商品'),
      );
      if (associated) offerSignal(associated, false);
    }
    output.suggestions =
      regional && first
        ? [
            L(first.name + ' 经营简报', 'Briefing for ' + first.name),
            L(first.name + ' 销量前 3', 'Top 3 products by units in ' + first.name),
            L('全店商品净额排名', 'Top products by net sales in all markets'),
          ]
        : nextSku
          ? [
              L('分析这款商品', 'Analyse this product'),
              coverage.previous
                ? L('这款在哪个国家跌得多？', 'In which country did this product fall the most?')
                : L('这款在哪些国家卖？', 'Where does this product sell?'),
              L('这款通常和什么一起买？', 'What is this product usually bought with?'),
            ]
          : output.suggestions;
  } else if (intent === 'product' || (intent === 'anomaly' && selected)) {
    const x = selected.current;
    output.summary = skuLabel(selected) + ' · ' + metrics(x);
    link(detailNumbers(x), { id: preferred });
    if (coverage.previous)
      link(
        L(
          periodChange('net', selected.delta.net, selected.previous.net) +
            '。其中销售额变化 ' +
            change(selected.delta.gross) +
            '，冲销变化 ' +
            change(selected.delta.credit) +
            '。',
          `${periodChange('net', selected.delta.net, selected.previous.net)}. Sales ${change(selected.delta.gross)}, reversals ${change(selected.delta.credit)}.`,
        ),
        { id: preferred },
      );
    const selling = selected.daily.filter((day) => day.gross > 0);
    const peak = await use(
      L('查单品交易高点', 'Find the best day of this product'),
      () => sorted(selling, (day) => day.gross)[0],
      (peak) =>
        peak ? peak.date + ' · ' + money(peak.gross) : L('本期无销售单', 'no orders in this period'),
    );
    if (peak)
      link(
        L(
          '销售额最高日为 ' +
            peak.date +
            '，当日 ' +
            money(peak.gross) +
            '，' +
            count(peak.orders) +
            ' 个销售单。',
          `The best day was ${peak.date}, with sales of ${money(peak.gross)} from ${many(peak.orders, 'order')}.`,
        ),
        { id: preferred, date: peak.date },
      );
    if (
      x.credit > 0 &&
      (x.creditRate === null || x.creditRate >= 0.05 || (coverage.previous && selected.delta.net < 0))
    )
      await inspectCredit(selected);
    else if (!r.market && selected.markets.length) {
      const lead = selected.markets[0];
      link(
        L(
          '首位市场 ' + lead.name + '，净额 ' + money(lead.current.net) + '。',
          `The leading market is ${lead.name}, with net sales of ${money(lead.current.net)}.`,
        ),
        {
          id: preferred,
          market: lead.name,
        },
      );
    }
    if (selected.firstSale)
      link(
        L(
          '本选区最早销售记录在 ' + selected.firstSale + '。',
          `The earliest sale in this selection is ${selected.firstSale}.`,
        ),
        { id: preferred },
      );
    const related = rankedSignals()[0];
    if (related) offerSignal(related, false);
    output.suggestions = [
      L('这款通常和什么一起买？', 'What is this product usually bought with?'),
      L('这款在哪些国家卖？', 'Where does this product sell?'),
      L('核对它的冲销', 'Check its reversals'),
    ];
  } else if (intent === 'pair') {
    const exact = ids.length === 2;
    const pairs = await use(
      L('交叉核对同单购买', 'Cross-check products in the same order'),
      () => (exact ? [exactPair(book, r, ids)].filter(Boolean) : (selected || r).pairs),
      (xs) =>
        L(
          xs.length + ' 对可查看 · 共 ' + count(c.orders) + ' 个销售单',
          `${many(xs.length, 'pair')} to look at · ${many(c.orders, 'order')} in total`,
        ),
    );
    const first = pairs[0];
    if (!first) {
      output.summary = exact
        ? L('至少一款本期没有销售单。', 'At least one of the two products has no orders in this period.')
        : L(
            '本期没有达到 ' + r.pairMinCount + ' 个共同销售单的组合。',
            `No pair reaches ${r.pairMinCount} shared orders in this period.`,
          );
      output.suggestions = [
        L('近 28 天哪些商品常搭配？', 'Which products were bought together in the last 28 days?'),
        L('销量前 3', 'Top 3 products by units'),
        L('全店简报', 'Briefing for all markets'),
      ];
    } else {
      nextSku = first.a.id;
      const a = first.a.id,
        b = first.b.id;
      output.summary = L(
        a +
          ' 与 ' +
          b +
          ' 共同出现 ' +
          count(first.count) +
          ' 单，占 ' +
          count(c.orders) +
          ' 个销售单的 ' +
          percent(first.support) +
          '。',
        `${a} and ${b} appear together in ${many(first.count, 'order')}, ${percent(first.support)} of all ${count(c.orders)}.`,
      );
      link(
        L(
          '买 ' +
            a +
            ' 的 ' +
            first.a.orders +
            ' 单里有 ' +
            percent(first.confidence) +
            ' 同时买 ' +
            b +
            '。',
          `Of the ${many(first.a.orders, 'order')} with ${a}, ${percent(first.confidence)} also include ${b}.`,
        ),
        {
          id: a,
        },
      );
      link(
        L(
          '买 ' +
            b +
            ' 的 ' +
            first.b.orders +
            ' 单里有 ' +
            percent(first.reverseConfidence) +
            ' 同时买 ' +
            a +
            '。提升度 ' +
            first.lift.toFixed(2) +
            '。',
          `Of the ${many(first.b.orders, 'order')} with ${b}, ${percent(first.reverseConfidence)} also include ${a}. Lift ${first.lift.toFixed(2)}.`,
        ),
        { id: b },
      );
      for (const p of pairs.slice(1, 3))
        link(
          L(
            p.a.id + ' × ' + p.b.id + ' · 同单 ' + p.count + ' 次，提升度 ' + p.lift.toFixed(2) + '。',
            `${p.a.id} × ${p.b.id} · together ${many(p.count, 'time')}, lift ${p.lift.toFixed(2)}.`,
          ),
          {
            id: p.b.id,
          },
        );
      output.pair = first;
      if (first.count >= r.pairMinCount && first.lift > 1) {
        const sig = infoSignal('basket');
        addTask({
          title: L('验证 ' + a + ' 与 ' + b + ' 的搭配展示', `Test showing ${a} and ${b} together`),
          detail: output.summary,
          action: L(
            '对照不展示组的连带率，区分自然共购和展示增量。',
            'Compare with a group that does not see it, to separate natural pairs from the effect of showing them.',
          ),
          sku: a,
          signalId: sig?.evidence?.a?.id === a && sig?.evidence?.b?.id === b ? sig.id : undefined,
          severity: 'low',
        });
      } else
        link(
          L(
            '该组合未达到 ' + r.pairMinCount + ' 单且提升度大于 1 的筛选要求，暂不推荐推广。',
            `This pair does not reach ${r.pairMinCount} orders with a lift above 1, so promoting it is not suggested yet.`,
          ),
        );
      output.suggestions = [
        L('分析 SKU ' + a, 'Analyse SKU ' + a),
        L('分析 SKU ' + b, 'Analyse SKU ' + b),
        L(
          '近 28 天 ' + a + ' 和 ' + b + ' 同单几次？',
          `How often were ${a} and ${b} bought together in the last 28 days?`,
        ),
      ];
    }
    notes.push(
      L(
        '同一张销售单内每款只计一次，排除冲销。共购关系不能证明促销增量。',
        'Each product counts once per order. Reversals are left out. Being bought together does not prove that a promotion adds sales.',
      ),
    );
  } else if (intent === 'anomaly') {
    const anomalies = await use(
      L('检查同星期历史基线', 'Compare with the same weekdays before'),
      () => r.anomalies,
      (xs) => L(xs.length + ' 条显著偏离', many(xs.length, 'clear outlier')),
    );
    const lead = anomalies[0];
    if (lead) {
      output.summary = L(
        '偏离最明显的是 ' +
          lead.date +
          ' 的' +
          names[lead.metric] +
          '。当日 ' +
          value(lead.metric, lead.value) +
          '，此前 ' +
          lead.samples +
          ' 个同星期记录日的中位数为 ' +
          value(lead.metric, lead.baseline) +
          '。',
        `The clearest outlier is ${low1(names[lead.metric])} on ${lead.date}: ${value(lead.metric, lead.value)} that day, against a median of ${value(lead.metric, lead.baseline)} for the ${lead.samples} same weekdays before.`,
      );
      const trigger = infoSignal('abnormal-' + lead.date + '-' + lead.metric);
      if (trigger) offerSignal(trigger, false);
      const day = await use(
        L('切至异动日复核', 'Look at the unusual day'),
        () => analyze(book, { ...plan.settings, end: lead.date, span: 1 }),
        (x) =>
          L(
            lead.date + ' · ' + money(x.current.net) + ' · ' + x.current.orders + ' 单',
            `${lead.date} · ${money(x.current.net)} · ${many(x.current.orders, 'order')}`,
          ),
      );
      link(lead.date + ' · ' + metrics(day.current), { date: lead.date, ...attach(trigger) });
      const metric = lead.metric;
      const item = sorted(day.items, (row) => row.current[metric])[0];
      if (item) {
        nextSku = item.id;
        link(
          L(
            '当天' +
              names[metric] +
              '最高的商品为 ' +
              skuLabel(item) +
              '，' +
              value(metric, item.current[metric]) +
              '。',
            `The product with the most ${low1(names[metric])} that day is ${skuLabel(item)}, at ${value(metric, item.current[metric])}.`,
          ),
          { id: item.id, date: lead.date },
        );
      }
      const peer = await use(
        L('回看最近同星期记录日', 'Compare with the latest same weekday'),
        () => peerDrivers(book, r, lead),
        (x) =>
          x
            ? L(
                x.reference + ' · ' + names[lead.metric] + '变化 ' + change(x.change),
                `${x.reference} · ${low1(names[lead.metric])} ${change(x.change)}`,
              )
            : L(
                '销售单不可按商品相加，或缺少可比变化',
                'orders cannot be added up by product, or there is no change to compare',
              ),
      );
      if (peer) {
        nextSku = peer.sku;
        link(
          L(
            '另与 ' +
              peer.reference +
              ' 对比，' +
              names[lead.metric] +
              '变化 ' +
              change(peer.change) +
              '。其中 ' +
              peer.sku +
              ' 贡献 ' +
              change(peer.impact) +
              '，其余商品合计 ' +
              change(peer.change - peer.impact) +
              '。',
            `Compared with ${peer.reference}, ${low1(names[lead.metric])} changed by ${change(peer.change)}. ${peer.sku} accounts for ${change(peer.impact)}, all other products for ${change(peer.change - peer.impact)}.`,
          ),
          { id: peer.sku, date: lead.date },
        );
      }
      if (day.current.largestShare != null)
        link(
          L(
            '当日最大销售单 ' +
              money(day.current.largestOrder) +
              '，占当日销售额 ' +
              percent(day.current.largestShare) +
              '。',
            `The largest order that day is worth ${money(day.current.largestOrder)}, ${percent(day.current.largestShare)} of the day’s sales.`,
          ),
          { date: lead.date },
        );
      for (const signal of r.signals.filter((s) => s.kind.endsWith('异动') && s !== trigger))
        offerSignal(signal);
      notes.push(
        L(
          '按历史同星期中位数和稳健尺度筛查。单品贡献和大单集中度只用于定位核查线索。',
          'Screened with the median of the same weekdays and a robust scale. Product shares and large orders only show where to look.',
        ),
      );
      output.suggestions = [
        L(lead.date + ' 经营简报', 'Briefing for ' + lead.date),
        L(lead.date + ' 冲销明细', 'Reversals on ' + lead.date),
        L('有哪些优先待办？', 'What should I do first?'),
      ];
    } else {
      output.summary = L(
        '本窗口没有触发同星期异常规则。',
        'Nothing in this period breaks the same-weekday rule.',
      );
      link(
        L(
          '需至少 5 个历史同星期完整记录日。时间短或缺日较多时，建议先核对覆盖范围。',
          'The rule needs at least 5 complete earlier records of the same weekday. If the history is short or has gaps, check the coverage first.',
        ),
      );
      for (const s of r.signals.filter((s) => s.severity !== 'low').slice(0, 2)) offerSignal(s);
    }
  } else if (intent === 'actions') {
    const relevant = await use(
      L('筛选可跟进信号', 'Pick signals to follow up'),
      () => rankedSignals(),
      (xs) => L(xs.length + ' 条可核查信号', many(xs.length, 'signal') + ' to check'),
    );
    const requested = plan.signalId && relevant.find((s) => s.id === plan.signalId);
    const candidates = relevant.filter((s) => s.severity !== 'low' || relevant.length <= 3).slice(0, 5);
    let first = requested || candidates[0];
    if (!requested && model && candidates.length > 1) {
      const options = Object.fromEntries(
        candidates.map((s, i) => ['任务' + (i + 1), s.kind + ' · ' + s.severity + ' · ' + s.action]),
      );
      const pick = await use(
        L('本机模型排序核查任务', 'Local model ranks the checks'),
        () =>
          model.choose(
            '只按问题从已经过数值核对的候选中选择优先核查项，优先高风险。',
            input.slice(0, 500),
            options,
          ),
        (key) => String(key),
      );
      if (!Object.hasOwn(options, pick))
        throw Error(L('模型返回了未定义的待办。', 'The model returned a task that does not exist.'));
      first = candidates[Object.keys(options).indexOf(pick)];
    }
    if (first) {
      const ordered = [first, ...candidates.filter((s) => s !== first)].slice(0, 3);
      output.summary = L(
        '优先核查 ' + ordered.length + ' 项。' + first.title + '。',
        `${ordered.length === 1 ? 'One thing' : ordered.length + ' things'} to check first. ${first.title}.`,
      );
      for (const signal of ordered) {
        offerSignal(signal, false);
        link(signal.action + ' ' + signal.detail, attach(signal));
      }
    } else if (selected) {
      output.summary = L(
        '该商品没有命中优先预警。可以先复核销售与冲销记录。',
        'No warning is triggered for this product. You can start with its sales and reversals.',
      );
      link(metrics(selected.current), { id: selected.id });
      addTask({
        title: L('核查 ' + selected.id + ' 本期账目', `Check the ${selected.id} account for this period`),
        sku: selected.id,
        detail: metrics(selected.current),
        action: L(
          '比对逐日销售和冲销单，核实单量与金额。',
          'Compare daily sales with the reversal documents, and confirm orders and amounts.',
        ),
        severity: 'low',
      });
    } else
      output.summary = L('当前选区没有命中可跟进的信号。', 'Nothing in this selection needs a follow-up.');
    notes.push(
      L(
        '这里只列建议。选中需要的事项后再加入待办。',
        'These are suggestions. Add only the ones you want to your tasks.',
      ),
    );
    output.suggestions = nextSku
      ? [
          L('看这款商品的明细', 'Show me this product'),
          L('查这款的冲销', 'Check the reversals of this product'),
          L('全店经营简报', 'Briefing for all markets'),
        ]
      : defaultQuestions();
  }
  await use(
    L('核对净额与分组汇总', 'Check net sales and group totals'),
    () => verify(r),
    () =>
      L(
        '销售额 ' +
          money(c.gross) +
          ' − 冲销 ' +
          money(c.credit) +
          ' = 净额 ' +
          money(c.net) +
          '，' +
          (coverage.previous ? '两期' : '本期') +
          '商品和市场均已对平',
        `sales ${money(c.gross)} − reversals ${money(c.credit)} = net sales ${money(c.net)}, products and markets add up for ${coverage.previous ? 'both periods' : 'this period'}`,
      ),
  );
  output.focus = {
    intent,
    ...(filter ? { filter } : {}),
    ...(nextSku ? { sku: nextSku } : {}),
    ...(chosenSignal ? { signalId: chosenSignal.id } : {}),
  };
  if (notes.length) output.note = notes.join(L('', ' '));
  return output;
}
