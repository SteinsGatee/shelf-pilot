// The workbook and raw document numbers never cross the worker boundary.
import { analyze, productDetail } from './operations.mjs';
import { runOps } from './ops-agent.mjs';
import { openTables, headersFor, makeBook, mergeDays } from './retail-import.mjs';
import { L, inLanguage, speak } from './lang.mjs';

let book, current, source, tables, pending, previous, model;
const local = location.hostname === '127.0.0.1' || location.hostname === 'localhost';
async function storage(method, data) {
  if (!local)
    throw Error(
      L(
        '持久化商品表仅在本机模式提供。',
        'A sales table can only be saved when Shelf Pilot runs on your own computer.',
      ),
    );
  const db = await new Promise((resolve, reject) => {
    const req = indexedDB.open('shelf-pilot-ops', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('book');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () =>
      reject(Error(L('请允许本机页面使用浏览器存储。', 'Allow this page to use browser storage.')));
  });
  try {
    return await new Promise((resolve, reject) => {
      const tr = db.transaction('book', method === 'get' ? 'readonly' : 'readwrite');
      const store = tr.objectStore('book');
      const req =
        method === 'put'
          ? store.put(data, 'active')
          : method === 'clear'
            ? store.clear()
            : store.get('active');
      tr.oncomplete = () => resolve(req.result);
      tr.onabort = () =>
        reject(
          Error(
            L(
              '本机存储没有写入，请检查容量或关闭无痕模式。',
              'Nothing was saved. Check the free space, or leave private browsing.',
            ),
          ),
        );
    });
  } finally {
    db.close();
  }
}
async function sample() {
  const res = await fetch(new URL('./retail.pack', import.meta.url));
  if (!res.ok)
    throw Error(
      L(
        '无法读取公开交易包。请检查网络或使用本机版。',
        'The public transactions cannot be read. Check the network or use the local version.',
      ),
    );
  const buffer = new Uint8Array(await res.arrayBuffer());
  const blob = new Blob([buffer]);
  const text =
    buffer[0] === 31 && buffer[1] === 139
      ? await new Response(blob.stream().pipeThrough(new DecompressionStream('gzip'))).text()
      : await blob.text();
  return {
    book: JSON.parse(text),
    source: { id: 'uci-2011', label: 'UCI Online Retail', public: true, saved: false },
  };
}
function scope(r) {
  return { end: r.end, span: r.span, market: r.market };
}
function same(r, s) {
  return r && r.end === s.end && r.span === s.span && r.market === s.market;
}
function select(next, settings = {}) {
  const report = analyze(next.book, settings);
  book = next.book;
  source = next.source;
  current = report;
  return {
    report,
    info: {
      ...source,
      first: book.days[0].date,
      last: book.days.at(-1).date,
      latest: book.quality.lastCompleteDate || book.days.at(-1).date,
      count: book.products.length,
      quality: book.quality,
      days: book.days.length,
      currency: book.currency,
      markets: book.markets.slice().sort(),
      model: model?.name || null,
      canUndo: !!previous,
    },
  };
}
function preview(index = 0) {
  const { data } = tables[index];
  const { headers, mapping, offset } = headersFor(data);
  return { index, headers, mapping, offset, sheets: tables.map((s) => s.sheet), n: data.length - offset - 1 };
}
async function handle(type, a) {
  if (type === 'start') {
    if (a.gguf && local) {
      const { name } = await (await fetch('./engine')).json();
      if (!name) throw Error(L('本机模型未就绪。', 'The local model is not ready.'));
      model = {
        name,
        tokens: 0,
        async choose(instruction, question, choices) {
          const response = await fetch('./choose', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ instruction, question, choices }),
          });
          const result = await response.json();
          if (!response.ok) throw Error(result.error || L('本机推理失败。', 'The local model failed.'));
          this.tokens += result.tokens;
          return result.choice;
        },
      };
    }
    const saved = local && a.restore ? await storage('get') : null;
    return select(saved || (await sample()));
  }
  if (type === 'public') {
    const next = await sample();
    if (source?.saved) await storage('clear');
    previous = null;
    pending = null;
    tables = null;
    return select(next);
  }
  if (type === 'report') {
    current = analyze(book, a.settings);
    return current;
  }
  // The Crew Lab hand-off is Chinese on every page.
  if (type === 'crew') return inLanguage('zh', () => analyze(book, a.settings));
  if (type === 'product') {
    const r = same(current, a.settings) ? current : analyze(book, a.settings);
    const result = productDetail(book, r, a.sku);
    if (!result)
      throw Error(
        L(
          '在所选市场和日期之前找不到这件商品。',
          'This product does not appear in the chosen market up to that date.',
        ),
      );
    const idx = book.products.findIndex((s) => s.id === a.sku);
    const entries = [];
    for (const d of book.days) {
      if (d.date < r.start || d.date > r.end) continue;
      for (const [p, b, m, units, amount] of d.rows)
        if (p === idx && (!r.market || book.markets[m] === r.market)) {
          entries.push({ day: d.date, receipt: b + 1, market: book.markets[m], amount, units });
        }
    }
    return {
      ...result,
      coverage: r.coverage,
      entries: entries.sort((a, b) => b.day.localeCompare(a.day) || a.receipt - b.receipt),
    };
  }
  if (type === 'ask') {
    const result = await runOps({ book, settings: a.settings, question: a.question, focus: a.focus, model });
    if (result.status === 'ok' && !same(current, result.settings)) {
      current = analyze(book, result.settings);
      return { result, report: current };
    }
    return { result };
  }
  if (type === 'file') {
    pending = null;
    tables = await openTables(new Uint8Array(a.buffer), a.name);
    if (!tables.length)
      throw Error(L('没有找到包含明细的工作表。', 'No sheet with transaction lines was found.'));
    return preview();
  }
  if (type === 'sheet') return preview(a.index);
  if (type === 'inspect') {
    pending = makeBook(tables[a.index].data, a);
    const { quality, stats, problems, book: incoming } = pending;
    const dates = new Set(book.days.map((d) => d.date));
    const overlap = incoming.days.filter((d) => dates.has(d.date)).map((d) => d.date);
    const emptyOverlap = quality.emptyDates.filter((d) => dates.has(d));
    const partialOverlap = quality.partialDates.filter(
      (d) => dates.has(d) && !book.quality.partialDates?.includes(d),
    );
    return {
      quality,
      stats,
      problems,
      overlap,
      emptyOverlap,
      partialOverlap,
      allowMerge: !source.public && book.currency === a.currency,
      examples: incoming.days
        .slice(0, 2)
        .flatMap((day) =>
          day.rows
            .slice(0, 2)
            .map(([p, , m, q, v]) => [
              day.date,
              incoming.products[p].id,
              incoming.products[p].name,
              incoming.markets[m],
              q,
              v,
            ]),
        )
        .slice(0, 3),
    };
  }
  if (type === 'discard') {
    pending = null;
    tables = null;
    return null;
  }
  if (type === 'commit') {
    if (!pending || (!pending.stats.rows && !(a.merge && a.clearEmpty)))
      throw Error(L('没有可用交易记录。', 'There are no usable transactions.'));
    if (pending.quality.excluded.invalid && !a.skip)
      throw Error(L('请先确认如何处理无效行。', 'Decide first what to do with the invalid rows.'));
    if (a.merge && source.public)
      throw Error(L('请先切换到自己的商品表。', 'Switch to your own sales table first.'));
    if (a.merge && pending.quality.excluded.invalid)
      throw Error(
        L(
          '存在无效行，禁止用不完整的报表覆盖旧日期。',
          'There are invalid rows, so an incomplete report cannot replace earlier dates.',
        ),
      );
    const updated = a.merge ? mergeDays(book, pending.book, a.clearEmpty) : pending.book;
    const next = {
      book: updated,
      source: {
        id: a.merge ? source.id : crypto.randomUUID(),
        label: a.merge ? source.label : a.label || L('我的店铺', 'My shop'),
        public: false,
        saved: !!a.remember,
      },
    };
    if (a.remember) await storage('put', next);
    else if (source.saved) await storage('clear');
    previous = source.public ? null : { book, source, settings: scope(current) };
    tables = null;
    pending = null;
    return select(next, { span: updated.days.length === 1 ? 1 : 7 });
  }
  if (type === 'undo' && previous) {
    const next = previous;
    if (next.source.saved) await storage('put', { book: next.book, source: next.source });
    else if (source.saved) await storage('clear');
    previous = null;
    return { ...select(next, next.settings), undone: true };
  }
  throw Error(L('未知的工作台操作。', 'Unknown action.'));
}
let queue = Promise.resolve();
self.onmessage = ({ data: { type, payload, id, lang } }) => {
  queue = queue.then(async () => {
    try {
      speak(lang);
      self.postMessage({ id, value: await handle(type, payload) });
    } catch (e) {
      self.postMessage({ id, error: e.message || L('操作没有完成。', 'The action did not finish.') });
    }
  });
};
