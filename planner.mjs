// One SKU, one observed spend tier, one operating day. No interpolation between tiers.
function object(value, label) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new TypeError(label + '必须是对象');
  }
}

function list(value, label, min, max) {
  if (!Array.isArray(value) || value.length < min || value.length > max) {
    throw new TypeError(label + '必须是包含 ' + min + '–' + max + ' 项的数组');
  }
}

function text(value, label, max) {
  if (typeof value !== 'string' || !value.trim() || value.length > max) {
    throw new TypeError(label + '必须是非空文本，最长 ' + max + ' 个字符');
  }
}

function integer(value, label, max = 100_000) {
  if (!Number.isInteger(value) || value < 0 || value > max) {
    throw new RangeError(label + '必须是 0–' + max + ' 的整数');
  }
}

function fraction(value, label, max = 1) {
  if (!Number.isFinite(value) || value < 0 || value > max) {
    throw new RangeError(label + '必须是 0–' + max + ' 的数字');
  }
}

function money(value, label, min = 0) {
  if (!Number.isFinite(value) || value < min || value > 100_000 || value !== Math.round(value * 100) / 100) {
    throw new RangeError(label + '必须为 ' + min + '–100000 元，最多两位小数');
  }
}

/** Validate without coercing, sorting or mutating imported observations. */
export function validateShop(shop) {
  list(shop, '商品列表', 1, 64);
  const ids = new Set();
  for (const [i, item] of shop.entries()) {
    const index = '第 ' + (i + 1) + ' 个商品的';
    object(item, '第 ' + (i + 1) + ' 个商品');
    if (typeof item.id !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_.-]{0,31}$/.test(item.id)) {
      throw new TypeError(index + '货号须为 1–32 位，英文字母或数字开头，可含点、下划线和连字符');
    }
    const id = item.id.toUpperCase();
    if (ids.has(id)) throw new TypeError('货号重复（忽略大小写） ' + item.id);
    ids.add(id);
    const at = item.id + ' 的';
    text(item.name, at + '名称', 80);
    text(item.category, at + '品类', 40);
    if (item.aliases !== undefined) {
      list(item.aliases, at + '别名', 0, 16);
      for (const name of item.aliases) text(name, at + '别名', 80);
    }
    list(item.facts, at + '商品信息', 1, 24);
    for (const [j, fact] of item.facts.entries()) text(fact, at + '第 ' + (j + 1) + ' 条信息', 200);
    money(item.price, at + '售价', 0.01);
    money(item.cost, at + '成本');
    money(item.shipping, at + '发货运费');
    money(item.returnShipping, at + '退货运费');
    fraction(item.feeRate, at + '平台费率');
    fraction(item.returnRate, at + '退货率');
    integer(item.stock, at + '库存');
    list(item.arms, at + '广告档位', 1, 12);
    for (const [j, arm] of item.arms.entries()) {
      const tier = at + '第 ' + (j + 1) + ' 档';
      object(arm, tier);
      integer(arm.spend, tier + '广告费', 50_000);
      if (j === 0 && arm.spend !== 0) throw new RangeError(at + '首档广告费必须为 0 元');
      if (j > 0 && arm.spend <= item.arms[j - 1].spend) {
        throw new RangeError(tier + '广告费必须高于上一档');
      }
      list(arm.orders, tier + '试验日单量', 2, 366);
      for (const [d, n] of arm.orders.entries()) integer(n, tier + '第 ' + (d + 1) + ' 天单量');
    }
  }
  return shop;
}

// Resolve half-cent ties away from zero. Base the floating-point tolerance on
// gross flows, since subtracting nearly equal costs can leave a tiny net amount.
function settle(value, gross) {
  const rounded = Math.round(Math.abs(value) + 2 * Number.EPSILON * gross);
  return value < 0 && rounded ? -rounded : rounded;
}

function evaluate(item, reserve, risk) {
  const { id, name, category, stock, price, cost, feeRate, shipping, returnRate, returnShipping } = item;
  const available = Math.max(0, stock - reserve);
  // Returns restore product and platform fees, but cannot replenish today's inventory.
  // Start in integer cents but retain all fractional cents until settling a tier.
  const p = Math.round(price * 100),
    c = Math.round(cost * 100);
  const ship = Math.round(shipping * 100),
    back = Math.round(returnShipping * 100);
  const margin = (p - c - p * feeRate) * (1 - returnRate) - ship - returnRate * back;
  const unit = margin / 100;
  let baseline = 0;
  let best = -Infinity;
  const options = item.arms.map(({ spend, orders: samples }, index) => {
    const days = samples.length;
    const mean = samples.reduce((sum, x) => sum + x, 0) / days;
    const ss = samples.reduce((sum, x) => sum + (x - mean) ** 2, 0);
    const se = Math.sqrt(ss / (days * (days - 1)));
    const demand = Math.max(0, mean - risk * se);
    const orders = Math.min(available, demand);
    const profit = settle(margin * orders - spend * 100, (p + c + ship + back) * orders + spend * 100);
    if (index === 0) baseline = profit;

    // Always retain the organic tier. A noisy drop in sales must not make paid
    // traffic look attractive on a loss-making SKU. Cheaper ties dominate.
    let reason = '';
    if (spend > 0) {
      if (!available) reason = '没有可售库存';
      else if (unit <= 0) reason = '单件贡献非正，不付费引流';
      else if (profit <= best) reason = '贡献利润不高于更低的广告档';
    }
    if (!reason) best = profit;
    return {
      spend,
      days,
      mean,
      se,
      demand,
      orders,
      limited: demand > available,
      profit,
      baseline,
      lift: profit - baseline,
      eligible: !reason,
      reason,
    };
  });
  return { id, name, category, stock, available, unit, options };
}

function solve(shop, settings) {
  object(settings, '规划参数');
  const { budget = 1200, reserve = 0, risk = 0 } = settings;
  integer(budget, '单日预算', 50_000);
  integer(reserve, '每款预留库存');
  fraction(risk, '稳健系数', 2);
  validateShop(shop);
  const rows = shop.map((item) => evaluate(item, reserve, risk));
  const baseline = rows.reduce((sum, row) => sum + row.options[0].profit, 0);
  const tiers = rows.map(({ options }) =>
    options
      .map(({ spend, lift, eligible }, index) => ({ spend, lift, eligible, index }))
      .filter((o) => o.eligible && o.spend <= budget),
  );
  const capacity = Math.min(
    budget,
    tiers.reduce((sum, choices) => sum + choices.at(-1).spend, 0),
  );

  // dp[b] is the best lift in cents for spending exactly b yuan.
  // Scanning downwards keeps every smaller source state on the previous SKU,
  // so no combination can include two different tiers of the same product.
  const dp = new Float64Array(capacity + 1).fill(-Infinity);
  dp[0] = 0;
  const history = [];
  let limit = 0;
  for (const choices of tiers) {
    const picked = new Uint8Array(capacity + 1); // Index 0 means the organic tier.
    history.push(picked);
    if (choices.length === 1) continue;
    limit = Math.min(capacity, limit + choices.at(-1).spend);
    for (let b = limit; b >= choices[1].spend; b--) {
      for (let j = 1; j < choices.length; j++) {
        const { spend, lift, index } = choices[j];
        if (spend > b) break;
        const candidate = dp[b - spend] + lift;
        if (candidate > dp[b]) {
          dp[b] = candidate;
          picked[b] = index;
        }
      }
    }
  }
  return { budget, reserve, risk, baseline, rows, dp, history };
}

/** Exact budget breakpoints. Each point stays optimal until the next point. */
export function frontier(shop, settings = {}) {
  const { baseline, dp } = solve(shop, settings);
  const points = [];
  let best = -Infinity;
  for (let spend = 0; spend < dp.length; spend++) {
    if (dp[spend] > best) {
      best = dp[spend];
      points.push({ spend, profit: (baseline + best) / 100 });
    }
  }
  return points;
}

/** All public amounts are yuan. Orders are expected paid orders, not rounded units. */
export function plan(shop, settings = {}) {
  const { budget, reserve, risk, baseline, rows, dp, history } = solve(shop, settings);
  // Strict comparison in ascending order leaves equal-profit cash unspent.
  let spend = 0;
  for (let b = 1; b < dp.length; b++) if (dp[b] > dp[spend]) spend = b;
  let cursor = spend;
  let orders = 0,
    baselineOrders = 0;
  const selected = new Array(rows.length);
  for (let i = rows.length - 1; i >= 0; i--) {
    const options = rows[i].options.map((o) => ({
      ...o,
      profit: o.profit / 100,
      baseline: o.baseline / 100,
      lift: o.lift / 100,
    }));
    const pick = options[history[i][cursor]];
    cursor -= pick.spend;
    orders += pick.orders;
    baselineOrders += options[0].orders;
    selected[i] = { ...rows[i], options, ...pick };
  }
  const lift = dp[spend];
  return {
    budget,
    reserve,
    risk,
    spend,
    remaining: budget - spend,
    profit: (baseline + lift) / 100,
    baseline: baseline / 100,
    lift: lift / 100,
    orders,
    baselineOrders,
    rows: selected,
  };
}
