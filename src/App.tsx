import React, { useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import {
  LogOut,
  Moon,
  Plus,
  Sun,
  X,
} from 'lucide-react';
import { auth, googleProvider, testFirestoreConnection } from './firebase';
import {
  createProjectInFirestore,
  deleteProjectInFirestore,
  duplicateProjectInFirestore,
  ensureUserProfile,
  loadProjectDetails,
  renameProjectInFirestore,
  saveProjectUpdateInFirestore,
  subscribeToUserProjects,
} from './services/projectStore';
import {
  ApiRequestError,
  fetchAiStatus,
  requestCodeAssist,
  requestModuleGeneration,
  requestProjectGeneration,
  requestProjectPlan,
  requestSurgicalModification,
  verifyWorkspaceFiles,
} from './services/aiClient';
import type {
  AiModelId,
  AppGenerationConfig,
  AppModuleSpec,
  ChatTurn,
  CodeAssistAction,
  CodeAssistResult,
  DesignAssetItem,
  GeneratedProjectPayload,
  PendingPatchReview,
  PipelineStepState,
  PlanResult,
  ProjectCategory,
  ProjectFile,
  ProjectRecord,
  ProjectVersion,
  QcStageId,
  QualityControlReport,
  RequirementAnalysisSpec,
  ResponsiveAuditResult,
  StructuredApiErrorPayload,
  WebsiteType,
  WorkspaceVerifyResult,
} from './types';
import { CreationDashboard } from './components/CreationDashboard';
import { StudioWorkspace } from './components/StudioWorkspace';
import { AiTutorStudio } from './components/AiTutorStudio';
import { EmailAuthModal } from './components/EmailAuthModal';
import { SurgicalDiffModal } from './components/SurgicalDiffModal';
import { ErrorBoundary } from './components/ErrorBoundary';
import {
  fetchEmailSession,
  logoutEmailSession,
  type EmailAuthSessionResponse,
  type EmailAuthUser,
} from './services/authClient';
import { CREATION_CATEGORIES } from './data/blueprints';
import { getLanguageSpecById } from './utils/languageRegistry';
import { compileStorefrontToFiles, parseStorefrontFromFiles } from './utils/storefrontCompiler';
import { createDefaultStorefront, WEBSITE_TYPE_META } from './utils/storefrontTemplates';
import { MAX_PROMPT_CHARS } from './utils/promptLimits';
import {
  evaluateInitialModuleStatuses,
  markModuleStatuses,
  mergeWorkspaceFiles,
  parseAppPlanFromFiles,
  upsertAppPlanFile,
} from './utils/appPlanHelper';
import { runResponsiveAudit } from './utils/responsiveAudit';
import {
  buildQcReportFromChecks,
  createInitialQcSteps,
  updateQcStep,
} from './utils/qcPipeline';

type ViewMode = 'dashboard' | 'studio' | 'tutor' | 'capabilities';

function makeTurn(
  role: 'user' | 'assistant',
  content: string,
  extra?: Partial<ChatTurn>
): ChatTurn {
  return {
    id: `turn_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    role,
    content,
    timestamp: Date.now(),
    ...extra,
  };
}

export default function App() {
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return localStorage.getItem('forgeworks_theme') === 'dark';
  });

  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [emailAuthUser, setEmailAuthUser] = useState<EmailAuthUser | null>(null);
  const [emailAuthToken, setEmailAuthToken] = useState<string | null>(null);
  const [emailRememberMe, setEmailRememberMe] = useState(false);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [cloudProjects, setCloudProjects] = useState<ProjectRecord[]>([]);
  const [localDrafts, setLocalDrafts] = useState<ProjectRecord[]>([]);
  const [loadingProjects, setLoadingProjects] = useState(false);

  const [viewMode, setViewMode] = useState<ViewMode>('dashboard');
  const [activeProject, setActiveProject] = useState<ProjectRecord | null>(null);
  const [activeFilePath, setActiveFilePath] = useState<string>('');
  const [chatTurns, setChatTurns] = useState<ChatTurn[]>([]);
  const [activePlan, setActivePlan] = useState<PlanResult | null>(null);
  const [pendingPrompt, setPendingPrompt] = useState<string>('');
  const [pendingCategory, setPendingCategory] = useState<ProjectCategory | 'auto'>('auto');
  const [pendingUploadedFiles, setPendingUploadedFiles] = useState<ProjectFile[]>([]);
  const [pendingAppConfig, setPendingAppConfig] = useState<AppGenerationConfig | undefined>(undefined);
  const [pipelineSteps, setPipelineSteps] = useState<PipelineStepState[]>([]);
  const [lastVerifyResult, setLastVerifyResult] = useState<WorkspaceVerifyResult | null>(null);
  const [responsiveAudit, setResponsiveAudit] = useState<ResponsiveAuditResult | null>(null);
  const [qcReport, setQcReport] = useState<QualityControlReport | null>(null);
  const [latestPatchReview, setLatestPatchReview] = useState<PendingPatchReview | null>(null);
  const [patchDiffModalOpen, setPatchDiffModalOpen] = useState(false);

  const [preferredModel, setPreferredModel] = useState<AiModelId>(() => {
    if (typeof window === 'undefined') return 'gemini-4-hydrogen';
    return localStorage.getItem('forgeworks_model') === 'gemini-3.1-flash-lite'
      ? 'gemini-3.1-flash-lite'
      : 'gemini-4-hydrogen';
  });
  const [isBusy, setIsBusy] = useState(false);
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [aiErrorDetails, setAiErrorDetails] = useState<StructuredApiErrorPayload | null>(null);
  const retryActionRef = useRef<((overrideModel?: AiModelId) => Promise<void> | void) | null>(null);
  const saveDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const aiRequestLockRef = useRef(false);

  const handleChangePreferredModel = (nextModel: AiModelId) => {
    setPreferredModel(nextModel);
    if (typeof window !== 'undefined') {
      localStorage.setItem('forgeworks_model', nextModel);
    }
  };

  const clearErrors = () => {
    setBannerError(null);
    setAiErrorDetails(null);
    retryActionRef.current = null;
  };

  const captureError = (
    err: unknown,
    fallback: string,
    retryFn?: (overrideModel?: AiModelId) => Promise<void> | void
  ) => {
    if (err instanceof ApiRequestError) {
      const payload: StructuredApiErrorPayload = {
        error: err.message,
        errorCategory: err.errorCategory,
        guidance: err.guidance,
        suggestedModel: err.suggestedModel,
        retryable: err.retryable,
        retryAfterSeconds: err.retryAfterSeconds,
      };
      setAiErrorDetails(payload);
      setBannerError(err.guidance ? `${err.message} ${err.guidance}` : err.message);
      retryActionRef.current = retryFn || null;
    } else {
      setAiErrorDetails(null);
      setBannerError(err instanceof Error ? err.message : fallback);
      retryActionRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      if (saveDebounceRef.current) {
        clearTimeout(saveDebounceRef.current);
      }
    };
  }, []);

  useEffect(() => {
    let active = true;
    fetchAiStatus()
      .then((status) => {
        if (!active) return;
        const saved = typeof window !== 'undefined' ? localStorage.getItem('forgeworks_model') : null;
        if (!saved && status.primaryModel) {
          setPreferredModel(status.primaryModel);
        }
        if (!status.apiKeyConfigured) {
          setBannerError('GEMINI_API_KEY is not configured in server secrets.');
        }
      })
      .catch(() => {
        // Non-blocking status check
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) {
      root.classList.add('dark');
      localStorage.setItem('forgeworks_theme', 'dark');
    } else {
      root.classList.remove('dark');
      localStorage.setItem('forgeworks_theme', 'light');
    }
  }, [darkMode]);

  useEffect(() => {
    testFirestoreConnection();
    const unsub = onAuthStateChanged(auth, async (currentUser) => {
      setUser(currentUser);
      setAuthReady(true);
      if (currentUser) {
        try {
          await ensureUserProfile(currentUser);
        } catch (err) {
          console.error('Profile sync error:', err);
        }
      } else {
        setCloudProjects([]);
      }
    });
    return () => unsub();
  }, []);

  useEffect(() => {
    if (!authReady || !user) return;
    setLoadingProjects(true);
    const unsub = subscribeToUserProjects(
      user.uid,
      (projects) => {
        setCloudProjects(projects);
        setLoadingProjects(false);
      },
      (err) => {
        setLoadingProjects(false);
        setBannerError(err.message);
      }
    );
    return () => unsub();
  }, [authReady, user]);

  useEffect(() => {
    let active = true;
    fetchEmailSession()
      .then((session) => {
        if (!active || !session) return;
        setEmailAuthUser(session.user);
        setEmailRememberMe(session.rememberMe);
      })
      .catch(() => {
        // Non-blocking session check
      });
    return () => {
      active = false;
    };
  }, []);

  const allProjects = user ? [...cloudProjects, ...localDrafts] : localDrafts;
  const activeDisplayIdentity = user?.displayName || user?.email || emailAuthUser?.email || null;

  const handleOpenSignIn = () => {
    setBannerError(null);
    setAuthModalOpen(true);
  };

  const handleEmailAuthenticated = (session: EmailAuthSessionResponse) => {
    setEmailAuthUser(session.user);
    setEmailAuthToken(session.token || null);
    setEmailRememberMe(session.rememberMe);
    setBannerError(null);
  };

  const handleGoogleSignIn = async () => {
    setBannerError(null);
    try {
      const result = await signInWithPopup(auth, googleProvider);
      if (result.user && localDrafts.length > 0) {
        // Persist any in-session drafts to Firestore automatically
        for (const draft of localDrafts) {
          await createProjectInFirestore(
            result.user.uid,
            {
              title: draft.title,
              category: draft.category,
              techStack: draft.techStack,
              summary: draft.summary,
              entryPreviewFile: draft.entryPreviewFile,
              files: draft.files,
              buildAndDeployNotes: draft.buildAndDeployNotes,
              limitations: draft.limitations,
            },
            'Synced from session draft'
          );
        }
        setLocalDrafts([]);
      }
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Google sign-in failed.');
    }
  };

  const handleSignOut = async () => {
    try {
      if (saveDebounceRef.current) {
        clearTimeout(saveDebounceRef.current);
        saveDebounceRef.current = null;
      }
      if (user) {
        await signOut(auth);
      }
      if (emailAuthUser || emailAuthToken) {
        await logoutEmailSession(emailAuthToken).catch(() => {});
        setEmailAuthUser(null);
        setEmailAuthToken(null);
        setEmailRememberMe(false);
      }
      if (activeProject && !activeProject.isLocalDraft) {
        setActiveProject(null);
        setViewMode('dashboard');
      }
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Sign-out failed.');
    }
  };

  const persistGeneratedProject = async (
    payload: GeneratedProjectPayload,
    versionLabel = 'Initial build',
    appConfig?: AppGenerationConfig
  ): Promise<ProjectRecord> => {
    let normalizedPayload = payload;
    const hasFullStackOrEduLayer = payload.files.some(
      (f) =>
        f.path === 'fullstack-manifest.json' ||
        f.path.endsWith('/fullstack-manifest.json') ||
        f.path === 'education-manifest.json' ||
        f.path.endsWith('/education-manifest.json') ||
        f.path.startsWith('backend/')
    );
    const isExplicitNonStoreApp = Boolean(
      appConfig?.archetype &&
        appConfig.archetype !== 'auto' &&
        appConfig.archetype !== 'ecommerce'
    );

    if (payload.category === 'website') {
      const parsed = parseStorefrontFromFiles(payload.files);
      if (parsed) {
        const syncedFiles = compileStorefrontToFiles(parsed, payload.files);
        normalizedPayload = { ...payload, files: syncedFiles };
      } else if (!hasFullStackOrEduLayer && !isExplicitNonStoreApp) {
        const defaultSf = createDefaultStorefront('ecommerce', {
          brandName: payload.title || 'Atelier Store',
          tagline: payload.summary || undefined,
        });
        const syncedFiles = compileStorefrontToFiles(defaultSf, payload.files);
        normalizedPayload = { ...payload, files: syncedFiles };
      }
    }

    if (user) {
      return createProjectInFirestore(user.uid, normalizedPayload, versionLabel);
    }
    const localId = `draft_${Date.now().toString(36)}`;
    const draft: ProjectRecord = {
      id: localId,
      ownerId: 'local',
      title: normalizedPayload.title,
      category: normalizedPayload.category,
      techStack: normalizedPayload.techStack,
      summary: normalizedPayload.summary,
      entryPreviewFile: normalizedPayload.entryPreviewFile,
      buildAndDeployNotes: normalizedPayload.buildAndDeployNotes,
      limitations: normalizedPayload.limitations,
      currentVersion: 1,
      fileCount: normalizedPayload.files.length,
      files: normalizedPayload.files,
      versions: [
        {
          id: `ver_1`,
          projectId: localId,
          ownerId: 'local',
          versionNumber: 1,
          label: versionLabel,
          summary: normalizedPayload.summary,
          entryPreviewFile: normalizedPayload.entryPreviewFile,
          files: normalizedPayload.files,
          createdAt: new Date(),
        },
      ],
      createdAt: new Date(),
      updatedAt: new Date(),
      isLocalDraft: true,
    };
    setLocalDrafts((prev) => [draft, ...prev]);
    return draft;
  };

  const updateStepState = (
    stepId: string,
    patch: Partial<PipelineStepState>
  ) => {
    setPipelineSteps((prev) =>
      prev.map((s) => (s.id === stepId ? { ...s, ...patch } : s))
    );
  };

  const handleUpdateVerifyResult = (
    verifyRes: WorkspaceVerifyResult,
    responsive?: ResponsiveAuditResult
  ) => {
    setLastVerifyResult(verifyRes);
    const effectiveResponsive = responsive ?? responsiveAudit;
    if (responsive) {
      setResponsiveAudit(responsive);
    }
    const nextQc = buildQcReportFromChecks({
      verifyResult: verifyRes,
      responsiveAudit: effectiveResponsive,
      steps: pipelineSteps,
    });
    setQcReport(nextQc);
    if (pipelineSteps.length > 0) {
      setPipelineSteps(nextQc.stages);
    }
  };

  const handleStartCreation = async (
    params: {
      prompt: string;
      category: ProjectCategory | 'auto';
      mode: 'plan' | 'build';
      uploadedFiles: ProjectFile[];
      appConfig?: AppGenerationConfig;
    },
    modelOverride?: AiModelId
  ) => {
    clearErrors();
    if (!params.prompt.trim()) {
      setBannerError('Please enter a prompt to start building.');
      return;
    }
    if (params.prompt.length > MAX_PROMPT_CHARS) {
      setBannerError(
        `Prompt exceeds the ${MAX_PROMPT_CHARS.toLocaleString('en-US')}-character maximum by ${(
          params.prompt.length - MAX_PROMPT_CHARS
        ).toLocaleString('en-US')} characters.`
      );
      return;
    }
    setIsBusy(true);
    setPendingPrompt(params.prompt);
    setPendingCategory(params.category);
    setPendingUploadedFiles(params.uploadedFiles);
    setPendingAppConfig(params.appConfig);
    setLastVerifyResult(null);
    setResponsiveAudit(null);
    setQcReport(null);
    setLatestPatchReview(null);
    setPatchDiffModalOpen(false);
    const activeModel = modelOverride || preferredModel;

    try {
      if (params.mode === 'plan') {
        setPipelineSteps([]);
        const plan = await requestProjectPlan({
          prompt: params.prompt,
          category: params.category,
          uploadedFiles: params.uploadedFiles,
          appConfig: params.appConfig,
          model: activeModel,
        });
        setActivePlan(plan);

        const cleanTitle =
          params.prompt
            .split('\n')
            .find((line) => line.trim().length > 0)
            ?.trim()
            .slice(0, 60) || 'Planned Project';

        const shellFiles =
          params.uploadedFiles.length > 0
            ? params.uploadedFiles
            : [
                {
                  path: 'README.md',
                  language: 'markdown',
                  content: `# Planned Project\n\nPrompt: ${params.prompt}\n\nRecommended Tech Stack: ${plan.recommendedTechStack}\n\n## Stages\n${plan.stages.map((s, i) => `${i + 1}. ${s.title}: ${s.description}`).join('\n')}`,
                },
              ];
        const draftShell: ProjectRecord = {
          id: `plan_${Date.now().toString(36)}`,
          ownerId: user?.uid || 'local',
          title: cleanTitle,
          category: plan.category,
          techStack: plan.recommendedTechStack,
          summary: plan.reasoning,
          entryPreviewFile: shellFiles[0].path,
          buildAndDeployNotes: plan.honestNotes,
          limitations: plan.honestNotes,
          currentVersion: 1,
          fileCount: shellFiles.length,
          files: shellFiles,
          versions: [],
          createdAt: new Date(),
          updatedAt: new Date(),
          isLocalDraft: true,
        };
        setActiveProject(draftShell);
        setActiveFilePath(shellFiles[0].path);
        setChatTurns([
          makeTurn('user', params.prompt),
          makeTurn(
            'assistant',
            `${
              plan.needsClarification
                ? `I analyzed your request and prepared a ${plan.stages.length}-stage plan using ${plan.recommendedTechStack}. Answer the clarifying options above (or skip) to generate the complete project.`
                : `Architecture plan ready (${plan.recommendedTechStack}). Click "Build Planned Project" above to generate all files.`
            }${
              plan.promptProcessing?.strategy === 'chunked_synthesis' &&
              plan.promptProcessing.note
                ? `\n\nContext note: ${plan.promptProcessing.note}`
                : ''
            }`
          ),
        ]);
        setViewMode('studio');
      } else {
        setActivePlan(null);
        const runAutonomous = params.appConfig?.autonomousPipeline !== false;
        let qcSteps: PipelineStepState[] = runAutonomous ? createInitialQcSteps() : [];
        const setQcStage = (stageId: QcStageId, patch: Partial<PipelineStepState>) => {
          qcSteps = updateQcStep(qcSteps, stageId, patch);
          setPipelineSteps(qcSteps);
        };

        if (runAutonomous) {
          setQcStage('planning', { status: 'running', detail: 'Extracting requirements & modules' });
        } else {
          setPipelineSteps([]);
        }

        let effectiveCategory: ProjectCategory | 'auto' = params.category;
        let plannedPlan: PlanResult | null = null;
        if (runAutonomous) {
          try {
            plannedPlan = await requestProjectPlan({
              prompt: params.prompt,
              category: params.category,
              uploadedFiles: params.uploadedFiles,
              appConfig: params.appConfig,
              model: activeModel,
            });
            if (params.category === 'auto') {
              effectiveCategory = plannedPlan.category;
            }
            const modCount = plannedPlan.modules?.length || 0;
            setQcStage('planning', {
              status: 'completed',
              detail: `${plannedPlan.recommendedTechStack}${modCount > 0 ? ` · ${modCount} modules` : ''}`,
            });
          } catch {
            setQcStage('planning', {
              status: 'completed',
              detail: 'Proceeding with direct full-stack generation',
            });
          }
          setQcStage('generating', { status: 'running', detail: 'Writing core full-stack source files...' });
        }

        const generated = await requestProjectGeneration({
          prompt: params.prompt,
          category: effectiveCategory,
          existingFiles: params.uploadedFiles.length > 0 ? params.uploadedFiles : undefined,
          appConfig: params.appConfig,
          model: activeModel,
        });

        let finalPayload = generated;
        let trackedModules: AppModuleSpec[] = plannedPlan?.modules || [];
        const trackedReqs: RequirementAnalysisSpec = plannedPlan?.requirements || {
          appSummary: generated.summary,
          appCategory: generated.category,
          targetAudience: ['End Users'],
          roles: ['User', 'Admin'],
          screens: ['Dashboard', 'Workspace'],
          frontendTech: generated.techStack,
          backendTech: 'Node.js / Express',
          databaseEngine: 'SQL',
          apisRequired: ['/api/health'],
          aiFeatures: [],
        };

        if (trackedModules.length > 0) {
          trackedModules = evaluateInitialModuleStatuses(trackedModules, finalPayload.files);
          finalPayload = {
            ...finalPayload,
            files: upsertAppPlanFile(finalPayload.files, {
              appSummary: trackedReqs.appSummary || finalPayload.summary,
              techStack: finalPayload.techStack,
              requirements: trackedReqs,
              modules: trackedModules,
            }),
          };
        }

        let verifySummaryLine = '';

        if (runAutonomous) {
          setQcStage('generating', {
            status: 'completed',
            detail: `${finalPayload.files.length} files (${finalPayload.techStack})`,
          });

          // Modular continuation loop for complex multi-module apps
          const pendingModules = trackedModules.filter((m) => m.status === 'pending');
          const isStorefrontOnly = finalPayload.files.some((f) => f.path === 'storefront.json');
          if (pendingModules.length > 0 && !isStorefrontOnly) {
            setQcStage('generating', {
              status: 'running',
              detail: `Expanding ${pendingModules.length} remaining module(s)...`,
            });

            const midpoint = Math.ceil(pendingModules.length / 2);
            const batches =
              pendingModules.length <= 3
                ? [pendingModules]
                : [pendingModules.slice(0, midpoint), pendingModules.slice(midpoint)];

            for (const batch of batches) {
              if (batch.length === 0) continue;
              const batchIds = batch.map((b) => b.id);
              try {
                setQcStage('generating', {
                  status: 'running',
                  detail: `Building: ${batch.map((b) => b.title).join(', ')}`,
                });
                const modRes = await requestModuleGeneration({
                  prompt: params.prompt,
                  category: finalPayload.category,
                  targetModules: batch,
                  allModules: trackedModules,
                  requirements: trackedReqs,
                  existingFiles: finalPayload.files,
                  appConfig: params.appConfig,
                  model: activeModel,
                });
                if (Array.isArray(modRes.files) && modRes.files.length > 0) {
                  const mergedFiles = mergeWorkspaceFiles(finalPayload.files, modRes.files, 24);
                  const finishedIds =
                    modRes.completedModuleIds && modRes.completedModuleIds.length > 0
                      ? modRes.completedModuleIds
                      : batchIds;
                  trackedModules = markModuleStatuses(trackedModules, finishedIds, 'completed');
                  finalPayload = {
                    ...finalPayload,
                    files: upsertAppPlanFile(mergedFiles, {
                      appSummary: trackedReqs.appSummary || finalPayload.summary,
                      techStack: finalPayload.techStack,
                      requirements: trackedReqs,
                      modules: trackedModules,
                    }),
                  };
                }
              } catch {
                trackedModules = markModuleStatuses(
                  trackedModules,
                  batchIds,
                  'failed',
                  'Module expansion encountered an error — retry from Studio Module Tracker.'
                );
                finalPayload = {
                  ...finalPayload,
                  files: upsertAppPlanFile(finalPayload.files, {
                    appSummary: trackedReqs.appSummary || finalPayload.summary,
                    techStack: finalPayload.techStack,
                    requirements: trackedReqs,
                    modules: trackedModules,
                  }),
                };
              }
            }

            const completedCount = trackedModules.filter((m) => m.status === 'completed').length;
            setQcStage('generating', {
              status: completedCount === trackedModules.length ? 'completed' : 'warning',
              detail: `${completedCount}/${trackedModules.length} modules completed`,
            });
          }

          setQcStage('installing_dependencies', {
            status: 'running',
            detail: 'Auditing dependency manifests...',
          });
          setQcStage('testing', {
            status: 'running',
            detail: 'Running syntax, SQL, security, unit tests & responsive audit...',
          });

          try {
            let [verifyRes, respRes] = await Promise.all([
              verifyWorkspaceFiles(finalPayload.files),
              runResponsiveAudit(finalPayload.files, finalPayload.entryPreviewFile).catch(() => null),
            ]);
            setLastVerifyResult(verifyRes);
            if (respRes) setResponsiveAudit(respRes);

            if (verifyRes.errorCount > 0) {
              setQcStage('testing', {
                status: 'warning',
                detail: `${verifyRes.errorCount} blocking issue(s) found`,
              });
              setQcStage('fixing_errors', {
                status: 'running',
                detail: 'Patching flagged files...',
              });

              const errItems = verifyRes.checks.filter((c) => c.severity === 'error');
              const errorLog = errItems
                .map((e) => `[${e.area.toUpperCase()}] ${e.file || 'workspace'}: ${e.title} — ${e.message}`)
                .join('\n');
              const primaryFailingFile =
                errItems[0]?.file || finalPayload.entryPreviewFile || finalPayload.files[0]?.path || 'app.js';

              try {
                const fixRes = await requestCodeAssist({
                  action: 'fix',
                  prompt: 'Fix all blocking verification, syntax, security, or test errors listed in errorLog while preserving all application functionality.',
                  activeFilePath: primaryFailingFile,
                  errorLog,
                  files: finalPayload.files,
                  model: activeModel,
                });

                if (Array.isArray(fixRes.updatedFiles) && fixRes.updatedFiles.length > 0) {
                  const merged = mergeWorkspaceFiles(finalPayload.files, fixRes.updatedFiles, 25);
                  finalPayload = { ...finalPayload, files: merged };
                  const [reVerify, reResp] = await Promise.all([
                    verifyWorkspaceFiles(finalPayload.files),
                    runResponsiveAudit(finalPayload.files, finalPayload.entryPreviewFile).catch(() => null),
                  ]);
                  verifyRes = reVerify;
                  if (reResp) respRes = reResp;
                  setLastVerifyResult(verifyRes);
                  if (respRes) setResponsiveAudit(respRes);

                  setQcStage('fixing_errors', {
                    status: verifyRes.errorCount === 0 ? 'completed' : 'warning',
                    detail:
                      verifyRes.errorCount === 0
                        ? `Auto-fixed ${fixRes.updatedFiles.length} file(s); retest passed`
                        : `${verifyRes.errorCount} error(s) remain — inspect Testing & QA`,
                  });
                } else {
                  setQcStage('fixing_errors', {
                    status: 'warning',
                    detail: 'Inspect Testing & QA tab for details',
                  });
                }
              } catch {
                setQcStage('fixing_errors', {
                  status: 'warning',
                  detail: 'Auto-fix skipped — inspect Testing & QA tab',
                });
              }
            } else {
              setQcStage('fixing_errors', {
                status: 'completed',
                detail: 'Zero blocking errors detected',
              });
            }

            if (trackedModules.length > 0 && verifyRes.errorCount === 0) {
              trackedModules = trackedModules.map((m) =>
                m.status === 'completed' ? { ...m, status: 'verified' } : m
              );
              finalPayload = {
                ...finalPayload,
                files: upsertAppPlanFile(finalPayload.files, {
                  appSummary: trackedReqs.appSummary || finalPayload.summary,
                  techStack: finalPayload.techStack,
                  requirements: trackedReqs,
                  modules: trackedModules,
                }),
              };
            }

            const finalQc = buildQcReportFromChecks({
              verifyResult: verifyRes,
              responsiveAudit: respRes,
              steps: qcSteps,
            });
            setQcReport(finalQc);
            setPipelineSteps(finalQc.stages);

            const modLine =
              trackedModules.length > 0
                ? `\nModules: ${trackedModules.filter((m) => m.status === 'completed' || m.status === 'verified').length}/${trackedModules.length} built & verified.`
                : '';
            verifySummaryLine = `\n\nVerification: ${verifyRes.checks.filter((c) => c.severity === 'pass').length} checks passed, ${verifyRes.warningCount} warning(s), ${verifyRes.errorCount} error(s).${modLine}`;
          } catch {
            setQcStage('testing', {
              status: 'warning',
              detail: 'Run manual check in Testing & QA tab',
            });
            setQcStage('ready_for_export', {
              status: 'completed',
              detail: 'Ready in studio',
            });
          }
        }

        const saved = await persistGeneratedProject(finalPayload, 'Initial AI build', params.appConfig);
        setActiveProject(saved);
        setActiveFilePath(saved.entryPreviewFile || saved.files[0]?.path || '');
        setChatTurns([
          makeTurn('user', params.prompt),
          makeTurn(
            'assistant',
            `${finalPayload.summary}\n\nGenerated ${finalPayload.files.length} files (${finalPayload.techStack}).${verifySummaryLine}${
              finalPayload.promptProcessing?.strategy === 'chunked_synthesis' &&
              finalPayload.promptProcessing.note
                ? `\n\nContext note: ${finalPayload.promptProcessing.note}`
                : ''
            }`
          ),
        ]);
        setViewMode('studio');
      }
    } catch (err) {
      updateStepState('generating', { status: 'failed', detail: 'Generation interrupted' });
      captureError(err, 'Creation failed.', (nextModel) => handleStartCreation(params, nextModel));
    } finally {
      setIsBusy(false);
    }
  };

  const executeGenerationFromPlan = async (
    answers?: Record<string, string>,
    modelOverride?: AiModelId
  ) => {
    if (!pendingPrompt) return;
    setIsBusy(true);
    clearErrors();
    try {
      const planSnapshot = activePlan;
      const generated = await requestProjectGeneration({
        prompt: pendingPrompt,
        category: planSnapshot?.category || pendingCategory,
        clarificationAnswers: answers,
        existingFiles: pendingUploadedFiles.length > 0 ? pendingUploadedFiles : undefined,
        appConfig: pendingAppConfig,
        model: modelOverride || preferredModel,
      });

      let finalPayload = generated;
      let trackedModules = planSnapshot?.modules
        ? evaluateInitialModuleStatuses(planSnapshot.modules, generated.files)
        : [];
      const trackedReqs = planSnapshot?.requirements || {
        appSummary: generated.summary,
        appCategory: generated.category,
        targetAudience: ['End Users'],
        roles: ['User', 'Admin'],
        screens: ['Dashboard'],
        frontendTech: generated.techStack,
        backendTech: 'Node.js / Express',
        databaseEngine: 'SQL',
        apisRequired: ['/api/health'],
        aiFeatures: [],
      };

      const pendingMods = trackedModules.filter((m) => m.status === 'pending');
      if (pendingMods.length > 0 && !finalPayload.files.some((f) => f.path === 'storefront.json')) {
        try {
          const modRes = await requestModuleGeneration({
            prompt: pendingPrompt,
            category: finalPayload.category,
            targetModules: pendingMods.slice(0, 3),
            allModules: trackedModules,
            requirements: trackedReqs,
            existingFiles: finalPayload.files,
            appConfig: pendingAppConfig,
            model: modelOverride || preferredModel,
          });
          if (Array.isArray(modRes.files) && modRes.files.length > 0) {
            const mergedFiles = mergeWorkspaceFiles(finalPayload.files, modRes.files, 24);
            trackedModules = markModuleStatuses(
              trackedModules,
              modRes.completedModuleIds || pendingMods.slice(0, 3).map((m) => m.id),
              'completed'
            );
            finalPayload = { ...finalPayload, files: mergedFiles };
          }
        } catch {
          // Leave pending statuses visible in app-plan.json for manual continuation
        }
      }

      if (trackedModules.length > 0) {
        finalPayload = {
          ...finalPayload,
          files: upsertAppPlanFile(finalPayload.files, {
            appSummary: trackedReqs.appSummary || finalPayload.summary,
            techStack: finalPayload.techStack,
            requirements: trackedReqs,
            modules: trackedModules,
          }),
        };
      }

      const [verifyRes, respRes] = await Promise.all([
        verifyWorkspaceFiles(finalPayload.files).catch(() => null),
        runResponsiveAudit(finalPayload.files, finalPayload.entryPreviewFile).catch(() => null),
      ]);
      if (respRes) {
        setResponsiveAudit(respRes);
      }
      if (verifyRes) {
        setLastVerifyResult(verifyRes);
        if (verifyRes.errorCount === 0 && trackedModules.length > 0) {
          trackedModules = trackedModules.map((m) =>
            m.status === 'completed' ? { ...m, status: 'verified' } : m
          );
          finalPayload = {
            ...finalPayload,
            files: upsertAppPlanFile(finalPayload.files, {
              appSummary: trackedReqs.appSummary || finalPayload.summary,
              techStack: finalPayload.techStack,
              requirements: trackedReqs,
              modules: trackedModules,
            }),
          };
        }
        const planQc = buildQcReportFromChecks({
          verifyResult: verifyRes,
          responsiveAudit: respRes,
          steps: updateQcStep(
            updateQcStep(createInitialQcSteps(), 'planning', { status: 'completed', detail: planSnapshot?.recommendedTechStack || finalPayload.techStack }),
            'generating',
            { status: 'completed', detail: `${finalPayload.files.length} files generated` }
          ),
        });
        setQcReport(planQc);
        setPipelineSteps(planQc.stages);
      }

      const saved = await persistGeneratedProject(
        finalPayload,
        'Built from architecture plan',
        pendingAppConfig
      );
      setActivePlan(null);
      setActiveProject(saved);
      setActiveFilePath(saved.entryPreviewFile || saved.files[0]?.path || '');
      setChatTurns((prev) => [
        ...prev,
        makeTurn(
          'assistant',
          `Build complete: ${finalPayload.summary}\n\nGenerated ${finalPayload.files.length} files (${finalPayload.techStack}).${
            verifyRes
              ? ` Verification: ${verifyRes.checks.filter((c) => c.severity === 'pass').length} passed, ${verifyRes.errorCount} error(s).`
              : ''
          }`
        ),
      ]);
    } catch (err) {
      captureError(err, 'Project build failed.', (nextModel) =>
        executeGenerationFromPlan(answers, nextModel)
      );
    } finally {
      setIsBusy(false);
    }
  };

  const handleOpenIdeWorkspace = () => {
    setBannerError(null);
    setActivePlan(null);
    setPipelineSteps([]);
    setLastVerifyResult(null);
    setResponsiveAudit(null);
    setQcReport(null);
    setLatestPatchReview(null);
    setPatchDiffModalOpen(false);
    const pySpec = getLanguageSpecById('python');
    const jsSpec = getLanguageSpecById('javascript');
    const sqlSpec = getLanguageSpecById('sql');
    const htmlSpec = getLanguageSpecById('html');
    const starterFiles: ProjectFile[] = [
      { path: pySpec.defaultFilename, language: pySpec.id, content: pySpec.starterCode },
      { path: jsSpec.defaultFilename, language: jsSpec.id, content: jsSpec.starterCode },
      { path: sqlSpec.defaultFilename, language: sqlSpec.id, content: sqlSpec.starterCode },
      { path: htmlSpec.defaultFilename, language: htmlSpec.id, content: htmlSpec.starterCode },
    ];
    const ideDraft: ProjectRecord = {
      id: `draft_${Date.now().toString(36)}`,
      ownerId: user?.uid || 'local',
      title: 'Multi-Language IDE Workspace',
      category: 'code',
      techStack: 'Python · JavaScript · TypeScript · SQL · HTML5',
      summary: 'Interactive multi-language IDE workspace with client-side execution, AI debugger, and coding tutor.',
      entryPreviewFile: htmlSpec.defaultFilename,
      buildAndDeployNotes: 'Edit, run, debug, and export files directly from the Code IDE or ask AI to build complete modules.',
      limitations: 'Browser-supported languages (JS, TS, Python via Pyodide WASM, SQL, HTML/CSS) run directly in the browser sandbox. Native compiled languages use AI trace simulation.',
      currentVersion: 1,
      fileCount: starterFiles.length,
      files: starterFiles,
      versions: [],
      createdAt: new Date(),
      updatedAt: new Date(),
      isLocalDraft: true,
    };
    setLocalDrafts((prev) => [ideDraft, ...prev]);
    setActiveProject(ideDraft);
    setActiveFilePath(pySpec.defaultFilename);
    setChatTurns([
      makeTurn(
        'assistant',
        'Multi-Language IDE ready with Python, JavaScript, SQL, and HTML5 starter files. Switch languages anytime, run code in the isolated browser sandbox, or ask AI to generate, debug, or teach code.'
      ),
    ]);
    setViewMode('studio');
  };

  const handleOpenWebsiteBuilder = async (siteType: WebsiteType = 'ecommerce') => {
    setBannerError(null);
    setActivePlan(null);
    setPipelineSteps([]);
    setLastVerifyResult(null);
    setResponsiveAudit(null);
    setQcReport(null);
    setLatestPatchReview(null);
    setPatchDiffModalOpen(false);
    const meta = WEBSITE_TYPE_META.find((m) => m.id === siteType) || WEBSITE_TYPE_META[0];
    const starterStorefront = createDefaultStorefront(siteType);
    const files = compileStorefrontToFiles(starterStorefront);
    const payload: GeneratedProjectPayload = {
      title: `${starterStorefront.brandName} (${meta.label})`,
      category: 'website',
      techStack: 'Storefront Studio · HTML5/CSS3/JS · Stripe/Razorpay',
      summary: meta.tagline,
      entryPreviewFile: 'index.html',
      files,
      buildAndDeployNotes:
        'Customize sections, products, AI product descriptions, and theme tokens in the Website Studio. Configure STRIPE_SECRET_KEY or RAZORPAY_KEY_ID/RAZORPAY_KEY_SECRET in server environment secrets before accepting live card payments.',
      limitations:
        'Live card payments require configured Stripe or Razorpay server credentials; Cash on Delivery records unpaid pending orders for fulfillment tracking.',
    };
    try {
      const saved = await persistGeneratedProject(payload, `Starter ${meta.label}`);
      setActiveProject(saved);
      setActiveFilePath('storefront.json');
      setChatTurns([
        makeTurn(
          'assistant',
          `Opened "${saved.title}" inside the Website & E-commerce Studio. Edit sections via drag-and-drop, add products or generate listings with AI, test the cart and checkout, or ask me to customize the site.`
        ),
      ]);
      setViewMode('studio');
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Failed to open Website Builder.');
    }
  };

  const handleOpenProject = async (project: ProjectRecord) => {
    setBannerError(null);
    setActivePlan(null);
    setPipelineSteps([]);
    setLastVerifyResult(null);
    setResponsiveAudit(null);
    setQcReport(null);
    setLatestPatchReview(null);
    setPatchDiffModalOpen(false);
    try {
      const full = project.files.length > 0 ? project : await loadProjectDetails(project);
      setActiveProject(full);
      setActiveFilePath(full.entryPreviewFile || full.files[0]?.path || '');
      setChatTurns([
        makeTurn(
          'assistant',
          `Loaded "${full.title}" (${full.files.length} files, v${full.currentVersion}). Ask me to modify features, fix bugs, or explain any file.`
        ),
      ]);
      setViewMode('studio');
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Failed to open project.');
    }
  };

  const syncProjectState = async (
    nextFiles: ProjectFile[],
    options: {
      title?: string;
      summary?: string;
      techStack?: string;
      entryPreviewFile?: string;
      buildAndDeployNotes?: string;
      limitations?: string;
      createNewVersion?: boolean;
      versionLabel?: string;
      debounceWrite?: boolean;
    } = {}
  ) => {
    if (!activeProject) return;
    const { debounceWrite, ...persistOptions } = options;
    const targetProject = activeProject;
    const optimistic: ProjectRecord = {
      ...targetProject,
      ...persistOptions,
      files: nextFiles,
      fileCount: nextFiles.length,
      updatedAt: new Date(),
    };
    setActiveProject(optimistic);

    if (saveDebounceRef.current) {
      clearTimeout(saveDebounceRef.current);
      saveDebounceRef.current = null;
    }

    if (user && !targetProject.isLocalDraft) {
      const performSave = async () => {
        try {
          const updated = await saveProjectUpdateInFirestore(user.uid, targetProject, nextFiles, persistOptions);
          if (persistOptions.createNewVersion) {
            setActiveProject((curr) =>
              curr && curr.id === updated.id
                ? {
                    ...curr,
                    currentVersion: updated.currentVersion,
                    versions: updated.versions,
                    updatedAt: updated.updatedAt,
                  }
                : curr
            );
          }
        } catch (err) {
          setBannerError(err instanceof Error ? err.message : 'Failed to save changes to cloud.');
        }
      };

      if (debounceWrite) {
        saveDebounceRef.current = setTimeout(() => {
          void performSave();
        }, 900);
      } else {
        await performSave();
      }
    } else {
      setLocalDrafts((prev) =>
        prev.map((d) => (d.id === targetProject.id ? optimistic : d))
      );
    }
  };

  const handleSendChatPrompt = async (instruction: string, modelOverride?: AiModelId) => {
    if (!activeProject || aiRequestLockRef.current) return;
    if (!instruction.trim()) return;
    if (instruction.length > MAX_PROMPT_CHARS) {
      setBannerError(
        `Prompt exceeds the ${MAX_PROMPT_CHARS.toLocaleString('en-US')}-character maximum by ${(
          instruction.length - MAX_PROMPT_CHARS
        ).toLocaleString('en-US')} characters.`
      );
      return;
    }
    aiRequestLockRef.current = true;
    setIsBusy(true);
    clearErrors();
    setChatTurns((prev) => [...prev, makeTurn('user', instruction)]);

    const cleanVersionLabel =
      instruction
        .split('\n')
        .find((line) => line.trim().length > 0)
        ?.trim()
        .slice(0, 100) || 'AI modification';

    try {
      const baseFiles = activeProject.files;
      const usedSurgical = baseFiles.length > 0;
      let nextFiles: ProjectFile[] = [];
      let summaryText = '';
      let nextTitle = activeProject.title;
      let nextEntryFile = activeProject.entryPreviewFile;
      let promptNote: string | undefined;

      if (usedSurgical) {
        const patchRes = await requestSurgicalModification({
          prompt: instruction,
          category: activeProject.category,
          existingFiles: baseFiles,
          entryPreviewFile: activeProject.entryPreviewFile,
          model: modelOverride || preferredModel,
        });

        const deletedSet = new Set(patchRes.deletedPaths || []);
        const retained = baseFiles.filter((f) => !deletedSet.has(f.path));
        nextFiles = mergeWorkspaceFiles(retained, patchRes.updatedFiles || [], 35);
        summaryText = patchRes.summary || 'Applied surgical modification.';
        nextTitle = patchRes.title || activeProject.title;
        nextEntryFile = patchRes.entryPreviewFile || activeProject.entryPreviewFile;
        promptNote =
          patchRes.promptProcessing?.strategy === 'chunked_synthesis'
            ? patchRes.promptProcessing.note
            : undefined;

        const review: PendingPatchReview = {
          id: `patch_${Date.now().toString(36)}`,
          instruction,
          summary: summaryText,
          updatedFiles: patchRes.updatedFiles || [],
          deletedPaths: patchRes.deletedPaths || [],
          baseFiles,
          createdAt: Date.now(),
        };
        setLatestPatchReview(review);
        if (review.updatedFiles.length > 0 || review.deletedPaths.length > 0) {
          setPatchDiffModalOpen(true);
        }

        if (activeProject.isLocalDraft && user) {
          const saved = await persistGeneratedProject(
            {
              title: nextTitle,
              category: activeProject.category,
              techStack: activeProject.techStack,
              summary: activeProject.summary,
              entryPreviewFile: nextEntryFile,
              files: nextFiles,
              buildAndDeployNotes: activeProject.buildAndDeployNotes,
              limitations: activeProject.limitations,
            },
            cleanVersionLabel.slice(0, 80)
          );
          setActiveProject(saved);
          setActiveFilePath(saved.entryPreviewFile || saved.files[0]?.path || '');
        } else {
          await syncProjectState(nextFiles, {
            title: nextTitle,
            entryPreviewFile: nextEntryFile,
            createNewVersion: true,
            versionLabel: cleanVersionLabel,
          });
        }

        const changedCount = (patchRes.updatedFiles?.length || 0) + (patchRes.deletedPaths?.length || 0);
        setChatTurns((prev) => [
          ...prev,
          makeTurn(
            'assistant',
            `${summaryText}\n\nSurgical patch: updated ${patchRes.updatedFiles?.length || 0} file(s)${
              patchRes.deletedPaths && patchRes.deletedPaths.length > 0
                ? `, removed ${patchRes.deletedPaths.length}`
                : ''
            } (${nextFiles.length} total files preserved). Click "Review Diff" or "Rollback" anytime.${
              promptNote ? `\n\nContext note: ${promptNote}` : ''
            }`
          ),
        ]);

        if (changedCount > 0) {
          const [verifyRes, respRes] = await Promise.all([
            verifyWorkspaceFiles(nextFiles).catch(() => null),
            runResponsiveAudit(nextFiles, nextEntryFile).catch(() => null),
          ]);
          if (verifyRes) {
            handleUpdateVerifyResult(verifyRes, respRes || undefined);
          } else if (respRes) {
            setResponsiveAudit(respRes);
          }
        }
      } else {
        const updated = await requestProjectGeneration({
          prompt: instruction,
          category: activeProject.category,
          existingFiles: activeProject.files,
          model: modelOverride || preferredModel,
        });

        if (activeProject.isLocalDraft && user) {
          const saved = await persistGeneratedProject(updated, cleanVersionLabel.slice(0, 80));
          setActiveProject(saved);
          setActiveFilePath(saved.entryPreviewFile || saved.files[0]?.path || '');
        } else {
          await syncProjectState(updated.files, {
            title: updated.title || activeProject.title,
            summary: updated.summary,
            techStack: updated.techStack,
            entryPreviewFile: updated.entryPreviewFile,
            buildAndDeployNotes: updated.buildAndDeployNotes,
            limitations: updated.limitations,
            createNewVersion: true,
            versionLabel: cleanVersionLabel,
          });
        }

        setChatTurns((prev) => [
          ...prev,
          makeTurn(
            'assistant',
            `${updated.summary}\n\nUpdated ${updated.files.length} project files.${
              updated.promptProcessing?.strategy === 'chunked_synthesis' &&
              updated.promptProcessing.note
                ? `\n\nContext note: ${updated.promptProcessing.note}`
                : ''
            }`
          ),
        ]);
      }
    } catch (err) {
      captureError(err, 'Failed to apply AI modification.', (nextModel) =>
        handleSendChatPrompt(instruction, nextModel)
      );
      const guidance =
        err instanceof ApiRequestError && err.guidance ? `\nGuidance: ${err.guidance}` : '';
      const msg = err instanceof Error ? err.message : 'Failed to apply AI modification.';
      setChatTurns((prev) => [...prev, makeTurn('assistant', `Error: ${msg}${guidance}`)]);
    } finally {
      aiRequestLockRef.current = false;
      setIsBusy(false);
    }
  };

  const handleRollbackPatch = async (review: PendingPatchReview) => {
    if (!activeProject || isBusy) return;
    try {
      await syncProjectState(review.baseFiles, {
        createNewVersion: true,
        versionLabel: 'Rollback surgical patch',
      });
      setPatchDiffModalOpen(false);
      setLatestPatchReview(null);
      setChatTurns((prev) => [
        ...prev,
        makeTurn(
          'assistant',
          `Rolled back surgical patch (${review.updatedFiles.length} file(s) reverted to previous snapshot).`
        ),
      ]);
      const [verifyRes, respRes] = await Promise.all([
        verifyWorkspaceFiles(review.baseFiles).catch(() => null),
        runResponsiveAudit(review.baseFiles, activeProject.entryPreviewFile).catch(() => null),
      ]);
      if (verifyRes) {
        handleUpdateVerifyResult(verifyRes, respRes || undefined);
      }
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Failed to rollback patch.');
    }
  };

  const handleApplyAiFiles = async (updatedFiles: ProjectFile[], label: string) => {
    if (!activeProject || updatedFiles.length === 0) return;
    const merged = [...activeProject.files];
    for (const uf of updatedFiles) {
      const idx = merged.findIndex((f) => f.path === uf.path);
      if (idx >= 0) {
        merged[idx] = { ...merged[idx], content: uf.content, language: uf.language };
      } else {
        merged.push(uf);
      }
    }
    await syncProjectState(merged, {
      createNewVersion: true,
      versionLabel: label.slice(0, 120),
    });
  };

  const handleRunAiCodeAction = async (params: {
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
  }): Promise<CodeAssistResult | null> => {
    if (!activeProject || aiRequestLockRef.current) return null;
    aiRequestLockRef.current = true;
    setIsBusy(true);
    clearErrors();
    const {
      action,
      filePath,
      prompt: customPrompt,
      selectedCode,
      targetLanguage,
      language,
      skillLevel,
      errorLog,
      autoApply,
      modelOverride,
    } = params;
    const defaultLabels: Record<CodeAssistAction, string> = {
      explain: `Explain ${filePath}`,
      tutor: `Teach ${filePath} line by line (${skillLevel || 'intermediate'})`,
      debug: `Debug ${filePath}`,
      fix: errorLog ? `Fix runtime/validation errors in ${filePath}` : `Detect and fix bugs in ${filePath}`,
      refactor: `Improve and refactor ${filePath}`,
      audit: `Run security & edge-case audit on ${filePath}`,
      tests: `Generate unit tests for ${filePath}`,
      convert: `Convert ${filePath} to ${targetLanguage || 'TypeScript'}`,
      simulate: `Trace execution output for ${filePath}`,
      custom: customPrompt || `Assist with ${filePath}`,
      chat: customPrompt || `Assist with ${filePath}`,
    };
    const promptText = customPrompt || defaultLabels[action];
    if (promptText.length > MAX_PROMPT_CHARS) {
      setBannerError(
        `Prompt exceeds the ${MAX_PROMPT_CHARS.toLocaleString('en-US')}-character maximum by ${(
          promptText.length - MAX_PROMPT_CHARS
        ).toLocaleString('en-US')} characters.`
      );
      return null;
    }
    setChatTurns((prev) => [...prev, makeTurn('user', promptText)]);

    try {
      const res = await requestCodeAssist({
        action,
        prompt: promptText,
        activeFilePath: filePath,
        selectedCode,
        targetLanguage,
        language,
        skillLevel,
        errorLog,
        files: activeProject.files,
        model: modelOverride || preferredModel,
      });

      if (autoApply && Array.isArray(res.updatedFiles) && res.updatedFiles.length > 0) {
        await handleApplyAiFiles(res.updatedFiles, `AI ${action}: ${filePath}`);
      }

      const issuesNote =
        res.issuesFound && res.issuesFound.length > 0
          ? `\n\nFindings (${res.issuesFound.length}):\n- ${res.issuesFound
              .map((iss) => `[${iss.severity.toUpperCase()}] ${iss.file}: ${iss.description}`)
              .join('\n- ')}`
          : '';
      const structureNote =
        res.fileStructure && res.fileStructure.length > 0
          ? `\n\nFile Structure:\n- ${res.fileStructure.join('\n- ')}`
          : '';
      const setupNote =
        res.setupSteps && res.setupSteps.length > 0
          ? `\n\n${res.requestCategory === 'ai_service_error' ? 'Recovery Steps' : 'Setup Steps'}:\n${res.setupSteps
              .map((s, idx) => `${idx + 1}. ${s}`)
              .join('\n')}`
          : '';
      const diffNote =
        !autoApply && res.updatedFiles && res.updatedFiles.length > 0
          ? `\n\nProposed updates ready for diff review (${res.updatedFiles.map((f) => f.path).join(', ')}).`
          : '';

      setChatTurns((prev) => [
        ...prev,
        makeTurn(
          'assistant',
          `${res.summary ? `${res.summary}\n\n` : ''}${res.explanation}${issuesNote}${structureNote}${setupNote}${diffNote}`
        ),
      ]);
      return res;
    } catch (err) {
      captureError(err, 'AI assistant failed.', async (nextModel) => {
        await handleRunAiCodeAction({ ...params, modelOverride: nextModel });
      });
      const guidance =
        err instanceof ApiRequestError && err.guidance ? `\nGuidance: ${err.guidance}` : '';
      const msg = err instanceof Error ? err.message : 'AI assistant failed.';
      setChatTurns((prev) => [...prev, makeTurn('assistant', `Error: ${msg}${guidance}`)]);
      return null;
    } finally {
      aiRequestLockRef.current = false;
      setIsBusy(false);
    }
  };

  const handleAutoFixVerificationErrors = async (errorLog: string, targetFile: string) => {
    if (!activeProject) return;
    const res = await handleRunAiCodeAction({
      action: 'fix',
      filePath: targetFile,
      prompt: 'Fix all blocking syntax, SQL, security, and unit test errors reported in errorLog.',
      errorLog,
      autoApply: true,
    });
    if (res?.updatedFiles && res.updatedFiles.length > 0) {
      const merged = mergeWorkspaceFiles(activeProject.files, res.updatedFiles, 26);
      const nextVerify = await verifyWorkspaceFiles(merged).catch(() => null);
      if (nextVerify) setLastVerifyResult(nextVerify);
    }
  };

  const handleContinuePendingModules = async (
    targetModuleIds?: string[],
    modelOverride?: AiModelId
  ) => {
    if (!activeProject || aiRequestLockRef.current) return;
    const parsedPlan = parseAppPlanFromFiles(activeProject.files);
    if (!parsedPlan) return;
    const incomplete = parsedPlan.modules.filter((m) =>
      targetModuleIds && targetModuleIds.length > 0
        ? targetModuleIds.includes(m.id)
        : m.status === 'pending' || m.status === 'failed'
    );
    if (incomplete.length === 0) return;

    aiRequestLockRef.current = true;
    setIsBusy(true);
    clearErrors();
    const batch = incomplete.slice(0, 3);
    const batchIds = batch.map((b) => b.id);
    setChatTurns((prev) => [
      ...prev,
      makeTurn('user', `Continue building module(s): ${batch.map((b) => b.title).join(', ')}`),
    ]);

    try {
      const modRes = await requestModuleGeneration({
        prompt: pendingPrompt || activeProject.summary || activeProject.title,
        category: activeProject.category,
        targetModules: batch,
        allModules: parsedPlan.modules,
        requirements: parsedPlan.requirements,
        existingFiles: activeProject.files,
        appConfig: pendingAppConfig,
        model: modelOverride || preferredModel,
      });

      const merged = mergeWorkspaceFiles(activeProject.files, modRes.files, 25);
      const completedIds =
        modRes.completedModuleIds && modRes.completedModuleIds.length > 0
          ? modRes.completedModuleIds
          : batchIds;
      let nextModules = markModuleStatuses(parsedPlan.modules, completedIds, 'completed');

      const verifyRes = await verifyWorkspaceFiles(merged).catch(() => null);
      if (verifyRes) {
        setLastVerifyResult(verifyRes);
        if (verifyRes.errorCount === 0) {
          nextModules = markModuleStatuses(nextModules, completedIds, 'verified');
        }
      }

      const finalFiles = upsertAppPlanFile(merged, {
        appSummary: parsedPlan.appSummary || activeProject.summary,
        techStack: activeProject.techStack,
        requirements: parsedPlan.requirements,
        modules: nextModules,
      });

      await syncProjectState(finalFiles, {
        createNewVersion: true,
        versionLabel: `Modules: ${batch.map((b) => b.title).join(', ').slice(0, 80)}`,
      });

      setChatTurns((prev) => [
        ...prev,
        makeTurn(
          'assistant',
          `${modRes.summary}\n\nUpdated ${modRes.files.length} file(s).${
            verifyRes
              ? ` Verification: ${verifyRes.checks.filter((c) => c.severity === 'pass').length} passed, ${verifyRes.errorCount} error(s).`
              : ''
          }`
        ),
      ]);
    } catch (err) {
      captureError(err, 'Failed to build remaining modules.', (nextModel) =>
        handleContinuePendingModules(targetModuleIds, nextModel)
      );
      const nextModules = markModuleStatuses(
        parsedPlan.modules,
        batchIds,
        'failed',
        err instanceof Error ? err.message : 'Module build failed'
      );
      const filesWithStatus = upsertAppPlanFile(activeProject.files, {
        appSummary: parsedPlan.appSummary || activeProject.summary,
        techStack: activeProject.techStack,
        requirements: parsedPlan.requirements,
        modules: nextModules,
      });
      await syncProjectState(filesWithStatus);
    } finally {
      aiRequestLockRef.current = false;
      setIsBusy(false);
    }
  };

  const handleUpdateDocumentFile = (jsonContent: string, markdownContent?: string) => {
    if (!activeProject) return;
    const nextFiles = activeProject.files.map((f) => {
      if (f.path.endsWith('document.json')) {
        return { ...f, content: jsonContent };
      }
      if (markdownContent && f.path.endsWith('.md')) {
        return { ...f, content: markdownContent };
      }
      return f;
    });
    syncProjectState(nextFiles);
  };

  const handleUpdateDesignSystem = (jsonContent: string, updatedAsset?: DesignAssetItem) => {
    if (!activeProject) return;
    const nextFiles = activeProject.files.map((f) => {
      if (f.path.endsWith('design-system.json')) {
        return { ...f, content: jsonContent };
      }
      if (updatedAsset && f.path === updatedAsset.filePath) {
        return { ...f, content: updatedAsset.svg };
      }
      return f;
    });
    syncProjectState(nextFiles);
  };

  const handleRestoreVersion = async (version: ProjectVersion) => {
    if (!activeProject) return;
    try {
      await syncProjectState(version.files, {
        entryPreviewFile: version.entryPreviewFile,
        createNewVersion: true,
        versionLabel: `Restored from v${version.versionNumber}`,
      });
      setActiveFilePath(version.entryPreviewFile || version.files[0]?.path || '');
      setChatTurns((prev) => [
        ...prev,
        makeTurn('assistant', `Restored project files to snapshot v${version.versionNumber} (${version.label}).`),
      ]);
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Failed to restore snapshot.');
    }
  };

  const handleRenameProject = async (projectId: string, newTitle: string) => {
    const clean = newTitle.trim() || 'Untitled Project';
    try {
      if (user && !projectId.startsWith('draft_') && !projectId.startsWith('plan_')) {
        await renameProjectInFirestore(projectId, clean);
      } else {
        setLocalDrafts((prev) =>
          prev.map((d) => (d.id === projectId ? { ...d, title: clean } : d))
        );
      }
      if (activeProject?.id === projectId) {
        setActiveProject({ ...activeProject, title: clean });
      }
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Failed to rename project.');
    }
  };

  const handleDuplicateProject = async (project: ProjectRecord) => {
    try {
      if (user && !project.isLocalDraft) {
        await duplicateProjectInFirestore(user.uid, project);
      } else {
        const copy: ProjectRecord = {
          ...project,
          id: `draft_${Date.now().toString(36)}`,
          title: `${project.title} (Copy)`,
          createdAt: new Date(),
          updatedAt: new Date(),
          isLocalDraft: true,
        };
        setLocalDrafts((prev) => [copy, ...prev]);
      }
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Failed to duplicate project.');
    }
  };

  const handleDeleteProject = async (project: ProjectRecord) => {
    try {
      if (user && !project.isLocalDraft) {
        await deleteProjectInFirestore(user.uid, project.id);
      } else {
        setLocalDrafts((prev) => prev.filter((d) => d.id !== project.id));
      }
      if (activeProject?.id === project.id) {
        setActiveProject(null);
        setViewMode('dashboard');
      }
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Failed to delete project.');
    }
  };

  return (
    <ErrorBoundary>
      <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
        {/* Clean 3-Zone Top Header Bar */}
        <header className="sticky top-0 z-40 h-[57px] px-4 sm:px-6 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-8">
          <button
            type="button"
            onClick={() => setViewMode('dashboard')}
            className="text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0"
          >
            ForgeWorks
          </button>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600 dark:text-slate-400">
            <button
              type="button"
              onClick={() => setViewMode('dashboard')}
              className={`hover:text-slate-900 dark:hover:text-slate-100 transition-colors whitespace-nowrap shrink-0 ${
                viewMode === 'dashboard' ? 'text-slate-900 dark:text-slate-100 font-semibold' : ''
              }`}
            >
              Dashboard
            </button>
            <button
              type="button"
              onClick={() => {
                setViewMode('dashboard');
                setTimeout(() => {
                  document.getElementById('projects-section')?.scrollIntoView({ behavior: 'smooth' });
                }, 50);
              }}
              className="hover:text-slate-900 dark:hover:text-slate-100 transition-colors whitespace-nowrap shrink-0"
            >
              Projects
            </button>
            {activeProject && (
              <button
                type="button"
                onClick={() => setViewMode('studio')}
                className={`hover:text-slate-900 dark:hover:text-slate-100 transition-colors whitespace-nowrap shrink-0 ${
                  viewMode === 'studio' ? 'text-slate-900 dark:text-slate-100 font-semibold' : ''
                }`}
              >
                Studio
              </button>
            )}
            <button
              type="button"
              onClick={() => setViewMode('tutor')}
              className={`hover:text-slate-900 dark:hover:text-slate-100 transition-colors whitespace-nowrap shrink-0 ${
                viewMode === 'tutor' ? 'text-slate-900 dark:text-slate-100 font-semibold' : ''
              }`}
            >
              AI Tutor
            </button>
            <button
              type="button"
              onClick={() => setViewMode('capabilities')}
              className={`hover:text-slate-900 dark:hover:text-slate-100 transition-colors whitespace-nowrap shrink-0 ${
                viewMode === 'capabilities' ? 'text-slate-900 dark:text-slate-100 font-semibold' : ''
              }`}
            >
              Capabilities
            </button>
          </nav>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => setDarkMode((d) => !d)}
              aria-label="Toggle color theme"
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            {activeDisplayIdentity ? (
              <div className="flex items-center gap-2">
                <span className="hidden sm:inline text-xs font-medium text-slate-600 dark:text-slate-300 max-w-[170px] truncate">
                  {activeDisplayIdentity}
                  {!user && emailRememberMe ? ' · Remembered' : ''}
                </span>
                <button
                  type="button"
                  onClick={handleSignOut}
                  title="Sign out"
                  className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <LogOut className="w-4 h-4" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={handleOpenSignIn}
                className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
              >
                Sign In
              </button>
            )}

            <button
              type="button"
              onClick={() => setViewMode('dashboard')}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              New Project
            </button>
          </div>
        </header>

        {bannerError && (
          <div className="px-4 sm:px-6 py-2.5 bg-red-50 dark:bg-red-950/60 border-b border-red-200 dark:border-red-900 flex flex-wrap items-center justify-between gap-3 text-xs text-red-700 dark:text-red-300">
            <span className="flex-1 min-w-[200px]">{bannerError}</span>
            <div className="flex items-center gap-2 shrink-0">
              {aiErrorDetails?.retryable && retryActionRef.current && (
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => void retryActionRef.current?.()}
                  className="px-2.5 py-1 rounded border border-red-300 dark:border-red-700 bg-white dark:bg-slate-900 text-red-700 dark:text-red-200 font-medium hover:bg-red-100 dark:hover:bg-red-900/50 disabled:opacity-50 whitespace-nowrap"
                >
                  Retry
                </button>
              )}
              {aiErrorDetails?.suggestedModel &&
                aiErrorDetails.suggestedModel !== preferredModel &&
                retryActionRef.current && (
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => {
                      const nextModel = aiErrorDetails.suggestedModel!;
                      handleChangePreferredModel(nextModel);
                      void retryActionRef.current?.(nextModel);
                    }}
                    className="px-2.5 py-1 rounded bg-red-600 text-white font-medium hover:bg-red-700 disabled:opacity-50 whitespace-nowrap"
                  >
                    Switch to Flash Lite & Retry
                  </button>
                )}
              <button
                type="button"
                onClick={clearErrors}
                className="p-1 rounded hover:bg-red-100 dark:hover:bg-red-900"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* Active View */}
        {viewMode === 'dashboard' && (
          <main className="flex-1">
            <CreationDashboard
              projects={allProjects}
              loadingProjects={loadingProjects}
              isSignedIn={Boolean(user)}
              isGenerating={isBusy}
              pipelineSteps={pipelineSteps}
              onStartCreation={handleStartCreation}
              onOpenProject={handleOpenProject}
              onRenameProject={handleRenameProject}
              onDuplicateProject={handleDuplicateProject}
              onDeleteProject={handleDeleteProject}
              onSignIn={handleOpenSignIn}
              onOpenIdeWorkspace={handleOpenIdeWorkspace}
              onOpenWebsiteBuilder={handleOpenWebsiteBuilder}
              onOpenAiTutor={() => setViewMode('tutor')}
              onOpenCapabilities={() => setViewMode('capabilities')}
            />
          </main>
        )}

        {viewMode === 'tutor' && (
          <main className="flex-1 h-[calc(100vh-57px)]">
            <AiTutorStudio
              preferredModel={preferredModel}
              onGenerateEducationApp={(generatedPrompt) =>
                void handleStartCreation({
                  prompt: generatedPrompt,
                  category: 'website',
                  mode: 'build',
                  uploadedFiles: [],
                })
              }
            />
          </main>
        )}

        {viewMode === 'studio' && activeProject && (
          <StudioWorkspace
            project={activeProject}
            activeFilePath={activeFilePath}
            chatTurns={chatTurns}
            activePlan={activePlan}
            isBusy={isBusy}
            isSignedIn={Boolean(user)}
            preferredModel={preferredModel}
            onChangePreferredModel={handleChangePreferredModel}
            lastAiError={aiErrorDetails}
            onClearAiError={clearErrors}
            onSelectFile={setActiveFilePath}
            onUpdateFileContent={(path, content) => {
              const nextFiles = activeProject.files.map((f) =>
                f.path === path ? { ...f, content } : f
              );
              void syncProjectState(nextFiles, { debounceWrite: true });
            }}
            onAddFile={(file) => syncProjectState([...activeProject.files, file])}
            onDeleteFile={(path) => {
              const nextFiles = activeProject.files.filter((f) => f.path !== path);
              syncProjectState(nextFiles);
              if (activeFilePath === path) {
                setActiveFilePath(nextFiles[0]?.path || '');
              }
            }}
            onUploadFiles={(imported) => {
              const merged = [...activeProject.files];
              for (const imp of imported) {
                const idx = merged.findIndex((f) => f.path === imp.path);
                if (idx >= 0) merged[idx] = imp;
                else merged.push(imp);
              }
              syncProjectState(merged);
            }}
            onSendChatPrompt={handleSendChatPrompt}
            onSubmitClarifications={(answers) => executeGenerationFromPlan(answers)}
            onBuildFromPlan={() => executeGenerationFromPlan()}
            onRunAiCodeAction={handleRunAiCodeAction}
            onApplyAiFiles={handleApplyAiFiles}
            onSaveSnapshot={(label) =>
              syncProjectState(activeProject.files, {
                createNewVersion: true,
                versionLabel: label || 'Manual snapshot',
              })
            }
            onRestoreVersion={handleRestoreVersion}
            onRenameProject={(newTitle) => handleRenameProject(activeProject.id, newTitle)}
            onUpdateDocumentFile={handleUpdateDocumentFile}
            onUpdateDesignSystem={handleUpdateDesignSystem}
            onSyncStorefrontFiles={(nextFiles, debounce) =>
              void syncProjectState(nextFiles, { debounceWrite: debounce })
            }
            pipelineSteps={pipelineSteps}
            lastVerifyResult={lastVerifyResult}
            responsiveAudit={responsiveAudit}
            qcReport={qcReport}
            latestPatchReview={latestPatchReview}
            onOpenPatchReview={() => setPatchDiffModalOpen(true)}
            onRollbackPatch={handleRollbackPatch}
            onUpdateVerifyResult={handleUpdateVerifyResult}
            onAutoFixVerificationErrors={handleAutoFixVerificationErrors}
            onContinuePendingModules={handleContinuePendingModules}
            onBackToDashboard={() => setViewMode('dashboard')}
            onSignIn={handleOpenSignIn}
          />
        )}

        {viewMode === 'capabilities' && (
          <main className="flex-1 max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-10 space-y-8">
            <div className="space-y-2">
              <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">
                Platform Capabilities & Architecture Notes
              </h1>
              <p className="text-sm text-slate-600 dark:text-slate-400">
                Transparent guide to what ForgeWorks runs live in the browser and what requires external SDKs or deployment tooling.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              {CREATION_CATEGORIES.map((cat) => (
                <div
                  key={cat.id}
                  className="p-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl space-y-2"
                >
                  <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                    {cat.label}
                  </h2>
                  <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                    {cat.description}
                  </p>
                  <div className="pt-2 text-xs text-slate-500 dark:text-slate-400">
                    Example: <span className="italic">"{cat.examplePrompt}"</span>
                  </div>
                </div>
              ))}
            </div>

            <div className="p-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl space-y-3 text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Honest Runtime & Compilation Boundaries
              </h3>
              <p>
                Websites, 2D Canvas games, Three.js 3D worlds, SVG design systems, and multi-page PDF/Word documents execute, preview, and export natively inside this platform.
              </p>
              <p>
                Native mobile binaries (Android APK/AAB via Gradle and iOS IPA via Xcode) and desktop game engines (Unity/Unreal) generate complete source code and build scripts plus an interactive browser UI simulator, while final binary compilation requires the respective native SDK locally or in CI.
              </p>
              <p>
                Long documents (such as 50-page executive reports) generate an initial structured multi-chapter edition and include an Expand +6 Chapters button in the Document Studio to grow reports cleanly to any target page count.
              </p>
            </div>
          </main>
        )}

        <EmailAuthModal
          isOpen={authModalOpen}
          onClose={() => setAuthModalOpen(false)}
          onAuthenticated={handleEmailAuthenticated}
          onGoogleSignIn={handleGoogleSignIn}
        />

        {patchDiffModalOpen && latestPatchReview && (
          <SurgicalDiffModal
            patchReview={latestPatchReview}
            onRollback={handleRollbackPatch}
            onClose={() => setPatchDiffModalOpen(false)}
          />
        )}
      </div>
    </ErrorBoundary>
  );
}
