import { setTimeout as delay } from 'node:timers/promises';

const base = 'https://graph.microsoft.com/v1.0';
const route = /^\/me(?:\/drive\/(?:root|items\/([^/]+))\/children)?\/?$/;
const delta = /^\/me\/drive\/root\/delta(?:\(token='[a-zA-Z0-9_%+=.~-]+'\))?\/?$/;
const maxRetries = 2;

export class GraphError extends Error {
  constructor(code, status = 0) {
    super('Microsoft Graph 请求失败 (' + code + ')');
    this.name = 'GraphError';
    this.code = code;
    this.status = status;
  }
}

// Validate the raw path before URL parsing can normalize away dot segments.
// Retain the entire original query, including the opaque pagination token.
function graphUrl(input) {
  if (typeof input !== 'string' || /[\x00-\x1f\x7f#\\]/.test(input)) {
    throw new GraphError('InvalidPath');
  }
  const path = input.startsWith(base) ? input.slice(base.length) : input;
  if (delta.test(path.split('?', 1)[0])) return base + path;
  const match = route.exec(path.split('?', 1)[0]);
  if (!match) throw new GraphError('InvalidPath');
  if (match[1]) {
    let id;
    try {
      id = decodeURIComponent(match[1]);
    } catch {
      throw new GraphError('InvalidPath');
    }
    if (id === '.' || id === '..' || /[\\/?%\x00-\x1f\x7f]/.test(id)) {
      throw new GraphError('InvalidPath');
    }
  }
  return base + path;
}

function retryDelay(value, attempt) {
  if (value && /^\d+$/.test(value)) return Number(value) * 1000;
  const until = Date.parse(value);
  return Number.isFinite(until) ? Math.max(0, until - Date.now()) : 1000 * 2 ** attempt;
}

export function createGraphGet(token, {
  fetchImpl = globalThis.fetch, sleep = delay, timeoutMs = 15000,
} = {}) {
  if (typeof token !== 'string' || !/^[\x21-\x7e]+$/.test(token)) {
    throw new GraphError('InvalidToken');
  }
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 2147483647) {
    throw new GraphError('InvalidTimeout');
  }
  return async function get(path, ...extra) {
    if (extra.length) throw new GraphError('InvalidRequest');
    const url = graphUrl(path);
    for (let attempt = 0; ; attempt++) {
      const signal = AbortSignal.timeout(timeoutMs);
      let response;
      try {
        response = await fetchImpl(url, {
          method: 'GET',
          headers: { Authorization: 'Bearer ' + token, Accept: 'application/json' },
          redirect: 'manual',
          signal,
        });
      } catch {
        throw new GraphError(signal.aborted ? 'Timeout' : 'NetworkError');
      }
      const { status } = response;
      if (response.ok) {
        try {
          return await response.json();
        } catch {
          throw new GraphError(signal.aborted ? 'Timeout' : 'InvalidJson', status);
        }
      }
      // Never expose a response body, Location header, or request URL in errors.
      await response.body?.cancel().catch(() => {});
      if ((status === 429 || status === 503) && attempt < maxRetries) {
        const ms = retryDelay(response.headers.get('Retry-After'), attempt);
        // Fail instead of retrying earlier than the service requested.
        if (ms <= 15000) {
          await sleep(ms);
          continue;
        }
      }
      throw new GraphError('HTTP_' + status, status);
    }
  };
}
