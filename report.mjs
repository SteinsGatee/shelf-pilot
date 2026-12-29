// Shared by the dashboard and CLI. Monetary values are integer minor units until display.
export function formatMoney(n, currency) {
  return n == null
    ? '—'
    : new Intl.NumberFormat('zh-CN', {
        currency,
        style: 'currency',
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      }).format(n / 100);
}
export const changeText = (now, prior) =>
  prior > 0 ? (now - prior > 0 ? '+' : '') + (((now - prior) / prior) * 100).toFixed(1) + '%' : null;
export const percent = (v) => (v == null ? '—' : (v * 100).toFixed(2) + '%');
export const when = (r) => (r.start === r.end ? r.end : r.start + ' 至 ' + r.end);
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
      '开始日',
      '截至日',
      '市场',
      '币种',
      'SKU',
      '商品名称',
      '销售单',
      '售出件数',
      '销售额',
      '冲销额',
      '净额',
      '上期净额',
      '净额变化',
      '平均订单商品金额',
    ],
    ...r.items.map(({ id, name, current: a, previous: b, delta: d }) => [
      r.start,
      r.end,
      r.market || '全部市场',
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
    ['日期', '市场', '覆盖', '币种', '销售单', '冲销单', '销售额', '冲销额', '净额', '支付客单价'],
    ...r.daily.map((d) => [
      d.date,
      r.market || '全部市场',
      !d.observed ? '无记录' : d.partial ? '部分日' : '有记录',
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
    '# 经营简报 · ' + clean(source),
    '',
    when(r) + '　·　' + clean(r.market || '全部市场') + '　·　' + r.currency,
    '',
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
  ];
  if (!v.full || !v.previousFull) lines.push('两期覆盖需核对。无记录日不能当成零销售。');
  if (v.partialDates.length || v.previousPartialDates.length)
    lines.push('以下日期只覆盖部分时段：' + [...v.previousPartialDates, ...v.partialDates].join('、') + '。');
  lines.push('', '| 指标 | 本期 | 上期 | 变化 |', '| --- | ---: | ---: | ---: |');
  for (const [field, name] of [
    ['net', '商品净额'],
    ['gross', '销售额'],
    ['credit', '冲销额'],
    ['orders', '销售单数'],
    ['aov', '客单价'],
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
      '净额变化 ' +
        sign(d.net) +
        ' 由订单量 ' +
        sign(b.orderEffect) +
        '、客单价 ' +
        sign(b.ticketEffect) +
        '、冲销 ' +
        sign(b.creditEffect) +
        ' 构成。',
    );
  }
  lines.push('', '## 需要复核', '');
  for (const s of r.signals.slice(0, 6))
    lines.push('- **' + clean(s.title) + '**　' + clean(s.detail) + ' ' + clean(s.action));
  if (!r.signals.length) lines.push('本期没有触发可用的复核条件。');
  lines.push(
    '',
    '## 商品明细',
    '',
    '| 货号 | 商品 | 销售单 | 净额 | 变化 |',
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
      '## 同单线索',
      '',
      clean(pair.a.id) +
        ' 和 ' +
        clean(pair.b.id) +
        ' 同单 ' +
        pair.count +
        ' 次，提升度 ' +
        pair.lift.toFixed(2) +
        '。共购不能证明促销带来增量。',
    );
  if (tasks.length) {
    lines.push('', '## 跟进记录', '');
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
  lines.push('', '净额按发生日用商品销售额减冲销额。冲销额占销售额不等于订单退货率。未扣成本与营销费用。');
  if (source.startsWith('UCI'))
    lines.push(
      '',
      '历史数据由 Chen, D. (2015) 提供。[Online Retail](https://doi.org/10.24432/C5BW33) · UCI · [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)。已筛选、去标识、分组汇总。',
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

// Daymark reads Markdown checkboxes as reviewable suggestions. Keep historical
// dates and times in the description so the operator's own review date wins.
export function toDaymark(tasks) {
  const lines = ['# Shelf Pilot · 经营复核', ''];
  for (const t of tasks.filter((x) => x.state !== 'done')) {
    const name =
      clean(t.title)
        .replace(/\d{4}-\d{2}-\d{2}|\d{1,2}[:：]\d{2}/g, '')
        .trim() || '复核交易';
    const priority = t.severity === 'high' ? ' #重要' : t.severity === 'low' ? ' #可延后' : '';
    lines.push(
      '- [ ] ' + (t.due ? t.due + ' ' : '') + name + priority,
      '  依据 · ' +
        t.settings.end +
        ' 截至，' +
        t.settings.span +
        ' 天，' +
        clean(t.settings.market || '全部市场') +
        '。' +
        clean(t.detail),
      '  行动 · ' + clean(t.action),
      '',
    );
  }
  return lines.join('\n');
}

// A review is an input to the newsroom, never a signed delivery or a replay.
// Share only the selected scope's aggregate facts. Personal notes, raw receipts,
// model choices and other shops' tasks are deliberately not part of this file.
export function toCrew(r, source, tasks = []) {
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
  const actions = (open.length ? open : r.signals).map((s) => {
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
