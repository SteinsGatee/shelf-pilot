import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const client = new Client({ name: 'shelf-pilot-test', version: '1.0.0' });
const transport = new StdioClientTransport({
  command: process.execPath,
  args: [fileURLToPath(new URL('mcp.mjs', import.meta.url))],
});
await client.connect(transport);
try {
  const { tools } = await client.listTools();
  assert.equal(tools.length, 6);
  assert.ok(tools.every((t) => t.annotations.readOnlyHint && !t.annotations.openWorldHint));
  const get = async (name, args = {}) => {
    const res = await client.callTool({ name, arguments: args });
    assert.ok(!res.isError, JSON.stringify(res.content).slice(0, 250));
    assert.ok(!/InvoiceNo|CustomerID|customer_id/.test(JSON.stringify(res)));
    console.log(name, 'ok');
    return res.structuredContent;
  };
  const summary = await get('store_summary');
  assert.equal(summary.current.net, 36171298);
  assert.equal(summary.current.orders, 651);
  assert.equal((await get('inspect_sku', { sku: '23843', end: '2011-12-09', span: 1 })).current.credit, 16846960);
  assert.equal((await get('basket_pairs', { top: 1 })).pairs[0].count, 48);
  assert.equal((await get('rank_items', { metric: 'decline', top: 1 })).rows[0].id, '22470');
  assert.ok((await get('review_signals')).signals.length);
  assert.equal((await get('ask_store', { question: '给我经营简报' })).status, 'ok');
  assert.ok((await client.callTool({ name: 'store_summary', arguments: { span: 3 } })).isError);
  const fail = await client.callTool({ name: 'store_summary', arguments: { path: '/unexpected' } });
  assert.ok(fail.isError, 'arbitrary file parameters must be rejected');
  console.log('invalid span and file argument rejected');
} finally {
  await client.close();
}
