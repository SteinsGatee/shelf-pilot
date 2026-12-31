// Read-only decision tools. Only these functions, never a language model, calculate money.
import { plan, frontier } from './planner.mjs';
import { L, locale } from './lang.mjs';

const cents = (n) => Math.round(n * 100);
export const delta = (to, from) => (cents(to) - cents(from)) / 100;
export const yuan = (n, decimals = 2) =>
  (n < 0 ? '−' : '') +
  '¥' +
  Math.abs(n).toLocaleString(locale(), { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
export const qty = (n) => n.toLocaleString(locale(), { maximumFractionDigits: 3 });

export function checkLedger(p) {
  const sum = (field) => p.rows.reduce((n, r) => n + cents(r[field]), 0);
  if (
    sum('spend') !== cents(p.spend) ||
    sum('profit') !== cents(p.profit) ||
    sum('baseline') !== cents(p.baseline) ||
    sum('lift') !== cents(p.lift) ||
    cents(p.profit) !== cents(p.baseline) + cents(p.lift) ||
    p.spend > p.budget ||
    p.rows.some(
      (r) =>
        !r.eligible ||
        r.orders > r.available ||
        !r.options.some((o) => o.spend === r.spend && o.profit === r.profit),
    )
  ) {
    throw new Error(
      L(
        '计划明细与合计不一致，暂不输出方案。',
        'The plan does not add up to its totals, so it is not shown.',
      ),
    );
  }
  return true;
}

export function comparePlans(a, b) {
  if (a.reserve !== b.reserve || a.risk !== b.risk)
    throw new Error(
      L(
        '比较预算时须固定稳健系数和预留库存。',
        'To compare budgets, keep the caution factor and the stock kept back the same.',
      ),
    );
  const before = new Map(a.rows.map((r) => [r.id, r]));
  const changes = b.rows
    .filter((r) => r.spend !== before.get(r.id).spend)
    .map((r) => ({
      id: r.id,
      name: r.name,
      from: before.get(r.id).spend,
      to: r.spend,
      diff: delta(r.profit, before.get(r.id).profit),
    }))
    .sort((x, y) => Math.abs(y.diff) - Math.abs(x.diff));
  return {
    from: a.budget,
    to: b.budget,
    changes,
    spend: b.spend - a.spend,
    profit: delta(b.profit, a.profit),
  };
}

// Force each tier on one product and reallocate *all remaining money* optimally.
// A locally profitable tier can cost the shop more via displaced opportunities.
export function opportunity(shop, p, id) {
  const row = p.rows.find((r) => r.id === id);
  if (!row) throw new Error(L('没有找到这个货号。', 'This SKU was not found.'));
  const others = shop.filter((s) => s.id !== id);
  const line = others.length ? frontier(others, p) : [{ spend: 0, profit: 0 }];
  return row.options.map((o) => {
    const blocked =
      o.spend > p.budget
        ? L('超过全店预算', 'above the shop budget')
        : !o.eligible && (row.unit <= 0 || row.available === 0)
          ? o.reason
          : '';
    if (blocked) return { spend: o.spend, blocked };
    const free = p.budget - o.spend;
    let lo = 0,
      hi = line.length;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >> 1;
      if (line[mid].spend <= free) lo = mid;
      else hi = mid;
    }
    const total = (cents(o.profit) + cents(line[lo].profit)) / 100;
    return { spend: o.spend, total, loss: delta(p.profit, total), othersSpend: line[lo].spend };
  });
}

// The Chinese code is the key that the rules compare.
const codes = {
  负贡献: 'Loses money',
  无可售: 'Nothing to sell',
  供给受限: 'Limited stock',
  高退货: 'High returns',
  波动大: 'Unstable demand',
};
export const codeName = (code) => L(code, codes[code] || code);

export function audit(shop, p) {
  const risks = [];
  const stocks = new Map(shop.map((s) => [s.id, s]));
  for (const row of p.rows) {
    const item = stocks.get(row.id);
    const push = (code, detail, severity) =>
      risks.push({ id: row.id, name: row.name, code, detail, severity });
    if (row.unit <= 0)
      push(
        '负贡献',
        L(
          '单件贡献 ' + yuan(row.unit) + '，已排除付费档。',
          `Contribution per unit ${yuan(row.unit)}. Paid tiers are left out.`,
        ),
        0,
      );
    if (!row.available)
      push(
        '无可售',
        L(
          '期初 ' + item.stock + ' 件，预留后无货可卖。',
          `${item.stock} in stock at the start. After the units kept back, nothing is left to sell.`,
        ),
        1,
      );
    else if (row.limited)
      push(
        '供给受限',
        L(
          '估计需求 ' + qty(row.demand) + ' 单，可售 ' + row.available + ' 件。',
          `Estimated demand ${qty(row.demand)}, ${row.available} available.`,
        ),
        2,
      );
    if (item.returnRate >= 0.3)
      push(
        '高退货',
        L(
          '退货率 ' + qty(item.returnRate * 100) + '%，达到 30% 复核线。',
          `Return rate ${qty(item.returnRate * 100)}%, above the 30% review line.`,
        ),
        3,
      );
    if (row.spend && row.mean > 0 && row.se / row.mean >= 0.15) {
      push(
        '波动大',
        L(
          '试验日均值的标准误占比 ' + qty((row.se / row.mean) * 100) + '%。',
          `The standard error is ${qty((row.se / row.mean) * 100)}% of the average test day.`,
        ),
        4,
      );
    }
  }
  return risks.sort((a, b) => a.severity - b.severity);
}

// One counterfactual per item. Improvements are alternatives and may not be added.
// Skip unchanged rows if even the largest demand is already covered by the stock.
export function restock(shop, p, amount, id) {
  if (!Number.isInteger(amount) || amount < 1 || amount > 100000)
    throw new RangeError(
      L('补货件数须为 1–100000 的整数。', 'The units to restock have to be a whole number from 1 to 100000.'),
    );
  const results = [];
  for (const row of p.rows) {
    if (id && row.id !== id) continue;
    if (row.stock + amount > 100000) {
      if (id)
        throw new RangeError(
          L('试算后的库存不能高于 100000 件。', 'Stock in the simulation cannot exceed 100000 units.'),
        );
      results.push({ id: row.id, name: row.name, unavailable: true });
      continue;
    }
    let candidate = p;
    if (row.options.some((o) => o.limited)) {
      candidate = plan(
        shop.map((s) => (s.id === row.id ? { ...s, stock: s.stock + amount } : s)),
        p,
      );
    }
    const selected = candidate.rows.find((r) => r.id === row.id);
    results.push({
      id: row.id,
      name: row.name,
      stock: row.stock,
      added: amount,
      extraOrders: selected.orders - row.orders,
      spend: selected.spend,
      profit: delta(candidate.profit, p.profit),
    });
  }
  return results.sort((a, b) => (b.profit ?? -Infinity) - (a.profit ?? -Infinity));
}

export function makeCopy(item, pick = 0) {
  // The only admissible claims are exact substrings of the product record.
  if (!Number.isInteger(pick) || pick < 0 || pick >= item.facts.length)
    throw new Error(L('商品证据索引超出范围。', 'The product fact does not exist.'));
  const alt = (pick + 1) % item.facts.length;
  const answers = {
    [L('名称优先', 'Name first')]: item.name + ' · ' + item.facts[pick],
    [L('卖点优先', 'Fact first')]: item.facts[alt] + ' | ' + item.name,
  };
  return {
    prompt: L(
      '仅依据以下事实，为「' + item.name + '」选择更清晰的商品标题。' + item.facts.join('；'),
      `Using only these facts, choose the clearer product title for “${item.name}”. ` + item.facts.join('; '),
    ),
    answers,
  };
}

export function asCsv(p) {
  checkLedger(p);
  const columns = [
    L('货号', 'SKU'),
    L('商品', 'Product'),
    L('可售件数', 'Available units'),
    L('广告费(元)', 'Ad spend (CNY)'),
    L('预估支付单', 'Expected orders'),
    L('贡献利润(元)', 'Contribution (CNY)'),
    L('自然贡献(元)', 'Organic contribution (CNY)'),
    L('增量(元)', 'Gain (CNY)'),
  ];
  const values = p.rows.map((r) => [
    r.id,
    r.name,
    r.available,
    r.spend,
    Number(r.orders.toFixed(3)),
    r.profit,
    r.baseline,
    r.lift,
  ]);
  const cell = (value) => {
    if (typeof value === 'number') return String(value);
    const safe = /^\s*[-+=@]/.test(value) ? "'" + value : value;
    return '"' + safe.replaceAll('"', '""') + '"';
  };
  return '\uFEFF' + [columns, ...values].map((r) => r.map(cell).join(',')).join('\r\n');
}
