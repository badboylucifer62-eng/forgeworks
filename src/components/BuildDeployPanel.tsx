import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  CloudUpload,
  Copy,
  Download,
  ExternalLink,
  GitBranch,
  Hammer,
  Info,
  Loader2,
  PackageCheck,
  ShieldCheck,
  Terminal,
  Upload,
} from 'lucide-react';
import {
  buildWorkspaceArtifact,
  deployWorkspaceProject,
  fetchPlatformCapabilities,
  scaffoldAndroidCiWorkflow,
  scaffoldAndroidWrapper,
  syncWorkspaceToGitHub,
} from '../services/aiClient';
import { uploadProjectAssetFile } from '../services/storageService';
import type {
  BuildArtifactResult,
  CloudStorageAsset,
  DeploymentResult,
  FullStackManifest,
  GitHubSyncResult,
  HostCapabilitiesReport,
  ProjectFile,
  ProjectRecord,
  QualityControlReport,
} from '../types';

interface BuildDeployPanelProps {
  project: ProjectRecord;
  qcReport?: QualityControlReport | null;
  userId?: string;
  onMergeFiles: (newFiles: ProjectFile[], label: string) => Promise<void> | void;
  onExportZip: () => void;
  onJumpToTesting: () => void;
}

export const BuildDeployPanel: React.FC<BuildDeployPanelProps> = ({
  project,
  qcReport = null,
  userId,
  onMergeFiles,
  onExportZip,
  onJumpToTesting,
}) => {
  const manifest = useMemo<FullStackManifest | null>(() => {
    const mf = project.files.find(
      (f) => f.path === 'fullstack-manifest.json' || f.path.endsWith('/fullstack-manifest.json')
    );
    if (!mf) return null;
    try {
      return JSON.parse(mf.content) as FullStackManifest;
    } catch {
      return null;
    }
  }, [project.files]);

  const [capabilities, setCapabilities] = useState<HostCapabilitiesReport | null>(null);
  const [buildTarget, setBuildTarget] = useState<
    'web_bundle' | 'html5_game_bundle' | 'android_apk' | 'android_aab' | 'ios_ipa'
  >(
    project.category === 'mobile_app'
      ? 'android_apk'
      : project.category === 'game'
        ? 'html5_game_bundle'
        : 'web_bundle'
  );

  const [appName, setAppName] = useState(
    manifest?.mobileConfig?.appName || project.title || 'ForgeApp'
  );
  const [applicationId, setApplicationId] = useState(
    manifest?.mobileConfig?.applicationId || 'com.forgeworks.app'
  );
  const [versionName, setVersionName] = useState(
    manifest?.mobileConfig?.versionName || '1.0.0'
  );
  const [versionCode, setVersionCode] = useState(
    manifest?.mobileConfig?.versionCode || 1
  );

  const [building, setBuilding] = useState(false);
  const [scaffoldingAndroid, setScaffoldingAndroid] = useState(false);
  const [scaffoldingCi, setScaffoldingCi] = useState(false);
  const [buildResult, setBuildResult] = useState<BuildArtifactResult | null>(null);

  const [deployingProvider, setDeployingProvider] = useState<string | null>(null);
  const [deployResult, setDeployResult] = useState<DeploymentResult | null>(null);

  // GitHub Sync state
  const [githubRepoName, setGithubRepoName] = useState(
    project.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'forgeworks-app'
  );
  const [githubBranch, setGithubBranch] = useState('main');
  const [syncingGithub, setSyncingGithub] = useState(false);
  const [githubResult, setGithubResult] = useState<GitHubSyncResult | null>(null);

  // Cloud Storage Media Manager state
  const [uploadedAssets, setUploadedAssets] = useState<CloudStorageAsset[]>([]);
  const [uploadingFile, setUploadingFile] = useState(false);
  const [storageError, setStorageError] = useState<string | null>(null);
  const [copiedUrlId, setCopiedUrlId] = useState<string | null>(null);
  const mediaInputRef = useRef<HTMLInputElement>(null);

  const hasAndroidProject = useMemo(
    () => project.files.some((f) => f.path.includes('build.gradle')),
    [project.files]
  );
  const hasAndroidCi = useMemo(
    () => project.files.some((f) => f.path.includes('android-apk.yml')),
    [project.files]
  );
  const hasHtmlEntry = useMemo(
    () => project.files.some((f) => f.path.toLowerCase().endsWith('.html')),
    [project.files]
  );

  useEffect(() => {
    let active = true;
    fetchPlatformCapabilities()
      .then((rep) => {
        if (active) setCapabilities(rep);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const handleScaffoldAndroid = async () => {
    setScaffoldingAndroid(true);
    try {
      const { files: wrapperFiles } = await scaffoldAndroidWrapper({
        appName,
        applicationId,
        versionName,
        versionCode,
        entryHtmlPath: project.entryPreviewFile.endsWith('.html')
          ? project.entryPreviewFile
          : 'index.html',
      });
      await onMergeFiles(wrapperFiles, 'Scaffolded Android WebView APK wrapper + CI workflow');
    } finally {
      setScaffoldingAndroid(false);
    }
  };

  const handleAddAndroidCi = async () => {
    setScaffoldingCi(true);
    try {
      const { files: ciFiles } = await scaffoldAndroidCiWorkflow({ appName });
      await onMergeFiles(ciFiles, 'Added GitHub Actions Android APK/AAB workflow');
    } finally {
      setScaffoldingCi(false);
    }
  };

  const handleRunBuild = async () => {
    setBuilding(true);
    try {
      const res = await buildWorkspaceArtifact({
        target: buildTarget,
        files: project.files,
        appName,
        applicationId,
        versionName,
        versionCode,
      });
      setBuildResult(res);
    } catch (err) {
      setBuildResult({
        target: buildTarget,
        built: false,
        artifactGenerated: false,
        status: 'build_failed',
        message: err instanceof Error ? err.message : 'Build pipeline request failed.',
        missingTools: [],
        logs: [],
        exactCommands: [],
        configSummary: { appName, applicationId, versionName, versionCode },
      });
    } finally {
      setBuilding(false);
    }
  };

  const handleDeploy = async (
    provider: 'vercel' | 'netlify' | 'firebase_hosting' | 'cloud_run'
  ) => {
    if (qcReport && !qcReport.exportGatePassed) {
      setDeployResult({
        provider,
        deployed: false,
        status: 'error',
        message: `Deployment blocked by Quality Control gate (${qcReport.blockingReasons.length} blocking error(s)). Fix failing checks in Testing & QA first.`,
        missingEnvVars: [],
        generatedConfigFiles: [],
        logs: qcReport.blockingReasons,
        exactCommands: [],
      });
      return;
    }

    setDeployingProvider(provider);
    try {
      const res = await deployWorkspaceProject({
        provider,
        files: project.files,
        projectTitle: project.title,
      });
      setDeployResult(res);
      if (res.generatedConfigFiles && res.generatedConfigFiles.length > 0) {
        await onMergeFiles(res.generatedConfigFiles, `Generated ${provider} deployment config`);
      }
    } catch (err) {
      setDeployResult({
        provider,
        deployed: false,
        status: 'error',
        message: err instanceof Error ? err.message : 'Deployment failed.',
        missingEnvVars: [],
        generatedConfigFiles: [],
        logs: [],
        exactCommands: [],
      });
    } finally {
      setDeployingProvider(null);
    }
  };

  const handleGitHubSync = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!githubRepoName.trim() || syncingGithub) return;
    setSyncingGithub(true);
    try {
      const res = await syncWorkspaceToGitHub({
        files: project.files,
        repoName: githubRepoName.trim(),
        branch: githubBranch.trim() || 'main',
        commitMessage: `Sync ${project.title} from ForgeWorks`,
      });
      setGithubResult(res);
    } catch (err) {
      setGithubResult({
        synced: false,
        status: 'error',
        message: err instanceof Error ? err.message : 'GitHub sync request failed.',
        missingEnvVars: [],
        exactCommands: [],
      });
    } finally {
      setSyncingGithub(false);
    }
  };

  const handleStorageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!userId || project.isLocalDraft) {
      setStorageError('Sign in with Google/Firebase and save your project to upload media to Cloud Storage.');
      e.target.value = '';
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setStorageError('Asset file exceeds 10MB limit.');
      e.target.value = '';
      return;
    }
    setUploadingFile(true);
    setStorageError(null);
    try {
      const asset = await uploadProjectAssetFile({
        uid: userId,
        projectId: project.id,
        file,
      });
      setUploadedAssets((prev) => [asset, ...prev]);
    } catch (err) {
      setStorageError(err instanceof Error ? err.message : 'Firebase Storage upload failed.');
    } finally {
      setUploadingFile(false);
      e.target.value = '';
    }
  };

  return (
    <div className="h-full overflow-y-auto p-6 max-w-5xl mx-auto space-y-6">
      {/* QC Export Readiness Strip */}
      {qcReport && (
        <div
          className={`rounded-xl border p-4 flex flex-wrap items-center justify-between gap-3 text-xs ${
            qcReport.exportGatePassed
              ? 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900 text-emerald-900 dark:text-emerald-200'
              : 'bg-red-50/70 dark:bg-red-950/30 border-red-200 dark:border-red-900 text-red-900 dark:text-red-200'
          }`}
        >
          <div className="flex items-center gap-2">
            {qcReport.exportGatePassed ? (
              <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />
            )}
            <span className="font-medium">
              {qcReport.exportGatePassed
                ? 'Export Gate Passed — workspace verified for ZIP export & deployment.'
                : `Export Gate Blocked (${qcReport.blockingReasons.length} error(s)): Resolve issues in Testing & QA before cloud deployment.`}
            </span>
          </div>
          {!qcReport.exportGatePassed && (
            <button
              type="button"
              onClick={onJumpToTesting}
              className="px-3 py-1 rounded-md bg-red-600 text-white font-medium hover:bg-red-700 shrink-0"
            >
              Inspect Testing & QA
            </button>
          )}
        </div>
      )}

      {/* Host Toolchain Capabilities Summary */}
      {capabilities && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Build Server Toolchain Status ({capabilities.platform})
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Real binary probes on this server container — native mobile binaries require JDK/Gradle locally or via GitHub Actions CI.
              </p>
            </div>
            <button
              type="button"
              onClick={onExportZip}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:opacity-90 whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              Download Complete ZIP
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
            {(['node', 'python3', 'esbuild', 'firebase', 'javac', 'gradle', 'flutter', 'docker', 'vercel', 'netlify'] as const).map(
              (tool) => {
                const ok = Boolean(capabilities.runtimes[tool]);
                return (
                  <div
                    key={tool}
                    className="px-2.5 py-1.5 rounded-md bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex items-center justify-between"
                  >
                    <span className="font-mono text-slate-700 dark:text-slate-300">{tool}</span>
                    <span className={ok ? 'text-emerald-600 dark:text-emerald-400 font-medium' : 'text-slate-400'}>
                      {ok ? 'Ready' : 'Absent'}
                    </span>
                  </div>
                );
              }
            )}
          </div>
        </div>
      )}

      {/* Application Packaging & Mobile APK / AAB / IPA / Web Bundle System */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
        <div className="flex items-center gap-2 text-base font-semibold text-slate-900 dark:text-slate-100">
          <Hammer className="w-4 h-4 text-slate-500" />
          Application Packaging & Binary Build Pipeline
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <label className="space-y-1">
            <span className="text-slate-600 dark:text-slate-400 font-medium">App Name</span>
            <input
              type="text"
              value={appName}
              onChange={(e) => setAppName(e.target.value)}
              className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
            />
          </label>
          <label className="space-y-1">
            <span className="text-slate-600 dark:text-slate-400 font-medium">Package / Bundle ID</span>
            <input
              type="text"
              value={applicationId}
              onChange={(e) => setApplicationId(e.target.value)}
              className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 font-mono"
            />
          </label>
          <label className="space-y-1">
            <span className="text-slate-600 dark:text-slate-400 font-medium">Version Name</span>
            <input
              type="text"
              value={versionName}
              onChange={(e) => setVersionName(e.target.value)}
              className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 font-mono"
            />
          </label>
          <label className="space-y-1">
            <span className="text-slate-600 dark:text-slate-400 font-medium">Version Code</span>
            <input
              type="number"
              min={1}
              value={versionCode}
              onChange={(e) => setVersionCode(Math.max(1, Number(e.target.value) || 1))}
              className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 tabular-nums"
            />
          </label>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: 'web_bundle', label: 'Web Bundle Check' },
                { id: 'html5_game_bundle', label: 'HTML5 Game Bundle' },
                { id: 'android_apk', label: 'Android APK' },
                { id: 'android_aab', label: 'Android AAB' },
                { id: 'ios_ipa', label: 'iOS IPA' },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setBuildTarget(t.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md border transition-colors ${
                  buildTarget === t.id
                    ? 'bg-blue-600 text-white border-blue-600'
                    : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {hasHtmlEntry && !hasAndroidProject && (
              <button
                type="button"
                disabled={scaffoldingAndroid}
                onClick={() => void handleScaffoldAndroid()}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                {scaffoldingAndroid ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Hammer className="w-3.5 h-3.5" />
                )}
                Add Android APK Wrapper
              </button>
            )}
            {hasAndroidProject && !hasAndroidCi && (
              <button
                type="button"
                disabled={scaffoldingCi}
                onClick={() => void handleAddAndroidCi()}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                {scaffoldingCi ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <GitBranch className="w-3.5 h-3.5" />
                )}
                Add GitHub APK CI
              </button>
            )}
            <button
              type="button"
              disabled={building}
              onClick={handleRunBuild}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              {building ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <PackageCheck className="w-3.5 h-3.5" />}
              {building ? 'Running Pipeline...' : 'Run Build Pipeline'}
            </button>
          </div>
        </div>

        {buildResult && (
          <div className="p-4 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-3 text-xs">
            <div className="flex items-start gap-2">
              {buildResult.status === 'success' ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              ) : (
                <AlertTriangle
                  className={`w-4 h-4 shrink-0 mt-0.5 ${
                    buildResult.status === 'toolchain_unavailable' ? 'text-amber-600' : 'text-red-600'
                  }`}
                />
              )}
              <div className="space-y-1 flex-1">
                <div className="font-semibold text-slate-900 dark:text-slate-100">
                  {buildResult.message}
                </div>
                {buildResult.missingTools.length > 0 && (
                  <div className="text-amber-700 dark:text-amber-400">
                    Missing host SDKs: {buildResult.missingTools.join(', ')}
                  </div>
                )}
              </div>
              {buildResult.status === 'validation_failed' && (
                <button
                  type="button"
                  onClick={onJumpToTesting}
                  className="px-2.5 py-1 rounded bg-red-600 text-white font-medium shrink-0"
                >
                  Open Testing & QA
                </button>
              )}
            </div>

            {buildResult.logs.length > 0 && (
              <pre className="p-3 rounded bg-slate-900 text-slate-200 font-mono text-[11px] overflow-x-auto whitespace-pre-wrap">
                {buildResult.logs.join('\n')}
              </pre>
            )}

            {buildResult.exactCommands.length > 0 && (
              <div className="space-y-1">
                <div className="flex items-center gap-1.5 font-medium text-slate-700 dark:text-slate-300">
                  <Terminal className="w-3.5 h-3.5" />
                  Exact Local / CI Build Commands
                </div>
                <pre className="p-2.5 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 font-mono text-[11px] text-slate-800 dark:text-slate-200 overflow-x-auto">
                  {buildResult.exactCommands.join('\n')}
                </pre>
              </div>
            )}
          </div>
        )}
      </div>

      {/* GitHub Repository Sync & Cloud CI Builds */}
      <form
        onSubmit={handleGitHubSync}
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-2 text-base font-semibold text-slate-900 dark:text-slate-100">
              <GitBranch className="w-4 h-4 text-slate-500" />
              GitHub Repository Sync & Automated APK/Web CI
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Push all workspace source files + `.github/workflows/android-apk.yml` to your GitHub account via server `GITHUB_TOKEN` to build signed APKs or trigger CI pipelines.
            </p>
          </div>
          {capabilities && (
            <span
              className={`text-[11px] font-medium px-2.5 py-1 rounded border ${
                capabilities.integrations.github
                  ? 'border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 bg-emerald-50/50 dark:bg-emerald-950/30'
                  : 'border-slate-200 dark:border-slate-700 text-slate-500'
              }`}
            >
              {capabilities.integrations.github ? 'GITHUB_TOKEN Configured' : 'Token Not Configured'}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-end gap-3 text-xs">
          <label className="flex-1 min-w-[200px] space-y-1">
            <span className="text-slate-600 dark:text-slate-400 font-medium">
              Repository Name (or owner/repo)
            </span>
            <input
              type="text"
              value={githubRepoName}
              onChange={(e) => setGithubRepoName(e.target.value)}
              placeholder="forgeworks-app"
              className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 font-mono"
            />
          </label>
          <label className="w-32 space-y-1">
            <span className="text-slate-600 dark:text-slate-400 font-medium">Branch</span>
            <input
              type="text"
              value={githubBranch}
              onChange={(e) => setGithubBranch(e.target.value)}
              className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 font-mono"
            />
          </label>
          <button
            type="submit"
            disabled={syncingGithub || !githubRepoName.trim()}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:opacity-90 disabled:opacity-50"
          >
            {syncingGithub ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <GitBranch className="w-3.5 h-3.5" />}
            {syncingGithub ? 'Pushing...' : 'Push Workspace to GitHub'}
          </button>
        </div>

        {githubResult && (
          <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2 text-xs">
            <div className="flex items-start gap-2">
              {githubResult.synced ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              ) : (
                <Info className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              )}
              <div className="space-y-1 flex-1">
                <div className="font-semibold text-slate-900 dark:text-slate-100">
                  {githubResult.message}
                </div>
                {githubResult.repoUrl && (
                  <div className="flex flex-wrap items-center gap-3">
                    <a
                      href={githubResult.repoUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-blue-600 dark:text-blue-400 hover:underline font-medium"
                    >
                      Open Repository <ExternalLink className="w-3 h-3" />
                    </a>
                    {githubResult.workflowUrl && (
                      <a
                        href={githubResult.workflowUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-blue-600 dark:text-blue-400 hover:underline font-medium"
                      >
                        View Actions CI <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                  </div>
                )}
              </div>
            </div>
            {githubResult.exactCommands.length > 0 && (
              <pre className="p-2.5 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 font-mono text-[11px] overflow-x-auto">
                {githubResult.exactCommands.join('\n')}
              </pre>
            )}
          </div>
        )}
      </form>

      {/* Firebase Cloud Storage Media Manager */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 text-base font-semibold text-slate-900 dark:text-slate-100">
              <Upload className="w-4 h-4 text-slate-500" />
              Cloud Storage Media Assets
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Upload images, icons, or binary bundles directly to Firebase Storage and copy hosted CDN URLs.
            </p>
          </div>
          <div>
            <input
              ref={mediaInputRef}
              type="file"
              onChange={handleStorageUpload}
              className="hidden"
            />
            <button
              type="button"
              disabled={uploadingFile}
              onClick={() => mediaInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50"
            >
              {uploadingFile ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <CloudUpload className="w-3.5 h-3.5" />
              )}
              {uploadingFile ? 'Uploading...' : 'Upload Media Asset'}
            </button>
          </div>
        </div>

        {storageError && (
          <div className="p-2.5 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 text-xs text-amber-800 dark:text-amber-300">
            {storageError}
          </div>
        )}

        {uploadedAssets.length > 0 && (
          <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg text-xs">
            {uploadedAssets.map((asset) => (
              <div key={asset.id} className="p-3 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="font-medium text-slate-900 dark:text-slate-100 truncate">
                    {asset.name}
                  </div>
                  <div className="text-[11px] font-mono text-slate-500 truncate">
                    {asset.downloadUrl}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard.writeText(asset.downloadUrl);
                    setCopiedUrlId(asset.id);
                    setTimeout(() => setCopiedUrlId(null), 1500);
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 shrink-0"
                >
                  {copiedUrlId === asset.id ? (
                    <Check className="w-3 h-3 text-emerald-600" />
                  ) : (
                    <Copy className="w-3 h-3" />
                  )}
                  {copiedUrlId === asset.id ? 'Copied' : 'Copy URL'}
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Cloud Deployment Providers */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
        <div className="flex items-center gap-2 text-base font-semibold text-slate-900 dark:text-slate-100">
          <CloudUpload className="w-4 h-4 text-slate-500" />
          Cloud Deployment & Container Packaging
        </div>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Generates verified provider configuration files into your workspace (`vercel.json`, `netlify.toml`, `firebase.json`, `Dockerfile`) and triggers real API deployments when provider tokens are configured in server secrets.
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {(
            [
              { id: 'vercel', name: 'Vercel', note: 'Frontend & Serverless API' },
              { id: 'netlify', name: 'Netlify', note: 'Static & SPA Hosting' },
              { id: 'firebase_hosting', name: 'Firebase Hosting', note: 'Global CDN + Rules' },
              { id: 'cloud_run', name: 'Cloud Run / Docker', note: 'Full-Stack Container' },
            ] as const
          ).map((prov) => {
            const busy = deployingProvider === prov.id;
            return (
              <button
                key={prov.id}
                type="button"
                disabled={Boolean(deployingProvider)}
                onClick={() => handleDeploy(prov.id)}
                className="p-3.5 text-left rounded-lg border border-slate-200 dark:border-slate-800 hover:border-blue-500 transition-colors space-y-1 disabled:opacity-50"
              >
                <div className="flex items-center justify-between text-xs font-semibold text-slate-900 dark:text-slate-100">
                  <span>{prov.name}</span>
                  {busy && <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-600" />}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">{prov.note}</div>
              </button>
            );
          })}
        </div>

        {deployResult && (
          <div className="p-4 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2.5 text-xs">
            <div className="flex items-start gap-2">
              {deployResult.deployed ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              ) : (
                <Info className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              )}
              <div className="space-y-1 flex-1">
                <div className="font-semibold text-slate-900 dark:text-slate-100">
                  {deployResult.message}
                </div>
                {deployResult.deploymentUrl && (
                  <a
                    href={deployResult.deploymentUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-blue-600 dark:text-blue-400 hover:underline font-medium"
                  >
                    Open Live Deployment <ExternalLink className="w-3 h-3" />
                  </a>
                )}
                {deployResult.missingEnvVars.length > 0 && (
                  <div className="text-amber-700 dark:text-amber-400">
                    Required server secret(s): {deployResult.missingEnvVars.join(', ')}
                  </div>
                )}
              </div>
            </div>

            {deployResult.exactCommands.length > 0 && (
              <pre className="p-2.5 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 font-mono text-[11px] text-slate-800 dark:text-slate-200 overflow-x-auto">
                {deployResult.exactCommands.join('\n')}
              </pre>
            )}
          </div>
        )}
      </div>

      {/* Generated Instructions & Honest Limitations */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
        <div className="space-y-1.5">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Project Setup & Deployment Notes
          </h3>
          <div className="text-xs text-slate-700 dark:text-slate-300 whitespace-pre-wrap leading-relaxed">
            {project.buildAndDeployNotes ||
              'Export the project ZIP, unzip locally, and follow the included README.md instructions.'}
          </div>
        </div>

        {project.limitations && (
          <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-1.5">
            <div className="flex items-center gap-1.5 text-sm font-semibold text-slate-900 dark:text-slate-100">
              <Info className="w-4 h-4 text-slate-500" />
              Scope, External APIs & Honest Limitations
            </div>
            <div className="text-xs text-slate-600 dark:text-slate-400 whitespace-pre-wrap leading-relaxed">
              {project.limitations}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
