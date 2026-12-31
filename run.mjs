// node run.mjs "为什么不投折叠椅？" [shop.json|-] [model.gguf] [--lang en]
import { readFile } from 'node:fs/promises';
import { L, speak } from './lang.mjs';
import { shopIn } from './shop.mjs';
import { loadModel } from './model.mjs';
import { runAgent } from './agent.mjs';

const given = process.argv.slice(2);
const at = given.indexOf('--lang');
const lang = speak(at < 0 ? 'zh' : given.splice(at, 2)[1]);
const [question, input, path] = given;
let model;
try {
  if (!question)
    throw Error(
      L(
        '用法：node run.mjs "问题" [商品表.json 或 -] [模型.gguf] [--lang en]',
        'Usage: node run.mjs "question" [products.json or -] [model.gguf] [--lang en]',
      ),
    );
  const shop = input && input !== '-' ? JSON.parse(await readFile(input, 'utf8')) : shopIn(lang);
  model = path ? await loadModel(path) : null;
  console.log(JSON.stringify(await runAgent({ shop, question, model }), null, 2));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  if (model) await model.close();
}
