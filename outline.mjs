export function makeOutline(title, sections) {
  if (typeof title !== 'string' || !title.trim() || !Array.isArray(sections) || sections.length > 100) throw new TypeError('title and sections are required');
  return [title.trim(), ...sections.map((section, i) => {
    if (typeof section !== 'string' || !section.trim()) throw new TypeError('section must be text');
    return (i + 1) + '. ' + section.trim();
  })].join('\n');
}
