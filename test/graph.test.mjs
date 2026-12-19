import test from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { createGraphGet, GraphError } from '../lib/graph.mjs';

const base = 'https://graph.microsoft.com/v1.0';
const token = 'test-secret';
const privateText = /test-secret|graph\.microsoft\.com|secretPage|privateText/;

function safeError(code, status = 0) {
  return error => {
    assert.ok(error instanceof GraphError);
    assert.equal(error.status, status);
    assert.equal(error.code, code);
    assert.doesNotMatch(error.stack + JSON.stringify(error), privateText);
    return true;
  };
}

test('仅对许可的资源发送 GET 并保留分页参数', async () => {
  const targets = [
    '/me?$select=assignedPlans',
    '/me/drive/root/delta?$select=id,name',
    base + '/me/drive/root/delta?token=a%2Bb',
    '/me/drive/root/children?$top=200',
    '/me/drive/items/a%23b/children',
    base + '/me/drive/items/01ABC!123/children?$skiptoken=ab%2Fcd%2B%3D',
  ];
  const requests = [];
  const get = createGraphGet(token, {
    fetchImpl: async (url, options) => {
      requests.push(url);
      assert.equal(options.method, 'GET');
      assert.equal(options.redirect, 'manual');
      assert.equal(options.headers.Authorization, 'Bearer ' + token);
      assert.ok(options.signal instanceof AbortSignal);
      return Response.json({ value: [] });
    },
  });
  for (const path of targets) assert.deepEqual(await get(path), { value: [] });
  assert.deepEqual(requests, targets.map(t => t.startsWith('/') ? base + t : t));
});

test('在发请求前拒绝错误的域名、路径、嵌套转义及附加参数', async () => {
  let calls = 0;
  const get = createGraphGet(token, { fetchImpl: () => { calls++; } });
  for (const path of [
    base + '/users', '/me/mailFolders', '/me/drive/root/content', '//example.com/me',
    '/me/drive/root/delta/../../content',
    'http://graph.microsoft.com/v1.0/me', 'https://graph.microsoft.com.attacker.com/v1.0/me',
    'https://user@graph.microsoft.com/v1.0/me', 'https://graph.microsoft.com/beta/me',
    '/me#secretPage', '/me\r\n', '/other/../me', '/me/drive/items/../children',
    '/me/drive/items/%2e%2e/children', '/me/drive/items/a%2Fb/children',
    '/me/drive/items/a%255Cb/children', '/me/drive/items/%/children', null,
  ]) {
    await assert.rejects(get(path), safeError('InvalidPath'));
  }
  await assert.rejects(get('/me', { method: 'POST' }), safeError('InvalidRequest'));
  assert.equal(calls, 0);
  assert.throws(() => createGraphGet(''), safeError('InvalidToken'));
});

test('遵守 Retry-After 并限制重试次数', async () => {
  const waits = [];
  const responses = [
    new Response('', { status: 429, headers: { 'Retry-After': '3' } }),
    new Response('', { status: 503 }),
    new Response('', { status: 503 }),
    new Response('', { status: 429, headers: { 'Retry-After': '120' } }),
    new Response('', { status: 429, headers: { 'Retry-After': new Date(0).toUTCString() } }),
    Response.json({ value: [] }),
  ];
  const get = createGraphGet(token, {
    fetchImpl: async () => responses.shift(),
    sleep: async ms => waits.push(ms),
  });
  await assert.rejects(get('/me'), safeError('HTTP_503', 503));
  assert.deepEqual(waits, [3000, 2000]);
  await assert.rejects(get('/me'), safeError('HTTP_429', 429));
  await get('/me');
  assert.deepEqual(waits, [3000, 2000, 0]);
  assert.equal(responses.length, 0);
});

test('不跟随重定向，错误不包含响应文本、原始异常或令牌', async () => {
  const responses = [
    Response.redirect('https://example.com/secretPage'),
    new Response('privateText', { status: 403 }),
    new Response('privateText'),
  ];
  const get = createGraphGet(token, {
    fetchImpl: async url => {
      if (responses.length) return responses.shift();
      throw new Error(url + token);
    },
  });
  const path = '/me?$skiptoken=secretPage';
  await assert.rejects(get(path), safeError('HTTP_302', 302));
  await assert.rejects(get(path), safeError('HTTP_403', 403));
  await assert.rejects(get(path), safeError('InvalidJson', 200));
  await assert.rejects(get(path), safeError('NetworkError'));
});

test('请求超时会取消网络操作', async () => {
  const get = createGraphGet(token, {
    timeoutMs: 10,
    fetchImpl: (_, { signal }) => delay(3000, null, { signal }),
  });
  await assert.rejects(get('/me'), safeError('Timeout'));
});
