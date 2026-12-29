import test from 'node:test';
import assert from 'node:assert/strict';
import {
  headersFor,
  parseDelimited,
  makeBook,
  openTables,
  summarizeBook,
  mergeDays,
  sampleCsv,
} from './retail-import.mjs';
import { analyze } from './operations.mjs';
import { brief, exportDays, exportSkus, addAction, csv } from './report.mjs';

const report = (data, options = {}) => makeBook(data, { ...headersFor(data), ...options });
const rows = (body, h = '交易日期,订单号,SKU,数量,金额,类型') => parseDelimited(h + '\r\n' + body, ',');
test('Chinese CSV, ID scrubbing and distinct daily orders by receipt', async () => {
  const input = sampleCsv.replaceAll('10001', 'PRIVATE-DOC');
  const tabs = await openTables(Buffer.from(input), 'orders.csv');
  const { book, stats } = report(tabs[0].data);
  assert.equal(stats.gross, 9200);
  assert.equal(stats.credit, 4000);
  assert.equal(stats.net, 5200);
  assert.equal(stats.orders, 1);
  assert.equal(stats.cancellations, 1);
  assert.ok(!JSON.stringify(book).includes('PRIVATE-DOC'));
  assert.equal(analyze(book).pairs.length, 0);
});
test('CSV escaping, GB18030 headers, BOM, multiline and TSV', async () => {
  const table = parseDelimited('\ufeffaa,bb,cc\r\n1,"hello,\n""name""",2\r\n', ',');
  assert.equal(table[1][1], 'hello,\n"name"');
  assert.throws(() => parseDelimited('sku,"open', ','));
  const t = await openTables(Buffer.from(sampleCsv.replaceAll(',', '\t')), 'sample.tsv');
  assert.equal(report(t[0].data).stats.rows, 3);
  const raw = Buffer.from([200, 213, 198, 218, 44, 202, 253, 193, 191, 10, 49, 44, 50]);
  const gb = await openTables(raw, 'test.csv');
  assert.equal(gb[0].data[0][0], '日期');
});
test('quoted units, dates, pre-header lines, decimals, negative credits and mixed currencies', () => {
  const a = report(
    [
      ['打单系统'],
      ['日期', '订单号', 'sku', '销售件数', '单价', '市场'],
      [new Date('2024-04-12T06:15:00Z'), 'id-1', 'A', 2, 1.005, 'British Isles'],
      ['2024/04/12', 'id.2', 'B', 1, '£1,350.20', 'France'],
      ['2024年04月12日', 'id.3', 'C', -3, '9.99', 'France'],
      [45394, 'id.4', 'D', 1, '$100.00', 'USA'],
    ],
    { currency: 'GBP' },
  );
  assert.equal(a.quality.excluded.invalid, 1);
  assert.equal(a.stats.gross, 201 + 135020);
  assert.equal(a.stats.credit, 2997);
  assert.equal(a.book.days.length, 1);
  assert.equal(a.quality.firstDate, '2024-04-12');
});
test('bad dates, pending, unrecognized states and missing fields never count as revenue', () => {
  const v = report(
    rows(
      '2024-02-29,A1,N,2,19.95,销售\n2023-02-29,A2,N,1,21,已支付\n20240118,A3,N,2,80,已取消\n2024/01/14,A4,N,2,86.1,未知状态\n2024/01/12,A5,N,0,7.95,冲销',
    ),
  );
  assert.equal(v.quality.excluded.invalid, 2);
  assert.equal(v.quality.excluded.skipped, 1);
  assert.equal(v.stats.net, 1200);
  assert.deepEqual(
    v.problems.map((p) => p.row),
    [3, 5],
  );
  assert.throws(
    () =>
      report([
        ['日期', '金额'],
        ['2025-01-07', 10],
      ]),
    /单据/,
  );
});
test('manual header mapping and UTC-safe dates', () => {
  const data = [
    ['z', 'w', 'x', 'q', 'b'],
    ['2024-10-10', 'PAID-001', 'PEAR', 2, '4.25'],
  ];
  const { book } = makeBook(data, { mapping: { date: 0, invoice: 1, sku: 2, qty: 3, amount: 4 }, partial: true });
  assert.equal(book.days[0].rows[0][4], 425);
  assert.deepEqual(book.quality.partialDates, ['2024-10-10']);
  assert.throws(() => makeBook(data, { mapping: { date: 0, invoice: 1, sku: 1, qty: 3, price: 4 } }), /一个表头/);
});
test('updating a day is idempotent, preserves other days and remaps products and regions', () => {
  const a = report(rows('2025-01-01,Z,A,1,5,销售\n2025-01-02,Z,A,1,15,销售')).book;
  const b = report(rows('2025-01-02,N,B,1,20,销售\n2025-01-03,N,A,1,6,销售')).book;
  const merged = mergeDays(a, b);
  assert.equal(summarizeBook(merged).net, 3100);
  assert.equal(summarizeBook(merged).orders, 3);
  assert.deepEqual(mergeDays(merged, b), merged);
  assert.equal(summarizeBook(a).net, 2000);
  const r = analyze(merged);
  assert.equal(r.items.find((x) => x.id === 'A').current.net, 1100);
  assert.throws(() => mergeDays(merged, { ...b, currency: 'EUR' }));
});
test('blank days are reported separately from sales and missing amounts stay blank in exports', () => {
  const r = analyze(report(rows('2025-02-05,Z,A,1,5,销售')).book);
  assert.ok(exportDays(r).includes('无记录,CNY'.split(',').join('","')));
  assert.ok(exportSkus(r).includes('5'));
  assert.match(brief(r, '操作试算'), /无记录/);
  assert.ok(csv([['+SUM(1,1)', -100]]).includes('"\'+SUM(1,1)",-100'));
});
test('tasks have a scope and adding one from the chat and signal only creates it once', () => {
  const r = { end: '2026-03-01', market: null, span: 7 };
  const signal = { id: 'price', title: '复核定价', sku: 'B', action: '检查单位', severity: 'high' };
  const a = addAction([], signal, r, '2026-03-02');
  const b = addAction(a, { ...signal, id: undefined, signalId: 'price' }, r, '2026-03-02');
  assert.equal(b.length, 1);
  assert.equal(addAction(b, signal, { ...r, market: 'Germany' }, '2026-03-02').length, 2);
});

test('custom imports do not infer credit from C codes, copy a buyer Name or split unquoted thousands', () => {
  const result = report(
    rows(
      '2025-01-01,C123456,P1,Alice,2,20.00,paid\n2025-01-01,X100,P1,Alice,1,1,234.56,paid',
      'date,InvoiceNo,SKU,Name,quantity,amount,status',
    ),
  );
  assert.equal(result.stats.net, 2000);
  assert.equal(result.stats.orders, 1);
  assert.equal(result.quality.excluded.invalid, 1);
  assert.ok(!JSON.stringify(result.book).includes('Alice'));
  assert.match(result.problems[0].reason, /千分位/);
});
test('conflicting market assignments for one receipt do not invent cross-market baskets', () => {
  const r = report(rows('2026-01-01,1,A,1,1,UK\n2026-01-01,1,B,1,2,France', '日期,订单号,SKU,数量,金额,市场'));
  assert.equal(r.quality.excluded.invalid, 1);
  assert.match(r.problems[0].reason, /跨市场重复/);
  assert.equal(r.stats.products, 1);
});
test('cancellation-only days require an explicit decision when replacing previous dates', () => {
  const original = report(rows('2026-01-01,X,A,1,100,销售\n2026-01-02,Y,B,1,50,销售')).book;
  const newer = report(rows('2026-01-01,X,A,1,100,已取消\n2026-01-02,Y,B,1,30,销售')).book;
  assert.deepEqual(newer.quality.emptyDates, ['2026-01-01']);
  assert.equal(summarizeBook(mergeDays(original, newer, false)).net, 13000);
  const cleared = mergeDays(original, newer, true);
  assert.equal(summarizeBook(cleared).net, 3000);
  assert.equal(cleared.products.length, 1);
});
test('an absent comparison day never exports a made-up delta', () => {
  const book = report(rows('2026-01-01,X,A,1,100,销售\n2026-01-03,Y,B,1,50,销售')).book;
  const day = analyze(book, { end: '2026-01-02', span: 1 });
  const csvRow = parseDelimited(exportSkus(day), ',')[1];
  assert.equal(csvRow[10], '');
  assert.equal(csvRow[11], '100');
  assert.equal(csvRow[12], '');
});

test('Crew Lab handoff keeps exact metrics and only the open actions from the selected scope', async () => {
  const { toCrew } = await import('./report.mjs');
  const book = report(rows('2026-01-01,PRIVATE02,X,1,200,销售')).book;
  const r = analyze(book, { span: 1 });
  const tasks = ['first', 'complete', 'other shop'].map((title, i) => ({
    title,
    note: 'PRIVATE NOTE',
    state: i === 1 ? 'done' : 'open',
    action: '复核货号',
    settings: { end: r.end, span: 1, market: i === 2 ? 'UK' : null },
  }));
  const data = toCrew(r, '测试', tasks),
    text = JSON.stringify(data);
  assert.equal(data.plan.agents.length, 3);
  assert.equal(data.plan.sources.length, 3);
  assert.match(text, /200\.00/);
  assert.match(text, /first/);
  assert.doesNotMatch(text, /PRIVATE|complete|other shop/);
  assert.equal(data.delivered, undefined);
});
