export function formatCodeByLanguage(content: string, languageId: string, filename: string): string {
  const ext = filename.split('.').pop()?.toLowerCase() || '';

  if (ext === 'json' || languageId === 'json') {
    const parsed = JSON.parse(content);
    return JSON.stringify(parsed, null, 2);
  }

  // Normalize line endings and trim trailing whitespace per line
  const rawLines = content.replace(/\r\n/g, '\n').split('\n').map((l) => l.replace(/[ \t]+$/g, ''));

  // Brace-based languages (JS, TS, React, CSS, Java, C, C++, C#, Go, Rust, Kotlin, Swift, Dart, Solidity, PHP)
  const braceLangs = new Set([
    'javascript', 'typescript', 'react', 'nextjs', 'nodejs', 'react_native',
    'css', 'java', 'c', 'cpp', 'csharp', 'php', 'go', 'rust', 'kotlin',
    'swift', 'dart', 'flutter', 'solidity',
  ]);

  if (braceLangs.has(languageId)) {
    let indent = 0;
    const formatted: string[] = [];
    for (const line of rawLines) {
      const trimmed = line.trim();
      if (!trimmed) {
        if (formatted[formatted.length - 1] !== '') formatted.push('');
        continue;
      }
      if (/^[}\])]/.test(trimmed)) {
        indent = Math.max(0, indent - 1);
      }
      formatted.push('  '.repeat(indent) + trimmed);
      const opens = (trimmed.match(/\{/g) || []).length;
      const closes = (trimmed.match(/\}/g) || []).length;
      const delta = opens - closes;
      if (delta > 0) {
        indent += delta;
      } else if (delta < 0 && !/^[}\])]/.test(trimmed)) {
        indent = Math.max(0, indent + delta);
      }
    }
    return formatted.join('\n').trimEnd() + '\n';
  }

  // HTML formatting
  if (languageId === 'html' || ext === 'html' || ext === 'svg') {
    let indent = 0;
    const formatted: string[] = [];
    for (const line of rawLines) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      if (/^<\/[^>]+>/.test(trimmed)) {
        indent = Math.max(0, indent - 1);
      }
      formatted.push('  '.repeat(indent) + trimmed);
      const isOpeningTag =
        /^<[a-zA-Z][^>]*>$/.test(trimmed) &&
        !/\/>$/.test(trimmed) &&
        !/^<(meta|link|img|br|hr|input|!doctype)\b/i.test(trimmed) &&
        !/<\/[^>]+>$/.test(trimmed);
      if (isOpeningTag) {
        indent++;
      }
    }
    return formatted.join('\n').trimEnd() + '\n';
  }

  // Fallback for indentation-sensitive languages (Python, Ruby, Lua, Bash, SQL, Assembly): strip trailing spaces & collapse >2 blank lines
  const collapsed: string[] = [];
  let blankRun = 0;
  for (const l of rawLines) {
    if (!l) {
      blankRun++;
      if (blankRun <= 2) collapsed.push('');
    } else {
      blankRun = 0;
      collapsed.push(l);
    }
  }
  return collapsed.join('\n').trimEnd() + '\n';
}

export function findMatchesInText(
  content: string,
  query: string,
  caseSensitive: boolean
): Array<{ start: number; end: number; line: number }> {
  if (!query) return [];
  const haystack = caseSensitive ? content : content.toLowerCase();
  const needle = caseSensitive ? query : query.toLowerCase();
  const out: Array<{ start: number; end: number; line: number }> = [];
  let idx = 0;
  while (idx <= haystack.length - needle.length && out.length < 500) {
    const found = haystack.indexOf(needle, idx);
    if (found === -1) break;
    const line = content.slice(0, found).split('\n').length;
    out.push({ start: found, end: found + needle.length, line });
    idx = found + Math.max(1, needle.length);
  }
  return out;
}
