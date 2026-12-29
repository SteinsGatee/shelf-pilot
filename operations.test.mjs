import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { analyze, productDetail } from './operations.mjs';

const day = (date, ...rows) => ({ date, rows });
const book = (...days) => ({
  version: 1,
  currency: 'CNY',
  markets: ['华北', '华南'],
  products: ['A', 'B', 'C', 'D'].map((id) => ({ id, name: '货品' + id })),
  days,
});
const store = book(
  day('2024-02-15', [2, 0, 0, 1, 350]),
  day('2024-02-29', [0, 0, 0, 1, 150], [1, 0, 0, 1, 200], [1, 1, 1, 1, 400]),
  day(
    '2024-03-01',
    [0, 0, 0, 1, 100],
    [0, 0, 0, 1, 100],
    [1, 0, 0, 2, 600],
    [0, 1, 1, 4, 400],
    [1, 1, 1, 1, 300],
    [2, 1, 1, 1, 500],
    [1, 2, 0, -1, -300],
    [1, 2, 0, 0, -70],
    [0, 3, 0, 1, 100],
  ),
  day('2024-03-02', [3, 0, 1, 1, 99999]),
);
const settings = { end: '2024-03-01', span: 1 };

function reconcile(report) {
  for (const key of ['current', 'previous', 'delta']) {
    const expected = report[key];
    assert.equal(expected.net, expected.gross - expected.credit);
    for (const rows of [report.items, report.markets]) {
      for (const field of ['net', 'gross', 'credit', 'units', 'returned']) {
        assert.equal(
          rows.reduce((a, r) => a + r[key][field], 0),
          expected[field],
        );
      }
    }
  }
  const { orderEffect, ticketEffect, creditEffect } = report.breakdown;
  if (orderEffect !== null) assert.equal(orderEffect + ticketEffect + creditEffect, report.delta.net);
}

test('销售按行加总，销售单和冲销单各自去重，零件金额冲销计入冲销额', () => {
  const r = analyze(store, settings);
  assert.equal(r.comparisonEnd, '2024-02-29');
  assert.equal(r.previous.aov, 375);
  assert.equal(r.current.gross, 2100);
  assert.equal(r.current.net, 1730);
  assert.equal(r.current.credit, 370);
  assert.equal(r.current.creditRate, 370 / 2100);
  assert.equal(r.current.orders, 3);
  assert.equal(r.current.cancellations, 1);
  assert.equal(r.current.returned, 1);
  assert.equal(r.current.units, 11);
  assert.equal(r.current.aov, 700);
  assert.equal(r.current.largestOrder, 1200);
  assert.equal(r.current.largestShare, 1200 / 2100);
  assert.deepEqual(r.breakdown, { orderEffect: 375, ticketEffect: 975, creditEffect: -370 });
  assert.equal(r.items.find((i) => i.id === 'B').current.orders, 2);
  assert.equal(r.items.find((i) => i.id === 'B').current.cancellations, 1);
  reconcile(r);
});

test('同单去重，单品订单也计入分母，商品视角保持方向和地区约束', () => {
  const r = analyze(store, settings);
  assert.equal(r.pairs.length, 1);
  const [pair] = r.pairs;
  assert.equal(pair.count, 2);
  assert.equal(pair.support, 2 / 3);
  assert.equal(pair.confidence, 2 / 3);
  assert.equal(pair.reverseConfidence, 1);
  assert.equal(pair.lift, 1);
  const b = productDetail(store, r, 'B');
  assert.equal(b.pairs[0].a.id, 'B');
  assert.equal(b.pairs[0].confidence, 1);
  assert.equal(b.share, 900 / 2100);
  const sub = analyze(store, { ...settings, market: '华北' });
  assert.equal(sub.markets.length, 1);
  assert.equal(sub.current.gross, 900);
  assert.deepEqual(productDetail(store, sub, 'B').pairs, []);
  assert.equal(productDetail(store, sub, 'B').current.orders, 1);
  assert.equal(productDetail(store, sub, 'C').current.gross, 0);
  assert.equal(productDetail(store, sub, 'C').firstSale, '2024-02-15');
  reconcile(sub);
});

test('日内单号每天独立，缺记录标缺失，首售按所选市场的历史判断', () => {
  const r = analyze(store, { end: '2024-03-01', span: 7 });
  assert.equal(r.start, '2024-02-24');
  assert.equal(r.current.orders, 5);
  assert.equal(r.coverage.observed, 2);
  assert.equal(r.daily[0].observed, false);
  assert.equal(r.daily[0].aov, null);
  assert.equal(r.previous.creditRate, null);
  assert.equal(r.delta.aov, null);
  assert.equal(r.breakdown.orderEffect, null);
  assert.equal(r.items.find((i) => i.id === 'C').isNew, false);
  const south = analyze(store, { ...settings, market: '华南' });
  assert.equal(south.items.find((i) => i.id === 'C').isNew, true);
  assert.equal(south.items.find((i) => i.id === 'C').firstSale, '2024-03-01');
});

test('未来行不改变任何历史结果，未出现的商品不返回单品分析', () => {
  const past = { ...store, days: store.days.slice(0, -1) };
  const r = analyze(store, settings);
  assert.deepEqual(r, analyze(past, settings));
  assert.equal(productDetail(store, r, 'D'), null);
  assert.equal(productDetail(store, r, 'missing'), null);
  assert.equal(
    r.items.some((item) => item.id === 'D'),
    false,
  );
});

test('无销售的冲销日保留负净额，冲销占比和客单价没有分母时均为空', () => {
  const r = analyze(book(day('2024-03-01', [0, 0, 0, -2, -150])), settings);
  assert.equal(r.current.gross, 0);
  assert.equal(r.current.net, -150);
  assert.equal(r.current.creditRate, null);
  assert.equal(r.current.aov, null);
  assert.equal(r.current.largestShare, null);
  assert.equal(r.items[0].share, null);
  assert.equal(r.items[0].firstSale, null);
  assert.equal(r.breakdown.creditEffect, -150);
  reconcile(r);
});

test('只缺上期时保留大单和冲销绝对量，不把缺日当作零销售', () => {
  const r = analyze(book(day('2024-03-01', [0, 0, 0, 2, 3000], [1, 1, 1, -1, -500])), settings);
  assert.equal(r.coverage.previous, 0);
  const credit = r.signals.find((s) => s.id === 'credits');
  assert.match(credit.detail, /5\.00/);
  assert.doesNotMatch(credit.detail, /较上期/);
  assert.equal(credit.evidence.delta, null);
  assert.equal(r.signals.find((s) => s.id === 'concentration').evidence.previousNet, null);
  assert.ok(!r.signals.some((s) => /^(base|market-|sku-)/.test(s.id)));
});

test('只有冲销的上期仍是实测，保留无销售基数提醒和绝对额变化', () => {
  const r = analyze(book(day('2024-02-29', [0, 0, 0, -1, -500]), day('2024-03-01', [0, 0, 0, 1, 1200])), settings);
  assert.equal(r.coverage.previous, 1);
  assert.ok(r.signals.some((s) => s.id === 'base'));
  assert.equal(r.signals.find((s) => s.id === 'sku-up').evidence.delta.net, 1700);
});

test('同星期历史对照不引用未来、不将缺日补成零，半日不参与异常检测', () => {
  const series = book(
    ...Array.from({ length: 9 }, (_, i) => {
      const date = new Date(Date.UTC(2024, 0, 1 + i * 7)).toISOString().slice(0, 10);
      return day(date, [0, 1, 0, 1, i === 8 ? 10_000 : 100]);
    }),
  );
  const r = analyze(series, { span: 1 });
  const alert = r.anomalies.find((x) => x.metric === 'net');
  assert.equal(alert.baseline, 100);
  assert.equal(alert.samples, 8);
  assert.equal(alert.mad, 0);
  assert.ok(Number.isFinite(alert.score));
  assert.deepEqual(analyze({ ...series, days: series.days.slice(4) }, { span: 1 }).anomalies, []);
  series.quality = { partialDates: ['2024-02-26'] };
  assert.equal(analyze(series).end, '2024-02-19');
  assert.deepEqual(analyze(series, { span: 1, end: '2024-02-26' }).anomalies, []);
});

test('严格校验筛选条件，禁止错误日期被自动滚入下个月', () => {
  for (const cfg of [{ span: 6 }, { span: '7' }, { end: '2024-02-30' }, { market: '华西' }]) {
    assert.throws(() => analyze(store, cfg));
  }
});

test('逐单穷举验证前 20 对及指定单品的搭配，无重复行膨胀', () => {
  const products = Array.from({ length: 12 }, (_, i) => ({ id: 'S' + i, name: '测试' + i }));
  const rows = [],
    memberships = products.map(() => new Set());
  for (let b = 0; b < 100; b++) {
    for (let p = 0; p < products.length; p++) {
      if (p && ((b + 3) * (p + 1) + b * b) % 19 > 4 + p) continue;
      rows.push([p, b, 0, 1, 100]);
      if (b % 4 === 1) rows.push([p, b, 0, 1, 100]);
      memberships[p].add(b);
    }
  }
  const input = { ...book(day('2024-03-01', ...rows)), products };
  const r = analyze(input, settings);
  const all = [];
  for (const [i, left] of memberships.entries()) {
    for (let j = i + 1; j < products.length; j++) {
      const right = memberships[j];
      const count = [...left].filter((b) => right.has(b)).length;
      if (count < 2) continue;
      all.push({ a: products[i].id, b: products[j].id, count, excess: count - (left.size * right.size) / 100 });
    }
  }
  all.sort((a, b) => b.excess - a.excess || b.count - a.count || a.a.localeCompare(b.a) || a.b.localeCompare(b.b));
  assert.deepEqual(
    r.pairs.map(({ a, b, count, excess }) => ({ a: a.id, b: b.id, count, excess })),
    all.slice(0, 20),
  );
  assert.equal(productDetail(input, r, 'S0').pairs.length, all.filter((p) => p.a === 'S0').length);
});

test('UCI 独立 SQL 对照值 · 7 天、同单、末日大单及反向金额', () => {
  const source = JSON.parse(gunzipSync(readFileSync(new URL('./retail.pack', import.meta.url))));
  const r = analyze(source);
  assert.equal(r.end, '2011-12-08');
  assert.equal(r.coverage.observed, 6);
  assert.equal(r.coverage.previous, 6);
  assert.ok(r.signals.some((s) => s.id === 'coverage'));
  assert.ok(r.signals.some((s) => s.id.startsWith('sku-')));
  const missing = analyze(source, { end: '2011-12-03', span: 1 });
  assert.equal(missing.coverage.observed, 0);
  assert.deepEqual(
    missing.signals.map((s) => s.id),
    ['coverage'],
  );
  const noPrior = analyze(source, { end: '2011-12-04', span: 1 });
  assert.equal(noPrior.coverage.previous, 0);
  assert.equal(noPrior.current.net, 2431803);
  assert.ok(noPrior.signals.some((s) => s.id === 'coverage'));
  assert.ok(!noPrior.signals.some((s) => /^(base|market-|sku-)/.test(s.id)));
  assert.equal(r.current.gross, 36651774);
  assert.equal(r.current.credit, 480476);
  assert.equal(r.current.net, 36171298);
  assert.equal(r.current.orders, 651);
  assert.equal(r.current.cancellations, 87);
  assert.equal(r.previous.net, 29422563);
  assert.equal(r.pairs[0].count, 48);
  assert.equal(r.pairs[0].lift, 4.65);
  assert.equal(r.pairs[0].a.id, '22086');
  assert.equal(r.pairs[0].b.id, '22910');
  const last = analyze(source, { end: '2011-12-09', span: 1 });
  assert.equal(last.current.net, 2954988);
  assert.equal(last.coverage.full, false);
  assert.deepEqual(last.coverage.partialDates, ['2011-12-09']);
  const signal = last.signals.find((s) => s.kind === '同额冲销');
  assert.equal(signal.sku, '23843');
  assert.equal(signal.evidence.amount, 16846960);
  assert.equal(signal.evidence.units, 80995);
  reconcile(r);
  reconcile(last);
});
