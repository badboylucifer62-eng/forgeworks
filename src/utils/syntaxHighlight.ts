import type { LanguageSpec } from './languageRegistry';

export type TokenKind =
  | 'plain'
  | 'keyword'
  | 'string'
  | 'comment'
  | 'number'
  | 'type'
  | 'function';

export interface HighlightToken {
  kind: TokenKind;
  text: string;
}

const UNIVERSAL_TYPE_WORDS = new Set([
  'String', 'Number', 'Boolean', 'Array', 'Object', 'Promise', 'Record', 'Partial',
  'Map', 'Set', 'Date', 'Error', 'Option', 'Result', 'Vec', 'Widget', 'State',
  'Future', 'Stream', 'List', 'Dictionary', 'uint256', 'address', 'bool',
  'int', 'float', 'str', 'dict', 'list', 'tuple', 'set', 'void', 'string', 'number',
  'boolean', 'unknown', 'never', 'size_t', 'char', 'double',
]);

export function tokenizeCodeLine(line: string, spec: LanguageSpec): HighlightToken[] {
  if (!line) return [{ kind: 'plain', text: '' }];

  const keywordSet = new Set(spec.keywords.map((k) => (spec.id === 'sql' ? k.toUpperCase() : k)));
  const tokens: HighlightToken[] = [];
  let i = 0;

  while (i < line.length) {
    const ch = line[i];

    // Comments
    if (
      (ch === '/' && line[i + 1] === '/') ||
      (ch === '#' && ['python', 'ruby', 'bash', 'r'].includes(spec.id)) ||
      (ch === '-' && line[i + 1] === '-' && ['sql', 'lua'].includes(spec.id)) ||
      (ch === '%' && spec.id === 'matlab') ||
      (ch === ';' && spec.id === 'assembly')
    ) {
      tokens.push({ kind: 'comment', text: line.slice(i) });
      break;
    }

    if (ch === '/' && line[i + 1] === '*') {
      const end = line.indexOf('*/', i + 2);
      if (end !== -1) {
        tokens.push({ kind: 'comment', text: line.slice(i, end + 2) });
        i = end + 2;
        continue;
      }
      tokens.push({ kind: 'comment', text: line.slice(i) });
      break;
    }

    if (ch === '<' && line.slice(i, i + 4) === '<!--') {
      const end = line.indexOf('-->', i + 4);
      if (end !== -1) {
        tokens.push({ kind: 'comment', text: line.slice(i, end + 3) });
        i = end + 3;
        continue;
      }
      tokens.push({ kind: 'comment', text: line.slice(i) });
      break;
    }

    // Strings
    if (ch === '"' || ch === "'" || ch === '`') {
      const quote = ch;
      let j = i + 1;
      while (j < line.length) {
        if (line[j] === '\\') {
          j += 2;
          continue;
        }
        if (line[j] === quote) {
          j++;
          break;
        }
        j++;
      }
      tokens.push({ kind: 'string', text: line.slice(i, j) });
      i = j;
      continue;
    }

    // Numbers
    if (/[0-9]/.test(ch) && (i === 0 || !/[a-zA-Z0-9_]/.test(line[i - 1]))) {
      let j = i + 1;
      while (j < line.length && /[0-9a-fA-FxXoObB._]/.test(line[j])) j++;
      tokens.push({ kind: 'number', text: line.slice(i, j) });
      i = j;
      continue;
    }

    // Identifiers / Keywords / HTML tags / #preprocessor
    if (/[a-zA-Z_@$#]/.test(ch)) {
      let j = i + 1;
      while (j < line.length && /[a-zA-Z0-9_:]/.test(line[j])) j++;
      const word = line.slice(i, j);
      const cmp = spec.id === 'sql' ? word.toUpperCase() : word;

      if (keywordSet.has(cmp)) {
        tokens.push({ kind: 'keyword', text: word });
      } else if (UNIVERSAL_TYPE_WORDS.has(word) || /^[A-Z][A-Za-z0-9_]*$/.test(word)) {
        tokens.push({ kind: 'type', text: word });
      } else if (line[j] === '(') {
        tokens.push({ kind: 'function', text: word });
      } else {
        tokens.push({ kind: 'plain', text: word });
      }
      i = j;
      continue;
    }

    // HTML/XML tag names
    if (ch === '<' && (spec.id === 'html' || spec.id === 'react' || spec.id === 'nextjs')) {
      const tagMatch = line.slice(i).match(/^<\/?[a-zA-Z][a-zA-Z0-9.-]*/);
      if (tagMatch) {
        tokens.push({ kind: 'keyword', text: tagMatch[0] });
        i += tagMatch[0].length;
        continue;
      }
    }

    // Plain character accumulation
    let j = i + 1;
    while (
      j < line.length &&
      !/[a-zA-Z0-9_@$#"'\`\/<]/.test(line[j]) &&
      !(line[j] === '-' && line[j + 1] === '-')
    ) {
      j++;
    }
    tokens.push({ kind: 'plain', text: line.slice(i, j) });
    i = j;
  }

  return tokens;
}

export interface CompletionCandidate {
  label: string;
  detail: string;
  insertText: string;
}

export function extractFileSymbols(content: string): string[] {
  const symbols = new Set<string>();
  const matches = content.match(/\b[a-zA-Z_][a-zA-Z0-9_]{2,40}\b/g) || [];
  for (const m of matches.slice(0, 500)) {
    symbols.add(m);
  }
  return Array.from(symbols);
}

export function getAutocompleteSuggestions(
  prefix: string,
  spec: LanguageSpec,
  fileContent: string
): CompletionCandidate[] {
  const clean = prefix.trim().toLowerCase();
  if (!clean) return [];

  const seen = new Set<string>();
  const results: CompletionCandidate[] = [];

  const pushUnique = (label: string, detail: string, insertText = label) => {
    if (seen.has(label) || label.toLowerCase() === clean) return;
    if (!label.toLowerCase().startsWith(clean)) return;
    seen.add(label);
    results.push({ label, detail, insertText });
  };

  for (const kw of spec.keywords) {
    pushUnique(kw, 'keyword');
  }
  for (const bi of spec.builtins) {
    pushUnique(bi, 'built-in');
  }
  for (const sym of extractFileSymbols(fileContent)) {
    pushUnique(sym, 'symbol');
  }

  return results.slice(0, 8);
}
