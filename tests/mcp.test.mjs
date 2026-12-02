import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

test('MCP supports omitted quota arguments and the deployed chat contract', async () => {
  const requests = [];
  const api = createServer(async (req, res) => {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const body = raw ? JSON.parse(raw) : undefined;
    requests.push({ path: req.url, body, auth: req.headers.authorization });
    res.setHeader('Content-Type', 'application/json');
    if (req.url === '/api/billing/balance') {
      res.end(JSON.stringify({ tier: 'pro', monthlyQuota: 500, reviewsUsedThisPeriod: 1, reviewsRemainingThisPeriod: 499 }));
    } else if (req.url === '/api/ide/chat') {
      // Reproduce the deployed API's rejection of missing model metadata.
      res.statusCode = body.model ? 200 : 500;
      res.end(JSON.stringify(body.model ? { reply: 'Use a numeric comparator.' } : { error: 'Undefined model' }));
    } else {
      res.statusCode = 404;
      res.end('{}');
    }
  });
  await new Promise(resolve => api.listen(0, '127.0.0.1', resolve));
  const client = new Client({ name: 'regression-test', version: '1.0.0' });
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [fileURLToPath(new URL('../dist/index.js', import.meta.url))],
    env: { ...process.env, CODEPEEL_TOKEN: 'cpk_test', CODEPEEL_API_URL: `http://127.0.0.1:${api.address().port}/api` },
    stderr: 'pipe',
  });
  try {
    await client.connect(transport);
    const quota = await client.callTool({ name: 'check_credits' });
    assert.notEqual(quota.isError, true);
    assert.match(quota.content[0].text, /499 reviews/);
    const answer = await client.callTool({ name: 'ask_codepeel', arguments: { question: 'How do I sort numbers?' } });
    assert.notEqual(answer.isError, true);
    assert.match(answer.content[0].text, /numeric comparator/);
    const chat = requests.find(request => request.path === '/api/ide/chat');
    assert.equal(chat.body.model, 'gemini-3.5-flash-lite');
    assert.equal(chat.body.question, 'How do I sort numbers?');
    assert.equal(chat.body.diff, '');
    assert.ok(requests.every(request => request.auth === 'Bearer cpk_test'));
    const count = requests.length;
    const invalid = await client.callTool({ name: 'ask_codepeel', arguments: { question: '' } });
    assert.equal(invalid.isError, true);
    assert.equal(requests.length, count, 'invalid input must not call the API');
  } finally {
    await client.close();
    await new Promise(resolve => api.close(resolve));
  }
});
