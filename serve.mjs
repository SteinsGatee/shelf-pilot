// Optional local app. Only the public UI modules are served, never models or user files.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { runAgent } from './agent.mjs';
import { loadModel } from './model.mjs';

const model = process.argv[2] ? await loadModel(process.argv[2]) : null;
const host = '127.0.0.1';
const port = 6433;
const origin = 'http://' + host + ':' + port;
const files = new Set([
  'index.html',
  'style.css',
  'workspace.js',
  'agent.mjs',
  'language.mjs',
  'tools.mjs',
  'shop.mjs',
  'planner.mjs',
  'validation.mjs',
  'pilot.worker.mjs',
  'mark.svg',
  'products.svg',
]);
const contentTypes = {
  html: 'text/html',
  css: 'text/css',
  js: 'text/javascript',
  mjs: 'text/javascript',
  svg: 'image/svg+xml',
};
let busy = false;
const server = createServer(async (req, res) => {
  const reply = (code, data, type = 'application/json') => {
    res.writeHead(code, {
      'Content-Type': type + '; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "frame-ancestors 'none'",
    });
    res.end(type === 'application/json' ? JSON.stringify(data) : data);
  };
  if (req.headers.host !== host + ':' + port) return reply(403, { error: '请从终端列出的本机地址访问。' });
  const path = req.url.split('?')[0];
  if (req.method === 'GET') {
    const file = path === '/' ? 'index.html' : path.slice(1);
    if (!files.has(file)) return reply(404, { error: '没有这个资源。' });
    try {
      let body = await readFile(new URL(file, import.meta.url));
      if (model && file === 'index.html')
        body = body
          .toString()
          .replace('name="pilot-engine" content="browser"', 'name="pilot-engine" content="gguf"');
      return reply(200, body, contentTypes[file.split('.').at(-1)]);
    } catch {
      return reply(404, { error: '缺少文件 ' + file });
    }
  }
  if (req.method !== 'POST' || path !== '/run' || !model) return reply(404, { error: '请先加载本地 GGUF。' });
  if (req.headers.origin !== origin || req.headers['content-type'] !== 'application/json')
    return reply(403, { error: '只接受本机页面的请求。' });
  if (busy) return reply(409, { error: '正在完成上一项任务。' });
  busy = true;
  try {
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > 5 * 1024 * 1024) return reply(413, { error: '单次请求不能超过 5 MB。' });
      chunks.push(chunk);
    }
    const { shop, settings, question, focus } = JSON.parse(Buffer.concat(chunks).toString());
    const result = await runAgent({ shop, settings, question, focus, model });
    return reply(200, result);
  } catch (e) {
    return reply(400, { error: e.message });
  } finally {
    busy = false;
  }
});
server.listen(port, host, () =>
  console.log('Shelf Pilot · ' + (model?.name || '浏览器轻量模型') + ' · ' + origin),
);
process.once('SIGINT', () => {
  server.close(async () => {
    if (model) await model.close();
  });
});
