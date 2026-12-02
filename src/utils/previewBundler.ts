import type { DiagnosticIssue, ProjectFile } from '../types';

function normalizePath(raw: string): string {
  return raw.replace(/^\.\//, '').replace(/^\//, '').trim();
}

export function findFileByPath(files: ProjectFile[], targetPath: string): ProjectFile | undefined {
  const norm = normalizePath(targetPath);
  return (
    files.find((f) => normalizePath(f.path) === norm) ||
    files.find((f) => normalizePath(f.path).endsWith('/' + norm))
  );
}

export function buildPreviewHtml(files: ProjectFile[], entryPreviewFile: string): string {
  const entry =
    findFileByPath(files, entryPreviewFile) ||
    files.find((f) => f.path.toLowerCase().endsWith('.html'));

  if (!entry) {
    return `<!doctype html><html><body style="font-family:system-ui;padding:32px;color:#475569;">No HTML preview entry file found in this project. Switch to the Code Editor tab to inspect source files.</body></html>`;
  }

  let html = entry.content;

  // Replace local stylesheet <link rel="stylesheet" href="..."> with inline <style>
  html = html.replace(
    /<link\b([^>]*)>/gi,
    (fullMatch, attrs: string) => {
      if (!/\brel=["']stylesheet["']/i.test(attrs)) {
        return fullMatch;
      }
      const hrefMatch = attrs.match(/\bhref=["']([^"']+)["']/i);
      const href = hrefMatch?.[1];
      if (!href || /^https?:\/\//i.test(href) || href.startsWith('//')) {
        return fullMatch;
      }
      const cssFile = findFileByPath(files, href);
      if (!cssFile) return fullMatch;
      return `<style data-source="${cssFile.path}">\n${cssFile.content}\n</style>`;
    }
  );

  // Replace local <script src="..."></script> with inline <script>
  html = html.replace(
    /<script\b([^>]*)src=["']([^"']+)["']([^>]*)>\s*<\/script>/gi,
    (fullMatch, beforeAttrs: string, src: string, afterAttrs: string) => {
      if (/^https?:\/\//i.test(src) || src.startsWith('//')) {
        return fullMatch;
      }
      const jsFile = findFileByPath(files, src);
      if (!jsFile) return fullMatch;
      const safeContent = jsFile.content.replace(/<\/script>/gi, '<\\/script>');
      const isModule = /\btype=["']module["']/i.test(`${beforeAttrs} ${afterAttrs}`);
      return `<script${isModule ? ' type="module"' : ''} data-source="${jsFile.path}">\n${safeContent}\n</script>`;
    }
  );

  // Inject console, runtime error, and API network telemetry bridge for Live Preview Console
  const bridgeScript = `<script>
(function(){
  function post(type, payload){
    try { window.parent.postMessage({ source: 'forgeworks-preview', type: type, payload: payload }, '*'); } catch(e) {}
  }
  function formatArgs(args){
    return Array.prototype.slice.call(args).map(function(a){
      if (typeof a === 'string') return a;
      if (a && a.message) return a.message;
      try { return JSON.stringify(a); } catch(e) { return String(a); }
    }).join(' ');
  }
  window.addEventListener('error', function(ev){
    post('error', (ev.message || 'Runtime Error') + (ev.filename ? ' (' + ev.filename + ':' + ev.lineno + ')' : ''));
  });
  window.addEventListener('unhandledrejection', function(ev){
    var msg = ev.reason && ev.reason.message ? ev.reason.message : String(ev.reason || 'Unhandled Promise Rejection');
    post('error', msg);
  });
  var origLog = console.log;
  console.log = function(){
    post('console', { level: 'log', message: formatArgs(arguments) });
    origLog.apply(console, arguments);
  };
  var origInfo = console.info;
  console.info = function(){
    post('console', { level: 'info', message: formatArgs(arguments) });
    origInfo.apply(console, arguments);
  };
  var origWarn = console.warn;
  console.warn = function(){
    post('console', { level: 'warn', message: formatArgs(arguments) });
    origWarn.apply(console, arguments);
  };
  var origErr = console.error;
  console.error = function(){
    var text = formatArgs(arguments);
    post('error', text);
    post('console', { level: 'error', message: text });
    origErr.apply(console, arguments);
  };
  if (typeof window.fetch === 'function') {
    var origFetch = window.fetch.bind(window);
    window.fetch = function(input, init){
      var url = typeof input === 'string' ? input : (input && input.url ? input.url : String(input));
      var method = (init && init.method ? init.method : (input && input.method ? input.method : 'GET')).toUpperCase();
      var started = Date.now();
      return origFetch(input, init).then(function(res){
        post('network', {
          method: method,
          url: url,
          status: res.status,
          ok: res.ok,
          durationMs: Date.now() - started
        });
        return res;
      }, function(err){
        post('network', {
          method: method,
          url: url,
          status: 0,
          ok: false,
          durationMs: Date.now() - started,
          error: err && err.message ? err.message : String(err)
        });
        throw err;
      });
    };
  }
})();
</script>`;

  const originBase =
    typeof window !== 'undefined' && window.location?.origin
      ? `<base href="${window.location.origin}/" />\n`
      : '';

  if (/<head[^>]*>/i.test(html)) {
    html = html.replace(/<head[^>]*>/i, (m) => `${m}\n${originBase}${bridgeScript}`);
  } else {
    html = `${originBase}${bridgeScript}\n${html}`;
  }

  return html;
}

export function runProjectDiagnostics(files: ProjectFile[]): DiagnosticIssue[] {
  const issues: DiagnosticIssue[] = [];

  if (files.length === 0) {
    issues.push({
      file: 'workspace',
      severity: 'warning',
      message: 'Project currently contains no files.',
    });
    return issues;
  }

  for (const file of files) {
    const ext = file.path.split('.').pop()?.toLowerCase() || '';

    if (ext === 'json') {
      try {
        JSON.parse(file.content);
      } catch (err) {
        issues.push({
          file: file.path,
          severity: 'error',
          message: `Invalid JSON: ${err instanceof Error ? err.message : 'Syntax error'}`,
        });
      }
    }

    if (ext === 'js' && !/\b(import|export)\b/.test(file.content)) {
      try {
        new Function(file.content);
      } catch (err) {
        issues.push({
          file: file.path,
          severity: 'error',
          message: `JavaScript syntax issue: ${err instanceof Error ? err.message : 'Parse error'}`,
        });
      }
    }

    if (ext === 'css') {
      const opens = (file.content.match(/\{/g) || []).length;
      const closes = (file.content.match(/\}/g) || []).length;
      if (opens !== closes) {
        issues.push({
          file: file.path,
          severity: 'error',
          message: `Unbalanced CSS braces (${opens} opening, ${closes} closing).`,
        });
      }
    }

    if (ext === 'svg') {
      if (!/<svg\b/i.test(file.content) || !/<\/svg>/i.test(file.content)) {
        issues.push({
          file: file.path,
          severity: 'error',
          message: 'SVG file is missing opening <svg> or closing </svg> tag.',
        });
      }
    }

    if (ext === 'html') {
      const linkMatches = [...file.content.matchAll(/<link\b[^>]*href=["']([^"']+)["']/gi)];
      for (const match of linkMatches) {
        const href = match[1];
        if (!/^https?:\/\//i.test(href) && !href.startsWith('//') && !href.startsWith('data:')) {
          if (!findFileByPath(files, href)) {
            issues.push({
              file: file.path,
              severity: 'warning',
              message: `Referenced stylesheet "${href}" was not found in project files.`,
            });
          }
        }
      }
      const scriptMatches = [...file.content.matchAll(/<script\b[^>]*src=["']([^"']+)["']/gi)];
      for (const match of scriptMatches) {
        const src = match[1];
        if (!/^https?:\/\//i.test(src) && !src.startsWith('//')) {
          if (!findFileByPath(files, src)) {
            issues.push({
              file: file.path,
              severity: 'warning',
              message: `Referenced script "${src}" was not found in project files.`,
            });
          }
        }
      }
    }

    if (/TODO|FIXME|PLACEHOLDER_IMPLEMENTATION/i.test(file.content)) {
      issues.push({
        file: file.path,
        severity: 'info',
        message: 'Contains TODO or placeholder marker — review or ask AI to complete.',
      });
    }
  }

  return issues;
}
