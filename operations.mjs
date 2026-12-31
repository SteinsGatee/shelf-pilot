// Ingested rows are [product index, day-local document, market index, units, minor units].
// Dates represent store calendar days. UTC is only used to add and subtract whole days.
import { L, count, locale } from './lang.mjs';
const DAY = 86_400_000;
const shift = (date, days) => new Date(Date.parse(date) + DAY * days).toISOString().slice(0, 10);
const ratio = (a, b) => (b ? a / b : null);
const rankNet = (a, b) => b.current.net - a.current.net || b.current.gross - a.current.gross;

function scope(book, { end, span = 7, market = null }) {
  if (book?.version !== 1 || !book.days?.length)
    throw Error(
      L('请先导入有交易记录的商品账本。', 'Import a sales ledger with at least one transaction first.'),
    );
  const partial = new Set(book.quality?.partialDates ?? []);
  end ??=
    book.quality?.lastCompleteDate ??
    book.days.findLast((d) => !partial.has(d.date))?.date ??
    book.days.at(-1).date;
  if (
    typeof end !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}$/.test(end) ||
    !Number.isFinite(Date.parse(end)) ||
    shift(end, 0) !== end
  )
    throw Error(L('请选择有效的结束日期。', 'Choose a valid end date.'));
  if (![1, 7, 14, 28].includes(span))
    throw Error(
      L('分析窗口应为 1、7、14 或 28 个日历日。', 'The window has to be 1, 7, 14 or 28 calendar days.'),
    );
  const region = market === null ? -1 : book.markets.indexOf(market);
  if (market !== null && region < 0)
    throw Error(L('选择的市场不在账本中。', 'That market is not in the ledger.'));
  return {
    start: shift(end, 1 - span),
    end,
    span,
    market,
    region,
    partial,
    comparisonStart: shift(end, 1 - 2 * span),
    comparisonEnd: shift(end, -span),
  };
}

function empty() {
  return { gross: 0, credit: 0, units: 0, returned: 0, orders: 0, cancellations: 0, largestOrder: 0 };
}

function metrics(raw) {
  const { gross, credit, orders, units, largestOrder } = raw;
  return {
    ...raw,
    net: gross - credit,
    aov: orders ? Math.round(gross / orders) : null,
    avgUnits: ratio(units, orders),
    creditRate: ratio(credit, gross),
    largestShare: ratio(largestOrder, gross),
  };
}

function totals(days) {
  const out = empty();
  for (const d of days) {
    out.gross += d.gross;
    out.credit += d.credit;
    out.units += d.units;
    out.returned += d.returned;
    out.orders += d.orders;
    out.cancellations += d.cancellations;
    out.largestOrder = Math.max(out.largestOrder, d.largestOrder);
  }
  return metrics(out);
}

function difference(now, before) {
  const result = {};
  for (const k of Object.keys(now))
    result[k] = now[k] == null || before[k] == null ? null : now[k] - before[k];
  return result;
}

// A receipt with both signs contributes once to each set. Never match a credit
// to its original sale without an explicit link. Merchandise quantities may be zero.
function accumulator() {
  return { values: empty(), receipts: new Map(), credits: new Set() };
}

function add(bucket, doc, units, amount) {
  const { values: v, receipts, credits } = bucket;
  if (amount > 0) {
    v.gross += amount;
    v.units += units;
    const total = (receipts.get(doc) ?? 0) + amount;
    receipts.set(doc, total);
    v.orders = receipts.size;
    if (total > v.largestOrder) v.largestOrder = total;
  } else if (amount < 0) {
    v.credit -= amount;
    v.returned -= units;
    credits.add(doc);
    v.cancellations = credits.size;
  }
}

function group(groups, key, current) {
  let pair = groups.get(key);
  if (!pair) {
    pair = { current: accumulator(), previous: accumulator() };
    groups.set(key, pair);
  }
  return current ? pair.current : pair.previous;
}

function dimensions(groups, labels, gross) {
  return [...groups]
    .map(([index, a]) => {
      const current = metrics(a.current.values),
        previous = metrics(a.previous.values);
      return {
        ...labels(index),
        current,
        previous,
        delta: difference(current, previous),
        share: ratio(current.gross, gross),
      };
    })
    .sort(rankNet);
}

// A single pass reads only rows at or before end. Old rows establish first sale;
// the most recent eight weeks of history also serve as day-of-week controls.
function summarize(book, range, focus = null) {
  const { start, end, span, region, partial, comparisonStart, comparisonEnd } = range;
  const sku = new Map(),
    area = new Map(),
    history = new Map(),
    first = new Map();
  const historyStart = shift(start, -56);
  let seen = false,
    serial = 0,
    largest = null;
  for (const { date, rows } of book.days) {
    if (date > end) break;
    const recent = date >= historyStart;
    const current = date >= start;
    const day = recent ? accumulator() : null;
    // Map the day-local receipt id to a compact unique key shared by all dimensions.
    const documents = recent ? new Map() : null;
    for (const [p, b, m, units, amount] of rows) {
      if ((region !== -1 && m !== region) || (focus !== null && p !== focus) || amount === 0) continue;
      seen = true;
      if (amount > 0 && !first.has(p)) first.set(p, date);
      if (!recent) continue;
      let key = documents.get(b);
      if (key === undefined) documents.set(b, (key = serial++));
      add(day, key, units, amount);
      if (date < comparisonStart) continue;
      add(group(sku, p, current), key, units, amount);
      add(group(area, m, current), key, units, amount);
      if (current && amount > 0 && day.values.largestOrder > (largest?.amount ?? 0)) {
        largest = { date, market: book.markets[m], amount: day.values.largestOrder };
      }
    }
    if (recent)
      history.set(date, {
        date,
        observed: rows.length > 0,
        partial: partial.has(date),
        ...metrics(day.values),
      });
  }
  if (focus !== null) {
    if (!seen) return null;
    group(sku, focus, true);
  }
  const window = (from) =>
    Array.from({ length: span }, (_, i) => {
      const date = shift(from, i);
      return history.get(date) ?? { date, observed: false, partial: partial.has(date), ...metrics(empty()) };
    });
  const daily = window(start),
    previousDaily = window(comparisonStart);
  const current = totals(daily),
    previous = totals(previousDaily),
    delta = difference(current, previous);
  for (const value of [current, previous, delta]) {
    if (![value.gross, value.credit, value.net, value.units, value.returned].every(Number.isSafeInteger)) {
      throw Error(
        L(
          '账本合计超出安全整数范围，请缩短时间窗口或检查导入金额和件数。',
          'The ledger total is too large to add up exactly. Shorten the window, or check the imported amounts and units.',
        ),
      );
    }
  }
  const items = dimensions(
    sku,
    (p) => {
      const firstSale = first.get(p) ?? null;
      const { id, name } = book.products[p];
      return { id, name, firstSale, isNew: firstSale !== null && firstSale >= start };
    },
    current.gross,
  );
  const markets = dimensions(area, (m) => ({ name: book.markets[m] }), current.gross);
  const coverage = {
    span,
    observed: daily.filter((d) => d.observed).length,
    previous: previousDaily.filter((d) => d.observed).length,
    full: daily.every((d) => d.observed && !d.partial),
    previousFull: previousDaily.every((d) => d.observed && !d.partial),
    partialDates: daily.filter((d) => d.partial).map((d) => d.date),
    previousPartialDates: previousDaily.filter((d) => d.partial).map((d) => d.date),
  };
  // Use the exact prior ticket size, not the rounded AOV shown in the UI.
  const orderEffect =
    previous.orders && current.orders
      ? Math.round(delta.orders * (previous.gross / previous.orders)) || 0
      : null;
  const breakdown = {
    orderEffect,
    ticketEffect: orderEffect === null ? null : delta.gross - orderEffect,
    creditEffect: -delta.credit || 0,
  };
  const report = {
    currency: book.currency,
    start,
    end,
    span,
    market: range.market,
    comparisonStart,
    comparisonEnd,
    coverage,
    current,
    previous,
    delta,
    breakdown,
    daily,
    previousDaily,
    items,
    markets,
  };
  return { report, history, largest };
}

// Sparse horizontal + vertical basket index. Each positive sale contributes at
// most one SKU presence per invoice. For a given anchor, keep just one counter
// vector and the top 20 evidence rows, never an all-products square matrix.
function baskets(book, range, focus = null) {
  const byProduct = new Map();
  let orders = 0;
  for (const { date, rows } of book.days) {
    if (date > range.end) break;
    if (date < range.start) continue;
    const ordersToday = new Map();
    for (const [p, b, m, , amount] of rows) {
      if (amount <= 0 || (range.region !== -1 && m !== range.region)) continue;
      if (!ordersToday.has(b)) ordersToday.set(b, new Set());
      ordersToday.get(b).add(p);
    }
    orders += ordersToday.size;
    for (const basket of ordersToday.values()) {
      const list = [...basket];
      for (const p of list) {
        if (!byProduct.has(p)) byProduct.set(p, []);
        byProduct.get(p).push(list);
      }
    }
  }
  const pairMinCount = Math.max(2, Math.ceil(orders * 0.005));
  const pairs = [];
  const anchors = focus === null ? byProduct.keys() : [focus];
  const counts = new Uint32Array(book.products.length);
  const describe = (p) => ({
    id: book.products[p].id,
    name: book.products[p].name,
    orders: byProduct.get(p).length,
  });
  const better = (a, b) =>
    b.excess - a.excess || b.count - a.count || a.a.id.localeCompare(b.a.id) || a.b.id.localeCompare(b.b.id);
  for (const p of anchors) {
    const left = byProduct.get(p);
    if (!left || left.length < pairMinCount) continue;
    const touched = [];
    for (const list of left) {
      for (const q of list) {
        if (focus === null ? q <= p : q === p) continue;
        if (counts[q]++ === 0) touched.push(q);
      }
    }
    for (const q of touched) {
      const count = counts[q];
      counts[q] = 0;
      if (count < pairMinCount) continue;
      const ac = left.length,
        bc = byProduct.get(q).length;
      const excess = count - (ac * bc) / orders;
      if (pairs.length === 20 && excess < pairs[19].excess) continue;
      const candidate = {
        a: describe(p),
        b: describe(q),
        count,
        excess,
        support: count / orders,
        confidence: count / ac,
        reverseConfidence: count / bc,
        lift: (count * orders) / (ac * bc),
      };
      if (pairs.length === 20 && better(candidate, pairs[19]) >= 0) continue;
      pairs.push(candidate);
      pairs.sort(better);
      if (pairs.length > 20) pairs.pop();
    }
  }
  return { pairs, pairMinCount };
}

function median(numbers) {
  numbers.sort((a, b) => a - b);
  return (numbers[Math.floor((numbers.length - 1) / 2)] + numbers[Math.floor(numbers.length / 2)]) / 2;
}

// Expanding within-window history is intentional. An earlier day may explain
// a later one; no later observation may explain an earlier anomaly.
function detect(days, history) {
  const alerts = [];
  for (const d of days) {
    if (!d.observed || d.partial) continue;
    const prior = [];
    for (let week = 1; week <= 8; week++) {
      const old = history.get(shift(d.date, -7 * week));
      if (old?.observed && !old.partial) prior.push(old);
    }
    if (prior.length < 5) continue;
    const tickets = prior.filter((x) => x.aov !== null).map((x) => x.aov);
    const ticket = tickets.length ? Math.max(1, median(tickets)) : 100;
    for (const metric of ['net', 'credit', 'orders']) {
      const values = prior.map((x) => x[metric]);
      const baseline = median(values);
      const mad = median(values.map((v) => Math.abs(v - baseline)));
      const scale = Math.max(1.4826 * mad, Math.abs(baseline) * 0.1, metric === 'orders' ? 1 : ticket);
      const value = d[metric],
        score = (value - baseline) / scale;
      if (Math.abs(score) < 3.5 || (metric === 'credit' && score < 0)) continue;
      alerts.push({ date: d.date, metric, value, baseline, mad, scale, score, samples: prior.length });
    }
  }
  return alerts.sort((a, b) => Math.abs(b.score) - Math.abs(a.score));
}

// The Chinese kind doubles as a stable key. Screens show it through kindName().
const metricKinds = { orders: '订单异动', net: '净额异动', credit: '冲销异动' };
const kinds = {
  记录覆盖: 'Coverage',
  上期无销售单: 'No previous sales',
  同额冲销: 'Same-amount reversal',
  大单依赖: 'Large order',
  冲销压力: 'Reversals',
  订单异动: 'Unusual orders',
  净额异动: 'Unusual net sales',
  冲销异动: 'Unusual reversals',
  商品增长: 'Product up',
  商品拖累: 'Product down',
  市场增长: 'Market up',
  市场拖累: 'Market down',
  首售商品: 'First sale',
  同单搭配: 'Bought together',
};
export const kindName = (kind) => L(kind, kinds[kind] || kind);

const percent = (value) => (value * 100).toFixed(1) + '%';
const sign = (n) => (n > 0 ? '+' : '');

// Flag a large opposite-signed pair without assuming the two documents are
// linked. Only the largest same-day, same-market, same-SKU match is reported.
function reversalCandidate(book, range, { gross, credit }) {
  const threshold = Math.ceil(gross / 10);
  if (!gross || credit < threshold) return null;
  let best = null;
  for (const { date, rows } of book.days) {
    if (date > range.end) break;
    if (date < range.start) continue;
    const seen = new Set();
    for (const [p, , m, quantity, amount] of rows) {
      if ((range.region !== -1 && range.region !== m) || Math.abs(amount) < threshold) continue;
      const key = [p, m, quantity, amount].join('/');
      if (Math.abs(amount) > (best?.amount ?? 0) && seen.has([p, m, -quantity, -amount].join('/'))) {
        best = {
          date,
          market: book.markets[m],
          sku: book.products[p].id,
          units: Math.abs(quantity),
          amount: Math.abs(amount),
        };
      }
      seen.add(key);
    }
  }
  return best;
}

function insights(r, largest, reversal) {
  const { current, previous, delta, coverage, items, markets, pairs, anomalies } = r;
  // A recorded day with no positive orders (e.g. credits only) is a real
  // observation. A whole period without source rows is not a zero baseline.
  const comparable = coverage.observed > 0 && coverage.previous > 0;
  const fmt = new Intl.NumberFormat(locale(), { style: 'currency', currency: r.currency });
  const money = (amount) => fmt.format(amount / 100);
  const change = (n) => sign(n) + money(n);
  const signals = [];
  const addSignal = (id, kind, severity, title, detail, action, evidence, links = {}) =>
    signals.push({ id, kind, severity, title, detail, action, evidence, ...links });

  if (!coverage.full || !coverage.previousFull) {
    const dates = [...coverage.previousPartialDates, ...coverage.partialDates];
    addSignal(
      'coverage',
      '记录覆盖',
      !comparable || dates.length ? 'high' : 'low',
      L('两期记录覆盖需核对', 'Check the record coverage of both periods'),
      L(
        `本期有记录 ${coverage.observed}/${r.span} 天，上期 ${coverage.previous}/${r.span} 天。` +
          (dates.length ? `其中 ${dates.join('、')} 为不完整日。` : ''),
        `This period has records on ${coverage.observed} of ${r.span} days, the previous one on ${coverage.previous} of ${r.span}.` +
          (dates.length ? ` Only partly recorded: ${dates.join(', ')}.` : ''),
      ),
      L(
        '对照营业日和导出范围，缺记录日不能直接解释为零成交。',
        'Compare with your opening days and the export range. A day without records is not proof of zero sales.',
      ),
      coverage,
    );
  }
  if (!coverage.observed) return signals;
  if (comparable && current.orders > 0 && !previous.orders) {
    addSignal(
      'base',
      '上期无销售单',
      'medium',
      L('上期缺少销售基数', 'The previous period has no sales to compare with'),
      L(
        `本期 ${current.orders} 单，上期无销售单。净额变化 ${change(delta.net)}。`,
        `${count(current.orders, 'order')} this period and none in the previous one. Net sales changed by ${change(delta.net)}.`,
      ),
      L(
        '确认上期是否正常营业或有漏数，先比较绝对额。',
        'Check whether the shop was open or data is missing. Compare absolute amounts first.',
      ),
      { current, previous },
    );
  }

  if (reversal) {
    const { sku, date, market, units, amount } = reversal;
    addSignal(
      'reversal',
      '同额冲销',
      'high',
      L(sku + ' 出现同日同额销售和冲销', `${sku}: a sale and a reversal of the same amount on the same day`),
      L(
        date + ' · ' + market + ' 有两行各 ' + units + ' 件、金额各 ' + money(amount) + '，正负相抵。',
        `${date} · ${market} has two lines of ${count(units, 'unit')} and ${money(amount)} each. They cancel out.`,
      ),
      L(
        '核对两张原单是否关联，再评估销售规模。两行都保留，不自动判为退货。',
        'Check whether the two documents belong together before judging sales volume. Both lines are kept and are not treated as a return.',
      ),
      reversal,
      { sku, date, market },
    );
  }
  if (
    largest &&
    !(
      reversal &&
      reversal.date === largest.date &&
      reversal.market === largest.market &&
      reversal.amount === largest.amount
    ) &&
    (current.largestShare >= 0.25 ||
      (comparable && current.largestShare >= 0.1 && delta.net > 0 && largest.amount >= delta.net))
  ) {
    const without = current.net - largest.amount;
    addSignal(
      'concentration',
      '大单依赖',
      current.largestShare >= 0.5 ? 'high' : 'medium',
      L(
        `最大单占销售额 ${percent(current.largestShare)}`,
        `The largest order makes up ${percent(current.largestShare)} of sales`,
      ),
      L(
        `${largest.date} · ${largest.market} 的最大销售单为 ${money(largest.amount)}。扣除此单，本期净额为 ${money(without)}。`,
        `The largest order, on ${largest.date} in ${largest.market}, is worth ${money(largest.amount)}. Without it, net sales would be ${money(without)}.`,
      ),
      L(
        '抽查这笔大单是否可重复，单独列示大单剔除前后的业绩。',
        'Check whether this order can repeat, and show results with and without it.',
      ),
      { ...largest, share: current.largestShare, without, previousNet: comparable ? previous.net : null },
      { date: largest.date, market: largest.market },
    );
  }

  if (
    current.credit &&
    (current.creditRate === null ||
      current.creditRate >= 0.05 ||
      (comparable && delta.credit > 0 && delta.net < 0 && delta.credit >= Math.abs(delta.net) / 2))
  ) {
    const leader = items.reduce((a, b) => (a.current.credit >= b.current.credit ? a : b));
    addSignal(
      'credits',
      '冲销压力',
      current.creditRate === null || current.creditRate >= 0.15 ? 'high' : 'medium',
      current.gross
        ? L(
            `冲销额占销售额 ${percent(current.creditRate)}`,
            `Reversals equal ${percent(current.creditRate)} of sales`,
          )
        : L('本期只有冲销记录', 'This period only has reversals'),
      L(
        `共冲销 ${money(current.credit)}` +
          (comparable ? `，较上期 ${change(delta.credit)}` : '') +
          `。${leader.id} 冲销最多，为 ${money(leader.current.credit)}。`,
        `Reversals total ${money(current.credit)}` +
          (comparable ? `, ${change(delta.credit)} on the previous period` : '') +
          `. ${leader.id} has the most, at ${money(leader.current.credit)}.`,
      ),
      L(
        '按原单核对冲销日期和金额，排查跨期冲销及纯金额调整。该占比不代表退货率。',
        'Check dates and amounts against the original documents, and look for reversals of earlier sales and amount-only corrections. This share is not a return rate.',
      ),
      {
        credit: current.credit,
        gross: current.gross,
        rate: current.creditRate,
        delta: comparable ? delta.credit : null,
        skuCredit: leader.current.credit,
      },
      { sku: leader.id },
    );
  }

  const names = { orders: L('订单', 'Orders'), net: L('净额', 'Net sales'), credit: L('冲销', 'Reversals') };
  for (const a of anomalies.slice(0, 2)) {
    const format = (n) => (a.metric === 'orders' ? L(n + ' 单', count(n, 'order')) : money(n));
    const metric = names[a.metric];
    addSignal(
      'abnormal-' + a.date + '-' + a.metric,
      metricKinds[a.metric],
      Math.abs(a.score) >= 6 ? 'high' : 'medium',
      L(
        a.date + ' ' + metric + (a.score > 0 ? '偏高' : '偏低'),
        `${metric} unusually ${a.score > 0 ? 'high' : 'low'} on ${a.date}`,
      ),
      L(
        `当天 ${format(a.value)}，此前 ${a.samples} 个同星期记录日的中位数为 ${format(a.baseline)}。`,
        `${format(a.value)} that day. The median of the ${a.samples} previous same weekdays on record is ${format(a.baseline)}.`,
      ),
      a.metric === 'credit'
        ? L('检查当日冲销单是否集中入账。', 'Check whether reversals were booked in one batch that day.')
        : L(
            '把窗口切至当天，核对大单、商品构成和营业记录。',
            'Set the window to that day and check large orders, the product mix and the opening records.',
          ),
      a,
      { date: a.date },
    );
  }

  function drivers(rows, label) {
    if (!comparable || !rows.length) return;
    const product = label === '商品';
    for (const up of [false, true]) {
      const dir = up ? 1 : -1;
      const row = rows.reduce((a, b) => (dir * b.delta.net > dir * a.delta.net ? b : a));
      if (row.delta.net * dir <= 0) continue;
      const kind = label + (up ? '增长' : '拖累');
      const subject = product ? row.id + ' · ' + row.name : row.name;
      const creditDriven = -dir * row.delta.credit > dir * row.delta.gross;
      const detail = L(
        `销售额变化 ${change(row.delta.gross)}，冲销额变化 ${change(row.delta.credit)}。销售单 ${row.previous.orders} → ${row.current.orders}。`,
        `Sales ${change(row.delta.gross)}, reversals ${change(row.delta.credit)}. Orders ${row.previous.orders} → ${row.current.orders}.`,
      );
      const action = creditDriven
        ? L(
            '对照冲销明细和原单，区分跨期冲销与当期销售变化。',
            'Compare the reversal lines with the original documents to separate reversals of earlier sales from this period’s change.',
          )
        : up
          ? L(
              '检查新增销售是订单增多还是单笔金额变大，再决定是否复用做法。',
              'Check whether the extra sales come from more orders or larger ones before repeating what you did.',
            )
          : L(
              '先按日期核对销售单量和客单价，确认交易覆盖和商品结构变化。',
              'Check order count and average order value by date first, then rule out gaps in the records and changes in the product mix.',
            );
      addSignal(
        (product ? 'sku-' : 'market-') + (up ? 'up' : 'down'),
        kind,
        up ? 'low' : 'medium',
        L(`${subject} 净额变化 ${change(row.delta.net)}`, `${subject}: net sales ${change(row.delta.net)}`),
        detail,
        action,
        { current: row.current, previous: row.previous, delta: row.delta },
        product ? { sku: row.id } : { market: row.name },
      );
    }
  }
  drivers(items, '商品');
  if (r.market === null && markets.length > 1) drivers(markets, '市场');

  const fresh = items.find((x) => x.isNew && x.current.net > 0);
  if (fresh) {
    addSignal(
      'first-sale',
      '首售商品',
      'low',
      L(fresh.id + ' 在记录内首次售出', `${fresh.id}: first sale on record`),
      L(
        `本选区最早销售记录为 ${fresh.firstSale}，本期 ${fresh.current.orders} 单，净额 ${money(fresh.current.net)}。`,
        `The earliest sale in this selection is ${fresh.firstSale}. ${count(fresh.current.orders, 'order')} this period, net sales ${money(fresh.current.net)}.`,
      ),
      L(
        '核对上架日期及历史覆盖，再跟踪下一期订单。首次观测不等于商品刚上架。',
        'Check the listing date and how far the history goes back, then watch the next period. A first sale on record does not mean a new listing.',
      ),
      { firstSale: fresh.firstSale, ...fresh.current },
      { sku: fresh.id, date: fresh.firstSale },
    );
  }

  const pair = pairs.find((p) => p.lift > 1 && p.count >= 3);
  if (pair) {
    addSignal(
      'basket',
      '同单搭配',
      'low',
      L(
        `${pair.a.id} 与 ${pair.b.id} 同单 ${pair.count} 次`,
        `${pair.a.id} and ${pair.b.id} were bought together ${count(pair.count, 'time')}`,
      ),
      L(
        `含 ${pair.a.id} 的 ${pair.a.orders} 单中，${percent(pair.confidence)} 同时买了 ${pair.b.id}，提升度 ${pair.lift.toFixed(2)}。`,
        `Of the ${count(pair.a.orders, 'order')} with ${pair.a.id}, ${percent(pair.confidence)} also included ${pair.b.id}. Lift ${pair.lift.toFixed(2)}.`,
      ),
      L(
        '先试验搭配展示，用未展示组对照连带率。共购本身不证明促销效果。',
        'Try showing them together and keep a group that does not see it. Being bought together does not prove a promotion works.',
      ),
      pair,
      { sku: pair.a.id },
    );
  }
  const priorities = { high: 0, medium: 1, low: 2 };
  return signals.sort((a, b) => priorities[a.severity] - priorities[b.severity]).slice(0, 12);
}

/** Read-only operations report. The caller supplies a validated version-1 book. */
export function analyze(book, settings = {}) {
  const range = scope(book, settings);
  const { report, history, largest } = summarize(book, range);
  Object.assign(report, baskets(book, range));
  report.anomalies = detect(report.daily, history);
  report.signals = insights(report, largest, reversalCandidate(book, range, report.current));
  return report;
}

/** Single-SKU view in the report's original scope. Never expands a filtered region. */
export function productDetail(book, report, id) {
  const index = book.products.findIndex((p) => p.id === id);
  if (index < 0) return null;
  const range = scope(book, report);
  const result = summarize(book, range, index);
  if (!result) return null;
  const { items, daily, previousDaily, markets } = result.report;
  const item = items[0];
  return {
    ...item,
    share: ratio(item.current.gross, report.current.gross),
    daily,
    previousDaily,
    markets,
    ...baskets(book, range, index),
  };
}
