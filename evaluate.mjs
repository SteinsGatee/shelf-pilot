import { readFile } from 'node:fs/promises';
import { loadModel } from './model.mjs';
import { shop } from './shop.mjs';
import { interpret, labels, reconcile } from './language.mjs';
import { runAgent } from './agent.mjs';

const model = process.argv[2] ? await loadModel(process.argv[2]) : null;
try {
  for (const file of ['questions.json', 'acceptance.json']) {
    const questions = JSON.parse(await readFile(new URL(file, import.meta.url)));
    const report = Object.entries(labels).map(([id, title]) => ({
      id,
      title,
      n: 0,
      browser: 0,
      ...(model ? { gguf: 0, hybrid: 0 } : {}),
    }));
    const misses = [];
    let exact = 0;
    for (const { intent, query, ...want } of questions) {
      const row = report.find((r) => r.id === intent);
      row.n++;
      const parse = interpret(query, shop);
      const actual = parse.intent;
      if (actual === intent) row.browser++;
      else misses.push({ engine: 'browser', query, intent, actual });
      if (model) {
        const llm = await model.route(query);
        const hybrid = reconcile(parse, llm);
        if (llm === intent) row.gguf++;
        if (hybrid === intent) row.hybrid++;
        else misses.push({ engine: 'hybrid', query, intent, actual: hybrid });
      }
      const result = await runAgent({ shop, question: query });
      const got = {
        id: result.focus,
        from: result.comparison?.from,
        budget: result.settings?.budget,
        qty: result.alternatives?.[0]?.added,
        reserve: result.settings?.reserve,
      };
      const keys = Object.keys(want);
      const wrong = keys.filter((key) => want[key] !== got[key]);
      if (wrong.length)
        misses.push({
          engine: 'arguments',
          query,
          intent: JSON.stringify(want),
          actual: JSON.stringify(Object.fromEntries(keys.map((k) => [k, got[k]]))),
        });
      if (actual === intent && !wrong.length && (intent === 'unknown' || result.status === 'ok')) exact++;
    }
    console.log(file, model?.name || '浏览器轻量模型');
    console.table(report);
    for (const name of ['browser', ...(model ? ['gguf', 'hybrid'] : [])]) {
      console.log(
        name,
        report.reduce((n, r) => n + r[name], 0),
        '/',
        questions.length,
      );
    }
    console.log('Browser + expected arguments', exact, '/', questions.length);
    if (misses.length) console.table(misses);
  }
} finally {
  if (model) await model.close();
}
