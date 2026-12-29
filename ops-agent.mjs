import { analyze, productDetail } from './operations.mjs';
import { choices, labels, interpretOps, shiftDay, quantity } from './ops-language.mjs';

const count = (n) => n.toLocaleString('zh-CN');
const percent = (n) => (n == null ? '无销售基数' : (n * 100).toFixed(1) + '%');
const plus = (n) => (n > 0 ? '+' : '');
const names = {
  orders: '销售单数',
  gross: '销售额',
  credit: '冲销额',
  net: '净额',
  units: '销售件数',
  aov: '客单价',
};
const defaultQuestions = ['最近 7 天经营简报', '为什么和上期不同？', '最近 14 天有哪些异常？'];
const sorted = (rows, score) => rows.slice().sort((a, b) => score(b) - score(a));

function dimension(q) {
  if (/净销售额|净额|净收入|NET SALES|NET REVENUE/.test(q)) return 'net';
  if (/销售件|销量|卖了多少件|件数|热销|畅销|卖得最|热卖|最好卖|好卖|卖最多|UNITS|QUANTITY/.test(q))
    return 'units';
  if (/客单|AOV/.test(q)) return 'aov';
  if (/单量|订单|多少单|订单数|ORDERS/.test(q)) return 'orders';
  if (/净|NET/.test(q)) return 'net';
  if (/成交额|销售额|毛额|GMV|GROSS|SALES/.test(q)) return 'gross';
  return 'net';
}
function changeIntent(q) {
  const falling = /拖累|跌|下滑|减少|降|缩水|差劲|DECLIN|DROP|WORST|FELL|LOSER|DOWN/.test(q);
  const rising = /增长|增加|涨|拉动|增幅|提升|GROW|GAIN|WINNER|GREW/.test(q);
  const compare =
    falling || rising || /变化|环比|变动|差异|增减|增量|比上期|较上期|和上期|与上期|比昨天|CHANGE/.test(q);
  return { falling, rising, compare };
}
function rankRows(rows, q, metric = dimension(q)) {
  const { falling, rising, compare } = changeIntent(q);
  const newOnly = /新品|首售|新款|NEW PRODUCT/.test(q);
  const low = /最低|最少|垫底|最差|滞销|末位|BOTTOM|LOWEST/.test(q);
  const requested = quantity(
    q.match(/(?:前|TOP|BOTTOM|最[高低多少好差]的?)\s*([一二两三四五六七八九十]|\d{1,3})(?!\d)/i)?.[1],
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
  const label =
    names[metric] + (compare ? (falling ? '减少最多' : rising ? '增加最多' : '变化最大') : low ? '最低' : '最高');
  return { rows: list.slice(0, take), compare, metric, label, newOnly, requested };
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
  transactions(book, { ...report, start: reference, end: alert.date }, (date, p, b, region, units, amount) => {
    if (date !== reference && date !== alert.date) return;
    const delta = (date === reference ? -1 : 1) * (alert.metric === 'credit' ? Math.max(0, -amount) : amount);
    values.set(p, (values.get(p) || 0) + delta);
  });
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
        throw Error('商品与市场汇总不一致，请核对账本。');
    }
    const s = r[scope];
    if (s.gross - s.credit !== s.net) throw Error('销售额与冲销未对平。');
  }
  const { orderEffect, ticketEffect, creditEffect } = r.breakdown;
  if ((orderEffect === null ? r.delta.gross : orderEffect + ticketEffect) + creditEffect !== r.delta.net)
    throw Error('差异拆解无法与净额变化对平。');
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
    '识别时间、市场和货号',
    () => interpretOps(book, settings, input, focus),
    (p) =>
      p.error || [p.settings.end, p.settings.span + ' 天', p.settings.market || '全部市场', ...p.ids].join(' · '),
  );
  const output = {
    status: 'ok',
    intent: plan.intent || 'clarify',
    title: '',
    summary: '',
    lines: [],
    tasks: [],
    suggestions: defaultQuestions,
    settings: plan.settings,
    trace,
    source: model?.name || '本地交易分析',
  };
  const clarify = (message, intent = 'clarify') =>
    Object.assign(output, {
      status: 'clarify',
      intent,
      title: intent === 'unsupported' ? '需要额外数据' : '补充查询条件',
      summary: message,
      focus: focus || null,
      lines: (plan.candidates || []).map((id) => ({ id, text: '货号 ' + id })),
      suggestions: plan.candidates?.length
        ? plan.candidates.slice(0, 3).map((id) => '分析 SKU ' + id)
        : defaultQuestions,
    });
  if (!input) return clarify('想先了解销售表现、核查冲销，还是找同单组合？');
  if (plan.error) return clarify(plan.error, plan.intent);
  const { q, ids } = plan;
  let intent = plan.intent;
  const preferred = ids[0];
  if (model) {
    const choice = await use(
      '本机模型选择工具',
      () =>
        model.choose(
          '只判断经营查询目的，不计算数值。涉及利润、库存、广告投放或非经营问题时选择需要补充。',
          input.slice(0, 500),
          choices,
        ),
      (key) => String(key),
    );
    if (!Object.hasOwn(choices, choice)) throw Error('模型返回了未定义的运营工具。');
    const candidate = Object.keys(labels).find((id) => labels[id] === choice);
    if (!intent) intent = candidate;
    else if (intent !== candidate) trace.at(-1).summary += ' → 按明确查询条件使用' + labels[intent];
  }
  if (!intent || intent === 'clarify')
    return clarify('可以查询真实交易、环比、冲销和同单组合。请给出时间段、商品或具体经营问题。');
  if (intent === 'product' && !preferred) return clarify('请输入货号或完整商品名。');
  output.intent = intent;
  const currency = new Intl.NumberFormat('zh-CN', {
    style: 'currency',
    currency: book.currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  const money = (n) => (n == null ? '无销售单' : currency.format((n || 0) / 100));
  const change = (n) => plus(n) + money(n);
  const value = (m, n) =>
    n == null ? '无销售单' : m === 'orders' ? count(n) + ' 单' : m === 'units' ? count(n) + ' 件' : money(n);
  const link = (text, detail = {}) => output.lines.push({ text, ...detail });
  const notes = [];
  const r = await use(
    '读取相邻两期交易',
    () => analyze(book, plan.settings),
    (x) =>
      x.start +
      ' 至 ' +
      x.end +
      ' · ' +
      (x.coverage.observed ? count(x.current.orders) + ' 单 · 净额 ' + money(x.current.net) : '本期没有来源记录'),
  );
  const { current: c, previous: b, delta: d, coverage } = r;
  if (/本周|这周/.test(q)) notes.push('本周按当前结束日往前 7 日统计。');
  const scope = (r.market || '全部市场') + ' · ' + (r.start === r.end ? r.end : r.start + ' 至 ' + r.end);
  const prior =
    r.comparisonStart === r.comparisonEnd ? r.comparisonEnd : r.comparisonStart + ' 至 ' + r.comparisonEnd;
  output.title = labels[intent] + ' · ' + scope;
  if (coverage.observed < r.span || coverage.previous < r.span)
    notes.push(
      '按有记录的交易汇总。本期 ' +
        coverage.observed +
        '/' +
        r.span +
        ' 天有来源记录，上期 ' +
        coverage.previous +
        '/' +
        r.span +
        ' 天，缺日不等同零成交。',
    );
  const partial = [...coverage.partialDates, ...coverage.previousPartialDates];
  if (partial.length)
    notes.push(
      partial.join('、') +
        ' 为不完整日' +
        (partial.includes(book.quality?.lastDate) && book.quality?.lastTime
          ? '，最后记录在 ' + book.quality.lastTime
          : '') +
        '。',
    );
  if (/今天|昨天|前天|今日|昨日|TODAY|YESTERDAY/.test(q)) notes.push('相对日期按账本当前结束日计算。');
  if (plan.across && settings.market) notes.push('本次按国家对比，已将范围切回全部市场。');
  if (!coverage.observed) {
    output.note = notes.join('');
    output.suggestions = ['最近 7 天经营简报', '最近 14 天有哪些异常？'];
    return clarify(scope + ' 没有来源记录，请换一个记录日。');
  }
  const rankingQuery = typeof plan.filter === 'string' ? plan.filter : q;
  if (!coverage.previous) {
    notes.push('上期没有来源记录，暂不判断增减。');
    output.note = notes.join('');
    output.suggestions = ['本期经营简报', '本期销量前 3', '本期冲销明细'];
    const subject = { ranking: '商品', market: '市场', credit: '冲销', product: '单品' }[intent];
    if (subject && changeIntent(intent === 'ranking' || intent === 'market' ? rankingQuery : q).compare) {
      return clarify(
        '上期没有来源记录，无法给出' +
          subject +
          '变化' +
          (intent === 'ranking' || intent === 'market' ? '排名' : '') +
          '。',
      );
    }
  }
  if (!r.items.length && !preferred) {
    output.note = notes.join('');
    return clarify(scope + ' 两期未找到对应交易，请换市场或日期。');
  }

  const checked = new Map();
  async function drill(id) {
    if (checked.has(id)) return checked.get(id);
    const detail = await use(
      '核查单品 ' + id,
      () => productDetail(book, r, id),
      (x) =>
        x
          ? x.current.orders + ' 单 · 净额 ' + money(x.current.net) + ' · 冲销 ' + money(x.current.credit)
          : '当前选区截至该日没有记录',
    );
    checked.set(id, detail);
    return detail;
  }
  const selected = preferred ? await drill(preferred) : null;
  if (preferred && !selected)
    return clarify(scope + ' 截至当日没有货号 ' + preferred + ' 的记录。请核对日期或市场。');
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
    '销售额 ' + money(m.gross) + '，冲销 ' + money(m.credit) + '，净额 ' + money(m.net) + '。';
  const detailNumbers = (m) =>
    count(m.orders) +
    ' 个销售单，售出 ' +
    count(m.units) +
    ' 件' +
    (m.orders ? '，客单价 ' + money(m.aov) : '') +
    '。';
  const periodChange = (metric, delta, base) =>
    names[metric] +
    '较上期 ' +
    plus(delta) +
    value(metric, delta) +
    (base > 0 && coverage.previous ? '（' + plus(delta) + percent(delta / base) + '）' : '');
  const infoSignal = (id) => r.signals.find((s) => s.id === id);
  const rankedSignals = () => r.signals.filter((s) => !preferred || s.sku === preferred);
  let nextSku = preferred,
    filter;
  let chosenSignal;
  function offerSignal(signal, show = true) {
    if (!signal) return;
    if (show) link(signal.title + '。' + signal.detail, attach(signal));
    addTask(makeTask(signal));
    chosenSignal ??= signal;
    nextSku ??= signal.sku;
  }
  function showCredit(row, groupTotal) {
    const a = row.current;
    link(
      skuLabel(row) +
        ' 冲销 ' +
        money(a.credit) +
        '，占所查冲销额 ' +
        percent(a.credit / groupTotal) +
        '，涉及 ' +
        count(a.cancellations) +
        ' 张冲销单。',
      { id: row.id },
    );
  }
  async function inspectCredit(item) {
    const records = await use(
      '按日期和市场复核冲销',
      () => creditAudit(book, r, item.id),
      (xs) => item.id + ' · ' + xs.length + ' 组冲销记录',
    );
    if (records.reduce((sum, x) => sum + x.credit, 0) !== item.current.credit)
      throw Error('单品冲销明细与汇总不一致。');
    const peak = records[0];
    if (!peak) return;
    const mirror = peak.gross > 0 && peak.gross === peak.credit && peak.units === peak.returned;
    const anomaly = mirror
      ? '同日数量和金额相互抵消，仍需按原单核查。'
      : peak.adjustment
        ? '其中 ' + money(peak.adjustment) + ' 没有对应件数。'
        : '';
    link(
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
      { id: item.id, date: peak.date, market: peak.market },
    );
    const sig = r.signals.find((s) => s.kind === '冲销压力' && s.sku === item.id);
    addTask({
      title: '复核 ' + item.id + ' 冲销明细',
      sku: item.id,
      market: peak.market,
      date: peak.date,
      detail: peak.date + ' 冲销 ' + money(peak.credit) + '，同日销售 ' + money(peak.gross) + '。',
      action: '按原单核对单价、数量与入账日，单列纯金额调整。',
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
      const message =
        label +
        ' · ' +
        names[metric] +
        ' ' +
        value(metric, x) +
        (delta !== null && coverage.previous ? '，较上期 ' + plus(delta) + value(metric, delta) : '') +
        (ranking.newOnly ? '，首次记录于 ' + row.firstSale : '') +
        '。';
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
    if (ranking.requested > 10) notes.push('单次最多展示前 10 项。');
    if (compare) notes.push('变化按绝对金额或数量排序，比较期为 ' + prior + '。');
    if (ranking.newOnly) notes.push('首售只表示本选区首次记录。');
  }
  if (
    /大单|大额订单|大的订单|大订单|最大订单|最大一单|最大单|集中度/.test(q) &&
    !selected &&
    intent === 'anomaly'
  ) {
    const days = await use(
      '核查最大订单贡献',
      () =>
        sorted(
          r.daily.filter((t) => t.orders),
          (t) => t.largestOrder,
        ),
      (rows) => rows.length + ' 个销售日',
    );
    if (!days.length) output.summary = '本期没有正向销售订单。';
    else {
      const peak = days[0],
        rest = c.net - peak.largestOrder;
      output.summary =
        '最大一单在 ' +
        peak.date +
        '，金额 ' +
        money(peak.largestOrder) +
        '，占本期销售额 ' +
        percent(c.largestShare) +
        '。';
      link('仅剔除该笔销售，净额从 ' + money(c.net) + ' 变为 ' + money(rest) + '。', { date: peak.date });
      if (coverage.previous) link('剔除后净额与上期相差 ' + change(rest - b.net) + '。');
      if (infoSignal('concentration')) offerSignal(infoSignal('concentration'), false);
      output.suggestions = [
        peak.date + ' 经营简报',
        peak.date + ' 冲销明细',
        coverage.previous ? '上期差异拆解' : '先做哪三件事？',
      ];
      notes.push('只剔除一笔正向销售，未假定同期冲销对应哪张原单。');
    }
  } else if (intent === 'overview' || intent === 'compare') {
    const compare = intent === 'compare';
    output.summary =
      compare && coverage.previous
        ? '净额从 ' + money(b.net) + ' 到 ' + money(c.net) + '，变化 ' + change(d.net) + '。'
        : metrics(c);
    link(detailNumbers(c));
    if (!c.orders && c.credit) notes.push('本期只有冲销，没有可计算客单价的销售单。');
    if (coverage.previous && !compare) link(periodChange('net', d.net, b.net) + '。对比期 ' + prior + '。');
    if (coverage.previous && compare) {
      const effects = await use(
        '拆解订单、客单与冲销',
        () => r.breakdown,
        (x) => '销售额变化 ' + change(d.gross) + ' · 冲销影响 ' + change(x.creditEffect),
      );
      const { orderEffect, ticketEffect, creditEffect } = effects;
      link('比较期 ' + prior + '，本期' + metrics(c));
      if (orderEffect !== null) {
        link(
          '销售单从 ' + count(b.orders) + ' 到 ' + count(c.orders) + '，单量带来 ' + change(orderEffect) + '。',
        );
        link('客单价从 ' + money(b.aov) + ' 到 ' + money(c.aov) + '，客单变动带来 ' + change(ticketEffect) + '。');
        notes.push('先按上期未舍入客单价替换单量，再计算客单变动。');
      } else link('一期没有销售单，直接使用销售额差 ' + change(d.gross) + '。');
      link(
        '冲销从 ' + money(b.credit) + ' 到 ' + money(c.credit) + '，对净额的影响为 ' + change(creditEffect) + '。',
      );
      output.effects = effects;
    }
    if (coverage.previous) {
      const sign = /拖累|跌|下滑|减少|下降|损失|降幅|掉了|DROP|DECLINE/.test(q) ? -1 : d.net < 0 ? -1 : 1;
      const key = sign < 0 ? 'down' : 'up',
        driver = infoSignal('sku-' + key);
      if (driver) {
        const item = await drill(driver.sku);
        const impact = item.delta.net;
        link(
          (sign < 0 ? '拖累' : '拉动') +
            '最大的商品是 ' +
            skuLabel(item) +
            '，净额变化 ' +
            change(impact) +
            '。剔除此款后，其余商品合计变化 ' +
            change(d.net - impact) +
            '。',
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
        ? ['哪些商品拖累最大？', '按国家看变化', '先做哪三件事？']
        : ['拆解上期净额差异', '最近冲销集中在哪些商品？', '下一步先查什么？'];
  } else if (intent === 'credit' && /纯金额|仅金额|只有金额|无件数|不退货退款/.test(q)) {
    const rows = await use(
      '核对零件数冲销行',
      () => {
        const result = [];
        transactions(book, r, (date, p, b, m, units, amount) => {
          const id = book.products[p].id;
          if (units === 0 && amount < 0 && (!preferred || id === preferred))
            result.push({ date, id, market: book.markets[m], credit: -amount });
        });
        return sorted(result, (row) => row.credit);
      },
      (rows) => rows.length + ' 条零件数冲销',
    );
    const total = rows.reduce((sum, row) => sum + row.credit, 0);
    output.summary = rows.length
      ? '纯金额冲销共 ' + money(total) + '，涉及 ' + rows.length + ' 行。'
      : '当前范围没有标记为 0 件的纯金额冲销。';
    for (const { date, id, market, credit } of rows.slice(0, 5))
      link([date, market, id, money(credit)].join(' · '), { date, id, market });
    notes.push('只统计件数为零的负金额行。' + (rows.length > 5 ? '按金额列出前 5 行。' : ''));
  } else if (intent === 'credit' && plan.across && /占比|占销售额|比例|比率|冲销率|百分比/.test(q)) {
    const all = (selected || r).markets;
    const low = /最低|最小|最少/.test(q);
    const markets = await use(
      '按各市场冲销额与销售额的比例排序',
      () =>
        sorted(
          all.filter((row) => row.current.gross > 0),
          (row) => row.current.creditRate * (low ? -1 : 1),
        ),
      (rows) => rows.length + ' 个市场有销售基数',
    );
    output.summary = markets.length
      ? '冲销占比最' +
        (low ? '低' : '高') +
        '的是 ' +
        markets[0].name +
        '，为 ' +
        percent(markets[0].current.creditRate) +
        '。'
      : '所查市场都没有同期销售额，无法计算冲销占比。';
    for (const { name, current: x } of markets.slice(0, 5))
      link(
        name + ' · 冲销 ' + money(x.credit) + ' ÷ 销售额 ' + money(x.gross) + ' = ' + percent(x.creditRate) + '。',
        { market: name, ...(preferred ? { id: preferred } : {}) },
      );
    const excluded = all.filter(({ current: x }) => x.credit && !x.gross);
    if (excluded.length)
      notes.push(excluded.map((x) => x.name).join('、') + ' 有冲销但没有同期销售额，不参与排名。');
    notes.push('冲销按发生日统计，占比可能超过 100%，不能据此计算订单退货率。');
  } else if (intent === 'credit' && plan.across) {
    const markets = await use(
      '核对市场冲销',
      () =>
        sorted(
          (selected || r).markets.filter((x) => x.current.credit > 0),
          (x) => x.current.credit,
        ),
      (rows) => rows.length + ' 个市场出现冲销',
    );
    output.summary = markets.length
      ? '冲销额最高的是 ' + markets[0].name + '，金额 ' + money(markets[0].current.credit) + '。'
      : '本期没有冲销记录。';
    for (const row of markets.slice(0, 5)) {
      const x = row.current;
      link(
        row.name +
          ' · 冲销 ' +
          money(x.credit) +
          '，' +
          x.cancellations +
          ' 张冲销单，' +
          (x.gross ? '占当地销售额 ' + percent(x.creditRate) : '没有当地销售基数') +
          '。',
        { market: row.name, ...(preferred ? { id: preferred } : {}) },
      );
    }
    notes.push('按冲销发生日统计，不能据此计算订单退货率。');
  } else if (intent === 'credit') {
    const subject = selected || r,
      x = subject.current;
    const total = x.credit;
    output.summary =
      (preferred ? skuLabel(selected) + ' · ' : '') +
      '共冲销 ' +
      money(total) +
      '，' +
      count(x.cancellations) +
      ' 张冲销单，' +
      count(x.returned) +
      ' 件。';
    link(
      '同期销售额 ' +
        money(x.gross) +
        '，' +
        (x.gross ? '冲销占比 ' + percent(x.creditRate) : '没有销售额可作分母') +
        (coverage.previous ? '，冲销额较上期 ' + change(subject.delta.credit) : '') +
        '。',
      preferred ? { id: preferred } : {},
    );
    notes.push('按冲销发生日统计，不能据此计算订单退货率。');
    const affected = await use(
      '按商品定位冲销',
      () =>
        sorted(
          (selected ? [selected] : r.items).filter((a) => a.current.credit > 0),
          (a) => a.current.credit,
        ),
      (xs) => count(xs.length) + ' 个货号有冲销',
    );
    if (affected.length) {
      if (!selected) for (const row of affected.slice(0, 3)) showCredit(row, total);
      const lead = affected[0];
      nextSku = lead.id;
      await inspectCredit(lead);
    } else if (!total) link('本期在此范围内没有冲销记录。');
    output.suggestions = nextSku
      ? ['看这款的销售情况', '这款在哪些国家卖？', '列出这款的核查待办']
      : defaultQuestions;
  } else if (intent === 'ranking' || intent === 'market') {
    const regional = intent === 'market';
    const group = regional ? '市场' : '商品';
    const ranking = await use(
      '按' + group + '排序',
      () => rankRows(regional ? (selected || r).markets : r.items, rankingQuery),
      (x) => x.label + ' · ' + x.rows.length + ' 项',
    );
    const first = ranking.rows[0];
    filter = [
      names[ranking.metric],
      ranking.label.includes('减少')
        ? '下滑'
        : ranking.label.includes('增加')
          ? '增长'
          : ranking.compare
            ? '变化'
            : ranking.label.includes('最低')
              ? '最低'
              : '',
      ranking.newOnly ? '首售' : '',
      '前' + (ranking.requested || 3),
    ].join(' ');
    if (!first) output.summary = '没有符合所选条件的' + group + '。';
    else {
      output.summary =
        (preferred ? '货号 ' + preferred + ' · ' : '') +
        ranking.label +
        '的' +
        group +
        '是 ' +
        (regional ? first.name : first.id) +
        '。';
      showRanks(ranking, regional);
      if (!regional) {
        nextSku = first.id;
        const detail = await drill(nextSku);
        const lead = detail.markets.find((m) => m.current.gross > 0);
        if (lead && !r.market)
          link(
            '其中 ' +
              first.id +
              ' 在 ' +
              lead.name +
              ' 净额 ' +
              money(lead.current.net) +
              '，销售单 ' +
              count(lead.current.orders) +
              ' 笔。',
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
        ? [first.name + ' 经营简报', first.name + ' 销量前 3', '全店商品净额排名']
        : nextSku
          ? [
              '分析这款商品',
              coverage.previous ? '这款在哪个国家跌得多？' : '这款在哪些国家卖？',
              '这款通常和什么一起买？',
            ]
          : output.suggestions;
  } else if (intent === 'product' || (intent === 'anomaly' && selected)) {
    const x = selected.current;
    output.summary = skuLabel(selected) + ' · ' + metrics(x);
    link(detailNumbers(x), { id: preferred });
    if (coverage.previous)
      link(
        periodChange('net', selected.delta.net, selected.previous.net) +
          '。其中销售额变化 ' +
          change(selected.delta.gross) +
          '，冲销变化 ' +
          change(selected.delta.credit) +
          '。',
        { id: preferred },
      );
    const selling = selected.daily.filter((day) => day.gross > 0);
    const peak = await use(
      '查单品交易高点',
      () => sorted(selling, (day) => day.gross)[0],
      (peak) => (peak ? peak.date + ' · ' + money(peak.gross) : '本期无销售单'),
    );
    if (peak)
      link(
        '销售额最高日为 ' + peak.date + '，当日 ' + money(peak.gross) + '，' + count(peak.orders) + ' 个销售单。',
        { id: preferred, date: peak.date },
      );
    if (
      x.credit > 0 &&
      (x.creditRate === null || x.creditRate >= 0.05 || (coverage.previous && selected.delta.net < 0))
    )
      await inspectCredit(selected);
    else if (!r.market && selected.markets.length) {
      const lead = selected.markets[0];
      link('首位市场 ' + lead.name + '，净额 ' + money(lead.current.net) + '。', {
        id: preferred,
        market: lead.name,
      });
    }
    if (selected.firstSale) link('本选区最早销售记录在 ' + selected.firstSale + '。', { id: preferred });
    const related = rankedSignals()[0];
    if (related) offerSignal(related, false);
    output.suggestions = ['这款通常和什么一起买？', '这款在哪些国家卖？', '核对它的冲销'];
  } else if (intent === 'pair') {
    const exact = ids.length === 2;
    const pairs = await use(
      '交叉核对同单购买',
      () => (exact ? [exactPair(book, r, ids)].filter(Boolean) : (selected || r).pairs),
      (xs) => xs.length + ' 对可查看 · 共 ' + count(c.orders) + ' 个销售单',
    );
    const first = pairs[0];
    if (!first) {
      output.summary = exact
        ? '至少一款本期没有销售单。'
        : '本期没有达到 ' + r.pairMinCount + ' 个共同销售单的组合。';
      output.suggestions = ['近 28 天哪些商品常搭配？', '销量前 3', '全店简报'];
    } else {
      nextSku = first.a.id;
      const a = first.a.id,
        b = first.b.id;
      output.summary =
        a +
        ' 与 ' +
        b +
        ' 共同出现 ' +
        count(first.count) +
        ' 单，占 ' +
        count(c.orders) +
        ' 个销售单的 ' +
        percent(first.support) +
        '。';
      link('买 ' + a + ' 的 ' + first.a.orders + ' 单里有 ' + percent(first.confidence) + ' 同时买 ' + b + '。', {
        id: a,
      });
      link(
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
        { id: b },
      );
      for (const p of pairs.slice(1, 3))
        link(p.a.id + ' × ' + p.b.id + ' · 同单 ' + p.count + ' 次，提升度 ' + p.lift.toFixed(2) + '。', {
          id: p.b.id,
        });
      output.pair = first;
      if (first.count >= r.pairMinCount && first.lift > 1) {
        const sig = infoSignal('basket');
        addTask({
          title: '验证 ' + a + ' 与 ' + b + ' 的搭配展示',
          detail: output.summary,
          action: '对照不展示组的连带率，区分自然共购和展示增量。',
          sku: a,
          signalId: sig?.evidence?.a?.id === a && sig?.evidence?.b?.id === b ? sig.id : undefined,
          severity: 'low',
        });
      } else link('该组合未达到 ' + r.pairMinCount + ' 单且提升度大于 1 的筛选要求，暂不推荐推广。');
      output.suggestions = ['分析 SKU ' + a, '分析 SKU ' + b, '近 28 天 ' + a + ' 和 ' + b + ' 同单几次？'];
    }
    notes.push('同一张销售单内每款只计一次，排除冲销。共购关系不能证明促销增量。');
  } else if (intent === 'anomaly') {
    const anomalies = await use(
      '检查同星期历史基线',
      () => r.anomalies,
      (xs) => xs.length + ' 条显著偏离',
    );
    const lead = anomalies[0];
    if (lead) {
      output.summary =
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
        '。';
      const trigger = infoSignal('abnormal-' + lead.date + '-' + lead.metric);
      if (trigger) offerSignal(trigger, false);
      const day = await use(
        '切至异动日复核',
        () => analyze(book, { ...plan.settings, end: lead.date, span: 1 }),
        (x) => lead.date + ' · ' + money(x.current.net) + ' · ' + x.current.orders + ' 单',
      );
      link(lead.date + ' · ' + metrics(day.current), { date: lead.date, ...attach(trigger) });
      const metric = lead.metric;
      const item = sorted(day.items, (row) => row.current[metric])[0];
      if (item) {
        nextSku = item.id;
        link(
          '当天' +
            names[metric] +
            '最高的商品为 ' +
            skuLabel(item) +
            '，' +
            value(metric, item.current[metric]) +
            '。',
          { id: item.id, date: lead.date },
        );
      }
      const peer = await use(
        '回看最近同星期记录日',
        () => peerDrivers(book, r, lead),
        (x) =>
          x
            ? x.reference + ' · ' + names[lead.metric] + '变化 ' + change(x.change)
            : '销售单不可按商品相加，或缺少可比变化',
      );
      if (peer) {
        nextSku = peer.sku;
        link(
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
          { id: peer.sku, date: lead.date },
        );
      }
      if (day.current.largestShare != null)
        link(
          '当日最大销售单 ' +
            money(day.current.largestOrder) +
            '，占当日销售额 ' +
            percent(day.current.largestShare) +
            '。',
          { date: lead.date },
        );
      for (const signal of r.signals.filter((s) => s.kind.endsWith('异动') && s !== trigger)) offerSignal(signal);
      notes.push('按历史同星期中位数和稳健尺度筛查。单品贡献和大单集中度只用于定位核查线索。');
      output.suggestions = [lead.date + ' 经营简报', lead.date + ' 冲销明细', '有哪些优先待办？'];
    } else {
      output.summary = '本窗口没有触发同星期异常规则。';
      link('需至少 5 个历史同星期完整记录日。时间短或缺日较多时，建议先核对覆盖范围。');
      for (const s of r.signals.filter((s) => s.severity !== 'low').slice(0, 2)) offerSignal(s);
    }
  } else if (intent === 'actions') {
    const relevant = await use(
      '筛选可跟进信号',
      () => rankedSignals(),
      (xs) => xs.length + ' 条可核查信号',
    );
    const requested = plan.signalId && relevant.find((s) => s.id === plan.signalId);
    const candidates = relevant.filter((s) => s.severity !== 'low' || relevant.length <= 3).slice(0, 5);
    let first = requested || candidates[0];
    if (!requested && model && candidates.length > 1) {
      const options = Object.fromEntries(
        candidates.map((s, i) => ['任务' + (i + 1), s.kind + ' · ' + s.severity + ' · ' + s.action]),
      );
      const pick = await use(
        '本机模型排序核查任务',
        () =>
          model.choose(
            '只按问题从已经过数值核对的候选中选择优先核查项，优先高风险。',
            input.slice(0, 500),
            options,
          ),
        (key) => String(key),
      );
      if (!Object.hasOwn(options, pick)) throw Error('模型返回了未定义的待办。');
      first = candidates[Object.keys(options).indexOf(pick)];
    }
    if (first) {
      const ordered = [first, ...candidates.filter((s) => s !== first)].slice(0, 3);
      output.summary = '优先核查 ' + ordered.length + ' 项。' + first.title + '。';
      for (const signal of ordered) {
        offerSignal(signal, false);
        link(signal.action + ' ' + signal.detail, attach(signal));
      }
    } else if (selected) {
      output.summary = '该商品没有命中优先预警。可以先复核销售与冲销记录。';
      link(metrics(selected.current), { id: selected.id });
      addTask({
        title: '核查 ' + selected.id + ' 本期账目',
        sku: selected.id,
        detail: metrics(selected.current),
        action: '比对逐日销售和冲销单，核实单量与金额。',
        severity: 'low',
      });
    } else output.summary = '当前选区没有命中可跟进的信号。';
    notes.push('这里只列建议。选中需要的事项后再加入待办。');
    output.suggestions = nextSku ? ['看这款商品的明细', '查这款的冲销', '全店经营简报'] : defaultQuestions;
  }
  await use(
    '核对净额与分组汇总',
    () => verify(r),
    () =>
      '销售额 ' +
      money(c.gross) +
      ' − 冲销 ' +
      money(c.credit) +
      ' = 净额 ' +
      money(c.net) +
      '，' +
      (coverage.previous ? '两期' : '本期') +
      '商品和市场均已对平',
  );
  output.focus = {
    intent,
    ...(filter ? { filter } : {}),
    ...(nextSku ? { sku: nextSku } : {}),
    ...(chosenSignal ? { signalId: chosenSignal.id } : {}),
  };
  if (notes.length) output.note = notes.join('');
  return output;
}
