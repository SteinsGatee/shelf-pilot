// Shared by the dashboard and CLI. Monetary values are integer minor units until display.
import { L, count, inLanguage, locale } from './lang.mjs';
export function formatMoney(n, currency) {
  return n == null
    ? '—'
    : new Intl.NumberFormat(locale(), {
        currency,
        style: 'currency',
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      }).format(n / 100);
}
export const changeText = (now, prior) =>
  prior > 0 ? (now - prior > 0 ? '+' : '') + (((now - prior) / prior) * 100).toFixed(1) + '%' : null;
export const percent = (v) => (v == null ? '—' : (v * 100).toFixed(2) + '%');
export const when = (r) =>
  r.start === r.end ? r.end : L(r.start + ' 至 ' + r.end, r.start + ' to ' + r.end);
export function csv(rows) {
  function cell(v) {
    if (v == null) return '';
    if (typeof v === 'number') return String(v);
    const s = String(v);
    return '"' + (/^\s*[=+@-]/.test(s) ? "'" : '') + s.replaceAll('"', '""') + '"';
  }
  return '\uFEFF' + rows.map((row) => row.map(cell).join(',')).join('\r\n') + '\r\n';
}
export function exportSkus(r) {
  return csv([
    [
      L('开始日', 'Start'),
      L('截至日', 'End'),
      L('市场', 'Market'),
      L('币种', 'Currency'),
      'SKU',
      L('商品名称', 'Product'),
      L('销售单', 'Orders'),
      L('售出件数', 'Units sold'),
      L('销售额', 'Sales'),
      L('冲销额', 'Reversals'),
      L('净额', 'Net sales'),
      L('上期净额', 'Previous net sales'),
      L('净额变化', 'Net change'),
      L('平均订单商品金额', 'Average product amount per order'),
    ],
    ...r.items.map(({ id, name, current: a, previous: b, delta: d }) => [
      r.start,
      r.end,
      r.market || L('全部市场', 'All markets'),
      r.currency,
      id,
      name,
      ...(r.coverage.observed
        ? [a.orders, a.units, a.gross / 100, a.credit / 100, a.net / 100]
        : Array(5).fill(null)),
      r.coverage.previous ? b.net / 100 : null,
      r.coverage.observed && r.coverage.previous ? d.net / 100 : null,
      a.aov == null ? null : a.aov / 100,
    ]),
  ]);
}
export function exportDays(r) {
  return csv([
    [
      L('日期', 'Date'),
      L('市场', 'Market'),
      L('覆盖', 'Coverage'),
      L('币种', 'Currency'),
      L('销售单', 'Orders'),
      L('冲销单', 'Reversal documents'),
      L('销售额', 'Sales'),
      L('冲销额', 'Reversals'),
      L('净额', 'Net sales'),
      L('支付客单价', 'Average order value'),
    ],
    ...r.daily.map((d) => [
      d.date,
      r.market || L('全部市场', 'All markets'),
      !d.observed
        ? L('无记录', 'No records')
        : d.partial
          ? L('部分日', 'Partial day')
          : L('有记录', 'Recorded'),
      r.currency,
      ...(d.observed
        ? [
            d.orders,
            d.cancellations,
            d.gross / 100,
            d.credit / 100,
            d.net / 100,
            d.aov == null ? null : d.aov / 100,
          ]
        : Array(6).fill(null)),
    ]),
  ]);
}
const clean = (t) =>
  String(t ?? '')
    .replace(/\s+/g, ' ')
    .replace(/[<>|*_`\[\]\\]/g, '\\$&')
    .trim();
export function brief(r, source, tasks = []) {
  const m = (n) => formatMoney(n, r.currency),
    sign = (n) => (n > 0 ? '+' : '') + m(n);
  const { current: c, previous: p, delta: d, coverage: v } = r;
  const lines = [
    L('# 经营简报 · ' + clean(source), '# Business briefing · ' + clean(source)),
    '',
    L(
      when(r) + '　·　' + clean(r.market || '全部市场') + '　·　' + r.currency,
      when(r) + ' · ' + clean(r.market || 'All markets') + ' · ' + r.currency,
    ),
    '',
    L(
      '对照期为 ' +
        r.comparisonStart +
        ' 至 ' +
        r.comparisonEnd +
        '。本期有交易记录 ' +
        v.observed +
        '/' +
        v.span +
        ' 天，对照期 ' +
        v.previous +
        '/' +
        v.span +
        ' 天。',
      `Compared with ${r.comparisonStart} to ${r.comparisonEnd}. This period has records on ${v.observed} of ${v.span} days, the previous one on ${v.previous} of ${v.span}.`,
    ),
  ];
  if (!v.full || !v.previousFull)
    lines.push(
      L(
        '两期覆盖需核对。无记录日不能当成零销售。',
        'Check the coverage of both periods. A day without records is not a day without sales.',
      ),
    );
  if (v.partialDates.length || v.previousPartialDates.length)
    lines.push(
      L(
        '以下日期只覆盖部分时段：' + [...v.previousPartialDates, ...v.partialDates].join('、') + '。',
        'Only partly recorded: ' + [...v.previousPartialDates, ...v.partialDates].join(', ') + '.',
      ),
    );
  lines.push(
    '',
    L('| 指标 | 本期 | 上期 | 变化 |', '| Measure | This period | Previous | Change |'),
    '| --- | ---: | ---: | ---: |',
  );
  for (const [field, name] of [
    ['net', L('商品净额', 'Net sales')],
    ['gross', L('销售额', 'Sales')],
    ['credit', L('冲销额', 'Reversals')],
    ['orders', L('销售单数', 'Orders')],
    ['aov', L('客单价', 'Average order value')],
  ]) {
    const f = field === 'orders' ? String : m;
    lines.push(
      '| ' +
        name +
        ' | ' +
        (v.observed ? f(c[field]) : '—') +
        ' | ' +
        (v.previous ? f(p[field]) : '—') +
        ' | ' +
        (v.observed && v.previous && d[field] != null ? f(d[field]) : '—') +
        ' |',
    );
  }
  if (v.observed && v.previous && r.breakdown.orderEffect != null) {
    const b = r.breakdown;
    lines.push(
      '',
      L(
        '净额变化 ' +
          sign(d.net) +
          ' 由订单量 ' +
          sign(b.orderEffect) +
          '、客单价 ' +
          sign(b.ticketEffect) +
          '、冲销 ' +
          sign(b.creditEffect) +
          ' 构成。',
        `Net sales changed by ${sign(d.net)}: ${sign(b.orderEffect)} from the number of orders, ${sign(b.ticketEffect)} from order value and ${sign(b.creditEffect)} from reversals.`,
      ),
    );
  }
  lines.push('', L('## 需要复核', '## To check'), '');
  for (const s of r.signals.slice(0, 6))
    lines.push(
      L(
        '- **' + clean(s.title) + '**　' + clean(s.detail) + ' ' + clean(s.action),
        '- **' + clean(s.title) + '** ' + clean(s.detail) + ' ' + clean(s.action),
      ),
    );
  if (!r.signals.length)
    lines.push(L('本期没有触发可用的复核条件。', 'Nothing in this period met the review conditions.'));
  lines.push(
    '',
    L('## 商品明细', '## Products'),
    '',
    L('| 货号 | 商品 | 销售单 | 净额 | 变化 |', '| SKU | Product | Orders | Net sales | Change |'),
    '| --- | --- | ---: | ---: | ---: |',
  );
  for (const x of r.items.filter((x) => x.current.orders || x.current.cancellations).slice(0, 10))
    lines.push(
      '| ' +
        [
          clean(x.id),
          clean(x.name),
          x.current.orders,
          m(x.current.net),
          v.previous ? sign(x.delta.net) : '—',
        ].join(' | ') +
        ' |',
    );
  const pair = r.pairs[0];
  if (pair)
    lines.push(
      '',
      L('## 同单线索', '## Bought together'),
      '',
      L(
        clean(pair.a.id) +
          ' 和 ' +
          clean(pair.b.id) +
          ' 同单 ' +
          pair.count +
          ' 次，提升度 ' +
          pair.lift.toFixed(2) +
          '。共购不能证明促销带来增量。',
        `${clean(pair.a.id)} and ${clean(pair.b.id)} were bought together ${pair.count} times, lift ${pair.lift.toFixed(2)}. This does not prove that a promotion adds sales.`,
      ),
    );
  if (tasks.length) {
    lines.push('', L('## 跟进记录', '## Follow-up'), '');
    for (const t of tasks)
      lines.push(
        '- [' +
          (t.state === 'done' ? 'x' : ' ') +
          '] ' +
          clean(t.title) +
          ' · ' +
          clean(t.action) +
          (t.due ? ' · ' + t.due : '') +
          (t.note ? ' · ' + clean(t.note) : ''),
      );
  }
  lines.push(
    '',
    L(
      '净额按发生日用商品销售额减冲销额。冲销额占销售额不等于订单退货率。未扣成本与营销费用。',
      'Net sales are product sales minus reversals, by the day they happened. Reversals as a share of sales are not an order return rate. Costs and marketing spend are not deducted.',
    ),
  );
  if (source.startsWith('UCI'))
    lines.push(
      '',
      L(
        '历史数据由 Chen, D. (2015) 提供。[Online Retail](https://doi.org/10.24432/C5BW33) · UCI · [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)。已筛选、去标识、分组汇总。',
        'Historical data by Chen, D. (2015). [Online Retail](https://doi.org/10.24432/C5BW33) · UCI · [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Filtered, stripped of identifiers and grouped.',
      ),
    );
  return lines.join('\n') + '\n';
}
export function taskIdentity(s, settings) {
  return JSON.stringify([
    settings.end,
    settings.span,
    settings.market || '',
    s.signalId || s.id || s.title,
    s.sku || '',
    s.market || '',
    s.date || '',
  ]);
}
export function addAction(tasks, s, settings, now) {
  const key = taskIdentity(s, settings);
  if (tasks.some((x) => x.key === key)) return tasks;
  return [
    {
      key,
      title: s.title,
      action: s.action,
      detail: s.detail || '',
      sku: s.sku,
      market: s.market,
      date: s.date,
      severity: s.severity,
      state: 'open',
      note: '',
      due: now,
      created: now,
      settings: { end: settings.end, span: settings.span, market: settings.market || null },
    },
    ...tasks,
  ];
}

// Only the first date controls scheduling in a Shelf Pilot handoff. Keep event
// dates and times in the title so that the reviewer can identify the right day.
export function toDaymark(tasks) {
  const lines = [L('# Shelf Pilot · 经营复核', '# Shelf Pilot · Business review'), ''];
  for (const t of tasks.filter((x) => x.state !== 'done')) {
    const name = clean(t.title) || L('复核交易', 'Check transactions');
    const priority = t.severity === 'high' ? ' #重要' : t.severity === 'low' ? ' #可延后' : '';
    lines.push(
      L(
        '- [ ] ' + (t.due ? t.due + ' ' : '复核 · ') + name + priority,
        '- [ ] ' + (t.due ? t.due + ' ' : 'Review · ') + name + priority,
      ),
      L(
        '  依据 · ' +
          t.settings.end +
          ' 截至，' +
          t.settings.span +
          ' 天，' +
          clean(t.settings.market || '全部市场') +
          '。' +
          clean(t.detail),
        `  Evidence · ${count(t.settings.span, 'day')} up to ${t.settings.end}, ${clean(t.settings.market || 'All markets')}. ${clean(t.detail)}`,
      ),
      L('  行动 · ' + clean(t.action), '  Action · ' + clean(t.action)),
      '',
    );
  }
  return lines.join('\n');
}

// A review is an input to the newsroom, never a signed delivery or a replay.
// Share only the selected scope's aggregate facts. Personal notes, raw receipts,
// model choices and other shops' tasks are deliberately not part of this file.
// Crew Lab reads Chinese markers, so the pack is Chinese whatever the page speaks.
// Hand it a report that was calculated in Chinese.
export const toCrew = (...input) => inLanguage('zh', () => crewPack(...input));
function crewPack(r, source, tasks = []) {
  const scope = when(r) + ' · ' + (r.market || '全部市场') + ' · ' + r.currency;
  const m = (n) => formatMoney(n, r.currency);
  const facts = r.coverage.observed
    ? [
        '核算 · 商品销售额为 ' + m(r.current.gross) + '。',
        '核算 · 冲销额为 ' + m(r.current.credit) + '。',
        '核算 · 净额为 ' + m(r.current.net) + '。',
        '核算 · 销售单共 ' + r.current.orders + ' 单。',
        ...(r.coverage.previous ? ['核算 · 与前期相比净额变化 ' + m(r.delta.net) + '。'] : []),
      ]
    : ['核算 · 该窗口未发现交易记录，不能据此认定零成交。'];
  const checks = [
    '复核 · 窗口有记录 ' +
      r.coverage.observed +
      '/' +
      r.span +
      ' 天，前期有记录 ' +
      r.coverage.previous +
      '/' +
      r.span +
      ' 天。',
  ];
  if (!r.coverage.full || !r.coverage.previousFull)
    checks.push('复核 · 存在无记录日或不完整日，需先核对营业和导出范围。');
  // Crew Lab indexes sentences. Keep each signal and its numbers in the same quotation.
  const evidence = (text) =>
    clean(text)
      .replace(/[。！？!?]+$/u, '')
      .replace(/[。！？!?]+/gu, '，');
  for (const signal of r.signals.slice(0, 8))
    checks.push('复核 · ' + evidence(signal.title) + '，' + evidence(signal.detail) + '。');
  const open = tasks.filter(
    (t) =>
      t.state !== 'done' &&
      t.settings.end === r.end &&
      t.settings.span === r.span &&
      t.settings.market === r.market,
  );
  const original = (t) => r.signals.find((s) => taskIdentity(s, r) === t.key) || t;
  const actions = (open.length ? open.map(original) : r.signals).map((s) => {
    const label = s.date && !s.title.includes(s.date) ? s.date + ' ' + s.title : s.title;
    return '行动 · ' + evidence(label) + '，' + evidence(s.action) + '。';
  });
  const proposals = [...new Set(actions)].slice(0, 12);
  if (!proposals.length) proposals.push('行动 · 核对源报表与单据汇总，确认当前选区。');
  const citation = source.startsWith('UCI')
    ? 'Chen, D. (2015). Online Retail · UCI · https://doi.org/10.24432/C5BW33 · CC BY 4.0 https://creativecommons.org/licenses/by/4.0/ · 已筛选、去标识并汇总。'
    : '';
  const docs = [
    ['交易汇总.md', facts],
    ['复核信号.md', checks],
    ['跟进建议.md', proposals],
  ];
  const roles = [
    ['账目核对', 'metrics', '核算 ·', '净额 销售额 冲销 销售单', 5],
    ['异常核查', 'risk', '复核 ·', '偏高 异常 冲销 降低 供给', 3],
    ['复盘行动', 'next', '行动 ·', '核对 检查 跟进', 3],
  ];
  return {
    format: 'shelf-pilot/review-v1',
    plan: {
      topic: ('经营复盘 · ' + clean(source) + ' · ' + scope).slice(0, 180),
      concurrency: 3,
      sources: docs.map(([name, lines], i) => ({
        name,
        text: ['# ' + clean(scope), ...lines, ...(!i && citation ? [citation] : [])].join('\n'),
      })),
      agents: roles.map(([name, kind, required, query, limit], i) => ({
        id: 'a' + (i + 1),
        name,
        kind,
        required,
        query,
        limit,
        doc: i,
        deps: [],
      })),
    },
  };
}
