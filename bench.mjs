// Run from the repository root with: node bench.mjs
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { plan, frontier } from './planner.mjs';
import { shop } from './shop.mjs';

// Same economics and inventory caps as the planner. At each step, take the
// affordable upgrade with the best extra profit per extra yuan. No backtracking.
function greedy(rows, budget) {
  const picks = rows.map((row) => row.options[0]);
  let spend = 0;
  while (true) {
    let best = null;
    for (const [i, row] of rows.entries()) {
      const current = picks[i];
      for (const option of row.options) {
        const cost = option.spend - current.spend;
        if (!option.eligible || cost <= 0 || spend + cost > budget) continue;
        const gain = Math.round(option.profit * 100) - Math.round(current.profit * 100);
        if (gain <= 0) continue;
        if (!best || gain / cost > best.gain / best.cost) best = { i, option, cost, gain };
      }
    }
    if (!best) break;
    picks[best.i] = best.option;
    spend += best.cost;
  }
  const profit = picks.reduce((sum, option) => sum + Math.round(option.profit * 100), 0) / 100;
  return { spend, profit };
}

const comparison = [];
for (const risk of [0, 1]) {
  const natural = plan(shop, { budget: 0, risk });
  for (const budget of [300, 600, 900, 1200, 1500, 2400]) {
    const baseline = greedy(natural.rows, budget);
    const exact = plan(shop, { budget, risk });
    assert.ok(exact.profit >= baseline.profit && baseline.profit >= natural.profit);
    comparison.push({
      稳健系数: risk,
      预算: budget,
      自然利润: natural.profit.toFixed(2),
      贪心支出: baseline.spend,
      贪心利润: baseline.profit.toFixed(2),
      最优支出: exact.spend,
      最优利润: exact.profit.toFixed(2),
      相对贪心增量: (exact.profit - baseline.profit).toFixed(2),
    });
  }
}
console.log('栖野模拟店 · 单日贡献利润（元）· 预留库存为 0');
console.table(comparison);

// All paid tiers improve margin. Distinct spend steps keep the DP range dense.
// This is a deterministic stress fixture, not evidence of real shop performance.
const stress = Array.from({ length: 64 }, (_, i) => ({
  ...shop[0],
  id: 'BENCH-' + i,
  stock: 2000,
  arms: Array.from({ length: 12 }, (_, j) => ({
    spend: j * (143 + i * 3),
    orders: Array.from({ length: 30 }, (_, d) => 24 + j * (9 + (i % 7)) + ((d * 11 + i * 7) % 17)),
  })),
}));

// Time public API calls, including validation, demand estimates, and construction
// of evidence rows. Report per-call durations for batches after warm-up.
function measure(label, fn, runs, batch) {
  for (let i = 0; i < 5; i++) fn();
  const times = [];
  for (let i = 0; i < runs; i++) {
    const start = performance.now();
    for (let j = 0; j < batch; j++) fn();
    times.push((performance.now() - start) / batch);
  }
  times.sort((a, b) => a - b);
  const percentile = (p) => times[Math.ceil(p * runs) - 1].toFixed(3);
  return { 场景: label, 批次: runs, 每批调用: batch, '中位数 ms': percentile(0.5), 'P95 ms': percentile(0.95) };
}

const high = { budget: 50_000, reserve: 5, risk: 1 };
console.log(process.version, process.platform, process.arch, '· 批次平均耗时，按单次调用折算');
console.table([
  measure('plan · 10 款 / 1200 元', () => plan(shop), 60, 25),
  measure('frontier · 10 款 / 1200 元', () => frontier(shop), 60, 25),
  measure('plan · 64 款 × 12 档 / 50000 元', () => plan(stress, high), 21, 1),
]);
