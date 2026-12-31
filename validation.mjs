import { plan, validateShop } from './planner.mjs';
import { L } from './lang.mjs';

// Repeated stratified holdout, not a chronological sales forecast.
// Every arm keeps independent training and test days. Only training data choose the spend.
export function partition(shop, seed) {
  let x = seed >>> 0;
  function random() {
    x = (Math.imul(x, 1664525) + 1013904223) >>> 0;
    return x / 4294967296;
  }
  const training = [],
    test = [];
  for (const item of shop) {
    const fit = [],
      hold = [];
    for (const arm of item.arms) {
      if (arm.orders.length < 4)
        throw new RangeError(
          L(
            '留出检验需要每个广告档至少有 4 个试验日。',
            'The hold-out test needs at least 4 test days in every ad tier.',
          ),
        );
      const days = arm.orders.slice();
      for (let i = days.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));
        [days[i], days[j]] = [days[j], days[i]];
      }
      const n = Math.max(2, Math.floor(days.length / 3));
      hold.push({ spend: arm.spend, orders: days.slice(0, n) });
      fit.push({ spend: arm.spend, orders: days.slice(n) });
    }
    training.push({ ...item, arms: fit });
    test.push({ ...item, arms: hold });
  }
  return { training, test };
}

const cents = (n) => Math.round(n * 100);
const mean = (values) => Math.round(values.reduce((sum, v) => sum + v, 0) / values.length) / 100;

export function validatePolicy(shop, settings = {}, rounds = 32) {
  validateShop(shop);
  if (!Number.isInteger(rounds) || rounds < 1 || rounds > 1000)
    throw new RangeError(
      L('检验轮数应为 1–1000 的整数。', 'The number of rounds has to be a whole number from 1 to 1000.'),
    );
  const trials = [];
  let seed = 20261229;
  for (let i = 0; i < rounds; i++) {
    seed = (seed + 0x9e3779b9) >>> 0;
    const { training, test } = partition(shop, seed);
    const frozen = plan(training, settings);
    // Score training picks using test means without a risk deduction. Keep even
    // a dominated test option: dropping it after seeing its results would leak data.
    const hindsight = plan(test, { ...settings, risk: 0 });
    let observed = 0;
    for (let j = 0; j < frozen.rows.length; j++) {
      const chosen = frozen.rows[j].spend;
      const actual = hindsight.rows[j].options.find((option) => option.spend === chosen);
      observed += cents(actual.lift);
    }
    trials.push({
      seed,
      spend: frozen.spend,
      trainingLift: frozen.lift,
      observedLift: observed / 100,
      oracleLift: hindsight.lift,
      regret: (cents(hindsight.lift) - observed) / 100,
      picks: frozen.rows.map((r) => r.spend),
    });
  }
  const values = trials.map((t) => cents(t.observedLift)).sort((a, b) => a - b);
  const quantile = (q) => values[Math.ceil(q * rounds) - 1] / 100;
  const frequency = shop.map((item, i) => {
    const counts = new Map(item.arms.map((arm) => [arm.spend, 0]));
    for (const t of trials) counts.set(t.picks[i], counts.get(t.picks[i]) + 1);
    const [mode, hits] = [...counts].sort((a, b) => b[1] - a[1])[0];
    return { id: item.id, name: item.name, mode, hits, paid: rounds - counts.get(0) };
  });
  return {
    rounds,
    frequency,
    trials,
    positive: values.filter((x) => x > 0).length,
    meanLift: mean(values),
    p10: quantile(0.1),
    p50: quantile(0.5),
    p90: quantile(0.9),
    meanRegret: mean(trials.map((t) => cents(t.regret))),
  };
}
