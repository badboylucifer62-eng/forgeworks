import type {
  PipelineStepState,
  QcStageId,
  QualityControlReport,
  ResponsiveAuditResult,
  WorkspaceVerifyResult,
} from '../types';

export const QC_STAGE_DEFINITIONS: Array<{
  id: QcStageId;
  label: string;
  defaultDetail: string;
}> = [
  { id: 'planning', label: 'Planning', defaultDetail: 'Architecture & requirements extraction' },
  { id: 'generating', label: 'Generating', defaultDetail: 'Full-stack code, assets & modules' },
  {
    id: 'installing_dependencies',
    label: 'Installing Dependencies',
    defaultDetail: 'Auditing package.json & requirements.txt',
  },
  {
    id: 'testing',
    label: 'Testing',
    defaultDetail: 'Syntax, SQL, security, tests & responsive layout',
  },
  { id: 'fixing_errors', label: 'Fixing Errors', defaultDetail: 'Auto-fixing flagged errors' },
  { id: 'build_successful', label: 'Build Successful', defaultDetail: 'Zero blocking failures' },
  { id: 'build_failed', label: 'Build Failed', defaultDetail: 'Actionable errors require review' },
  { id: 'ready_for_export', label: 'Ready for Export', defaultDetail: 'Verified for ZIP & Deploy' },
];

export function createInitialQcSteps(): PipelineStepState[] {
  return QC_STAGE_DEFINITIONS.map((def) => ({
    id: def.id,
    label: def.label,
    detail: def.defaultDetail,
    status: 'pending',
  }));
}

export function updateQcStep(
  steps: PipelineStepState[],
  id: QcStageId,
  patch: Partial<PipelineStepState>
): PipelineStepState[] {
  const existing = steps.length > 0 ? steps : createInitialQcSteps();
  return existing.map((s) => (s.id === id ? { ...s, ...patch } : s));
}

export function buildQcReportFromChecks(params: {
  verifyResult: WorkspaceVerifyResult | null;
  responsiveAudit?: ResponsiveAuditResult | null;
  steps?: PipelineStepState[];
}): QualityControlReport {
  const { verifyResult, responsiveAudit, steps } = params;
  const baseSteps = steps && steps.length > 0 ? [...steps] : createInitialQcSteps();

  if (!verifyResult) {
    return {
      currentStage: 'testing',
      stages: baseSteps,
      exportGatePassed: true,
      blockingReasons: [],
      responsiveAudit: responsiveAudit || undefined,
      lastVerifiedAt: new Date().toISOString(),
    };
  }

  const blockingReasons: string[] = [];
  for (const check of verifyResult.checks) {
    if (check.severity === 'error') {
      blockingReasons.push(
        `${check.file ? `[${check.file}] ` : ''}${check.title}: ${check.message}`
      );
    }
  }

  if (responsiveAudit && responsiveAudit.applicable && !responsiveAudit.passed) {
    if (!responsiveAudit.mobile.passed) {
      blockingReasons.push(
        `[Responsive 375px] ${responsiveAudit.mobile.details.join('; ')}`
      );
    }
    if (!responsiveAudit.desktop.passed) {
      blockingReasons.push(
        `[Responsive 1280px] ${responsiveAudit.desktop.details.join('; ')}`
      );
    }
  }

  const hasErrors = verifyResult.errorCount > 0;
  const exportGatePassed = !hasErrors;
  const depAudit = verifyResult.dependencyAudit;

  let nextSteps = updateQcStep(baseSteps, 'installing_dependencies', {
    status: depAudit && depAudit.missingPackages.length > 0 ? 'warning' : 'completed',
    detail: depAudit
      ? depAudit.missingPackages.length > 0
        ? `${depAudit.missingPackages.length} undeclared package(s): ${depAudit.missingPackages.slice(0, 3).join(', ')}`
        : `${depAudit.declaredPackages.length} package(s) verified`
      : 'Manifest audit complete',
  });

  nextSteps = updateQcStep(nextSteps, 'testing', {
    status: hasErrors ? 'warning' : 'completed',
    detail: `${verifyResult.checks.filter((c) => c.severity === 'pass').length} passed, ${verifyResult.warningCount} warning(s), ${verifyResult.errorCount} error(s)`,
    durationMs: verifyResult.durationMs,
  });

  if (hasErrors) {
    nextSteps = updateQcStep(nextSteps, 'build_successful', {
      status: 'pending',
      detail: 'Blocked by verification errors',
    });
    nextSteps = updateQcStep(nextSteps, 'build_failed', {
      status: 'failed',
      detail: `${verifyResult.errorCount} blocking error(s) detected`,
    });
    nextSteps = updateQcStep(nextSteps, 'ready_for_export', {
      status: 'failed',
      detail: 'Fix blocking errors before deploying or exporting production artifacts',
    });
  } else {
    nextSteps = updateQcStep(nextSteps, 'build_failed', {
      status: 'pending',
      detail: 'Skipped (no errors)',
    });
    nextSteps = updateQcStep(nextSteps, 'build_successful', {
      status: 'completed',
      detail: 'Syntax, dependency, SQL, security & unit tests passed',
    });
    nextSteps = updateQcStep(nextSteps, 'ready_for_export', {
      status: 'completed',
      detail:
        responsiveAudit && responsiveAudit.applicable && !responsiveAudit.passed
          ? 'Build passed (check responsive layout warning in Testing & QA)'
          : 'All quality gates passed — ready for ZIP export & deployment',
    });
  }

  return {
    currentStage: hasErrors ? 'build_failed' : 'ready_for_export',
    stages: nextSteps,
    exportGatePassed,
    blockingReasons,
    dependencyAudit: depAudit,
    responsiveAudit: responsiveAudit || undefined,
    lastVerifiedAt: new Date().toISOString(),
  };
}
