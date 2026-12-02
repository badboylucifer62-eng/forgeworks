import React, { Suspense, lazy, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle2,
  Code2,
  Database,
  Download,
  Eye,
  FlaskConical,
  Gamepad2,
  GitCompare,
  GraduationCap,
  History,
  Layers,
  Loader2,
  Play,
  Rocket,
  RotateCcw,
  Save,
  Send,
  X,
  XCircle,
} from 'lucide-react';
import type {
  AiModelId,
  ChatTurn,
  CodeAssistAction,
  CodeAssistResult,
  DesignAssetItem,
  PendingPatchReview,
  PipelineStepState,
  PlanResult,
  ProjectFile,
  ProjectRecord,
  ProjectVersion,
  QualityControlReport,
  ResponsiveAuditResult,
  StructuredApiErrorPayload,
  WorkspaceVerifyResult,
} from '../types';
import { PreviewWorkspace } from './PreviewWorkspace';
import { exportProjectAsZip } from '../utils/exportUtils';
import { MAX_PROMPT_CHARS } from '../utils/promptLimits';
import { PromptCounterBar } from './PromptCounterBar';
import { parseAppPlanFromFiles } from '../utils/appPlanHelper';

const CodeWorkbench = lazy(() =>
  import('./CodeWorkbench').then((m) => ({ default: m.CodeWorkbench }))
);
const ArchitectureDbPanel = lazy(() =>
  import('./ArchitectureDbPanel').then((m) => ({ default: m.ArchitectureDbPanel }))
);
const TestingQaPanel = lazy(() =>
  import('./TestingQaPanel').then((m) => ({ default: m.TestingQaPanel }))
);
const BuildDeployPanel = lazy(() =>
  import('./BuildDeployPanel').then((m) => ({ default: m.BuildDeployPanel }))
);
const GameStudioPanel = lazy(() =>
  import('./GameStudioPanel').then((m) => ({ default: m.GameStudioPanel }))
);
const AiTutorStudio = lazy(() =>
  import('./AiTutorStudio').then((m) => ({ default: m.AiTutorStudio }))
);

const TabLoadingFallback = () => (
  <div className="h-full flex items-center justify-center p-8 text-xs text-slate-500 dark:text-slate-400">
    Loading panel...
  </div>
);

interface StudioWorkspaceProps {
  project: ProjectRecord;
  activeFilePath: string;
  chatTurns: ChatTurn[];
  activePlan: PlanResult | null;
  isBusy: boolean;
  isSignedIn: boolean;
  preferredModel: AiModelId;
  onChangePreferredModel: (model: AiModelId) => void;
  lastAiError?: StructuredApiErrorPayload | null;
  onClearAiError?: () => void;
  onSelectFile: (path: string) => void;
  onUpdateFileContent: (path: string, content: string) => void;
  onAddFile: (file: ProjectFile) => void;
  onDeleteFile: (path: string) => void;
  onUploadFiles: (files: ProjectFile[]) => void;
  onSendChatPrompt: (prompt: string) => void;
  onSubmitClarifications: (answers: Record<string, string>) => void;
  onBuildFromPlan: () => void;
  onRunAiCodeAction: (params: {
    action: CodeAssistAction;
    filePath: string;
    prompt?: string;
    selectedCode?: string;
    targetLanguage?: string;
    language?: string;
    skillLevel?: 'beginner' | 'intermediate' | 'advanced';
    errorLog?: string;
    autoApply?: boolean;
    modelOverride?: AiModelId;
  }) => Promise<CodeAssistResult | null>;
  onApplyAiFiles: (updatedFiles: ProjectFile[], label: string) => Promise<void> | void;
  onSaveSnapshot: (label?: string) => void;
  onRestoreVersion: (version: ProjectVersion) => void;
  onRenameProject: (newTitle: string) => void;
  onUpdateDocumentFile: (jsonContent: string, markdownContent?: string) => void;
  onUpdateDesignSystem: (jsonContent: string, updatedAsset?: DesignAssetItem) => void;
  onSyncStorefrontFiles: (nextFiles: ProjectFile[], debounce?: boolean) => void;
  pipelineSteps?: PipelineStepState[];
  lastVerifyResult?: WorkspaceVerifyResult | null;
  responsiveAudit?: ResponsiveAuditResult | null;
  qcReport?: QualityControlReport | null;
  latestPatchReview?: PendingPatchReview | null;
  onOpenPatchReview?: () => void;
  onRollbackPatch?: (review: PendingPatchReview) => void;
  onUpdateVerifyResult?: (res: WorkspaceVerifyResult, responsive?: ResponsiveAuditResult) => void;
  onAutoFixVerificationErrors?: (errorLog: string, targetFile: string) => Promise<void> | void;
  onContinuePendingModules?: (targetModuleIds?: string[]) => void;
  onBackToDashboard: () => void;
  onSignIn: () => void;
}

export const StudioWorkspace: React.FC<StudioWorkspaceProps> = ({
  project,
  activeFilePath,
  chatTurns,
  activePlan,
  isBusy,
  isSignedIn,
  preferredModel,
  onChangePreferredModel,
  lastAiError,
  onClearAiError,
  onSelectFile,
  onUpdateFileContent,
  onAddFile,
  onDeleteFile,
  onUploadFiles,
  onSendChatPrompt,
  onSubmitClarifications,
  onBuildFromPlan,
  onRunAiCodeAction,
  onApplyAiFiles,
  onSaveSnapshot,
  onRestoreVersion,
  onRenameProject,
  onUpdateDocumentFile,
  onUpdateDesignSystem,
  onSyncStorefrontFiles,
  pipelineSteps = [],
  lastVerifyResult = null,
  responsiveAudit = null,
  qcReport = null,
  latestPatchReview = null,
  onOpenPatchReview,
  onRollbackPatch,
  onUpdateVerifyResult,
  onAutoFixVerificationErrors,
  onContinuePendingModules,
  onBackToDashboard,
  onSignIn,
}) => {
  const isGameProject =
    project.category === 'game' ||
    project.files.some((f) => f.path === 'game-manifest.json' || f.path === 'game.js');

  const storedAppPlan = useMemo(() => parseAppPlanFromFiles(project.files), [project.files]);
  const pendingModuleCount = useMemo(
    () =>
      storedAppPlan?.modules.filter((m) => m.status === 'pending' || m.status === 'failed')
        .length ?? 0,
    [storedAppPlan]
  );

  const [rightTab, setRightTab] = useState<
    'preview' | 'code' | 'game_studio' | 'ai_tutor' | 'architecture' | 'testing' | 'deploy' | 'history'
  >(project.category === 'code' ? 'code' : 'preview');
  const [chatInput, setChatInput] = useState('');
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState(project.title);
  const [clarifySelections, setClarifySelections] = useState<Record<string, string>>({});
  const [savedNotice, setSavedNotice] = useState(false);
  const [expandedTurns, setExpandedTurns] = useState<Record<string, boolean>>({});
  const [chatError, setChatError] = useState<string | null>(null);
  const [exportGateModalOpen, setExportGateModalOpen] = useState(false);

  const handleExportZipClick = () => {
    if (qcReport && !qcReport.exportGatePassed) {
      setExportGateModalOpen(true);
      return;
    }
    exportProjectAsZip(project);
  };

  const isChatOverLimit = chatInput.length > MAX_PROMPT_CHARS;

  const handleChatSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!chatInput.trim() || isBusy) return;
    if (isChatOverLimit) {
      setChatError(
        `Prompt exceeds the ${MAX_PROMPT_CHARS.toLocaleString('en-US')}-character limit (${chatInput.length.toLocaleString('en-US')} characters).`
      );
      return;
    }
    setChatError(null);
    onSendChatPrompt(chatInput.trim());
    setChatInput('');
  };

  const handleSaveClick = async () => {
    await onSaveSnapshot();
    setSavedNotice(true);
    setTimeout(() => setSavedNotice(false), 1800);
  };

  return (
    <div className="h-[calc(100vh-57px)] flex flex-col bg-slate-50 dark:bg-slate-950">
      {/* Studio Sub-Toolbar */}
      <div className="px-4 py-2 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onBackToDashboard}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Dashboard
          </button>

          {editingTitle ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                onRenameProject(titleDraft);
                setEditingTitle(false);
              }}
              className="flex items-center gap-1.5"
            >
              <input
                type="text"
                value={titleDraft}
                onChange={(e) => setTitleDraft(e.target.value)}
                className="px-2 py-1 text-sm font-semibold rounded border border-blue-500 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                autoFocus
              />
              <button
                type="submit"
                className="px-2.5 py-1 text-xs font-medium rounded bg-blue-600 text-white"
              >
                Save
              </button>
            </form>
          ) : (
            <button
              type="button"
              onClick={() => {
                setTitleDraft(project.title);
                setEditingTitle(true);
              }}
              className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate hover:underline"
              title="Click to rename project"
            >
              {project.title}
            </button>
          )}

          <div className="hidden md:flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <span aria-hidden="true">·</span>
            <span>{project.techStack}</span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">v{project.currentVersion}</span>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {/* Right Workspace Switcher */}
          <div className="flex items-center gap-1 p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 overflow-x-auto max-w-full">
            <button
              type="button"
              onClick={() => setRightTab('preview')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                rightTab === 'preview'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              <Eye className="w-3.5 h-3.5" />
              Preview
            </button>
            <button
              type="button"
              onClick={() => setRightTab('code')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                rightTab === 'code'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              <Code2 className="w-3.5 h-3.5" />
              Code
            </button>
            {isGameProject && (
              <button
                type="button"
                onClick={() => setRightTab('game_studio')}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  rightTab === 'game_studio'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                <Gamepad2 className="w-3.5 h-3.5" />
                Game Studio
              </button>
            )}
            <button
              type="button"
              onClick={() => setRightTab('ai_tutor')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                rightTab === 'ai_tutor'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              <GraduationCap className="w-3.5 h-3.5" />
              AI Tutor
            </button>
            <button
              type="button"
              onClick={() => setRightTab('architecture')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                rightTab === 'architecture'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              <Database className="w-3.5 h-3.5" />
              Architecture & DB
            </button>
            <button
              type="button"
              onClick={() => setRightTab('testing')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                rightTab === 'testing'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              <FlaskConical className="w-3.5 h-3.5" />
              Testing & QA
              {lastVerifyResult && lastVerifyResult.errorCount > 0 && (
                <span className="text-[11px] text-red-600 dark:text-red-400 tabular-nums">
                  ({lastVerifyResult.errorCount})
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setRightTab('deploy')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                rightTab === 'deploy'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              <Rocket className="w-3.5 h-3.5" />
              Build & Deploy
            </button>
            <button
              type="button"
              onClick={() => setRightTab('history')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                rightTab === 'history'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              <History className="w-3.5 h-3.5" />
              Versions ({project.versions.length})
            </button>
          </div>

          {isSignedIn ? (
            <button
              type="button"
              onClick={handleSaveClick}
              disabled={isBusy}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              {savedNotice ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Save className="w-3.5 h-3.5" />}
              {savedNotice ? 'Saved' : 'Save Version'}
            </button>
          ) : (
            <button
              type="button"
              onClick={onSignIn}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-blue-200 dark:border-blue-800 text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/40 whitespace-nowrap shrink-0"
            >
              Sign in to Save
            </button>
          )}

          <button
            type="button"
            onClick={handleExportZipClick}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:opacity-90 whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            Export ZIP
          </button>
        </div>
      </div>

      {/* Main Split Workspace */}
      <div className="flex-1 flex flex-col lg:flex-row min-h-0">
        {/* Left AI Copilot & Planning Panel */}
        <aside className="w-full lg:w-[360px] xl:w-[400px] border-b lg:border-b-0 lg:border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col max-h-[42vh] lg:max-h-none shrink-0">
          <div className="px-4 py-2 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
              AI Architect & Copilot
            </span>
            <div className="flex items-center gap-2">
              {isBusy && (
                <span className="inline-flex items-center gap-1 text-xs text-blue-600 dark:text-blue-400">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  Working
                </span>
              )}
              <select
                aria-label="Copilot AI model"
                value={preferredModel}
                onChange={(e) => onChangePreferredModel(e.target.value as AiModelId)}
                className="px-2 py-0.5 text-[11px] rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300"
              >
                <option value="gemini-4-hydrogen">Gemini 4 Hydrogen</option>
                <option value="gemini-3.1-flash-lite">Gemini 3.1 Flash Lite</option>
              </select>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-4">
            {/* Autonomous Build Pipeline Stages */}
            {pipelineSteps.length > 0 && (
              <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 space-y-2">
                <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  Autonomous Build Pipeline
                </div>
                <div className="space-y-1.5">
                  {pipelineSteps.map((step) => (
                    <div key={step.id} className="flex items-start gap-2 text-xs">
                      {step.status === 'running' ? (
                        <Loader2 className="w-3.5 h-3.5 text-blue-600 animate-spin shrink-0 mt-0.5" />
                      ) : step.status === 'completed' ? (
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                      ) : step.status === 'failed' ? (
                        <XCircle className="w-3.5 h-3.5 text-red-600 shrink-0 mt-0.5" />
                      ) : (
                        <span className="w-3.5 h-3.5 inline-flex items-center justify-center text-[10px] text-slate-400 shrink-0">
                          ·
                        </span>
                      )}
                      <div className="min-w-0">
                        <div className="font-medium text-slate-800 dark:text-slate-200">
                          {step.label}
                        </div>
                        {step.detail && (
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            {step.detail}
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Modular App Completion Tracker */}
            {storedAppPlan && storedAppPlan.modules.length > 0 && !activePlan && (
              <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-300">
                    <Layers className="w-3.5 h-3.5 text-blue-600" />
                    Module Completion (
                    <span className="tabular-nums">
                      {storedAppPlan.modules.filter((m) => m.status === 'completed' || m.status === 'verified').length}/
                      {storedAppPlan.modules.length}
                    </span>
                    )
                  </div>
                  {pendingModuleCount > 0 && onContinuePendingModules && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => onContinuePendingModules()}
                      className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded-md bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap shrink-0"
                    >
                      <Play className="w-3 h-3" />
                      Resume ({pendingModuleCount})
                    </button>
                  )}
                </div>

                <div className="space-y-1">
                  {storedAppPlan.modules.map((mod) => (
                    <div
                      key={mod.id}
                      className="flex items-center justify-between gap-2 text-xs py-0.5"
                    >
                      <div className="flex items-center gap-1.5 min-w-0">
                        {mod.status === 'verified' || mod.status === 'completed' ? (
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                        ) : mod.status === 'failed' ? (
                          <XCircle className="w-3.5 h-3.5 text-red-600 shrink-0" />
                        ) : mod.status === 'building' ? (
                          <Loader2 className="w-3.5 h-3.5 text-blue-600 animate-spin shrink-0" />
                        ) : (
                          <span className="w-3.5 h-3.5 inline-flex items-center justify-center text-slate-400 shrink-0">
                            ·
                          </span>
                        )}
                        <span className="truncate text-slate-800 dark:text-slate-200">
                          {mod.number}. {mod.title}
                        </span>
                      </div>
                      <span
                        className={`text-[10px] uppercase tracking-wide shrink-0 ${
                          mod.status === 'verified'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : mod.status === 'completed'
                              ? 'text-blue-600 dark:text-blue-400'
                              : mod.status === 'failed'
                                ? 'text-red-600 dark:text-red-400'
                                : 'text-slate-400'
                        }`}
                      >
                        {mod.status}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Active Plan / Clarifying Questions */}
            {activePlan && (
              <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 space-y-3">
                <div className="space-y-1">
                  <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    Architecture Plan · {activePlan.recommendedTechStack}
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                    {activePlan.reasoning}
                  </p>
                </div>

                {activePlan.requirements && (
                  <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-1 text-[11px] text-slate-600 dark:text-slate-400">
                    {activePlan.requirements.screens?.length > 0 && (
                      <div>
                        <span className="font-semibold text-slate-700 dark:text-slate-300">Screens:</span>{' '}
                        {activePlan.requirements.screens.join(', ')}
                      </div>
                    )}
                    {activePlan.requirements.roles?.length > 0 && (
                      <div>
                        <span className="font-semibold text-slate-700 dark:text-slate-300">Roles:</span>{' '}
                        {activePlan.requirements.roles.join(', ')}
                      </div>
                    )}
                    <div>
                      <span className="font-semibold text-slate-700 dark:text-slate-300">Database:</span>{' '}
                      {activePlan.requirements.databaseEngine}
                    </div>
                  </div>
                )}

                {activePlan.modules && activePlan.modules.length > 0 ? (
                  <ol className="space-y-1.5 pt-2 border-t border-slate-200 dark:border-slate-800">
                    {activePlan.modules.map((mod) => (
                      <li key={mod.id} className="text-xs text-slate-700 dark:text-slate-300">
                        <span className="font-medium">
                          Module {mod.number}: {mod.title}:
                        </span>{' '}
                        <span className="text-slate-500 dark:text-slate-400">{mod.description}</span>
                      </li>
                    ))}
                  </ol>
                ) : activePlan.stages.length > 0 ? (
                  <ol className="space-y-1.5 pt-2 border-t border-slate-200 dark:border-slate-800">
                    {activePlan.stages.map((st, idx) => (
                      <li key={st.id} className="text-xs text-slate-700 dark:text-slate-300">
                        <span className="font-medium">
                          {idx + 1}. {st.title}:
                        </span>{' '}
                        <span className="text-slate-500 dark:text-slate-400">{st.description}</span>
                      </li>
                    ))}
                  </ol>
                ) : null}

                {activePlan.questions && activePlan.questions.length > 0 && (
                  <div className="space-y-3 pt-2 border-t border-slate-200 dark:border-slate-800">
                    <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                      Clarifying Questions
                    </div>
                    {activePlan.questions.map((q) => (
                      <div key={q.id} className="space-y-1.5">
                        <div className="text-xs text-slate-700 dark:text-slate-300 font-medium">
                          {q.question}
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {q.options.map((opt) => {
                            const selected = clarifySelections[q.id] === opt;
                            return (
                              <button
                                key={opt}
                                type="button"
                                onClick={() =>
                                  setClarifySelections((prev) => ({ ...prev, [q.id]: opt }))
                                }
                                className={`px-2.5 py-1 text-xs rounded-md border transition-colors ${
                                  selected
                                    ? 'bg-blue-600 text-white border-blue-600'
                                    : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-slate-400'
                                }`}
                              >
                                {opt}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                    <div className="flex items-center gap-2 pt-1">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => onSubmitClarifications(clarifySelections)}
                        className="px-3 py-1.5 text-xs font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50"
                      >
                        Apply Answers & Build
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={onBuildFromPlan}
                        className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        Skip & Build
                      </button>
                    </div>
                  </div>
                )}

                {(!activePlan.questions || activePlan.questions.length === 0) && (
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={onBuildFromPlan}
                    className="w-full py-2 text-xs font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50"
                  >
                    Build Planned Project
                  </button>
                )}
              </div>
            )}

            {/* Latest Surgical Patch Review Bar */}
            {latestPatchReview && (
              <div className="p-3 rounded-xl border border-blue-200 dark:border-blue-900 bg-blue-50/70 dark:bg-blue-950/30 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-blue-800 dark:text-blue-300">
                    <GitCompare className="w-3.5 h-3.5 shrink-0" />
                    Last Surgical Patch ({latestPatchReview.updatedFiles.length} modified
                    {latestPatchReview.deletedPaths.length > 0
                      ? `, ${latestPatchReview.deletedPaths.length} removed`
                      : ''}
                    )
                  </div>
                </div>
                <p className="text-[11px] text-slate-600 dark:text-slate-400 line-clamp-2">
                  {latestPatchReview.summary}
                </p>
                <div className="flex items-center gap-2">
                  {onOpenPatchReview && (
                    <button
                      type="button"
                      onClick={onOpenPatchReview}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded-md bg-blue-600 text-white hover:bg-blue-700"
                    >
                      <GitCompare className="w-3 h-3" />
                      Review Diff
                    </button>
                  )}
                  {onRollbackPatch && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => onRollbackPatch(latestPatchReview)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50"
                    >
                      <RotateCcw className="w-3 h-3" />
                      Rollback
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* Chat Turns */}
            {chatTurns.map((turn) => {
              const isLongTurn = turn.content.length > 4000;
              const isExpanded = Boolean(expandedTurns[turn.id]);
              const displayText =
                isLongTurn && !isExpanded
                  ? `${turn.content.slice(0, 1500)}\n\n... (${(turn.content.length - 1500).toLocaleString('en-US')} more characters)`
                  : turn.content;
              return (
                <div
                  key={turn.id}
                  className={`p-3 rounded-xl text-xs leading-relaxed ${
                    turn.role === 'user'
                      ? 'bg-blue-50 dark:bg-blue-950/50 text-slate-900 dark:text-slate-100 ml-6'
                      : 'bg-slate-100 dark:bg-slate-800/70 text-slate-800 dark:text-slate-200 mr-4'
                  }`}
                >
                  <div className="font-semibold mb-1 text-[11px] text-slate-500 dark:text-slate-400">
                    {turn.role === 'user' ? 'You' : 'ForgeWorks'}
                  </div>
                  <div className="whitespace-pre-wrap break-words">{displayText}</div>
                  {isLongTurn && (
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedTurns((prev) => ({ ...prev, [turn.id]: !prev[turn.id] }))
                      }
                      className="mt-1.5 text-[11px] font-medium text-blue-600 dark:text-blue-400 hover:underline"
                    >
                      {isExpanded
                        ? 'Collapse message'
                        : `Show full message (${turn.content.length.toLocaleString('en-US')} chars)`}
                    </button>
                  )}
                </div>
              );
            })}
          </div>

          {/* Prompt Modification Input */}
          <form
            onSubmit={handleChatSubmit}
            className="p-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/60 space-y-2"
          >
            <div className="flex items-end gap-2">
              <textarea
                rows={2}
                value={chatInput}
                onChange={(e) => {
                  setChatInput(e.target.value);
                  if (chatError) setChatError(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    handleChatSubmit(e);
                  }
                }}
                placeholder="Ask AI to modify UI, add features, fix errors, or paste up to 100,000 chars..."
                className={`flex-1 px-3 py-2 text-xs rounded-lg bg-white dark:bg-slate-900 border text-slate-900 dark:text-slate-100 resize-y min-h-[56px] max-h-40 focus:outline-none ${
                  isChatOverLimit
                    ? 'border-red-400 focus:border-red-500'
                    : 'border-slate-200 dark:border-slate-800 focus:border-blue-500'
                }`}
              />
              <button
                type="submit"
                disabled={!chatInput.trim() || isChatOverLimit || isBusy}
                className="p-2.5 rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50 shrink-0"
                title="Send instruction"
              >
                <Send className="w-4 h-4" />
              </button>
            </div>
            <PromptCounterBar value={chatInput} compact />
            {chatError && (
              <div className="text-[11px] text-red-600 dark:text-red-400">{chatError}</div>
            )}
          </form>
        </aside>

        {/* Right Main Workspace */}
        <main className="flex-1 min-w-0 min-h-0">
          {rightTab === 'preview' && (
            <PreviewWorkspace
              key={project.id}
              projectId={project.id}
              ownerId={project.ownerId}
              isSignedIn={isSignedIn}
              isLocalDraft={project.isLocalDraft}
              projectTitle={project.title}
              category={project.category}
              files={project.files}
              entryPreviewFile={project.entryPreviewFile}
              preferredModel={preferredModel}
              onUpdateDocumentFile={onUpdateDocumentFile}
              onUpdateDesignSystem={onUpdateDesignSystem}
              onSyncStorefrontFiles={onSyncStorefrontFiles}
              onAutoFixRuntimeError={(err) =>
                onRunAiCodeAction({
                  action: 'fix',
                  filePath: project.entryPreviewFile,
                  errorLog: err,
                  autoApply: true,
                })
              }
              onSwitchToCode={() => setRightTab('code')}
              isFixingError={isBusy}
            />
          )}

          {rightTab === 'code' && (
            <Suspense fallback={<TabLoadingFallback />}>
              <CodeWorkbench
                key={project.id}
                files={project.files}
                activeFilePath={activeFilePath}
                entryPreviewFile={project.entryPreviewFile}
                preferredModel={preferredModel}
                onChangePreferredModel={onChangePreferredModel}
                lastAiError={lastAiError}
                onClearAiError={onClearAiError}
                onSelectFile={onSelectFile}
                onChangeFileContent={onUpdateFileContent}
                onAddFile={onAddFile}
                onDeleteFile={onDeleteFile}
                onUploadFiles={onUploadFiles}
                onRunAiAction={onRunAiCodeAction}
                onApplyAiFiles={onApplyAiFiles}
                onExportProject={handleExportZipClick}
                onSwitchToFullPreview={() => setRightTab('preview')}
                aiBusy={isBusy}
              />
            </Suspense>
          )}

          {rightTab === 'game_studio' && (
            <Suspense fallback={<TabLoadingFallback />}>
              <GameStudioPanel
                project={project}
                isBusy={isBusy}
                onSaveManifest={onApplyAiFiles}
                onSendChatPrompt={onSendChatPrompt}
                onJumpToPreview={() => setRightTab('preview')}
                onJumpToDeploy={() => setRightTab('deploy')}
                onExportZip={handleExportZipClick}
              />
            </Suspense>
          )}

          {rightTab === 'ai_tutor' && (
            <Suspense fallback={<TabLoadingFallback />}>
              <AiTutorStudio
                preferredModel={preferredModel}
                defaultExamTrack={project.title}
              />
            </Suspense>
          )}

          {rightTab === 'architecture' && (
            <Suspense fallback={<TabLoadingFallback />}>
              <ArchitectureDbPanel
                project={project}
                isBusy={isBusy}
                onSendChatPrompt={onSendChatPrompt}
                onSelectFile={onSelectFile}
                onSwitchToCode={() => setRightTab('code')}
                onContinuePendingModules={onContinuePendingModules}
              />
            </Suspense>
          )}

          {rightTab === 'testing' && (
            <Suspense fallback={<TabLoadingFallback />}>
              <TestingQaPanel
                project={project}
                lastVerifyResult={lastVerifyResult}
                responsiveAudit={responsiveAudit}
                qcReport={qcReport}
                isBusy={isBusy}
                onUpdateVerifyResult={(res, responsive) => onUpdateVerifyResult?.(res, responsive)}
                onJumpToFile={(filePath) => {
                  onSelectFile(filePath);
                  setRightTab('code');
                }}
                onAutoFixWithAi={(errorLog, targetFile) => {
                  if (onAutoFixVerificationErrors) {
                    return onAutoFixVerificationErrors(errorLog, targetFile);
                  }
                  return onRunAiCodeAction({
                    action: 'fix',
                    filePath: targetFile,
                    errorLog,
                    autoApply: true,
                  }).then(() => {});
                }}
              />
            </Suspense>
          )}

          {rightTab === 'deploy' && (
            <Suspense fallback={<TabLoadingFallback />}>
              <BuildDeployPanel
                project={project}
                qcReport={qcReport}
                userId={isSignedIn ? project.ownerId : undefined}
                onMergeFiles={onApplyAiFiles}
                onExportZip={handleExportZipClick}
                onJumpToTesting={() => setRightTab('testing')}
              />
            </Suspense>
          )}

          {rightTab === 'history' && (
            <div className="h-full overflow-y-auto p-6 md:p-8 max-w-4xl mx-auto space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
                    Version History
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Restore any previous snapshot of this project.
                  </p>
                </div>
                {isSignedIn && (
                  <button
                    type="button"
                    onClick={() => onSaveSnapshot('Manual checkpoint')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700"
                  >
                    <Save className="w-3.5 h-3.5" />
                    Save Checkpoint
                  </button>
                )}
              </div>

              {project.versions.length === 0 ? (
                <div className="p-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl text-center text-sm text-slate-500">
                  No saved version snapshots yet. Click "Save Version" to create a checkpoint.
                </div>
              ) : (
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl divide-y divide-slate-200 dark:divide-slate-800">
                  {project.versions.map((ver) => (
                    <div
                      key={ver.id}
                      className="p-4 flex flex-wrap items-center justify-between gap-4"
                    >
                      <div className="space-y-1">
                        <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
                          <span className="tabular-nums font-mono text-xs text-blue-600 dark:text-blue-400">
                            v{ver.versionNumber}
                          </span>
                          <span>{ver.label}</span>
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                          {ver.files.length} files ·{' '}
                          {ver.createdAt ? ver.createdAt.toLocaleString() : 'Just now'}
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => onRestoreVersion(ver)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        Restore Snapshot
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </main>
      </div>

      {/* Quality Control Export Gate Warning Modal */}
      {exportGateModalOpen && qcReport && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-[1px] flex items-center justify-center p-4">
          <div className="w-full max-w-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
                <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0" />
                Quality Gate Blocked Export
              </div>
              <button
                type="button"
                onClick={() => setExportGateModalOpen(false)}
                className="p-1 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3">
              <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                The 8-stage Quality Control pipeline detected blocking errors. Fix them in Testing & QA before shipping, or export the raw source ZIP anyway.
              </p>
              {qcReport.blockingReasons.length > 0 && (
                <ul className="max-h-48 overflow-y-auto space-y-1.5 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50/70 dark:bg-red-950/30 p-3 text-[11px] font-mono text-red-700 dark:text-red-300">
                  {qcReport.blockingReasons.map((reason, idx) => (
                    <li key={idx}>• {reason}</li>
                  ))}
                </ul>
              )}
            </div>
            <div className="px-5 py-3.5 bg-slate-50 dark:bg-slate-950 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setExportGateModalOpen(false);
                  setRightTab('testing');
                }}
                className="px-3 py-1.5 text-xs font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700"
              >
                Open Testing & QA
              </button>
              <button
                type="button"
                onClick={() => setExportGateModalOpen(false)}
                className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  setExportGateModalOpen(false);
                  exportProjectAsZip(project);
                }}
                className="px-3 py-1.5 text-xs font-medium rounded-lg border border-amber-300 dark:border-amber-800 text-amber-800 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/50"
              >
                Export Source ZIP Anyway
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
