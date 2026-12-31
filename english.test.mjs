// The English half: questions, answers and files. Chinese is covered by the other tests.
import test, { afterEach, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { L, inLanguage, noMarket, speak, spoken } from './lang.mjs';
import { readBook } from './retail-node.mjs';
import { runOps } from './ops-agent.mjs';
import { analyze } from './operations.mjs';
import { addAction, brief, csv, exportDays, exportSkus, toCrew, toDaymark } from './report.mjs';
import {
  headersFor,
  makeBook,
  mergeDays,
  openTables,
  sampleCsv,
  sampleCsvEnglish,
} from './retail-import.mjs';
import { runAgent, shortcuts } from './agent.mjs';
import { shop, shopIn } from './shop.mjs';
import { plan } from './planner.mjs';
import { asCsv, audit, codeName } from './tools.mjs';

const book = await readBook();
const chinese = /[\u3400-\u9fff，。、（）「」]/;
beforeEach(() => speak('en'));
afterEach(() => speak('zh'));

// Question, then intent, end date, days and market. One word checks the intent only.
const operations = [
  ['Briefing for the last 7 days', 'overview 2011-12-08 7 -'],
  ['Why did net sales change?', 'compare'],
  ['What was unusual in the last 14 days?', 'anomaly 2011-12-08 14 -'],
  ['Briefing for this period', 'overview'],
  ['Top 3 products by units this period', 'ranking'],
  ['Reversals in this period', 'credit'],
  ['Briefing for 2011-12-05', 'overview 2011-12-05 1 -'],
  ['Reversals on 2011-12-05', 'credit 2011-12-05 1 -'],
  ['Which three things should I do first?', 'actions'],
  ['Which products fell the most?', 'ranking'],
  ['Changes by country', 'market'],
  ['Break down the change in net sales', 'compare'],
  ['Which products have the most reversals?', 'credit'],
  ['What should I check next?', 'actions'],
  ['How is this product selling?', 'product', { sku: '85123A' }],
  ['Where does this product sell?', 'market', { sku: '85123A' }],
  ['List follow-ups for this product', 'actions', { sku: '85123A' }],
  ['Briefing for France', 'overview 2011-12-08 7 France'],
  ['Top 3 products by units in France', 'ranking 2011-12-08 7 France'],
  ['Top products by net sales in all markets', 'ranking'],
  ['Analyse this product', 'product', { sku: '85123A' }],
  ['In which country did this product fall the most?', 'market', { sku: '85123A' }],
  ['What is this product usually bought with?', 'pair', { sku: '22086' }],
  ['Check its reversals', 'credit', { sku: '85123A' }],
  ['Which products were bought together in the last 28 days?', 'pair 2011-12-08 28 -'],
  ['Top 3 products by units', 'ranking'],
  ['Briefing for all markets', 'overview'],
  ['Analyse SKU 85123A', 'product'],
  ['How often were 22086 and 22910 bought together in the last 28 days?', 'pair 2011-12-08 28 -'],
  ['What should I do first?', 'actions'],
  ['Show me this product', 'product', { sku: '85123A' }],
  ['Check the reversals of this product', 'credit', { sku: '85123A' }],
  ['Which countries have sales?', 'market'],
  ['23843 reversals on 9 December 2011', 'credit 2011-12-09 1 -'],
  ['How many 85123A were sold in the last 7 days?', 'product 2011-12-08 7 -'],
  ['How many units of 85123A sold in the last two weeks?', 'product 2011-12-08 14 -'],
  ['Show us sales in the UK', 'overview 2011-12-08 7 United Kingdom'],
  ['US sales', 'overview 2011-12-08 7 USA'],
  ['Which countries fell the most?', 'market'],
  ['Which market has the highest share of reversals?', 'credit'],
  ['What went wrong last week?', 'anomaly'],
  ['How did we do yesterday?', 'overview 2011-12-07 1 -'],
  ['sales on Dec 8', 'overview 2011-12-08 1 -'],
  ['Compare Dec 2 to Dec 8 with the week before', 'compare 2011-12-08 7 -'],
  ['What is the profit?', 'unsupported'],
  ['Which products are out of stock?', 'unsupported'],
  ['return rate', 'unsupported'],
  ['Who are the top customers?', 'unsupported'],
  ['Refund this order for me', 'unsupported'],
  ['weather', 'unsupported'],
  ['Sales last month', 'clarify'],
  ['December 2011 report', 'clarify'],
  ['Which SKU grew the most?', 'ranking'],
  ['worst sellers', 'ranking'],
  ['new products this week', 'ranking'],
  ['Show transactions in Germany', 'overview 2011-12-08 7 Germany'],
  ['How big was the largest order?', 'anomaly'],
  ['Amount-only reversals', 'credit'],
  ['What about France?', 'ranking 2011-12-08 7 France', { intent: 'ranking', filter: '净额 下滑 前3' }],
  ['and 14 days?', 'product 2011-12-08 14 -', { intent: 'product', sku: '85123A' }],
  ['Atlantis sales', 'overview'],
  ['Sales in Mexico', 'clarify'],
  ['previous period', 'overview 2011-12-01 7 -'],
  ['the day before yesterday', 'overview 2011-12-06 1 -'],
  ['How did REGENCY CAKESTAND 3 TIER do?', 'product'],
  ['what is the meaning of life', 'clarify'],
  ['Hello', 'clarify'],
  ['Is the business growing?', 'compare'],
  ['orders in may', 'overview'],
  ['14-day briefing for Norway', 'overview 2011-12-08 14 Norway'],
  ['forecast next week', 'clarify'],
  ['How does today compare with yesterday?', 'compare 2011-12-08 1 -'],
  ['How is it selling?', 'product', { sku: '85123A' }],
  ['What sells with 22086?', 'pair'],
  ['average order value by country', 'market'],
  ['Top five countries by orders', 'market'],
];
test('English questions about the desk reach the right tool, period and market', async () => {
  for (const [question, want, focus] of operations) {
    const r = await runOps({ book, settings: {}, question, focus });
    const s = r.settings;
    const intent = r.status === 'clarify' && r.intent !== 'unsupported' ? 'clarify' : r.intent;
    const got = [intent, s.end, s.span, s.market || '-'].join(' ');
    assert.equal(want.includes(' ') ? got : intent, want, question);
    // The carried filter and the kinds of signals are keys, not text.
    const shown = [r.title, r.summary, r.note, ...r.lines.map((x) => x.text), ...(r.suggestions || [])];
    for (const t of r.trace) shown.push(t.name, t.summary);
    for (const t of r.tasks || []) shown.push(t.title, t.detail, t.action);
    for (const text of shown.filter(Boolean)) assert.doesNotMatch(text, chinese, question);
  }
});

const spending = [
  ['I have 1200 to spend tomorrow. How should I split it?', 'allocate', { budget: 1200 }],
  ['Split a budget of 800 and keep 3 units of each', 'allocate', { budget: 800, reserve: 3 }],
  ['What changes from a budget of 1170 to 1200?', 'compare', { from: 1170, budget: 1200 }],
  ['Is it worth spending 500 more?', 'compare', { from: 1200, budget: 1700 }],
  ['What if I spend 500 less?', 'compare', { budget: 700 }],
  ['Cut the budget by 200', 'compare', { budget: 1000 }],
  ['Compare 800 and 1200', 'compare', { from: 800, budget: 1200 }],
  ['If each product gets 5 more units, which one comes first?', 'stock', { qty: 5 }],
  ['Which product should I restock first?', 'stock', { qty: 5 }],
  ['Restock 10 units of the tent', 'stock', { qty: 10, id: 'TENT2' }],
  ['What are the risks in the shop?', 'audit'],
  ['Which products are out of stock?', 'audit'],
  ['Which product has the highest return rate?', 'audit'],
  ['Which products lose money?', 'audit'],
  ['Why this spend for PACK18?', 'explain', { id: 'PACK18' }],
  ['Why are there no ads for the folding chair?', 'explain', { id: 'CHAIR' }],
  ["Why don't we advertise the stove?", 'explain', { id: 'STOVE' }],
  ['Write two titles for PACK18', 'copy', { id: 'PACK18' }],
  ['Draft titles for the lantern about its charging port', 'copy', { id: 'LAMP2' }],
  ['Test the current plan on held-out samples', 'audit'],
  ['Backpack: 330 or 520?', 'explain', { id: 'PACK18' }],
  ['What does it cost to ship the mug?', 'explain', { id: 'MUG45' }],
  ['Plan again more cautiously', 'allocate'],
  ['hello', 'unknown'],
  ['What is the weather?', 'unknown'],
  ['Who are you?', 'unknown'],
  ['Email my customers a coupon', 'unknown'],
  ['Spend ¥1,500 on ads', 'allocate', { budget: 1500 }],
  ['tent or poncho, which is better?', 'explain'],
  ['Pay attention please', 'unknown'],
  ['Split 99999', 'allocate'],
];
test('English questions about the spend lab give the same figures as Chinese ones', async () => {
  for (const [question, intent, args = {}] of spending) {
    const r = await runAgent({ shop: shopIn('en'), question, settings: {} });
    assert.equal(r.intent, intent, question);
    const got = {
      id: r.focus,
      from: r.comparison?.from,
      budget: r.settings?.budget,
      reserve: r.settings?.reserve,
      qty: r.alternatives?.[0]?.added,
    };
    for (const [key, value] of Object.entries(args)) assert.equal(got[key], value, question + ' · ' + key);
    for (const text of [r.title, r.summary, r.note, ...r.lines.map((x) => x.text)].filter(Boolean))
      assert.doesNotMatch(text, chinese, question);
  }
  assert.equal(plan(shopIn('en'), { budget: 1200 }).profit, plan(shop, { budget: 1200 }).profit);
});

test('every offered follow-up is understood in both languages', async () => {
  for (const lang of ['zh', 'en']) {
    speak(lang);
    for (const budget of [0, 1200, 50000])
      for (const question of shortcuts(shopIn(lang), { budget }, 'MUG45')) {
        const r = await runAgent({ shop: shopIn(lang), question, settings: { budget } });
        assert.equal(r.status, 'ok', question);
      }
    const first = await runOps({ book, question: L('生成经营简报', 'Briefing for this period') });
    for (const question of first.suggestions) {
      const r = await runOps({ book, question, settings: first.settings, focus: first.focus });
      assert.equal(r.status, 'ok', question);
    }
  }
});

test('Chinese is the default and a borrowed language is handed back', () => {
  speak('zh');
  assert.equal(L('中', 'en'), '中');
  assert.equal(
    inLanguage('en', () => spoken()),
    'en',
  );
  assert.throws(() =>
    inLanguage('en', () => {
      throw Error('x');
    }),
  );
  assert.equal(spoken(), 'zh');
  assert.equal(speak('fr'), 'zh');
});

test('briefing and tables are English, with the same amounts', () => {
  const r = analyze(book);
  const zh = inLanguage('zh', () => [
    brief(analyze(book), 'x'),
    exportSkus(analyze(book)),
    exportDays(analyze(book)),
  ]);
  const en = [brief(r, 'x'), exportSkus(r), exportDays(r)];
  const amounts = (text) => (text.match(/£[\d,]+\.\d\d/g) || []).sort();
  en.forEach((text, i) => {
    assert.doesNotMatch(text, chinese);
    assert.deepEqual(amounts(text), amounts(zh[i]));
  });
  assert.doesNotMatch(asCsv(plan(shopIn('en'), { budget: 1200 })), chinese);
  for (const f of audit(shopIn('en'), plan(shopIn('en'), { budget: 1200 })))
    assert.doesNotMatch(f.detail + codeName(f.code), chinese);
  assert.match(csv([['=1']]), /'=1/);
});

test('files for other tools keep the format those tools read', () => {
  const r = analyze(book);
  const tasks = addAction([], { ...r.signals[0], severity: 'high' }, r, '2026-01-01');
  assert.match(toDaymark(tasks), /#重要/);
  const pack = JSON.stringify(
    toCrew(
      inLanguage('zh', () => analyze(book)),
      'x',
      tasks,
    ),
  );
  assert.match(pack, chinese);
  assert.equal(spoken(), 'en');
});

test('the English sample imports by itself and merges with a Chinese ledger', async () => {
  const load = async (text) => {
    const [{ data }] = await openTables(new TextEncoder().encode(text), 'sales.csv');
    return makeBook(data, { ...headersFor(data), currency: 'GBP' });
  };
  const en = await load(sampleCsvEnglish);
  const zh = await load(sampleCsv);
  assert.deepEqual(en.stats, zh.stats);
  assert.equal(en.stats.rows, 3);
  // Rows without a market are labelled in the language of the import, and still meet.
  const later = (await load(sampleCsvEnglish.replaceAll('Leeds', ''))).book;
  const earlier = (
    await inLanguage('zh', () => load(sampleCsv.replaceAll('上海', '').replaceAll('2026-', '2025-')))
  ).book;
  assert.ok(noMarket.includes(later.markets[0]));
  assert.equal(mergeDays(earlier, later).markets.length, 1);
});
