import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { mkdir, readFile, writeFile, rename, rm } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';

// Use Windows DPAPI under the current OS user. Only pipes carry the cache contents.
function transform(bytes, protect) {
  if (process.platform !== 'win32' || !process.env.SystemRoot) throw new Error('cache_unavailable');
  const ps = join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const code = [
    "$ErrorActionPreference = 'Stop'",
    "Add-Type -AssemblyName System.Security",
    "$buf = New-Object System.IO.MemoryStream",
    "[Console]::OpenStandardInput().CopyTo($buf)",
    "$res = [Security.Cryptography.ProtectedData]::" + (protect ? 'Protect' : 'Unprotect') +
      "($buf.ToArray(), $null, [Security.Cryptography.DataProtectionScope]::CurrentUser)",
    "[Console]::OpenStandardOutput().Write($res,0,$res.Length)"
  ].join('\n');
  const proc = spawnSync(ps, ['-NoProfile', '-NonInteractive', '-Command', code],
    {input:bytes, windowsHide:true, timeout:15000, maxBuffer:4*1024*1024});
  if (proc.status !== 0 || !proc.stdout?.length) throw new Error('cache_unavailable');
  return proc.stdout;
}

export function windowsCache(folder, clientId) {
  if (process.platform !== 'win32' || !folder || !/^[a-f0-9-]{36}$/i.test(clientId)) {
    throw new Error('cache_unavailable');
  }
  const path = join(folder, clientId + '.dpapi');
  return {
    async beforeCacheAccess(context) {
      let stored;
      try { stored = await readFile(path); }
      catch (e) { if (e.code === 'ENOENT') return; throw e; }
      context.tokenCache.deserialize(transform(stored,false).toString('utf8'));
    },
    async afterCacheAccess(context) {
      if (!context.cacheHasChanged) return;
      const encrypted = transform(Buffer.from(context.tokenCache.serialize()),true);
      await mkdir(folder, {recursive:true, mode:0o700});
      const tmp = path + '.' + randomUUID();
      await writeFile(tmp, encrypted, {flag:'wx',mode:0o600});
      try { await rename(tmp, path); }
      finally { await rm(tmp, {force:true}); }
    }
  };
}
