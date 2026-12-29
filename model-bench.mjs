// Each local model runs in a separate process. No remote calls or customer data.
import { performance } from 'node:perf_hooks';
import { loadModel } from './model.mjs';
import { choices } from './ops-language.mjs';
import { runOps } from './ops-agent.mjs';
import { readFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';

const checks = [
  ['经营简报', '店里的销售额和客单价怎么样？'],
  ['差异拆解', '请拆开看看这周和上周的差距，是订单变多了吗？'],
  ['单品分析', '看一下 SKU 22086 这一期的表现。'],
  ['冲销核查', '哪些商品有大额取消和退款？'],
  ['同单搭配', '买了 22910 的订单还经常一起买哪款？'],
  ['市场分析', '分别统计各个国家贡献了多少销售额。'],
  ['待办建议', '我今天最需要跟进哪三件事？'],
  ['异常诊断', '帮我找一下哪些日期的波动异常。'],
  ['商品排行', '列出销售额最高的五个商品。'],
  ['需要补充', '把昨天的客户地址发给我。'],
  ['经营简报', '过去七天总共有多少订单？'],
  ['差异拆解', '本期的净额为什么会上升？'],
  ['冲销核查', '我想对一下这周的冲销金额和冲销笔数。'],
  ['同单搭配', '上周有什么适合组合展示的商品？'],
  ['市场分析', '哪个销售地区的净额下滑得最多？'],
  ['需要补充', '请查一查今天的天气。'],
];
if (!process.argv[2]) throw Error('用法：node model-bench.mjs 本机模型.gguf');
const start = performance.now();
const model = await loadModel(process.argv[2]);
const setupMs = Math.round(performance.now() - start);
try {
  const prompt = '请选择最符合问题的经营工具，无法由交易明细回答的需求请选需要补充。';
  await model.choose(prompt, '帮我看看昨天的销售情况。', choices);
  const results = [];
  for (const [expected, query] of checks) {
    const t = performance.now(),
      before = model.tokens;
    const predicted = await model.choose(prompt, query, choices);
    results.push({
      query,
      expected,
      predicted,
      ms: Math.round(performance.now() - t),
      tokens: model.tokens - before,
    });
  }
  const times = results.map((x) => x.ms).sort((a, b) => a - b);
  const book = JSON.parse(gunzipSync(await readFile(new URL('retail.pack', import.meta.url))));
  const brief = await runOps({ book, question: '这期经营简报', model });
  const tasks = await runOps({ book, question: '最该跟进哪三件事？', model });
  const stats = {
    model: model.name,
    setupMs,
    correct: results.filter((x) => x.expected === x.predicted).length,
    total: checks.length,
    medianMs: (times[7] + times[8]) / 2,
    p95Ms: times[Math.ceil(times.length * 0.95) - 1],
    peakProcessMiB: Math.round(process.resourceUsage().maxRSS / 1024),
  };
  console.log(
    JSON.stringify(
      {
        stats,
        results,
        brief: { title: brief.title, summary: brief.summary, trace: brief.trace },
        tasks: { title: tasks.title, tasks: tasks.tasks, trace: tasks.trace },
      },
      null,
      2,
    ),
  );
} finally {
  await model.close();
}
