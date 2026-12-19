import test from 'node:test';
import assert from 'node:assert/strict';
import { run } from './check.mjs';

const login = 'https://login.microsoftonline.com/';
const arm = 'https://management.azure.com/';
const example = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
const publicCloud = {
  name: 'AzureCloud', resourceManager: arm, graph: 'https://graph.windows.net/',
  authentication: { loginEndpoint: login, audiences: [arm] },
};
function oidc(tenant = 'organizations') {
  return {
    issuer: login + (tenant === 'organizations' ? '{tenantid}' : tenant) + '/v2.0',
    authorization_endpoint: login + tenant + '/oauth2/v2.0/authorize',
    token_endpoint: login + tenant + '/oauth2/v2.0/token',
    msgraph_host: 'graph.microsoft.com',
    userinfo_endpoint: 'https://graph.microsoft.com/oidc/userinfo',
    response_types_supported: ['code'], scopes_supported: ['openid'],
  };
}

async function simulate(args = [], clouds = [publicCloud], discovery = oidc()) {
  const lines = [];
  const requests = [];
  const status = await run(args, {
    log: line => lines.push(line),
    fetchImpl: async (url, init) => {
      requests.push({ url, init });
      const value = url.startsWith(arm) ? clouds : discovery;
      if (value instanceof Error) throw value;
      return value instanceof Response ? value : Response.json(value);
    },
  });
  return { status, requests, output: lines.join('\n') };
}

test('只读取两个公开端点，不发送凭据或跟随重定向', async () => {
  const { status, requests, output } = await simulate([], [{ name: 'AzureChinaCloud' }, publicCloud]);
  assert.equal(status, 0);
  assert.equal(output.match(/通过/g).length, 7);
  assert.deepEqual(requests.map(r => r.url), [
    arm + 'metadata/endpoints?api-version=2019-05-01',
    login + 'organizations/v2.0/.well-known/openid-configuration',
  ]);
  for (const { init } of requests) {
    assert.equal(init.method, 'GET');
    assert.equal(init.credentials, 'omit');
    assert.equal(init.redirect, 'manual');
    assert.deepEqual(init.headers, { Accept: 'application/json' });
    assert.ok(init.signal instanceof AbortSignal);
  }
});

test('按 GUID 核对租户范围，输出隐藏标识', async () => {
  const args = ['--tenant', example.toUpperCase()];
  const ok = await simulate(args, undefined, oidc(example));
  assert.equal(ok.status, 0);
  assert.equal(ok.requests[1].url, login + example + '/v2.0/.well-known/openid-configuration');
  const bad = await simulate(args);
  assert.equal(bad.status, 1);
  assert.match(bad.output, /失败.*签发者/);
  assert.doesNotMatch(ok.output + bad.output, /aaaaaaaa/i);
});

test('拒绝错误参数，帮助与输入错误不会发出请求', async () => {
  for (const args of [['--tenant'], ['--tenant', 'private/../'], ['--tenant', example, 'private']]) {
    const { requests, status, output } = await simulate(args);
    assert.equal(status, 2);
    assert.equal(requests.length, 0);
    assert.doesNotMatch(output, /private/);
  }
  assert.equal((await simulate(['--help'])).requests.length, 0);
});

test('报告登录和 Graph 端点不一致，不访问返回值中的链接', async () => {
  const url = 'https://example.invalid/private';
  const bad = await simulate([], [{ ...publicCloud, authentication: { loginEndpoint: url } }],
    { ...oidc(), token_endpoint: url, userinfo_endpoint: url, scopes_supported: [] });
  assert.equal(bad.status, 1);
  assert.equal(bad.requests.length, 2);
  assert.match(bad.output, /失败.*登录主机/);
  assert.match(bad.output, /失败.*令牌端点/);
  assert.match(bad.output, /失败.*Graph/);
  assert.match(bad.output, /失败.*openid/);
  assert.doesNotMatch(bad.output, /private/);
  assert.equal((await simulate([], null, null)).status, 1);
});

test('网络、重定向和格式错误不泄露正文，另一项检查可以继续', async () => {
  const one = await simulate([], new Error('private'));
  assert.equal(one.status, 1);
  assert.match(one.output, /通过.*授权端点/);
  const both = await simulate([], Response.redirect('https://example.invalid/private'),
    new Response('private'));
  assert.equal(both.status, 1);
  assert.match(both.output, /HTTP 302/);
  assert.match(both.output, /JSON/);
  assert.doesNotMatch(one.output + both.output, /private/);
});
