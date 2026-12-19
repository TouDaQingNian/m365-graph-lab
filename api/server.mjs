import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';

export function summarize(files) {
  if (!Array.isArray(files) || files.length > 500) return null;
  let totalBytes = 0, largestBytes = 0;
  const byType = new Map();
  for (const file of files) {
    if (!file || !Number.isSafeInteger(file.size) || file.size < 0 ||
        typeof file.extension !== 'string' || !/^[a-z0-9]{1,16}$/i.test(file.extension)) return null;
    const key = file.extension.toLowerCase();
    const group = byType.get(key) || {count:0,bytes:0};
    group.count++;
    group.bytes += file.size;
    byType.set(key,group);
    totalBytes += file.size;
    if (!Number.isSafeInteger(totalBytes)) return null;
    largestBytes = Math.max(largestBytes,file.size);
  }
  return {count:files.length,totalBytes,largestBytes,byType:Object.fromEntries(byType)};
}

export function api() {
  return createServer({requestTimeout:15000,headersTimeout:10000}, async (req,res) => {
    function reply(status,body) {
      res.writeHead(status,{'Content-Type':'application/json; charset=utf-8',
        'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
      res.end(JSON.stringify(body));
    }
    if (req.url === '/health' && req.method === 'GET') return reply(200,{status:'ok',version:1});
    if (req.url !== '/v1/storage/summary') return reply(404,{error:'not_found'});
    if (req.method !== 'POST') {
      res.setHeader('Allow','POST');
      return reply(405,{error:'post_required'});
    }
    if (req.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json')
      return reply(415,{error:'json_required'});
    const chunks = [];
    let length = 0;
    try {
      for await (const chunk of req) {
        length += chunk.length;
        if (length > 65536) return reply(413,{error:'too_large'});
        chunks.push(chunk);
      }
      const result = summarize(JSON.parse(Buffer.concat(chunks).toString('utf8'))?.files);
      if (!result) return reply(422,{error:'invalid_files'});
      reply(200,result);
    } catch {
      reply(400,{error:'invalid_json'});
    }
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const host = process.env.WEBSITE_SITE_NAME ? '0.0.0.0' : '127.0.0.1';
  api().listen(Number(process.env.PORT || 8080),host);
}
