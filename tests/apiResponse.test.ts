import test from 'node:test';
import assert from 'node:assert/strict';
import { readJsonResponse } from '../src/lib/api.ts';

test('readJsonResponse parses a valid JSON response', async () => {
  const response = new Response(JSON.stringify({ ok: true }), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
  assert.deepEqual(await readJsonResponse(response, 'Test API'), { ok: true });
});

test('readJsonResponse reports an empty API body with endpoint context', async () => {
  const response = new Response('', {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
  await assert.rejects(
    readJsonResponse(response, 'Egress API status endpoint'),
    /empty response.*Egress API function/i,
  );
});

test('readJsonResponse reports an SPA HTML response as a routing error', async () => {
  const response = new Response('<!doctype html><html><body>App</body></html>', {
    status: 200,
    headers: { 'content-type': 'text/html' },
  });
  await assert.rejects(
    readJsonResponse(response, 'CoinGecko API proxy'),
    /non-JSON response.*rewritten to the frontend/i,
  );
});
