// Map line-level sales exports to a calendar ledger. Raw document numbers are
// used only inside their business day; no other source columns are retained.
export const fields = {
  date: [
    '业务日期',
    '销售日期',
    '交易日期',
    '发生日期',
    '下单日期',
    '支付时间',
    '付款时间',
    '订单支付时间',
    '下单时间',
    '交易时间',
    '订单日期',
    '日期',
    'invoicedate',
    'orderdate',
    'date',
    'paidat',
    'createdat',
  ],
  invoice: [
    '单据号',
    '订单编号',
    '订单号',
    '主订单编号',
    '主订单号',
    '交易订单号',
    '交易号',
    'invoice',
    'invoiceno',
    'orderid',
    'ordernumber',
    'order',
  ],
  sku: [
    '货号',
    'SKU',
    '商品编码',
    '商品货号',
    '商家编码',
    '商品ID',
    '规格编码',
    'skuid',
    'stockcode',
    'itemid',
    'productid',
    'lineitemsku',
  ],
  name: [
    '商品名',
    '商品名称',
    '产品名称',
    '商品标题',
    '商品',
    '标题',
    'description',
    'productname',
    'producttitle',
    'itemname',
    'lineitemname',
  ],
  qty: [
    '件数',
    '数量',
    '购买数量',
    '商品数量',
    '购买件数',
    '销售件数',
    '支付件数',
    'quantity',
    'qty',
    'units',
    'lineitemquantity',
  ],
  amount: [
    '商品行金额',
    '行金额',
    '商品实付金额',
    '实付金额',
    '金额',
    '商品金额',
    '支付金额',
    '交易金额',
    '销售金额',
    '明细金额',
    'lineamount',
    'linetotal',
    'amount',
    'grosssales',
    'sales',
  ],
  price: ['单价', '成交单价', '商品单价', '实付单价', 'unitprice', 'price', 'lineitemprice'],
  market: [
    '市场',
    '国家',
    '地区',
    '区域',
    '国家地区',
    '销售区域',
    'country',
    'market',
    'region',
    'shippingcountry',
  ],
  kind: [
    '类型',
    '交易类型',
    '业务类型',
    '收支类型',
    '单据类型',
    '订单状态',
    '交易状态',
    'status',
    'type',
    'kind',
    'financialstatus',
  ],
};
export const fieldLabels = {
  date: '业务日期',
  invoice: '单据号',
  sku: '货号',
  name: '商品名称',
  qty: '件数',
  amount: '商品行金额',
  price: '成交单价',
  market: '市场',
  kind: '类型或状态',
};
export const currencies = ['CNY', 'GBP', 'USD', 'EUR'];
const clean = (value) => String(value ?? '').trim();
const key = (v) =>
  clean(v)
    .toLowerCase()
    .replace(/[（(]元[）)]/g, '')
    .replace(/[\s._/／-]/g, '');
export function suggest(headers) {
  const h = headers.map(key);
  return Object.fromEntries(
    Object.entries(fields).map(([name, values]) => {
      const index = values.map((x) => h.indexOf(key(x))).find((i) => i >= 0);
      return [name, index ?? -1];
    }),
  );
}
export function parseDelimited(text, delimiter) {
  text = text.replace(/^\ufeff/, '');
  const data = [];
  let quoted = false,
    cell = '',
    row = [],
    after = false;
  for (let i = 0; i <= text.length; i++) {
    const ch = i === text.length ? '\n' : text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        quoted = false;
        after = true;
      } else cell += ch;
    } else if (ch === delimiter || ch === '\n' || ch === '\r') {
      row.push(cell);
      cell = '';
      after = false;
      if (ch !== delimiter) {
        if (ch === '\r' && text[i + 1] === '\n') i++;
        data.push(row);
        row = [];
      }
    } else if (after) {
      if (!/\s/.test(ch)) throw Error('第 ' + (data.length + 1) + ' 行的引号后有多余字符。');
    } else if (ch === '"' && !cell) quoted = true;
    else cell += ch;
  }
  if (quoted) throw Error('表格中存在未闭合的双引号。');
  return data;
}

export async function openTables(bytes, fileName) {
  if (!bytes.byteLength) throw Error('文件是空的。');
  if (bytes.byteLength > 48 * 1024 * 1024) throw Error('单个文件限 48 MB，请按完整日期分批导入。');
  if (/\.xlsx$/i.test(fileName)) {
    const { default: read } = await import('./xlsx-reader.js');
    try {
      return (await read(bytes)).filter((s) => s.data.length > 1);
    } catch {
      throw Error('无法解析工作簿，请使用未加密的 .xlsx 或 UTF-8 CSV。');
    }
  }
  if (!/\.(csv|tsv|txt)$/i.test(fileName)) throw Error('请使用 .csv、.tsv 或 .xlsx。');
  let text;
  if (bytes[0] === 255 && bytes[1] === 254) text = new TextDecoder('utf-16le').decode(bytes);
  else {
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch {
      text = new TextDecoder('gb18030', { fatal: true }).decode(bytes);
    }
  }
  const header = text.split(/[\n\r]/, 1)[0];
  const sep =
    /\.tsv$/i.test(fileName) || header.includes('\t')
      ? '\t'
      : header.includes(';') && !header.includes(',')
        ? ';'
        : ',';
  return [{ sheet: '明细', data: parseDelimited(text, sep) }];
}

export function headersFor(table) {
  const first = table
    .slice(0, 20)
    .findIndex((row) => Object.values(suggest(row)).filter((n) => n >= 0).length >= 3);
  const offset = first < 0 ? 0 : first;
  const headers = (table[offset] || []).map((name, i) => clean(name) || '列 ' + (i + 1));
  if (headers.length < 2) throw Error('未找到表头，请检查文件分隔符。');
  return { offset, headers, mapping: suggest(headers) };
}
function day(value) {
  if (value instanceof Date && Number.isFinite(value.valueOf())) return value.toISOString().slice(0, 10);
  const input = clean(value);
  if (/^\d{5}(\.\d+)?$/.test(input))
    return new Date(Date.UTC(1899, 11, 30) + Math.floor(+input) * 86400000).toISOString().slice(0, 10);
  const parts = input.match(/^(\d{4})[-/.年]?(\d{1,2})[-/.月]?(\d{1,2})(?=日|$|[ T])/);
  if (!parts) throw Error('日期请用 YYYY-MM-DD');
  const [, year, m, d] = parts;
  const result = year + '-' + m.padStart(2, '0') + '-' + d.padStart(2, '0');
  if (!Number.isFinite(Date.parse(result)) || new Date(result).toISOString().slice(0, 10) !== result)
    throw Error('无效的日历日期');
  return result;
}
function idOf(value) {
  const s = clean(value);
  if (
    !s ||
    s.length > 100 ||
    (typeof value === 'number' && !Number.isSafeInteger(value)) ||
    /^\d+\.?\d*e[+-]?\d+$/i.test(s)
  )
    throw Error('单据号或货号缺失、超长或精度不足，请用文本列');
  return s;
}
function numeric(value, currency) {
  const s = clean(value).normalize('NFKC');
  const indicated = { '¥': 'CNY', $: 'USD', '£': 'GBP', '€': 'EUR' }[s[0]];
  if (indicated && indicated !== currency) throw Error('金额符号与所选币种不同');
  const number = s.replace(/^[¥$£€]\s*/, '');
  if (!/^[+-]?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/.test(number))
    throw Error('数量或金额为空、不是数字或千分位错误');
  const n = Number(number.replaceAll(',', ''));
  if (!Number.isFinite(n)) throw Error('数值超出范围');
  return n;
}
export function summarizeBook(book) {
  let gross = 0,
    credit = 0,
    orders = 0,
    cancellations = 0,
    rows = 0;
  for (const d of book.days) {
    const paid = new Set(),
      refund = new Set();
    for (const [, b, , , v] of d.rows) {
      rows++;
      if (v > 0) {
        gross += v;
        paid.add(b);
      } else {
        credit -= v;
        refund.add(b);
      }
    }
    orders += paid.size;
    cancellations += refund.size;
  }
  if (!Number.isSafeInteger(gross) || !Number.isSafeInteger(credit))
    throw Error('金额合计超出精度范围，请缩短报表区间。');
  return {
    gross,
    credit,
    net: gross - credit,
    orders,
    cancellations,
    rows,
    days: book.days.length,
    products: book.products.length,
  };
}
export function makeBook(table, { mapping, offset = 0, currency = 'CNY', partial = false } = {}) {
  if (!currencies.includes(currency)) throw Error('请选择正确的币种。');
  const m = mapping || suggest(table[offset] || []);
  const has = (f) => Number.isInteger(m[f]) && m[f] >= 0;
  const required = ['date', 'invoice', 'sku', 'qty'];
  const absent = required.filter((f) => !has(f)).map((f) => fieldLabels[f]);
  if (!has('amount') && !has('price')) absent.push('商品行金额或成交单价');
  if (absent.length) throw Error('请指定' + absent.join('、') + '。');
  const columns = Object.values(m).filter((v) => v >= 0);
  if (new Set(columns).size !== columns.length) throw Error('一个表头只能对应一个字段。');
  const products = [],
    markets = [],
    days = new Map(),
    ids = new Map(),
    areas = new Map();
  const problems = [],
    skippedDays = new Set();
  let rawRows = 0,
    keptRows = 0,
    invalid = 0,
    skipped = 0,
    repeat = 0;
  for (let i = offset + 1; i < table.length; i++) {
    const row = table[i];
    if (row.every((x) => !clean(x))) continue;
    rawRows++;
    try {
      if (row.length > table[offset].length && row.slice(table[offset].length).some((x) => clean(x)))
        throw Error('列数超过表头，含千分位的金额请加双引号');
      const pick = (f) => (has(f) ? row[m[f]] : undefined);
      const kind = clean(pick('kind')).toLowerCase().replace(/\s/g, '');
      const date = day(pick('date'));
      if (
        /^(?:未付款|未支付|交易关闭|待付款|退款中|退款申请中|已关闭|已取消|已作废|取消|pending|unpaid|cancelled|canceled|void|voided)$/.test(
          kind,
        )
      ) {
        skipped++;
        skippedDays.add(date);
        continue;
      }
      const invoice = idOf(pick('invoice')),
        sku = idOf(pick('sku'));
      const area = clean(pick('market')) || '未标注';
      const customerCredit =
        /^(?:退款|已退款|退款成功|退货|冲销|冲正|退货退款|退货成功|refund|refunded|credit|return|reversal|cancellation)$/.test(
          kind,
        );
      if (
        kind &&
        !customerCredit &&
        !/^(?:销售|销售单|成交|交易成功|已完成|已付款|已支付|支付成功|已发货|已签收|待发货|已成交|收款|正常|订单|支付|sale|paid|completed|success|payment)$/.test(
          kind,
        )
      )
        throw Error('状态未识别，请将状态明确为销售或冲销');
      const units = numeric(pick('qty'), currency);
      if (!Number.isSafeInteger(units) || Math.abs(units) > 100000000) throw Error('件数须为合理整数');
      const amount = has('amount') ? numeric(pick('amount'), currency) : numeric(pick('price'), currency) * units;
      const value = Math.round((Math.abs(amount) + Math.abs(amount) * Number.EPSILON) * 100);
      if (!Number.isSafeInteger(value)) throw Error('单行金额超出精度范围');
      if (!value) {
        skipped++;
        skippedDays.add(date);
        continue;
      }
      const credit = customerCredit || units < 0 || amount < 0;
      if (!credit && !units) throw Error('销售件数应大于零');
      if (!days.has(date)) days.set(date, { date, rows: [], doc: new Map(), seen: new Set() });
      const bucket = days.get(date);
      if (bucket.doc.has(invoice) && bucket.doc.get(invoice).area !== area)
        throw Error('同日单据号跨市场重复，请为单号增加市场标记');
      if (!bucket.doc.has(invoice)) bucket.doc.set(invoice, { area, index: bucket.doc.size });
      if (!ids.has(sku)) {
        ids.set(sku, products.length);
        products.push({ id: sku, name: clean(pick('name')).slice(0, 180) || sku });
      }
      if (!areas.has(area)) {
        areas.set(area, markets.length);
        markets.push(area);
      }
      const line = [
        ids.get(sku),
        bucket.doc.get(invoice).index,
        areas.get(area),
        Math.abs(units) * (credit ? -1 : 1),
        value * (credit ? -1 : 1),
      ];
      const key = line.join(',');
      if (bucket.seen.has(key)) repeat++;
      bucket.seen.add(key);
      bucket.rows.push(line);
      keptRows++;
    } catch (e) {
      invalid++;
      if (problems.length < 8) problems.push({ row: i + 1, reason: e.message });
    }
  }
  const list = [...days.values()]
    .sort((a, b) => a.date.localeCompare(b.date))
    .map(({ date, rows }) => ({ date, rows }));
  const emptyDates = [...skippedDays].filter((d) => !days.has(d)).sort();
  const last = list.at(-1)?.date;
  const cut = partial && last && (!emptyDates.length || emptyDates.at(-1) < last);
  const quality = {
    source: '本机导入',
    rawRows,
    keptRows,
    excludedRows: invalid + skipped,
    excluded: { invalid, skipped },
    repeat,
    emptyDates,
    firstDate: list[0]?.date,
    lastDate: last,
    lastCompleteDate: cut ? list.at(-2)?.date : last,
    partialDates: cut ? [last] : [],
  };
  const book = { version: 1, products, markets, currency, days: list, quality };
  return { book, problems, quality, stats: summarizeBook(book) };
}

// A daily export is a complete replacement for its included dates. No hidden
// summation on overlapping imports and no attempt to guess changes by customer.
export function mergeDays(previous, incoming, clearEmpty = false) {
  if (previous.currency !== incoming.currency) throw Error('不能合并不同币种的报表。');
  const replace = new Set(incoming.days.map((d) => d.date));
  if (clearEmpty) for (const day of incoming.quality?.emptyDates || []) replace.add(day);
  if (!replace.size) throw Error('没有可并入的交易日。');
  const products = [],
    markets = [],
    ids = new Map(),
    areas = new Map(),
    days = [],
    partials = [];
  for (const [index, b] of [incoming, previous].entries()) {
    function product(i) {
      const p = b.products[i];
      if (!ids.has(p.id)) {
        ids.set(p.id, products.length);
        products.push({ ...p });
      }
      return ids.get(p.id);
    }
    function region(i) {
      const m = b.markets[i];
      if (!areas.has(m)) {
        areas.set(m, markets.length);
        markets.push(m);
      }
      return areas.get(m);
    }
    for (const d of b.days) {
      if (index === 1 && replace.has(d.date)) continue;
      days.push({ date: d.date, rows: d.rows.map(([p, i, m, u, v]) => [product(p), i, region(m), u, v]) });
      if (b.quality?.partialDates?.includes(d.date)) partials.push(d.date);
    }
  }
  if (!days.length) throw Error('本次更新将清空整个账本，请在账本页面先切回公开样例。');
  days.sort((a, b) => a.date.localeCompare(b.date));
  const keptRows = days.reduce((s, d) => s + d.rows.length, 0);
  const result = {
    version: 1,
    currency: previous.currency,
    products,
    markets,
    days,
    quality: {
      source: '本机按日更新',
      keptRows,
      firstDate: days[0].date,
      lastDate: days.at(-1).date,
      lastCompleteDate: days.findLast((d) => !partials.includes(d.date))?.date,
      partialDates: partials,
    },
  };
  summarizeBook(result);
  return result;
}

export const sampleCsv =
  '业务日期,单据号,货号,商品名称,件数,商品行金额,市场,类型\r\n2026-10-01,10001,ABC01,演示茶杯,2,80.00,上海,销售\r\n2026-10-01,10001,ABC02,演示杯垫,1,12.00,上海,销售\r\n2026-10-02,R10002,ABC01,演示茶杯,1,40.00,上海,冲销\r\n';
