import { pathToFileURL } from 'node:url';

const endpoint = 'https://graph.microsoft.com/v1.0/$metadata';
const namespace = 'microsoft.graph';
const defaults = [
  'user:id,userPrincipalName,assignedLicenses,assignedPlans',
  'driveItem:id,name,size,lastModifiedDateTime,file,folder,remoteItem,package',
  'assignedPlan:service,capabilityStatus',
];
const usage = '用法  node check.mjs [user:id,displayName] [driveItem:id,size]';

// A small, non-expanding reader for the tags used in Graph's CSDL document.
// Do not treat PropertyRef entries, annotations, or other schemas as declarations.
export function parseSchema(xml) {
  if (/<!DOCTYPE/i.test(xml)) throw new Error('不支持含 DTD 的元数据。');
  const types = new Map();
  const stack = [];
  const tags = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[[\s\S]*?\]\]>|<(\/?)([\w:.-]+)((?:[^<>"']|"[^"]*"|'[^']*')*)>/g;
  for (const [, closing, tag, body] of xml.matchAll(tags)) {
    if (!tag) continue;
    if (closing) {
      if (stack.pop()?.tag !== tag) throw new Error('元数据标签不匹配。');
      continue;
    }
    const local = tag.split(':').at(-1);
    const parent = stack.at(-1);
    const frame = { tag };
    const attr = Object.create(null);
    for (const [, key, , value] of body.matchAll(/([\w:.-]+)\s*=\s*(["'])(.*?)\2/gs)) {
      attr[key] = value;
    }
    if (local === 'Schema' && attr.Namespace === namespace) {
      frame.alias = attr.Alias || namespace;
    } else if (parent?.alias && (local === 'EntityType' || local === 'ComplexType')) {
      if (!attr.Name || types.has(attr.Name)) throw new Error('类型名称缺失或重复。');
      let base = attr.BaseType;
      if (base?.includes('.')) {
        const split = base.lastIndexOf('.');
        const prefix = base.slice(0, split);
        if (prefix === namespace || prefix === parent.alias) base = base.slice(split + 1);
      }
      frame.type = { base, fields: new Set() };
      types.set(attr.Name, frame.type);
    } else if (parent?.type && (local === 'Property' || local === 'NavigationProperty')) {
      if (!attr.Name) throw new Error('属性缺少名称。');
      parent.type.fields.add(attr.Name);
    }
    if (!body.endsWith('/')) stack.push(frame);
  }
  if (stack.length || !types.size) throw new Error('未能读取完整的 microsoft.graph 类型定义。');
  return types;
}

// Map each declared property to its nearest declaring type.
export function resolveFields(types, name) {
  if (!types.has(name)) return null;
  const fields = new Map();
  const visited = new Set();
  for (let current = name; current; current = types.get(current).base) {
    if (visited.has(current)) throw new Error('类型继承存在循环。');
    if (!types.has(current)) throw new Error('无法解析基类型 ' + current);
    visited.add(current);
    for (const field of types.get(current).fields) {
      if (!fields.has(field)) fields.set(field, current);
    }
  }
  return fields;
}

function requirements(args) {
  const checks = new Map();
  for (const arg of args.length ? args : defaults) {
    if (!/^[A-Za-z_]\w*:[A-Za-z_]\w*(?:,[A-Za-z_]\w*)*$/.test(arg)) throw new Error(usage);
    const [name, list] = arg.split(':');
    if (!checks.has(name)) checks.set(name, new Set());
    for (const field of list.split(',')) checks.get(name).add(field);
  }
  return checks;
}

export async function run(args, request = fetch, print = console.log) {
  if (args.length === 1 && ['-h', '--help'].includes(args[0])) {
    print(usage);
    print('省略参数时检查 ' + defaults.join(' '));
    return 0;
  }
  try {
    const checks = requirements(args);
    const response = await request(endpoint, {
      headers: { Accept: 'application/xml' },
      redirect: 'error',
      signal: AbortSignal.timeout(30_000),
    });
    if (!response.ok) throw new Error('元数据请求失败，HTTP ' + response.status);
    const types = parseSchema(await response.text());
    let failed = false;
    print('Microsoft Graph v1.0 · 仅核对字段声明，不验证权限或接口可用性。');
    for (const [name, wanted] of checks) {
      const fields = resolveFields(types, name);
      const missing = [...wanted].filter(key => !fields?.has(key));
      const found = wanted.size - missing.length;
      const issue = !fields ? '未找到类型' : missing.length ? '缺少 ' + missing.join(', ') : '通过';
      print([name, found + '/' + wanted.size, issue].join('  '));
      if (missing.length) failed = true;
    }
    return failed ? 1 : 0;
  } catch (error) {
    print('检查未完成。' + error.message);
    return 2;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await run(process.argv.slice(2));
}
