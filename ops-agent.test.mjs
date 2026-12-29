import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { runOps } from './ops-agent.mjs';
import { interpretOps, shiftDay } from './ops-language.mjs';

const products = [
  { id: 'P1', name: '小杯子' },
  { id: 'P2', name: '小盘子' },
  { id: 'K-3', name: '蓝色茶壶' },
];
const days = Array.from({ length: 14 }, (_, i) => ({
  date: shiftDay('2026-03-01', i),
  rows:
    i < 7
      ? [
          [0, 0, 0, 4, 600],
          [1, 0, 0, 1, 200],
          [2, 1, 1, 1, 400],
        ]
      : [
          [0, 0, 0, 1, 150],
          [0, 0, 0, 1, 150],
          [1, 0, 0, 1, 200],
          [2, 1, 1, 3, 1200],
          [2, 2, 1, -1, -400],
        ],
}));
const book = { version: 1, currency: 'CNY', products, markets: ['United Kingdom', 'France'], days };
const ask = (question, other = {}) => runOps({ book, question, ...other });
const detail = (r) => [r.title, r.summary, ...r.lines.map((x) => x.text), r.note].join('\n');

test('拆解到分精确对平，商品与市场证据来自同一窗口', async () => {
  const result = await ask('上期差异拆解');
  assert.equal(result.status, 'ok');
  assert.equal(result.intent, 'compare');
  assert.deepEqual(result.effects, { orderEffect: 0, ticketEffect: 3500, creditEffect: -2800 });
  assert.equal(result.focus.sku, 'K-3');
  assert.ok(result.lines.some((x) => x.id === 'K-3'));
  assert.ok(result.lines.some((x) => x.market === 'France'));
  assert.ok(result.trace.at(-1).summary.includes('对平'));
  assert.ok(result.trace.every((t) => t.start_ms >= 0 && t.duration_ms >= 0 && t.status === 'ok'));
});

test('市场切换、历史日期、范围、相对日期及未来数据隔离', async () => {
  const france = await ask('2026-03-08 至 2026-03-14 法国 GMV');
  assert.deepEqual(france.settings, { end: '2026-03-14', span: 7, market: 'France' });
  assert.match(france.summary, /84\.00/);
  const uk = await ask('英国呢', franceContext(france));
  assert.equal(uk.settings.market, 'United Kingdom');
  assert.match(uk.summary, /35\.00/);
  const prior = await ask('上期呢', franceContext(uk));
  assert.equal(prior.settings.end, '2026-03-07');
  assert.match(prior.summary, /56\.00/);
  const single = await ask('3月9日的小杯子');
  assert.equal(single.settings.span, 1);
  assert.match(single.summary, /3\.00/);
  assert.equal((await ask('比昨天多卖了多少')).settings.end, '2026-03-14');
  const copy = structuredClone(book);
  copy.days.at(-1).rows[0][4] = 999999;
  assert.equal(detail(await ask('3月9日的小杯子', { book: copy })), detail(single));
  assert.equal((await ask('2026-03-15 的简报')).status, 'clarify');
  assert.equal((await ask('最近 30 天经营怎样？')).status, 'clarify');
  assert.equal((await ask('2026-02-30 经营简报')).status, 'clarify');
});
function franceContext(result) {
  return { settings: result.settings, focus: result.focus };
}

test('按销量排序、货号上下文及取消区域限定', async () => {
  const top = await ask('UK top 2 SKUs by units');
  assert.equal(top.intent, 'ranking');
  assert.equal(top.focus.sku, 'P1');
  const follow = await ask('这款在哪些国家卖？', franceContext(top));
  assert.equal(follow.settings.market, null);
  assert.equal(follow.intent, 'market');
  assert.equal(follow.focus.sku, 'P1');
  assert.equal(follow.lines[0].market, 'United Kingdom');
  const other = await ask('法国呢', franceContext(top));
  assert.equal(other.focus.sku, 'K-3');
  assert.equal(other.intent, 'ranking');
  assert.match(other.summary, /销售件数/);
  assert.equal((await ask('这款卖得如何')).status, 'clarify');
  assert.equal((await ask('SKU UNKNOWN 的表现')).status, 'clarify');
});

test('同一张销售单内重复出现同款只计一次，冲销单不计', async () => {
  const result = await ask('P1 和 P2 同单几次？');
  assert.equal(result.pair.count, 7);
  assert.equal(result.pair.support, 0.5);
  assert.equal(result.pair.lift, 2);
  assert.equal(result.pair.confidence, 1);
  assert.equal(result.tasks.length, 1);
  const none = await ask('P2 与 K-3 一起买吗');
  assert.equal(none.pair.count, 0);
  assert.equal(none.tasks.length, 0);
  const follow = await ask('这款还搭配什么？', franceContext(result));
  assert.equal(follow.focus.sku, 'P1');
  assert.equal(follow.pair.b.id, 'P2');
});

test('冲销核查能定位纯金额调整和没有正向销售的天', async () => {
  const sample = structuredClone(book);
  sample.days.at(-1).rows = [[1, 0, 1, 0, -3333]];
  const r = await ask('3 月 14 日冲销明细', { book: sample });
  assert.equal(r.intent, 'credit');
  assert.ok(r.lines.some((x) => x.id === 'P2' && x.market === 'France'));
  assert.match(detail(r), /33\.33/);
  assert.match(detail(r), /没有对应件数/);
  assert.match(detail(r), /不能据此计算订单退货率/);
  assert.doesNotMatch(detail(r), /Infinity|NaN/);
  assert.equal(r.tasks[0].sku, 'P2');
});

test('没有记录的日期与缺成本、广告、库存和客户字段分开澄清', async () => {
  const sample = structuredClone(book);
  sample.days.splice(10, 1);
  assert.equal((await ask('3月11日订单量', { book: sample })).status, 'clarify');
  for (const q of ['最近利润是多少', '预算都给哪个广告', '什么时候补货', '客户复购率', '2026-03-10 ROI']) {
    const r = await ask(q);
    assert.equal(r.status, 'clarify');
    assert.equal(r.intent, 'unsupported');
    assert.equal(r.tasks.length, 0);
  }
  assert.equal((await ask('明天会下雨吗')).status, 'clarify');
});

test('上期只有冲销也能比较，本期没有上期记录时仍能核查冲销金额', async () => {
  const sample = structuredClone(book);
  sample.days = sample.days.slice(-2);
  sample.days[0].rows = [[1, 1, 1, -1, -200]];
  const first = await ask('3月13日冲销明细', { book: sample });
  assert.equal(first.status, 'ok');
  assert.match(first.summary, /2\.00/);
  assert.match(first.note, /上期没有来源记录/);
  assert.doesNotMatch(detail(first), /较上期|上期无销售单/);
  const next = await ask('3月14日上期差异拆解', { book: sample });
  assert.equal(next.status, 'ok');
  assert.ok(next.effects);
  assert.match(next.summary, /2\.00/);
  assert.doesNotMatch(detail(next), /上期没有来源记录/);
});

test('模型只看受约束的问题和任务描述，不决定金额、选区或商品', async () => {
  const calls = [];
  const model = {
    name: 'test-chooser',
    tokens: 0,
    async choose(instruction, q, options) {
      calls.push([instruction, q, options]);
      this.tokens += 42;
      return options['经营简报'] ? '经营简报' : '任务2';
    },
  };
  const result = await ask('先做什么？', { model });
  assert.equal(result.intent, 'actions');
  assert.equal(calls.length, 2);
  assert.equal(result.trace.filter((t) => t.tokens === 42).length, 2);
  assert.doesNotMatch(JSON.stringify(calls), /小杯子|蓝色茶壶|rows|2026-03-14/);
  assert.ok(result.lines[0].signalId);
  assert.equal(result.tasks[0].signalId, result.lines[0].signalId);
  await assert.rejects(() => ask('先做什么？', { model: { choose: async () => '不在枚举中' } }), /未定义/);
});

test('UCI 实际记录回归，复算相邻两期、同单和末日冲销', async () => {
  const retail = JSON.parse(gunzipSync(readFileSync(new URL('./retail.pack', import.meta.url))));
  const query = (question) => runOps({ book: retail, question });
  const result = await query('近7天与上期相比变化原因');
  assert.equal(result.settings.end, '2011-12-08');
  assert.equal(
    Object.values(result.effects).reduce((s, v) => s + v, 0),
    6748735,
  );
  assert.match(result.summary, /361,712\.98/);
  assert.match(result.note, /6\/7/);
  assert.match(result.note, /上期 6\/7/);
  const absent = await query('2011-12-03 经营简报');
  assert.equal(absent.status, 'clarify');
  assert.match(absent.summary, /没有来源记录/);
  assert.doesNotMatch(JSON.stringify(absent.trace), /0 单|£0\.00/);
  assert.deepEqual(absent.tasks, []);
  const noPrior = (question) => runOps({ book: retail, settings: { end: '2011-12-04', span: 1 }, question });
  for (const q of [
    '哪些商品增长最多',
    '按国家看变化',
    '按国家拆解上期差异',
    '货号 84347 净额变化',
    '冲销变化',
    '各市场冲销比上期多多少',
  ]) {
    const x = await noPrior(q);
    assert.equal(x.status, 'clarify', q);
    assert.match(x.summary, /上期没有来源记录/);
    assert.ok(!x.trace.some((t) => t.name.includes('排序')));
    assert.deepEqual(x.tasks, []);
  }
  for (const q of [
    '经营简报',
    '上期差异拆解',
    '先做哪三件事',
    '商品销量前 3',
    '按国家看销售额',
    '货号 84347 表现',
    '冲销明细',
    '最大订单',
  ]) {
    const x = await noPrior(q);
    assert.equal(x.status, 'ok', q);
    assert.match(x.note, /上期没有来源记录/);
    assert.equal(x.effects, undefined);
    assert.doesNotMatch(
      JSON.stringify(x),
      /较上期|上期无销售单|两期商品和市场均已对平|上期差异拆解|按国家看变化|哪个国家跌得多/,
    );
  }
  const pair = await query('22086 和 22910 一起买了几次');
  assert.equal(pair.pair.count, 48);
  assert.equal(pair.pair.confidence, 0.5);
  const cancel = await query('2011-12-09 货号 23843 冲销');
  assert.match(detail(cancel), /168,469\.60/);
  assert.match(detail(cancel), /相互抵消/);
  assert.match(cancel.note, /12:50/);
  const abnormal = await query('近期有哪些异常');
  assert.ok(abnormal.lines.some((x) => x.date === '2011-12-05'));
  assert.ok(abnormal.trace.some((t) => t.name.includes('同星期记录日')));
});
