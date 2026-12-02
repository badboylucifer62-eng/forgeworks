import type {
  AppModuleSpec,
  AppPlanFilePayload,
  ModuleBuildStatus,
  ProjectFile,
  RequirementAnalysisSpec,
} from '../types';

export const APP_PLAN_PATH = 'app-plan.json';

export function mergeWorkspaceFiles(
  baseFiles: ProjectFile[],
  incomingFiles: ProjectFile[],
  maxFiles = 25
): ProjectFile[] {
  const merged = [...baseFiles];
  for (const uf of incomingFiles) {
    if (!uf?.path) continue;
    const norm = uf.path.replace(/^\.\//, '').replace(/^\//, '');
    const idx = merged.findIndex(
      (f) => f.path.replace(/^\.\//, '').replace(/^\//, '') === norm
    );
    const normalizedFile: ProjectFile = {
      ...uf,
      path: norm,
    };
    if (idx >= 0) {
      merged[idx] = normalizedFile;
    } else if (merged.length < maxFiles) {
      merged.push(normalizedFile);
    }
  }
  return merged;
}

export function parseAppPlanFromFiles(files: ProjectFile[]): AppPlanFilePayload | null {
  const planFile = files.find(
    (f) => f.path === APP_PLAN_PATH || f.path.endsWith(`/${APP_PLAN_PATH}`)
  );
  if (!planFile) return null;
  try {
    const parsed = JSON.parse(planFile.content) as Partial<AppPlanFilePayload>;
    if (!parsed || !Array.isArray(parsed.modules)) return null;
    return {
      appSummary: String(parsed.appSummary || ''),
      techStack: String(parsed.techStack || ''),
      requirements: parsed.requirements || {
        appSummary: '',
        appCategory: '',
        targetAudience: [],
        roles: [],
        screens: [],
        frontendTech: '',
        backendTech: '',
        databaseEngine: '',
        apisRequired: [],
        aiFeatures: [],
      },
      modules: parsed.modules,
      updatedAt: String(parsed.updatedAt || new Date().toISOString()),
    };
  } catch {
    return null;
  }
}

export function evaluateInitialModuleStatuses(
  plannedModules: AppModuleSpec[],
  generatedFiles: ProjectFile[]
): AppModuleSpec[] {
  const normalizedPaths = new Set(
    generatedFiles.map((f) => f.path.replace(/^\.\//, '').replace(/^\//, '').toLowerCase())
  );
  const combinedFrontendCode = generatedFiles
    .filter((f) => /\.(js|ts|tsx|jsx|html|dart)$/i.test(f.path))
    .map((f) => f.content)
    .join('\n')
    .toLowerCase();

  return plannedModules.map((mod) => {
    const targetList = Array.isArray(mod.targetFiles) ? mod.targetFiles : [];
    const matchedFiles = targetList.filter((tf) =>
      normalizedPaths.has(tf.replace(/^\.\//, '').replace(/^\//, '').toLowerCase())
    );
    const titleWords = mod.title
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length >= 4);
    const hasTopicPresence =
      titleWords.length > 0 &&
      titleWords.some((w) => combinedFrontendCode.includes(w));

    const hasMatchedTarget =
      targetList.length === 0 ? hasTopicPresence : matchedFiles.length >= Math.ceil(targetList.length * 0.5);

    return {
      ...mod,
      status: hasMatchedTarget ? 'completed' : 'pending',
    };
  });
}

export function upsertAppPlanFile(
  files: ProjectFile[],
  payload: {
    appSummary: string;
    techStack: string;
    requirements: RequirementAnalysisSpec;
    modules: AppModuleSpec[];
  }
): ProjectFile[] {
  const planDoc: AppPlanFilePayload = {
    appSummary: payload.appSummary,
    techStack: payload.techStack,
    requirements: payload.requirements,
    modules: payload.modules,
    updatedAt: new Date().toISOString(),
  };
  const fileObj: ProjectFile = {
    path: APP_PLAN_PATH,
    language: 'json',
    content: JSON.stringify(planDoc, null, 2),
  };
  return mergeWorkspaceFiles(files, [fileObj], 26);
}

export function markModuleStatuses(
  modules: AppModuleSpec[],
  moduleIds: string[],
  nextStatus: ModuleBuildStatus,
  verificationNotes?: string
): AppModuleSpec[] {
  const idSet = new Set(moduleIds);
  return modules.map((m) =>
    idSet.has(m.id)
      ? {
          ...m,
          status: nextStatus,
          ...(verificationNotes ? { verificationNotes } : {}),
        }
      : m
  );
}
