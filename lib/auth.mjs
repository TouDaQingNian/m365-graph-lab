import { PublicClientApplication } from '@azure/msal-node';
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { join } from 'node:path';
import { windowsCache } from './cache.mjs';

const guid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const scopes = ['https://graph.microsoft.com/User.Read', 'https://graph.microsoft.com/Files.Read'];

export function validateConfig(config) {
  if (!guid.test(config?.clientId) || !guid.test(config?.tenantId) ||
      typeof config?.user !== 'string' || !/^[^@\s]+@[^@\s]+$/.test(config.user)) {
    throw new Error('invalid_config');
  }
  return config;
}

// Let the operator choose the browser. Only a temporary loopback address appears in the terminal.
export async function loginLink(url, announce = console.log) {
  const target = new URL(url);
  if (target.origin !== 'https://login.microsoftonline.com' || target.username || target.password)
    throw new Error('invalid_authority');
  const path = '/' + randomUUID();
  const server = createServer((req, res) => {
    res.setHeader('Connection', 'close');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Referrer-Policy', 'no-referrer');
    if (req.method !== 'GET' || req.url !== path || req.headers.host !== address) {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(302, { Location: target.href }).end();
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = '127.0.0.1:' + server.address().port;
  announce('http://' + address + path);
  return () => {
    server.close();
    server.closeAllConnections();
    server.unref();
  };
}

export async function signIn(config, { remember=false, silent=false } = {}) {
  const { tenantId, clientId, user } = validateConfig(config);
  if ((remember || silent) && !process.env.LOCALAPPDATA) throw new Error('cache_unavailable');
  const cachePlugin = remember || silent
    ? windowsCache(join(process.env.LOCALAPPDATA,'M365DriveInsights','auth'),clientId)
    : undefined;
  const app = new PublicClientApplication({
    auth: { clientId, authority: 'https://login.microsoftonline.com/' + tenantId },
    ...(silent ? { cache: { cachePlugin } } : {})
  });
  let close;
  try {
    let account;
    if (silent) {
      const accounts = await app.getTokenCache().getAllAccounts();
      account = accounts.find(a => a.tenantId.toLowerCase() === tenantId.toLowerCase() &&
        a.username.toLowerCase() === user.toLowerCase());
      if (!account) throw new Error('login_required');
    }
    const result = silent ? await app.acquireTokenSilent({scopes,account}) : await app.acquireTokenInteractive({
      scopes,
      loginHint: user,
      async openBrowser(url) {
        console.log('请在本机浏览器中打开下方一次性登录入口，核对账号和只读权限。');
        close = await loginLink(url);
      },
      successTemplate: '<!doctype html><meta charset="utf-8"><title>Drive Insights</title><h2>已收到微软登录响应</h2><p>请回到本机终端查看分析结果。可关闭此页。</p>',
      errorTemplate: '<!doctype html><meta charset="utf-8"><title>Drive Insights</title><p>本次未完成授权，请回到终端。</p>'
    });
    if (result.tenantId?.toLowerCase() !== tenantId.toLowerCase() || !result.accessToken) {
      throw new Error('account_mismatch');
    }
    return {
      accessToken: result.accessToken,
      // On the initial sign-in, persist only after /me confirms the configured user.
      onVerified: remember && !silent
        ? () => cachePlugin.afterCacheAccess({cacheHasChanged:true, tokenCache:app.getTokenCache()})
        : undefined
    };
  } finally {
    close?.();
  }
}
