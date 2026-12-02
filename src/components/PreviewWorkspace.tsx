import React, { Suspense, lazy, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Maximize2,
  Minimize2,
  Monitor,
  RefreshCw,
  Smartphone,
  Tablet,
  Terminal,
  Trash2,
  Wrench,
  X,
} from 'lucide-react';
import type { AiModelId, DesignAssetItem, ProjectCategory, ProjectFile } from '../types';
import { buildPreviewHtml } from '../utils/previewBundler';

const DocumentStudio = lazy(() =>
  import('./DocumentStudio').then((m) => ({ default: m.DocumentStudio }))
);
const DesignStudio = lazy(() =>
  import('./DesignStudio').then((m) => ({ default: m.DesignStudio }))
);
const WebsiteEcommerceStudio = lazy(() =>
  import('./website/WebsiteEcommerceStudio').then((m) => ({ default: m.WebsiteEcommerceStudio }))
);

const StudioFallback = () => (
  <div className="h-full flex items-center justify-center p-8 text-xs text-slate-500 dark:text-slate-400">
    Loading studio workspace...
  </div>
);

interface PreviewWorkspaceProps {
  projectId: string;
  ownerId: string;
  isSignedIn: boolean;
  isLocalDraft?: boolean;
  projectTitle: string;
  category: ProjectCategory;
  files: ProjectFile[];
  entryPreviewFile: string;
  preferredModel?: AiModelId;
  onUpdateDocumentFile: (jsonContent: string, markdownContent?: string) => void;
  onUpdateDesignSystem: (jsonContent: string, updatedAsset?: DesignAssetItem) => void;
  onSyncStorefrontFiles: (nextFiles: ProjectFile[], debounce?: boolean) => void;
  onAutoFixRuntimeError: (errorMsg: string) => void;
  onSwitchToCode: () => void;
  isFixingError?: boolean;
}

export const PreviewWorkspace: React.FC<PreviewWorkspaceProps> = ({
  projectId,
  ownerId,
  isSignedIn,
  isLocalDraft,
  projectTitle,
  category,
  files,
  entryPreviewFile,
  preferredModel,
  onUpdateDocumentFile,
  onUpdateDesignSystem,
  onSyncStorefrontFiles,
  onAutoFixRuntimeError,
  onSwitchToCode,
  isFixingError,
}) => {
  const [viewport, setViewport] = useState<'desktop' | 'tablet' | 'mobile'>('desktop');
  const [deviceOs, setDeviceOs] = useState<'android' | 'ios'>('android');
  const [reloadSeed, setReloadSeed] = useState(0);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [runtimeErrors, setRuntimeErrors] = useState<string[]>([]);
  const [consoleLogs, setConsoleLogs] = useState<
    Array<{ id: string; level: 'log' | 'info' | 'warn' | 'error'; message: string; time: string }>
  >([]);
  const [networkLogs, setNetworkLogs] = useState<
    Array<{ id: string; method: string; url: string; status: number; ok: boolean; durationMs: number; error?: string; time: string }>
  >([]);
  const [showConsole, setShowConsole] = useState(false);
  const [consoleTab, setConsoleTab] = useState<'all' | 'errors' | 'network'>('all');

  useEffect(() => {
    setRuntimeErrors([]);
    setConsoleLogs([]);
    setNetworkLogs([]);
  }, [files, entryPreviewFile, reloadSeed]);

  useEffect(() => {
    const handler = (ev: MessageEvent) => {
      if (!ev.data || ev.data.source !== 'forgeworks-preview') return;
      const now = new Date().toLocaleTimeString([], { hour12: false });

      if (ev.data.type === 'error') {
        const msg = String(ev.data.payload || 'Unknown runtime error');
        setRuntimeErrors((prev) => (prev.includes(msg) ? prev : [...prev.slice(-14), msg]));
        setConsoleLogs((prev) => [
          ...prev.slice(-79),
          {
            id: `err_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            level: 'error',
            message: msg,
            time: now,
          },
        ]);
      } else if (ev.data.type === 'console' && ev.data.payload) {
        const p = ev.data.payload as { level?: string; message?: string };
        const level =
          p.level === 'warn' || p.level === 'error' || p.level === 'info' ? p.level : 'log';
        setConsoleLogs((prev) => [
          ...prev.slice(-79),
          {
            id: `log_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            level,
            message: String(p.message || ''),
            time: now,
          },
        ]);
      } else if (ev.data.type === 'network' && ev.data.payload) {
        const p = ev.data.payload as {
          method?: string;
          url?: string;
          status?: number;
          ok?: boolean;
          durationMs?: number;
          error?: string;
        };
        setNetworkLogs((prev) => [
          ...prev.slice(-49),
          {
            id: `net_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            method: String(p.method || 'GET'),
            url: String(p.url || ''),
            status: Number(p.status || 0),
            ok: Boolean(p.ok),
            durationMs: Number(p.durationMs || 0),
            error: p.error ? String(p.error) : undefined,
            time: now,
          },
        ]);
      }
    };
    window.addEventListener('message', handler);
    return () => window.removeEventListener('message', handler);
  }, []);

  const hasHtmlPreview = useMemo(
    () =>
      files.some(
        (f) => f.path === entryPreviewFile && f.path.toLowerCase().endsWith('.html')
      ) || files.some((f) => f.path.toLowerCase().endsWith('.html')),
    [files, entryPreviewFile]
  );

  const srcDoc = useMemo(
    () => buildPreviewHtml(files, entryPreviewFile),
    [files, entryPreviewFile]
  );

  if (category === 'document' || entryPreviewFile.endsWith('document.json')) {
    return (
      <Suspense fallback={<StudioFallback />}>
        <DocumentStudio files={files} onUpdateDocumentFile={onUpdateDocumentFile} />
      </Suspense>
    );
  }

  if (category === 'design' || entryPreviewFile.endsWith('design-system.json')) {
    return (
      <Suspense fallback={<StudioFallback />}>
        <DesignStudio
          files={files}
          onUpdateDesignSystem={onUpdateDesignSystem}
          userId={isSignedIn ? ownerId : undefined}
          projectId={!isLocalDraft ? projectId : undefined}
        />
      </Suspense>
    );
  }

  if (
    files.some((f) => f.path === 'storefront.json' || f.path.endsWith('/storefront.json'))
  ) {
    return (
      <Suspense fallback={<StudioFallback />}>
        <WebsiteEcommerceStudio
          projectId={projectId}
          ownerId={ownerId}
          isSignedIn={isSignedIn}
          isLocalDraft={isLocalDraft}
          projectTitle={projectTitle}
          files={files}
          entryPreviewFile={entryPreviewFile}
          preferredModel={preferredModel}
          onSyncStorefrontFiles={onSyncStorefrontFiles}
        />
      </Suspense>
    );
  }

  if (!hasHtmlPreview) {
    return (
      <div className="h-full flex flex-col items-center justify-center p-8 text-center bg-slate-50 dark:bg-slate-950">
        <div className="max-w-md space-y-3">
          <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Source-Only Project
          </h3>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            This {category.replace('_', ' ')} project contains backend or non-browser source files without an HTML entry point. Inspect, validate, edit, or export the source code from the Code Editor.
          </p>
          <button
            type="button"
            onClick={onSwitchToCode}
            className="px-4 py-2 text-xs font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700"
          >
            Open Code Editor
          </button>
        </div>
      </div>
    );
  }

  const isMobileSim = category === 'mobile_app';

  const frameWidthClass = isMobileSim
    ? 'w-[375px] h-[740px] max-h-full'
    : viewport === 'desktop'
      ? 'w-full h-full'
      : viewport === 'tablet'
        ? 'w-[768px] max-w-full h-full'
        : 'w-[390px] max-w-full h-full';

  return (
    <div
      className={`flex flex-col bg-slate-100 dark:bg-slate-950 ${
        isFullscreen ? 'fixed inset-0 z-50' : 'h-full'
      }`}
    >
      {/* Preview Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800">
        <div className="flex items-center gap-2">
          {isMobileSim ? (
            <div className="flex items-center gap-1 p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800">
              <button
                type="button"
                onClick={() => setDeviceOs('android')}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors ${
                  deviceOs === 'android'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Android Frame
              </button>
              <button
                type="button"
                onClick={() => setDeviceOs('ios')}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors ${
                  deviceOs === 'ios'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                iOS Frame
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-1 p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800">
              <button
                type="button"
                onClick={() => setViewport('desktop')}
                title="Desktop viewport"
                className={`p-1.5 rounded-md transition-colors ${
                  viewport === 'desktop'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                <Monitor className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setViewport('tablet')}
                title="Tablet viewport"
                className={`p-1.5 rounded-md transition-colors ${
                  viewport === 'tablet'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                <Tablet className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setViewport('mobile')}
                title="Mobile viewport"
                className={`p-1.5 rounded-md transition-colors ${
                  viewport === 'mobile'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                <Smartphone className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          <span className="text-xs text-slate-500 dark:text-slate-400 truncate max-w-[320px]">
            {entryPreviewFile}
            {isMobileSim ? ' · Browser Simulator (build native APK/IPA in Build & Deploy)' : ''}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowConsole((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 tabular-nums ${
              showConsole
                ? 'border-blue-500 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300'
                : runtimeErrors.length > 0
                  ? 'border-amber-300 dark:border-amber-800 text-amber-700 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/40'
                  : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
            }`}
          >
            <Terminal className="w-3.5 h-3.5" />
            Console ({consoleLogs.length})
            {runtimeErrors.length > 0 && (
              <span className="text-red-600 dark:text-red-400 font-semibold">
                · {runtimeErrors.length} err
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setReloadSeed((s) => s + 1)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Reload
          </button>
          <button
            type="button"
            onClick={() => setIsFullscreen((v) => !v)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
          >
            {isFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
            {isFullscreen ? 'Exit Fullscreen' : 'Fullscreen'}
          </button>
        </div>
      </div>

      {/* Runtime Error Diagnostics Banner */}
      {runtimeErrors.length > 0 && (
        <div className="px-4 py-2.5 bg-amber-50 dark:bg-amber-950/50 border-b border-amber-200 dark:border-amber-900 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs text-amber-900 dark:text-amber-200 min-w-0">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
            <span className="truncate font-mono">{runtimeErrors[runtimeErrors.length - 1]}</span>
          </div>
          <button
            type="button"
            onClick={() => onAutoFixRuntimeError(runtimeErrors.join('\n'))}
            disabled={isFixingError}
            className="inline-flex items-center gap-1.5 px-3 py-1 text-xs font-medium rounded-md bg-amber-600 text-white hover:bg-amber-700 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <Wrench className="w-3.5 h-3.5" />
            {isFixingError ? 'Fixing...' : 'Auto-Fix Error with AI'}
          </button>
        </div>
      )}

      {/* Canvas Container */}
      <div className="flex-1 min-h-0 overflow-auto flex items-center justify-center p-4">
        {isMobileSim ? (
          <div
            className={`${frameWidthClass} flex flex-col bg-slate-900 shadow-lg border-4 border-slate-800 ${
              deviceOs === 'ios' ? 'rounded-[40px] p-3' : 'rounded-[28px] p-2.5'
            }`}
          >
            <div className="h-5 flex items-center justify-center shrink-0">
              {deviceOs === 'ios' ? (
                <div className="w-24 h-3.5 rounded-full bg-black" />
              ) : (
                <div className="w-2.5 h-2.5 rounded-full bg-black" />
              )}
            </div>
            <iframe
              key={`${reloadSeed}-${entryPreviewFile}`}
              title="Mobile App Live Simulator"
              sandbox="allow-scripts allow-forms allow-modals allow-popups"
              srcDoc={srcDoc}
              className={`w-full flex-1 bg-white ${
                deviceOs === 'ios' ? 'rounded-[28px]' : 'rounded-[18px]'
              }`}
            />
          </div>
        ) : (
          <iframe
            key={`${reloadSeed}-${entryPreviewFile}`}
            title="Live Workspace Preview"
            sandbox="allow-scripts allow-forms allow-modals allow-popups allow-pointer-lock"
            srcDoc={srcDoc}
            className={`${frameWidthClass} bg-white border border-slate-200 dark:border-slate-800 rounded-lg shadow-sm`}
          />
        )}
      </div>

      {/* Live Preview Runtime Console, Error & API Drawer */}
      {showConsole && (
        <div className="h-52 border-t border-slate-200 dark:border-slate-800 bg-slate-950 text-slate-100 flex flex-col shrink-0">
          <div className="px-3 py-1.5 border-b border-slate-800 flex items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-1.5">
              {(['all', 'errors', 'network'] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setConsoleTab(tab)}
                  className={`px-2 py-0.5 rounded font-medium capitalize transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                    consoleTab === tab
                      ? 'bg-slate-800 text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {tab === 'all'
                    ? `Logs (${consoleLogs.length})`
                    : tab === 'errors'
                      ? `Errors (${runtimeErrors.length})`
                      : `API / Fetch (${networkLogs.length})`}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setConsoleLogs([]);
                  setRuntimeErrors([]);
                  setNetworkLogs([]);
                }}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] text-slate-400 hover:text-slate-200 hover:bg-slate-800"
              >
                <Trash2 className="w-3 h-3" />
                Clear
              </button>
              <button
                type="button"
                onClick={() => setShowConsole(false)}
                className="p-0.5 rounded text-slate-400 hover:text-slate-200 hover:bg-slate-800"
                title="Close console"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-2.5 font-mono text-[11px] space-y-1">
            {consoleTab === 'all' &&
              (consoleLogs.length === 0 ? (
                <div className="text-slate-500 py-4 text-center">
                  No console output yet. Interact with the live preview above to inspect logs.
                </div>
              ) : (
                consoleLogs.map((entry) => (
                  <div
                    key={entry.id}
                    className={`flex items-start gap-2 ${
                      entry.level === 'error'
                        ? 'text-red-400'
                        : entry.level === 'warn'
                          ? 'text-amber-300'
                          : 'text-slate-200'
                    }`}
                  >
                    <span className="text-slate-500 shrink-0 tabular-nums">{entry.time}</span>
                    <span className="uppercase text-[10px] w-10 shrink-0 opacity-80">
                      {entry.level}
                    </span>
                    <span className="break-all whitespace-pre-wrap">{entry.message}</span>
                  </div>
                ))
              ))}

            {consoleTab === 'errors' &&
              (runtimeErrors.length === 0 ? (
                <div className="text-emerald-400 py-4 text-center">
                  Zero runtime errors recorded in preview session.
                </div>
              ) : (
                runtimeErrors.map((err, idx) => (
                  <div key={`${err}-${idx}`} className="text-red-400 break-all whitespace-pre-wrap">
                    [Error] {err}
                  </div>
                ))
              ))}

            {consoleTab === 'network' &&
              (networkLogs.length === 0 ? (
                <div className="text-slate-500 py-4 text-center">
                  No fetch() API calls captured yet.
                </div>
              ) : (
                networkLogs.map((net) => (
                  <div
                    key={net.id}
                    className={`flex items-center gap-2.5 ${
                      net.ok ? 'text-emerald-300' : 'text-amber-300'
                    }`}
                  >
                    <span className="text-slate-500 tabular-nums shrink-0">{net.time}</span>
                    <span className="font-semibold shrink-0">{net.method}</span>
                    <span className="tabular-nums shrink-0">
                      {net.status > 0 ? net.status : 'ERR'}
                    </span>
                    <span className="truncate flex-1 text-slate-200">{net.url}</span>
                    <span className="text-slate-500 tabular-nums shrink-0">{net.durationMs}ms</span>
                  </div>
                ))
              ))}
          </div>
        </div>
      )}
    </div>
  );
};
