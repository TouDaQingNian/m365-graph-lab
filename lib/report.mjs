import { randomBytes } from 'node:crypto';
import { analyze } from './review.mjs';

function esc(value) {
  return String(value).replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[c]);
}

export function size(bytes) {
  const i = bytes ? Math.min(5, Math.floor(Math.log(bytes) / Math.log(1024))) : 0;
  return Number((bytes / 1024 ** i).toFixed(2)) + ' ' + ['B','KiB','MiB','GiB','TiB','PiB'][i];
}

// Embedded into a self-contained offline report. No network activity.
function interactions() {
  const byId = id => document.getElementById(id);
  const list = byId('files');
  if (!list) return;
  const rows = [...list.rows];
  const query = byId('query');
  const filter = byId('filter');
  const order = byId('order');
  function update() {
    const needle = query.value.toLowerCase().trim();
    let n = 0;
    for (const row of rows) {
      row.hidden = !row.cells[0].textContent.toLowerCase().includes(needle) ||
        (filter.value !== 'all' && !row.classList.contains(filter.value));
      if (!row.hidden) n++;
    }
    byId('count').textContent = '显示 ' + n + ' / ' + rows.length + ' 项';
  }
  query.addEventListener('input', update);
  filter.addEventListener('change', update);
  order.addEventListener('change', () => {
    const key = order.value;
    rows.sort((a,b) => Number(b.dataset[key]) - Number(a.dataset[key]));
    list.replaceChildren(...rows);
  });
  update();
}

export function render(review) {
  const { demo, drive, plans, licenses, created } = review;
  const { bytes, groups, rows } = analyze(drive?.files || [], created);
  const nonce = randomBytes(16).toString('base64');
  const shown = groups.slice(0, 5);
  if (groups.length > 5) shown.push(['其他目录合计', groups.slice(5).reduce((n, [, v])=>n+v,0)]);
  const stamp = new Date(created).toLocaleString('zh-CN', { hour12:false });
  const cards = [
    ['文件总量', drive ? size(bytes) : '—'],
    ['已读文件', drive ? rows.length : '—'],
    ['半年未修改', drive ? rows.filter(r=>r.old).length : '—'],
    ['疑似重复', drive ? rows.filter(r=>r.duplicate).length : '—']
  ];
  const message = drive?.complete ? '已完成扫描' : drive ? '部分结果' : '无法读取文件';
  const detail = drive ? drive.reason : review.error;
  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}'; base-uri 'none'; form-action 'none'">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>${demo?'示例 · ':''}OneDrive 空间分析</title>
<style>
*{box-sizing:border-box}body{background:#f3f6f9;color:#162e42;font:15px/1.6 "Segoe UI","Microsoft YaHei",sans-serif;margin:0}
main{max-width:1080px;padding:34px 22px;margin:auto}header,.flex,.actions,.bar{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}
header{border-bottom:1px solid #ccd7e2;padding-bottom:14px;color:#385773;font-size:14px}
.brand{font-size:17px;font-weight:650;color:#123358}.brand span{color:#0d827a}
h1{font-size:clamp(26px,4vw,36px);margin:28px 0 12px;letter-spacing:-.03em}h2{font-size:18px;margin:0}
small,.muted{color:#516a7f;font-size:13px}p{margin:9px 0}
.status{border-radius:6px;background:#ddf4ec;padding:5px 10px;color:#086051;font-weight:600;font-size:14px}.warning{background:#fff0d5;color:#874712}
.grid{display:grid;grid-template-columns:repeat(4,1fr);gap:12px;margin:16px 0}
section,article{background:white;border:1px solid #dbe5ee;border-radius:12px;padding:20px;min-width:0}
article b{font:600 clamp(20px,3vw,30px)/1.6 "Segoe UI",sans-serif;display:block;color:#12375d}
article:first-child{background:#143555;color:white}article:first-child b{color:white}
section{margin:16px 0}.bar{display:grid;grid-template-columns:minmax(120px,1fr) 2.4fr 107px;margin:12px 0;gap:16px;font-variant-numeric:tabular-nums}
.bar div{height:10px;border-radius:10px;background:#edf2f7;overflow:hidden}.bar i{display:block;height:100%;background:#0b9389;border-radius:10px}
.bar b{font-weight:600;text-align:right}.bar span{overflow-wrap:anywhere}
.actions{justify-content:flex-start;margin:16px 0}input,select{color:inherit;background:#fff;border:1px solid #bdcede;padding:9px 12px;border-radius:6px;font:inherit}
input{flex:1;min-width:120px;width:100%}.scroll{max-height:480px;overflow:auto}
table{width:100%;text-align:left;border-collapse:collapse;font-variant-numeric:tabular-nums;font-size:14px}
td,th{padding:12px;border-bottom:1px solid #e4eaf0}th{position:sticky;top:0;background:#f2f6fa;white-space:nowrap;color:#4e6478;font-weight:600}
td{white-space:nowrap}td:first-child{white-space:normal;min-width:160px;overflow-wrap:anywhere}
td em{font-style:normal;font-size:12px;padding:3px 6px;color:#165b87;background:#eaf4fc;border-radius:4px;margin-right:4px}
summary{cursor:pointer;font-weight:600}footer{margin-top:20px}
@media(max-width:680px){.grid{grid-template-columns:repeat(2,1fr)}.bar{grid-template-columns:1.3fr 1fr 86px;gap:6px;font-size:13px}section,article{padding:14px}main{padding:18px 12px}.actions{gap:6px}input{flex-basis:100%}}
</style></head>
<body><main><header><div class="brand">Drive <span>Insights</span></div><div>${demo?'示例数据 · 未连接账号':'Microsoft Graph · 本机只读报告'}　${esc(stamp)}</div></header>
<div class="flex"><h1>OneDrive 空间分析</h1><span class="status ${drive?.complete?'':'warning'}">${message}</span></div>
${detail?'<p class="status warning">'+esc(detail)+'</p>':''}
<div class="grid">${cards.map(([name,value])=>`<article>${name}<b>${esc(value)}</b></article>`).join('')}</div>
${rows.length?`<section><div class="flex"><h2>空间分布</h2><small>按一级目录汇总</small></div>
${shown.map(([name,n])=>`<div class="bar"><span>${esc(name)}</span><div><i style="width:${bytes?100*n/bytes:0}%"></i></div><b>${size(n)}</b></div>`).join('')}
</section>
<section><div class="flex"><h2>文件明细</h2><small id="count" role="status"></small></div>
<div class="actions">
<input type="search" id="query" placeholder="搜索路径或文件名" aria-label="搜索路径或文件名">
<select id="filter" aria-label="筛选文件"><option value="all">全部文件</option><option value="duplicate">疑似重复</option><option value="old">半年未修改</option></select>
<select id="order" aria-label="排序"><option value="size">大文件优先</option><option value="date">最近修改优先</option></select></div>
<div class="scroll"><table><thead><tr><th>文件路径</th><th>大小</th><th>修改日期（UTC）</th><th>标记</th></tr></thead>
<tbody id="files">${rows.map(f=>`<tr class="${f.old?'old':''} ${f.duplicate?'duplicate':''}" data-size="${f.size}" data-date="${Date.parse(f.modified)||0}"><td>${esc(f.path)}</td><td>${size(f.size)}</td><td>${Number.isFinite(Date.parse(f.modified))?new Date(f.modified).toISOString().slice(0,10):'—'}</td><td>${f.old?'<em>180 天</em>':''}${f.duplicate?'<em>同名同大小</em>':''}</td></tr>`).join('')}</tbody></table></div>
<p class="muted">按文件名和字节数筛选疑似重复项，未核对内容。半年按 180 天计算，修改时间不代表最后使用时间。</p></section>`:drive?'<section>本次未读到普通文件。</section>':''}
<section><details ${drive?'':'open'}><summary>账号服务计划　·　已分配许可 ${licenses??'未知'} 项</summary>
<p class="muted">按微软返回的服务名汇总各计划状态。实际访问权限和开发者订阅有效期请以微软管理页面为准。</p>
${plans?.length?`<div class="scroll"><table><thead><tr><th>服务</th><th>启用</th><th>警告</th><th>其他状态</th></tr></thead><tbody>
${plans.map(p=>`<tr><td>${esc(p.service)}</td><td>${p.enabled}</td><td>${p.warning}</td><td>${p.other}</td></tr>`).join('')}</tbody></table></div>`:'未返回服务计划。'}
</details></section>
<footer class="muted">${drive?'已发现 '+drive.folders+' 个目录，读取 '+drive.pages+' 页，跳过 '+drive.skipped+' 项。':''}统计仅覆盖当前用户已读取的普通文件，不包含回收站或历史版本。报告含文件名，请妥善保管。</footer></main>
<script nonce="${nonce}">(${interactions.toString()})();</script></body></html>`;
}
