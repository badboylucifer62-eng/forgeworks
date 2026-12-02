export interface DiffLine {
  type: 'context' | 'add' | 'remove';
  oldLine?: number;
  newLine?: number;
  text: string;
}

export function computeLineDiff(oldText: string, newText: string): DiffLine[] {
  const oldLines = oldText.split('\n');
  const newLines = newText.split('\n');

  // Guard very large files with a fast linear fallback
  if (oldLines.length * newLines.length > 250_000) {
    const out: DiffLine[] = [];
    oldLines.forEach((line, idx) => out.push({ type: 'remove', oldLine: idx + 1, text: line }));
    newLines.forEach((line, idx) => out.push({ type: 'add', newLine: idx + 1, text: line }));
    return out;
  }

  const m = oldLines.length;
  const n = newLines.length;
  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));

  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      if (oldLines[i] === newLines[j]) {
        dp[i][j] = dp[i + 1][j + 1] + 1;
      } else {
        dp[i][j] = dp[i + 1][j] >= dp[i][j + 1] ? dp[i + 1][j] : dp[i][j + 1];
      }
    }
  }

  const diff: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (oldLines[i] === newLines[j]) {
      diff.push({ type: 'context', oldLine: i + 1, newLine: j + 1, text: oldLines[i] });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      diff.push({ type: 'remove', oldLine: i + 1, text: oldLines[i] });
      i++;
    } else {
      diff.push({ type: 'add', newLine: j + 1, text: newLines[j] });
      j++;
    }
  }
  while (i < m) {
    diff.push({ type: 'remove', oldLine: i + 1, text: oldLines[i] });
    i++;
  }
  while (j < n) {
    diff.push({ type: 'add', newLine: j + 1, text: newLines[j] });
    j++;
  }

  return diff;
}

export function getDiffStats(diff: DiffLine[]): { added: number; removed: number } {
  let added = 0;
  let removed = 0;
  for (const line of diff) {
    if (line.type === 'add') added++;
    else if (line.type === 'remove') removed++;
  }
  return { added, removed };
}

function prepareSandboxJs(code: string, isTypeScript = false): string {
  let out = code;
  if (isTypeScript) {
    out = out
      .replace(/^\s*import\s+type\s+[^;]+;\s*$/gm, '')
      .replace(/^\s*(?:export\s+)?interface\s+\w+(?:\s*<[^>]*>)?\s*\{[\s\S]*?\n\}\s*$/gm, '')
      .replace(/^\s*(?:export\s+)?type\s+\w+(?:\s*<[^>]*>)?\s*=[^;]+;\s*$/gm, '')
      .replace(/\b(public|private|protected|readonly)\s+/g, '')
      .replace(/(\))\s*:\s*[A-Za-z0-9_<>\[\]|&\s{},?.']+?(?=\s*=>|\s*\{)/g, '$1')
      .replace(/([a-zA-Z_$][a-zA-Z0-9_$]*\??)\s*:\s*(?:string|number|boolean|unknown|any|never|void|null|undefined|Record<[^>]+>|Array<[^>]+>|[A-Z][A-Za-z0-9_]*(?:\[\])?)(?=[,\)=;])/g, '$1')
      .replace(/\s+as\s+[A-Za-z0-9_<>\[\]|&.]+/g, '');
  }
  return out
    .replace(/<\/script>/gi, '<\\/script>')
    .replace(/^\s*export\s+default\s+/gm, '')
    .replace(/^\s*export\s+(?=(?:async\s+)?function\b|class\b|const\b|let\b|var\b)/gm, '')
    .replace(/^\s*export\s*\{[^}]*\}\s*;?\s*$/gm, '');
}

export function buildJsSandboxRunnerHtml(code: string, runId: string, isTypeScript = false): string {
  const safeCode = prepareSandboxJs(code, isTypeScript);
  return `<!doctype html>
<html>
<head><meta charset="utf-8"></head>
<body>
<script>
(function(){
  var runId = ${JSON.stringify(runId)};
  function send(level, text){
    try {
      window.parent.postMessage({ source: 'forgeworks-sandbox', runId: runId, level: level, text: text }, '*');
    } catch(e) {}
  }
  function fmt(args){
    return Array.prototype.slice.call(args).map(function(a){
      if (typeof a === 'string') return a;
      if (a instanceof Error) return a.stack || a.message;
      try { return JSON.stringify(a, null, 2); } catch(e) { return String(a); }
    }).join(' ');
  }
  console.log = function(){ send('log', fmt(arguments)); };
  console.info = function(){ send('info', fmt(arguments)); };
  console.warn = function(){ send('warn', fmt(arguments)); };
  console.error = function(){ send('error', fmt(arguments)); };

  function deepEqual(a, b){
    if (Object.is(a, b)) return true;
    if (typeof a !== typeof b || a === null || b === null || typeof a !== 'object') return false;
    if (Array.isArray(a) !== Array.isArray(b)) return false;
    var keysA = Object.keys(a), keysB = Object.keys(b);
    if (keysA.length !== keysB.length) return false;
    for (var i = 0; i < keysA.length; i++) {
      var k = keysA[i];
      if (!Object.prototype.hasOwnProperty.call(b, k) || !deepEqual(a[k], b[k])) return false;
    }
    return true;
  }

  function assertFn(condition, message){
    if (!condition) {
      throw new Error(message || 'Assertion failed');
    }
  }
  assertFn.ok = assertFn;
  assertFn.strictEqual = function(actual, expected, message){
    if (!Object.is(actual, expected)) {
      throw new Error(message || ('Expected ' + JSON.stringify(expected) + ' but got ' + JSON.stringify(actual)));
    }
  };
  assertFn.notStrictEqual = function(actual, expected, message){
    if (Object.is(actual, expected)) {
      throw new Error(message || ('Expected values not to be strictly equal: ' + JSON.stringify(actual)));
    }
  };
  assertFn.deepStrictEqual = function(actual, expected, message){
    if (!deepEqual(actual, expected)) {
      throw new Error(message || ('Deep equality failed. Expected ' + JSON.stringify(expected) + ' but got ' + JSON.stringify(actual)));
    }
  };
  assertFn.throws = function(fn, message){
    var threw = false;
    try { fn(); } catch(e) { threw = true; }
    if (!threw) {
      throw new Error(message || 'Expected function to throw an error');
    }
  };
  window.assert = assertFn;
  var assert = assertFn;

  window.addEventListener('error', function(ev){
    send('error', (ev.message || 'Runtime Error') + (ev.lineno ? ' (line ' + ev.lineno + ')' : ''));
  });
  window.addEventListener('unhandledrejection', function(ev){
    var msg = ev.reason && ev.reason.message ? ev.reason.message : String(ev.reason);
    send('error', 'Unhandled Rejection: ' + msg);
  });

  try {
    ${safeCode}
    send('done', 'Execution finished.');
  } catch (err) {
    send('error', err && err.stack ? err.stack : String(err));
    send('done', 'Execution terminated with error.');
  }
})();
</script>
</body>
</html>`;
}

export function buildPythonPyodideSandboxHtml(code: string, runId: string): string {
  const encodedCode = JSON.stringify(code).replace(/<\/script>/gi, '<\\/script>');
  return `<!doctype html>
<html>
<head><meta charset="utf-8"></head>
<body>
<script>
(function(){
  var runId = ${JSON.stringify(runId)};
  var pyCode = ${encodedCode};
  function send(level, text){
    try {
      window.parent.postMessage({ source: 'forgeworks-sandbox', runId: runId, level: level, text: text }, '*');
    } catch(e) {}
  }
  send('info', 'Loading Python WebAssembly runtime in browser sandbox...');
  var s = document.createElement('script');
  s.src = 'https://cdn.jsdelivr.net/pyodide/v0.26.4/full/pyodide.js';
  s.async = true;
  s.onload = async function(){
    try {
      var pyodide = await loadPyodide({
        stdout: function(line){ send('log', line); },
        stderr: function(line){ send('error', line); }
      });
      await pyodide.runPythonAsync(
        'import builtins\n' +
        '_sample_inputs = ["5", "10", "ForgeWorks", "1", "yes"]\n' +
        '_input_idx = 0\n' +
        'def _sandbox_input(prompt=""):\n' +
        '    global _input_idx\n' +
        '    val = _sample_inputs[_input_idx % len(_sample_inputs)]\n' +
        '    _input_idx += 1\n' +
        '    print(f"{prompt}{val} [simulated sandbox input]")\n' +
        '    return val\n' +
        'builtins.input = _sandbox_input\n'
      );
      await pyodide.runPythonAsync(pyCode);
      send('done', 'Python execution finished.');
    } catch (err) {
      send('error', err && err.message ? err.message : String(err));
      send('done', 'Python execution terminated with error.');
    }
  };
  s.onerror = function(){
    send('warn', 'Python WebAssembly runtime could not load (external CDN unavailable in this network). Use "Simulate Output with AI" to trace Python execution.');
    send('done', 'Execution halted.');
  };
  document.head.appendChild(s);
})();
</script>
</body>
</html>`;
}

export function buildSqlSandboxRunnerHtml(sqlCode: string, runId: string): string {
  const encodedSql = JSON.stringify(sqlCode).replace(/<\/script>/gi, '<\\/script>');
  return `<!doctype html>
<html>
<head><meta charset="utf-8"></head>
<body>
<script>
(function(){
  var runId = ${JSON.stringify(runId)};
  var rawSql = ${encodedSql};
  function send(level, text){
    try {
      window.parent.postMessage({ source: 'forgeworks-sandbox', runId: runId, level: level, text: text }, '*');
    } catch(e) {}
  }

  function stripComments(sql){
    return sql.replace(/--.*$/gm, '').replace(/\\/\\*[\\s\\S]*?\\*\\//g, '');
  }

  function parseValue(raw){
    var t = raw.trim();
    if ((t.startsWith("'") && t.endsWith("'")) || (t.startsWith('"') && t.endsWith('"'))) {
      return t.slice(1, -1);
    }
    if (/^null$/i.test(t)) return null;
    if (/^-?\\d+(\\.\\d+)?$/.test(t)) return Number(t);
    return t;
  }

  function splitCsv(str){
    var out = [], cur = '', quote = null;
    for (var i = 0; i < str.length; i++){
      var ch = str[i];
      if (quote){
        if (ch === quote && str[i+1] !== quote){ quote = null; cur += ch; }
        else { cur += ch; }
      } else {
        if (ch === "'" || ch === '"'){ quote = ch; cur += ch; }
        else if (ch === ','){ out.push(cur.trim()); cur = ''; }
        else { cur += ch; }
      }
    }
    if (cur.trim()) out.push(cur.trim());
    return out;
  }

  try {
    var tables = {};
    var stmts = stripComments(rawSql).split(';').map(function(s){ return s.trim(); }).filter(Boolean);
    for (var idx = 0; idx < stmts.length; idx++){
      var stmt = stmts[idx];
      var createMatch = stmt.match(/^CREATE\\s+TABLE\\s+(?:IF\\s+NOT\\s+EXISTS\\s+)?([a-zA-Z_][a-zA-Z0-9_]*)\\s*\\(([\\s\\S]+)\\)$/i);
      if (createMatch){
        var tblName = createMatch[1].toLowerCase();
        var cols = splitCsv(createMatch[2]).map(function(c){ return c.trim().split(/\\s+/)[0]; });
        tables[tblName] = { columns: cols, rows: [] };
        send('info', 'Created table "' + tblName + '" (' + cols.join(', ') + ')');
        continue;
      }

      var insertMatch = stmt.match(/^INSERT\\s+INTO\\s+([a-zA-Z_][a-zA-Z0-9_]*)(?:\\s*\\(([^)]+)\\))?\\s+VALUES\\s*\\(([\\s\\S]+)\\)$/i);
      if (insertMatch){
        var insTbl = tables[insertMatch[1].toLowerCase()];
        if (!insTbl) throw new Error('Table "' + insertMatch[1] + '" does not exist.');
        var targetCols = insertMatch[2] ? splitCsv(insertMatch[2]) : insTbl.columns;
        var vals = splitCsv(insertMatch[3]).map(parseValue);
        var row = {};
        targetCols.forEach(function(col, ci){ row[col] = vals[ci] !== undefined ? vals[ci] : null; });
        insTbl.rows.push(row);
        send('log', 'Inserted 1 row into "' + insertMatch[1] + '"');
        continue;
      }

      var selectMatch = stmt.match(/^SELECT\\s+([\\s\\S]+?)\\s+FROM\\s+([a-zA-Z_][a-zA-Z0-9_]*)(?:\\s+WHERE\\s+([\\s\\S]+?))?(?:\\s+ORDER\\s+BY\\s+([a-zA-Z_][a-zA-Z0-9_]*)(?:\\s+(ASC|DESC))?)?(?:\\s+LIMIT\\s+(\\d+))?$/i);
      if (selectMatch){
        var selColsRaw = selectMatch[1].trim();
        var srcTbl = tables[selectMatch[2].toLowerCase()];
        if (!srcTbl) throw new Error('Table "' + selectMatch[2] + '" does not exist.');
        var rows = srcTbl.rows.slice();
        if (selectMatch[3]){
          var whereM = selectMatch[3].trim().match(/^([a-zA-Z_][a-zA-Z0-9_]*)\\s*(=|!=|<>|>=|<=|>|<)\\s*([\\s\\S]+)$/);
          if (whereM){
            var wCol = whereM[1], wOp = whereM[2], wVal = parseValue(whereM[3]);
            rows = rows.filter(function(r){
              var rv = r[wCol];
              if (wOp === '=') return rv == wVal;
              if (wOp === '!=' || wOp === '<>') return rv != wVal;
              if (wOp === '>') return rv > wVal;
              if (wOp === '<') return rv < wVal;
              if (wOp === '>=') return rv >= wVal;
              if (wOp === '<=') return rv <= wVal;
              return true;
            });
          }
        }
        if (selectMatch[4]){
          var ordCol = selectMatch[4], desc = (selectMatch[5] || 'ASC').toUpperCase() === 'DESC';
          rows.sort(function(a, b){
            if (a[ordCol] === b[ordCol]) return 0;
            return (a[ordCol] > b[ordCol] ? 1 : -1) * (desc ? -1 : 1);
          });
        }
        if (selectMatch[6]){
          rows = rows.slice(0, Number(selectMatch[6]));
        }
        if (/^COUNT\\s*\\(/i.test(selColsRaw)){
          send('log', JSON.stringify([{ count: rows.length }], null, 2));
        } else {
          var projCols = selColsRaw === '*' ? srcTbl.columns : splitCsv(selColsRaw);
          var outRows = rows.map(function(r){
            var obj = {};
            projCols.forEach(function(c){ obj[c] = r[c]; });
            return obj;
          });
          send('log', outRows.length ? JSON.stringify(outRows, null, 2) : '(0 rows returned)');
        }
        continue;
      }

      send('warn', 'Statement skipped or unsupported in client SQL sandbox: ' + stmt.slice(0, 60));
    }
    send('done', 'SQL execution finished.');
  } catch (err) {
    send('error', err && err.message ? err.message : String(err));
    send('done', 'SQL execution terminated with error.');
  }
})();
</script>
</body>
</html>`;
}
