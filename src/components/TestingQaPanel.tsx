import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FlaskConical,
  Loader2,
  Monitor,
  Play,
  ShieldCheck,
  Smartphone,
  Wrench,
  XCircle,
} from 'lucide-react';
import { verifyWorkspaceFiles } from '../services/aiClient';
import { runResponsiveAudit } from '../utils/responsiveAudit';
import type {
  ProjectRecord,
  QualityControlReport,
  ResponsiveAuditResult,
  VerificationCheckItem,
  WorkspaceVerifyResult,
} from '../types';

interface TestingQaPanelProps {
  project: ProjectRecord;
  lastVerifyResult: WorkspaceVerifyResult | null;
  responsiveAudit?: ResponsiveAuditResult | null;
  qcReport?: QualityControlReport | null;
  isBusy: boolean;
  onUpdateVerifyResult: (res: WorkspaceVerifyResult, responsive?: ResponsiveAuditResult) => void;
  onJumpToFile: (path: string) => void;
  onAutoFixWithAi: (errorLog: string, targetFile: string) => Promise<void> | void;
}

type AreaFilter = 'all' | VerificationCheckItem['area'];

export const TestingQaPanel: React.FC<TestingQaPanelProps> = ({
  project,
  lastVerifyResult,
  responsiveAudit: externalResponsiveAudit = null,
  qcReport = null,
  isBusy,
  onUpdateVerifyResult,
  onJumpToFile,
  onAutoFixWithAi,
}) => {
  const [running, setRunning] = useState(false);
  const [fixing, setFixing] = useState(false);
  const [areaFilter, setAreaFilter] = useState<AreaFilter>('all');
  const [panelError, setPanelError] = useState<string | null>(null);
  const [localResponsive, setLocalResponsive] = useState<ResponsiveAuditResult | null>(null);

  const activeResponsive = externalResponsiveAudit || localResponsive;

  const handleRunVerification = async () => {
    setRunning(true);
    setPanelError(null);
    try {
      const [result, responsiveRes] = await Promise.all([
        verifyWorkspaceFiles(project.files),
        runResponsiveAudit(project.files, project.entryPreviewFile).catch(() => null),
      ]);
      if (responsiveRes) {
        setLocalResponsive(responsiveRes);
      }
      onUpdateVerifyResult(result, responsiveRes || undefined);
    } catch (err) {
      setPanelError(err instanceof Error ? err.message : 'Verification failed.');
    } finally {
      setRunning(false);
    }
  };

  const handleAutoFixErrors = async () => {
    if (!lastVerifyResult || lastVerifyResult.errorCount === 0) return;
    const errors = lastVerifyResult.checks.filter((c) => c.severity === 'error');
    const summaryLog = errors
      .map((e) => `[${e.area.toUpperCase()}] ${e.file || 'workspace'}: ${e.title} — ${e.message}`)
      .join('\n');
    const targetFile = errors[0]?.file || project.entryPreviewFile || project.files[0]?.path || 'app.js';

    setFixing(true);
    setPanelError(null);
    try {
      await onAutoFixWithAi(summaryLog, targetFile);
    } finally {
      setFixing(false);
    }
  };

  const combinedChecks = useMemo(() => {
    const base = lastVerifyResult?.checks ? [...lastVerifyResult.checks] : [];
    if (activeResponsive && activeResponsive.applicable) {
      base.push(
        {
          id: 'resp-mobile-375',
          area: 'responsive',
          title: 'Mobile Viewport (375px)',
          file: project.entryPreviewFile,
          severity: activeResponsive.mobile.passed ? 'pass' : 'warning',
          message: activeResponsive.mobile.details.join(' · '),
        },
        {
          id: 'resp-desktop-1280',
          area: 'responsive',
          title: 'Desktop Viewport (1280px)',
          file: project.entryPreviewFile,
          severity: activeResponsive.desktop.passed ? 'pass' : 'warning',
          message: activeResponsive.desktop.details.join(' · '),
        }
      );
    }
    return base;
  }, [lastVerifyResult, activeResponsive, project.entryPreviewFile]);

  const filteredChecks = useMemo(() => {
    if (areaFilter === 'all') return combinedChecks;
    return combinedChecks.filter((c) => c.area === areaFilter);
  }, [combinedChecks, areaFilter]);

  const counts = useMemo(() => {
    return {
      pass: combinedChecks.filter((c) => c.severity === 'pass').length,
      warning: combinedChecks.filter((c) => c.severity === 'warning').length,
      error: combinedChecks.filter((c) => c.severity === 'error').length,
    };
  }, [combinedChecks]);

  return (
    <div className="h-full overflow-y-auto p-6 max-w-5xl mx-auto space-y-6">
      {/* 8-Stage QC Gate Banner */}
      {qcReport && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-slate-100">
              <ShieldCheck
                className={`w-4 h-4 ${
                  qcReport.exportGatePassed ? 'text-emerald-600' : 'text-red-600'
                }`}
              />
              <span>
                8-Stage Quality Control Gate ·{' '}
                {qcReport.exportGatePassed ? 'Ready for Export' : 'Export Gate Blocked'}
              </span>
            </div>
            {qcReport.lastVerifiedAt && (
              <span className="text-[11px] text-slate-400 tabular-nums">
                Checked {new Date(qcReport.lastVerifiedAt).toLocaleTimeString()}
              </span>
            )}
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
            {qcReport.stages.map((st) => (
              <div
                key={st.id}
                className={`px-2.5 py-1.5 rounded-md border flex items-center justify-between gap-1.5 ${
                  st.status === 'completed'
                    ? 'border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300'
                    : st.status === 'failed'
                      ? 'border-red-200 dark:border-red-900/60 bg-red-50/50 dark:bg-red-950/30 text-red-800 dark:text-red-300'
                      : st.status === 'warning'
                        ? 'border-amber-200 dark:border-amber-900/60 bg-amber-50/50 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300'
                        : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-slate-500'
                }`}
              >
                <span className="truncate font-medium">{st.label}</span>
                <span className="uppercase text-[10px] shrink-0">{st.status}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Header & Controls */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Automated Verification, Dependency Audit, Responsive & Unit Test Suite
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Compiles JS/TS via esbuild, audits package.json/requirements.txt imports, checks Python & SQL schemas, measures 375px mobile & 1280px desktop layout, and executes unit tests.
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {lastVerifyResult && lastVerifyResult.errorCount > 0 && (
              <button
                type="button"
                disabled={isBusy || fixing || running}
                onClick={handleAutoFixErrors}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-amber-600 text-white hover:bg-amber-700 disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                {fixing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Wrench className="w-3.5 h-3.5" />}
                {fixing ? 'Auto-Fixing...' : 'Auto-Fix Errors & Retest'}
              </button>
            )}
            <button
              type="button"
              disabled={running || fixing}
              onClick={handleRunVerification}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              {running ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
              {running ? 'Running Full Audit...' : 'Run Verification & Tests'}
            </button>
          </div>
        </div>

        {panelError && (
          <div className="px-3 py-2 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
            {panelError}
          </div>
        )}

        {lastVerifyResult && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-3 border-t border-slate-100 dark:border-slate-800 text-xs">
            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
              <div className="text-slate-500 dark:text-slate-400">Overall Status</div>
              <div
                className={`text-sm font-semibold mt-0.5 ${
                  lastVerifyResult.passed
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-red-600 dark:text-red-400'
                }`}
              >
                {lastVerifyResult.passed ? 'All Blocking Checks Passed' : 'Errors Found'}
              </div>
            </div>
            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
              <div className="text-slate-500 dark:text-slate-400">Passed</div>
              <div className="text-base font-semibold text-emerald-600 dark:text-emerald-400 tabular-nums mt-0.5">
                {counts.pass}
              </div>
            </div>
            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
              <div className="text-slate-500 dark:text-slate-400">Warnings</div>
              <div className="text-base font-semibold text-amber-600 dark:text-amber-400 tabular-nums mt-0.5">
                {counts.warning}
              </div>
            </div>
            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
              <div className="text-slate-500 dark:text-slate-400">Errors · Duration</div>
              <div className="text-base font-semibold text-slate-900 dark:text-slate-100 tabular-nums mt-0.5">
                {counts.error} · {lastVerifyResult.durationMs}ms
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Responsive Audit & Dependency Manifest Summary Cards */}
      {(lastVerifyResult?.dependencyAudit || activeResponsive?.applicable) && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {lastVerifyResult?.dependencyAudit && (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-slate-900 dark:text-slate-100">
                  Dependency Manifest Consistency
                </span>
                <span
                  className={`font-medium ${
                    lastVerifyResult.dependencyAudit.passed
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-amber-600 dark:text-amber-400'
                  }`}
                >
                  {lastVerifyResult.dependencyAudit.passed ? 'Consistent' : 'Missing Declarations'}
                </span>
              </div>
              <p className="text-slate-600 dark:text-slate-400">
                {lastVerifyResult.dependencyAudit.summary}
              </p>
              {lastVerifyResult.dependencyAudit.declaredPackages.length > 0 && (
                <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
                  Declared: {lastVerifyResult.dependencyAudit.declaredPackages.join(', ')}
                </div>
              )}
            </div>
          )}

          {activeResponsive && activeResponsive.applicable && (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-slate-900 dark:text-slate-100">
                  Responsive Viewport Audit
                </span>
                <span
                  className={`font-medium ${
                    activeResponsive.passed
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-amber-600 dark:text-amber-400'
                  }`}
                >
                  {activeResponsive.passed ? 'No Overflow' : 'Overflow Detected'}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2 pt-1">
                <div className="p-2 rounded bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex items-center gap-2">
                  <Smartphone className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                  <div className="min-w-0">
                    <div className="font-medium text-slate-800 dark:text-slate-200">375px Mobile</div>
                    <div className="text-[11px] text-slate-500 truncate">
                      {activeResponsive.mobile.passed ? 'Clean fit' : `${activeResponsive.mobile.scrollWidth}px wide`}
                    </div>
                  </div>
                </div>
                <div className="p-2 rounded bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex items-center gap-2">
                  <Monitor className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                  <div className="min-w-0">
                    <div className="font-medium text-slate-800 dark:text-slate-200">1280px Desktop</div>
                    <div className="text-[11px] text-slate-500 truncate">
                      {activeResponsive.desktop.passed ? 'Clean fit' : `${activeResponsive.desktop.scrollWidth}px wide`}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {!lastVerifyResult ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center space-y-3">
          <FlaskConical className="w-8 h-8 text-slate-400 mx-auto" />
          <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
            No verification run recorded yet for this session
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
            Click "Run Verification & Tests" above to validate syntax, dependencies, SQL schemas, responsive viewports, security boundaries, and execute unit tests.
          </p>
        </div>
      ) : (
        <>
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center gap-1.5">
              {(
                ['all', 'frontend', 'backend', 'database', 'dependencies', 'responsive', 'security', 'tests'] as const
              ).map((area) => (
                <button
                  key={area}
                  type="button"
                  onClick={() => setAreaFilter(area)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md capitalize transition-colors ${
                    areaFilter === area
                      ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                      : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  {area}
                </button>
              ))}
            </div>

            <div className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
              {filteredChecks.length === 0 ? (
                <div className="p-6 text-center text-slate-500 dark:text-slate-400">
                  No checks recorded in the "{areaFilter}" category.
                </div>
              ) : (
                filteredChecks.map((check) => (
                  <div
                    key={check.id}
                    className="px-4 py-3 flex flex-wrap items-start justify-between gap-3"
                  >
                    <div className="flex items-start gap-2.5 min-w-0 flex-1">
                      {check.severity === 'pass' ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                      ) : check.severity === 'warning' ? (
                        <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                      ) : (
                        <XCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                      )}
                      <div className="space-y-0.5 min-w-0">
                        <div className="font-medium text-slate-900 dark:text-slate-100">
                          {check.title}
                          <span className="ml-2 text-[11px] uppercase tracking-wide text-slate-400">
                            {check.area}
                          </span>
                        </div>
                        <div className="text-slate-600 dark:text-slate-400 break-words">
                          {check.message}
                        </div>
                      </div>
                    </div>

                    {check.file && (
                      <button
                        type="button"
                        onClick={() => onJumpToFile(check.file!)}
                        className="px-2.5 py-1 font-mono text-[11px] rounded border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-blue-500 hover:text-blue-600 shrink-0"
                      >
                        Open {check.file}
                      </button>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>

          {lastVerifyResult.testOutput.length > 0 && (
            <div className="bg-slate-950 text-slate-100 border border-slate-800 rounded-xl p-4 space-y-2">
              <div className="text-xs font-semibold text-slate-300">
                Unit Test Execution Log
              </div>
              <pre className="text-[11px] font-mono leading-relaxed whitespace-pre-wrap text-slate-200 overflow-x-auto">
                {lastVerifyResult.testOutput.join('\n\n')}
              </pre>
            </div>
          )}
        </>
      )}
    </div>
  );
};
