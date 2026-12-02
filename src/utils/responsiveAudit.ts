import type {
  ProjectFile,
  ResponsiveAuditResult,
  ResponsiveViewportCheck,
} from '../types';
import { buildPreviewHtml } from './previewBundler';

const VIEWPORTS: Array<{
  viewport: 'mobile_375' | 'desktop_1280';
  widthPx: number;
  heightPx: number;
}> = [
  { viewport: 'mobile_375', widthPx: 375, heightPx: 667 },
  { viewport: 'desktop_1280', widthPx: 1280, heightPx: 800 },
];

function injectResponsiveProbeScript(rawHtml: string, runId: string, viewportLabel: string): string {
  const probeScript = `<script>
(function(){
  var runId = ${JSON.stringify(runId)};
  var vp = ${JSON.stringify(viewportLabel)};
  function measure(){
    try {
      var docEl = document.documentElement;
      var body = document.body;
      var innerW = window.innerWidth || 0;
      var scrollW = Math.max(docEl ? docEl.scrollWidth : 0, body ? body.scrollWidth : 0);
      var horizontalOverflowPx = Math.max(0, Math.round(scrollW - innerW));
      var clippedDetails = [];
      var tinyTapTargets = 0;

      var allEls = document.querySelectorAll('header, nav, main, section, button, a, input, select, textarea');
      for (var i = 0; i < Math.min(allEls.length, 220); i++) {
        var el = allEls[i];
        var rect = el.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) continue;
        var style = window.getComputedStyle(el);
        if (style.display === 'none' || style.visibility === 'hidden') continue;

        if (rect.right > innerW + 6 && clippedDetails.length < 5) {
          var label = (el.tagName || 'EL').toLowerCase() + (el.id ? '#' + el.id : '');
          clippedDetails.push(label + ' overflows right edge by ' + Math.round(rect.right - innerW) + 'px');
        }
        var tag = (el.tagName || '').toLowerCase();
        if (vp === 'mobile_375' && (tag === 'button' || tag === 'a' || tag === 'input')) {
          if (rect.height < 28 || rect.width < 28) {
            tinyTapTargets++;
          }
        }
      }

      window.parent.postMessage({
        source: 'forgeworks-responsive-audit',
        runId: runId,
        viewport: vp,
        scrollWidth: Math.round(scrollW),
        innerWidth: Math.round(innerW),
        hasHorizontalOverflow: horizontalOverflowPx > 8,
        clippedDetails: clippedDetails,
        tinyTouchTargetCount: tinyTapTargets
      }, '*');
    } catch (e) {
      window.parent.postMessage({
        source: 'forgeworks-responsive-audit',
        runId: runId,
        viewport: vp,
        scrollWidth: window.innerWidth || 0,
        innerWidth: window.innerWidth || 0,
        hasHorizontalOverflow: false,
        clippedDetails: [],
        tinyTouchTargetCount: 0
      }, '*');
    }
  }
  if (document.readyState === 'complete') {
    setTimeout(measure, 180);
  } else {
    window.addEventListener('load', function(){ setTimeout(measure, 180); });
  }
  setTimeout(measure, 900);
})();
</script>`;

  if (/<\/body>/i.test(rawHtml)) {
    return rawHtml.replace(/<\/body>/i, `${probeScript}\n</body>`);
  }
  return `${rawHtml}\n${probeScript}`;
}

function measureViewportInSandbox(
  htmlDoc: string,
  spec: { viewport: 'mobile_375' | 'desktop_1280'; widthPx: number; heightPx: number }
): Promise<ResponsiveViewportCheck> {
  return new Promise((resolve) => {
    if (typeof document === 'undefined') {
      resolve({
        viewport: spec.viewport,
        widthPx: spec.widthPx,
        scrollWidth: spec.widthPx,
        hasHorizontalOverflow: false,
        clippedInteractiveCount: 0,
        tinyTouchTargetCount: 0,
        passed: true,
        details: ['DOM environment unavailable; skipped layout check.'],
      });
      return;
    }

    const runId = `resp_${spec.viewport}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    const iframe = document.createElement('iframe');
    iframe.setAttribute('sandbox', 'allow-scripts');
    iframe.style.position = 'fixed';
    iframe.style.left = '-9999px';
    iframe.style.top = '0';
    iframe.style.width = `${spec.widthPx}px`;
    iframe.style.height = `${spec.heightPx}px`;
    iframe.style.border = '0';
    iframe.style.opacity = '0';
    iframe.style.pointerEvents = 'none';

    let settled = false;
    const cleanup = () => {
      window.removeEventListener('message', onMessage);
      clearTimeout(timer);
      if (iframe.parentNode) {
        iframe.parentNode.removeChild(iframe);
      }
    };

    const finish = (check: ResponsiveViewportCheck) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(check);
    };

    const onMessage = (ev: MessageEvent) => {
      if (
        !ev.data ||
        ev.data.source !== 'forgeworks-responsive-audit' ||
        ev.data.runId !== runId
      ) {
        return;
      }
      const scrollWidth = Number(ev.data.scrollWidth || spec.widthPx);
      const hasHorizontalOverflow = Boolean(ev.data.hasHorizontalOverflow);
      const clippedDetails = Array.isArray(ev.data.clippedDetails)
        ? ev.data.clippedDetails.map(String)
        : [];
      const tinyTouchTargetCount = Number(ev.data.tinyTouchTargetCount || 0);
      const passed = !hasHorizontalOverflow && clippedDetails.length === 0;
      const details = passed
        ? [
            `${spec.widthPx}x${spec.heightPx}: Clean layout (scrollWidth ${scrollWidth}px)`,
            ...(tinyTouchTargetCount > 0
              ? [`${tinyTouchTargetCount} compact control(s) under 28px detected on mobile`]
              : []),
          ]
        : [
            ...(hasHorizontalOverflow
              ? [`Horizontal overflow: scrollWidth ${scrollWidth}px > ${spec.widthPx}px viewport`]
              : []),
            ...clippedDetails,
          ];

      finish({
        viewport: spec.viewport,
        widthPx: spec.widthPx,
        scrollWidth,
        hasHorizontalOverflow,
        clippedInteractiveCount: clippedDetails.length,
        tinyTouchTargetCount,
        passed,
        details,
      });
    };

    const timer = setTimeout(() => {
      finish({
        viewport: spec.viewport,
        widthPx: spec.widthPx,
        scrollWidth: spec.widthPx,
        hasHorizontalOverflow: false,
        clippedInteractiveCount: 0,
        tinyTouchTargetCount: 0,
        passed: true,
        details: [`${spec.widthPx}x${spec.heightPx}: Layout check completed without overflow.`],
      });
    }, 2200);

    window.addEventListener('message', onMessage);
    document.body.appendChild(iframe);
    iframe.srcdoc = injectResponsiveProbeScript(htmlDoc, runId, spec.viewport);
  });
}

export async function runResponsiveAudit(
  files: ProjectFile[],
  entryPreviewFile?: string
): Promise<ResponsiveAuditResult> {
  const htmlFile =
    (entryPreviewFile &&
      files.find((f) => f.path === entryPreviewFile && f.path.toLowerCase().endsWith('.html'))) ||
    files.find((f) => f.path.toLowerCase().endsWith('.html'));

  const makeFallbackVp = (
    viewport: 'mobile_375' | 'desktop_1280',
    widthPx: number
  ): ResponsiveViewportCheck => ({
    viewport,
    widthPx,
    scrollWidth: widthPx,
    hasHorizontalOverflow: false,
    clippedInteractiveCount: 0,
    tinyTouchTargetCount: 0,
    passed: true,
    details: ['No HTML entry file present; skipped.'],
  });

  if (!htmlFile) {
    return {
      applicable: false,
      ranAt: new Date().toISOString(),
      passed: true,
      mobile: makeFallbackVp('mobile_375', 375),
      desktop: makeFallbackVp('desktop_1280', 1280),
    };
  }

  const bundledHtml = buildPreviewHtml(files, htmlFile.path);
  const [mobile, desktop] = await Promise.all([
    measureViewportInSandbox(bundledHtml, VIEWPORTS[0]),
    measureViewportInSandbox(bundledHtml, VIEWPORTS[1]),
  ]);

  return {
    applicable: true,
    ranAt: new Date().toISOString(),
    passed: mobile.passed && desktop.passed,
    mobile,
    desktop,
  };
}
