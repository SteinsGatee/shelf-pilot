import { readBook } from './retail-node.mjs';
import { analyze } from './operations.mjs';
import { runOps } from './ops-agent.mjs';
import { brief, exportDays, exportSkus } from './report.mjs';
import { loadModel } from './model.mjs';
import { L, speak } from './lang.mjs';
import { parseArgs } from 'node:util';

try {
  const { values } = parseArgs({
    options: {
      file: { type: 'string' },
      currency: { type: 'string' },
      end: { type: 'string' },
      span: { type: 'string' },
      market: { type: 'string' },
      ask: { type: 'string' },
      model: { type: 'string' },
      export: { type: 'string' },
      lang: { type: 'string' },
      help: { type: 'boolean' },
    },
  });
  if (values.lang) speak(values.lang);
  if (values.help) {
    console.log(
      L(
        'node daily.mjs [--file 明细.xlsx --currency CNY] [--end YYYY-MM-DD] [--span 1|7|14|28] [--market France] [--export sku|days] [--ask "问题" [--model 本机.gguf]] [--lang en]',
        'node daily.mjs [--file sales.xlsx --currency GBP] [--end YYYY-MM-DD] [--span 1|7|14|28] [--market France] [--export sku|days] [--ask "question" [--model local.gguf]] [--lang en]',
      ),
    );
  } else {
    if (values.model && !values.ask)
      throw Error(L('--model 仅用于 --ask 问答。', '--model only works with --ask.'));
    if (values.ask && values.export)
      throw Error(L('请分别执行问答与导出。', 'Ask a question and export in separate runs.'));
    const book = await readBook(values.file, values.currency);
    const settings = {
      end: values.end,
      span: values.span === undefined ? 7 : Number(values.span),
      market: values.market || null,
    };
    if (values.ask) {
      const model = values.model ? await loadModel(values.model) : null;
      try {
        console.log(JSON.stringify(await runOps({ book, settings, model, question: values.ask }), null, 2));
      } finally {
        if (model) await model.close();
      }
    } else {
      const r = analyze(book, settings);
      if (values.export === 'sku') process.stdout.write(exportSkus(r));
      else if (values.export === 'days') process.stdout.write(exportDays(r));
      else if (values.export)
        throw Error(L('导出类型只支持 sku 或 days。', 'The export type is either sku or days.'));
      else process.stdout.write(brief(r, book.quality.source));
    }
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
