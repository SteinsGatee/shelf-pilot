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
  'retail.pack',
  'operations.mjs',
  'ops-agent.mjs',
  'ops-language.mjs',
  'retail-import.mjs',
  'ops.worker.mjs',
  'xlsx-reader.js',
  'report.mjs',
  'desk.css',
]);
const contentTypes = {
  html: 'text/html',
  css: 'text/css',
  js: 'text/javascript',
  mjs: 'text/javascript',
  svg: 'image/svg+xml',
  pack: 'application/octet-stream',
};
// One sequence is shared by the dashboard and the separate simulation tab.
let lastOperation = Promise.resolve();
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
  if (req.method === 'GET' || req.method === 'HEAD') {
    if (path === '/engine') return reply(200, { name: model?.name ?? null });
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
  if (req.method !== 'POST' || !['/run', '/choose'].includes(path) || !model)
    return reply(404, { error: '请先加载本地 GGUF。' });
  if (req.headers.origin !== origin || req.headers['content-type'] !== 'application/json')
    return reply(403, { error: '只接受本机页面的请求。' });
  let release;
  try {
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > 5 * 1024 * 1024) return reply(413, { error: '单次请求不能超过 5 MB。' });
      chunks.push(chunk);
    }
    const input = JSON.parse(Buffer.concat(chunks).toString());
    const previous = lastOperation;
    lastOperation = new Promise((done) => {
      release = done;
    });
    await previous;
    if (res.destroyed) return;
    if (path === '/choose') {
      const { instruction, question, choices } = input;
      if (
        size > 24000 ||
        typeof question !== 'string' ||
        typeof instruction !== 'string' ||
        !choices ||
        Array.isArray(choices) ||
        typeof choices !== 'object' ||
        Object.keys(choices).length < 1 ||
        Object.keys(choices).length > 12 ||
        !Object.values(choices).every((v) => typeof v === 'string')
      )
        return reply(400, { error: '工具选项格式有误。' });
      const before = model.tokens;
      const choice = await model.choose(instruction, question, choices);
      return reply(200, { choice, tokens: model.tokens - before });
    }
    const { shop, settings, question, focus } = input;
    const result = await runAgent({ shop, settings, question, focus, model });
    return reply(200, result);
  } catch (e) {
    return reply(400, { error: e.message });
  } finally {
    release?.();
  }
});
server.listen(port, host, () =>
  console.log('Shelf Pilot · ' + (model?.name || '浏览器轻量模型') + ' · ' + origin),
);
process.once('SIGINT', () => {
  server.close(async () => {
    await lastOperation;
    if (model) await model.close();
  });
});
