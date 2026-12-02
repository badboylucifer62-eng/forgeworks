import React, { useMemo, useState } from 'react';
import { FileMinus2, FilePlus2, GitCompare, RotateCcw, X } from 'lucide-react';
import type { PendingPatchReview } from '../types';
import { computeLineDiff, getDiffStats } from '../utils/codeDiff';

interface SurgicalDiffModalProps {
  patchReview: PendingPatchReview;
  onRollback: (review: PendingPatchReview) => void;
  onClose: () => void;
}

export const SurgicalDiffModal: React.FC<SurgicalDiffModalProps> = ({
  patchReview,
  onRollback,
  onClose,
}) => {
  const [selectedPath, setSelectedPath] = useState<string>(
    patchReview.updatedFiles[0]?.path || patchReview.deletedPaths[0] || ''
  );

  const selectedUpdate = useMemo(
    () => patchReview.updatedFiles.find((f) => f.path === selectedPath),
    [patchReview.updatedFiles, selectedPath]
  );

  const isDeletedFile = patchReview.deletedPaths.includes(selectedPath) && !selectedUpdate;

  const diffLines = useMemo(() => {
    if (!selectedPath) return [];
    const oldFile = patchReview.baseFiles.find((f) => f.path === selectedPath);
    if (isDeletedFile) {
      return computeLineDiff(oldFile?.content || '', '');
    }
    return computeLineDiff(oldFile?.content || '', selectedUpdate?.content || '');
  }, [patchReview.baseFiles, selectedPath, selectedUpdate, isDeletedFile]);

  const stats = useMemo(() => getDiffStats(diffLines), [diffLines]);

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-[1px] flex items-center justify-center p-4">
      <div className="w-full max-w-5xl max-h-[86vh] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
              <GitCompare className="w-4 h-4 text-blue-600 shrink-0" />
              Surgical Patch Diff Review
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
              {patchReview.summary}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onRollback(patchReview)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-950/70"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Rollback Patch
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
              aria-label="Close diff review"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 min-h-0 flex flex-col md:flex-row">
          {/* File list */}
          <aside className="w-full md:w-64 border-b md:border-b-0 md:border-r border-slate-200 dark:border-slate-800 p-2.5 overflow-y-auto space-y-1 bg-slate-50 dark:bg-slate-950 shrink-0 max-h-48 md:max-h-none">
            <div className="px-2 py-1 text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
              Changed Files ({patchReview.updatedFiles.length})
            </div>
            {patchReview.updatedFiles.map((f) => {
              const isNew = !patchReview.baseFiles.some((b) => b.path === f.path);
              const active = selectedPath === f.path;
              return (
                <button
                  key={f.path}
                  type="button"
                  onClick={() => setSelectedPath(f.path)}
                  className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-md text-left font-mono text-[11px] transition-colors ${
                    active
                      ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 font-medium'
                      : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <span className="truncate">{f.path}</span>
                  {isNew ? (
                    <span className="inline-flex items-center gap-0.5 text-[10px] text-emerald-600 dark:text-emerald-400 shrink-0">
                      <FilePlus2 className="w-3 h-3" /> New
                    </span>
                  ) : (
                    <span className="text-[10px] text-amber-600 dark:text-amber-400 shrink-0">
                      Mod
                    </span>
                  )}
                </button>
              );
            })}

            {patchReview.deletedPaths.length > 0 && (
              <>
                <div className="px-2 pt-2 pb-1 text-[11px] font-semibold uppercase tracking-wide text-red-500">
                  Removed Files ({patchReview.deletedPaths.length})
                </div>
                {patchReview.deletedPaths.map((dp) => (
                  <button
                    key={dp}
                    type="button"
                    onClick={() => setSelectedPath(dp)}
                    className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-md text-left font-mono text-[11px] transition-colors ${
                      selectedPath === dp
                        ? 'bg-red-50 dark:bg-red-950/60 text-red-700 dark:text-red-300 font-medium'
                        : 'text-red-600 dark:text-red-400 hover:bg-red-50/50 dark:hover:bg-red-950/30'
                    }`}
                  >
                    <span className="truncate">{dp}</span>
                    <FileMinus2 className="w-3 h-3 shrink-0" />
                  </button>
                ))}
              </>
            )}
          </aside>

          {/* Line diff viewer */}
          <div className="flex-1 min-w-0 flex flex-col bg-white dark:bg-slate-900">
            <div className="px-4 py-2 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs">
              <span className="font-mono text-slate-700 dark:text-slate-300 truncate">
                {selectedPath || 'Select a file'}
              </span>
              <span className="font-mono text-[11px] tabular-nums shrink-0">
                <span className="text-emerald-600 dark:text-emerald-400">+{stats.added}</span>
                {' / '}
                <span className="text-red-600 dark:text-red-400">-{stats.removed}</span>
              </span>
            </div>

            <div className="flex-1 overflow-auto font-mono text-[11px] p-2">
              {diffLines.length === 0 ? (
                <div className="p-6 text-center text-slate-400">
                  No line-level changes in this file.
                </div>
              ) : (
                diffLines.map((line, i) => (
                  <div
                    key={i}
                    className={`flex px-2 py-0.5 ${
                      line.type === 'add'
                        ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-900 dark:text-emerald-200'
                        : line.type === 'remove'
                          ? 'bg-red-50 dark:bg-red-950/40 text-red-900 dark:text-red-200'
                          : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    <span className="w-8 shrink-0 text-right pr-2 opacity-60 tabular-nums select-none">
                      {line.oldLine ?? ''}
                    </span>
                    <span className="w-8 shrink-0 text-right pr-2 opacity-60 tabular-nums select-none">
                      {line.newLine ?? ''}
                    </span>
                    <span className="w-4 shrink-0 select-none font-bold">
                      {line.type === 'add' ? '+' : line.type === 'remove' ? '-' : ' '}
                    </span>
                    <span className="whitespace-pre">{line.text}</span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
