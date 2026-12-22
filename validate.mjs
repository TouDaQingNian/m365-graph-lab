export function validateRows(rows, required = []) {
  if (!Array.isArray(rows) || rows.length > 10000) throw new RangeError('rows must contain at most 10000 items');
  if (!Array.isArray(required) || required.some(key => typeof key !== 'string' || !key)) throw new TypeError('required must contain names');
  return rows.map((row, index) => {
    const missing = required.filter(key => row?.[key] === undefined || row[key] === null || row[key] === '');
    return { row: index + 1, valid: missing.length === 0, missing };
  });
}
export function summarize(results) {
  return { total: results.length, valid: results.filter(x => x.valid).length, invalid: results.filter(x => !x.valid).length };
}
