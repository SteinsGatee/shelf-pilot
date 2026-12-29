// node run.mjs "为什么不投折叠椅？" [shop.json|-] [model.gguf]
import { readFile } from 'node:fs/promises';
import { shop as example } from './shop.mjs';
import { loadModel } from './model.mjs';
import { runAgent } from './agent.mjs';

const [question, input, path] = process.argv.slice(2);
let model;
try {
  if (!question) throw Error('用法：node run.mjs "问题" [商品表.json 或 -] [模型.gguf]');
  const shop = input && input !== '-' ? JSON.parse(await readFile(input, 'utf8')) : example;
  model = path ? await loadModel(path) : null;
  console.log(JSON.stringify(await runAgent({ shop, question, model }), null, 2));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  if (model) await model.close();
}
