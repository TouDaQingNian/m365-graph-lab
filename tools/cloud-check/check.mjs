import { pathToFileURL } from 'node:url';

const arm = 'https://management.azure.com';
const login = 'https://login.microsoftonline.com';
const guid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const usage = '用法：node tools/cloud-check/check.mjs [--tenant 租户GUID]';

async function readMetadata(url, fetchImpl) {
  const signal = AbortSignal.timeout(12000);
  try {
    const response = await fetchImpl(url, {
      method: 'GET', redirect: 'manual', credentials: 'omit',
      headers: { Accept: 'application/json' }, signal,
    });
    if (!response.ok) {
      await response.body?.cancel();
      return { error: 'HTTP ' + response.status };
    }
    const data = await response.json();
    return { data };
  } catch (error) {
    if (signal.aborted) return { error: '读取超时' };
    if (error instanceof SyntaxError) return { error: '响应不是有效的 JSON' };
    return { error: '网络请求失败，请检查连接和代理' };
  }
}

// Compare returned metadata to fixed public-cloud endpoints. Never follow
// URLs from either response or print the request, tenant or raw error.
export async function run(args, { fetchImpl = globalThis.fetch, log = console.log } = {}) {
  if (args.length === 1 && args[0] === '--help') {
    log(usage);
    return 0;
  }
  if (args.length && !(args.length === 2 && args[0] === '--tenant' && guid.test(args[1]))) {
    log(usage);
    return 2;
  }
  const tenant = args[1]?.toLowerCase() ?? 'organizations';
  const authority = login + '/' + tenant;
  const [clouds, discovery] = await Promise.all([
    readMetadata(arm + '/metadata/endpoints?api-version=2019-05-01', fetchImpl),
    readMetadata(authority + '/v2.0/.well-known/openid-configuration', fetchImpl),
  ]);

  let failed = false;
  function check(ok, label) {
    if (!ok) failed = true;
    log((ok ? '[通过] ' : '[失败] ') + label);
  }
  if (clouds.error) {
    check(false, 'Azure Resource Manager 元数据获取失败，' + clouds.error);
  } else {
    const cloud = Array.isArray(clouds.data) && clouds.data.find(c => c?.name === 'AzureCloud');
    const auth = cloud?.authentication;
    check(cloud?.resourceManager === arm + '/' && Array.isArray(auth?.audiences) &&
      auth.audiences.includes(arm + '/'), 'AzureCloud 管理端点和令牌受众');
    check(auth?.loginEndpoint === login + '/', 'AzureCloud 登录主机 login.microsoftonline.com');
  }
  if (discovery.error) {
    check(false, 'Microsoft Entra 登录配置获取失败，' + discovery.error);
  } else {
    const oidc = discovery.data;
    const issuer = tenant === 'organizations' ? login + '/{tenantid}' : authority;
    check(oidc?.issuer === issuer + '/v2.0', 'Entra 签发者与所选租户范围');
    check(oidc?.authorization_endpoint === authority + '/oauth2/v2.0/authorize',
      'OAuth 2.0 授权端点');
    check(oidc?.token_endpoint === authority + '/oauth2/v2.0/token', 'OAuth 2.0 令牌端点');
    check(oidc?.msgraph_host === 'graph.microsoft.com' &&
      oidc.userinfo_endpoint === 'https://graph.microsoft.com/oidc/userinfo',
      'Microsoft Graph 主机和 UserInfo 端点');
    check(Array.isArray(oidc?.response_types_supported) && oidc.response_types_supported.includes('code') &&
      Array.isArray(oidc?.scopes_supported) && oidc.scopes_supported.includes('openid'),
      '登录配置支持授权码和 openid 范围');
  }
  return failed ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await run(process.argv.slice(2));
}
