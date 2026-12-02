import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Database,
  FileCode2,
  KeyRound,
  Layers,
  Loader2,
  Play,
  Plug,
  Server,
  ShieldCheck,
  Sparkles,
  XCircle,
} from 'lucide-react';
import { testApiIntegration } from '../services/aiClient';
import type {
  FullStackManifest,
  IntegrationTestResult,
  ProjectRecord,
} from '../types';
import { parseAppPlanFromFiles } from '../utils/appPlanHelper';

interface ArchitectureDbPanelProps {
  project: ProjectRecord;
  isBusy: boolean;
  onSendChatPrompt: (prompt: string) => void;
  onSelectFile: (path: string) => void;
  onSwitchToCode: () => void;
  onContinuePendingModules?: (targetModuleIds?: string[]) => void;
}

const INTEGRATION_PROVIDERS = [
  { id: 'gemini', label: 'Gemini AI API', envHint: 'GEMINI_API_KEY' },
  { id: 'firebase', label: 'Firebase Auth & Firestore', envHint: 'firebase-applet-config.json' },
  { id: 'stripe', label: 'Stripe Payments', envHint: 'STRIPE_SECRET_KEY' },
  { id: 'razorpay', label: 'Razorpay Payments', envHint: 'RAZORPAY_KEY_ID + SECRET' },
  { id: 'postgres', label: 'PostgreSQL', envHint: 'DATABASE_URL' },
  { id: 'supabase', label: 'Supabase', envHint: 'SUPABASE_URL + ANON_KEY' },
  { id: 'email', label: 'Transactional Email', envHint: 'RESEND_API_KEY / SMTP_HOST' },
  { id: 'maps', label: 'Google Maps API', envHint: 'GOOGLE_MAPS_API_KEY' },
] as const;

export const ArchitectureDbPanel: React.FC<ArchitectureDbPanelProps> = ({
  project,
  isBusy,
  onSendChatPrompt,
  onSelectFile,
  onSwitchToCode,
  onContinuePendingModules,
}) => {
  const [testingProvider, setTestingProvider] = useState<string | null>(null);
  const [integrationResults, setIntegrationResults] = useState<Record<string, IntegrationTestResult>>({});

  const storedAppPlan = useMemo(() => parseAppPlanFromFiles(project.files), [project.files]);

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

  const detectedLayerFiles = useMemo(() => {
    const backendFiles = project.files.filter(
      (f) =>
        f.path.startsWith('backend/') ||
        f.path.startsWith('server') ||
        f.path.startsWith('api/')
    );
    const dbFiles = project.files.filter(
      (f) =>
        f.path.endsWith('.sql') ||
        f.path.includes('database/') ||
        f.path.includes('firestore.rules') ||
        f.path.includes('schema')
    );
    const envFiles = project.files.filter((f) => f.path.includes('.env'));
    const testFiles = project.files.filter(
      (f) => f.path.endsWith('.test.js') || f.path.endsWith('.test.mjs') || f.path.includes('test_')
    );
    return { backendFiles, dbFiles, envFiles, testFiles };
  }, [project.files]);

  const handleTestProvider = async (providerId: string) => {
    setTestingProvider(providerId);
    try {
      const res = await testApiIntegration(providerId);
      setIntegrationResults((prev) => ({ ...prev, [providerId]: res }));
    } catch (err) {
      setIntegrationResults((prev) => ({
        ...prev,
        [providerId]: {
          provider: providerId,
          configured: false,
          connected: false,
          status: 'error',
          message: err instanceof Error ? err.message : 'Connectivity test failed.',
          missingEnvVars: [],
          checkedAt: new Date().toISOString(),
        },
      }));
    } finally {
      setTestingProvider(null);
    }
  };

  const handleTestAllConfigured = async () => {
    for (const p of INTEGRATION_PROVIDERS) {
      await handleTestProvider(p.id);
    }
  };

  const hasFullStackArtifacts =
    Boolean(manifest) ||
    detectedLayerFiles.backendFiles.length > 0 ||
    detectedLayerFiles.dbFiles.length > 0;

  return (
    <div className="h-full overflow-y-auto p-6 max-w-5xl mx-auto space-y-6">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Full-Stack Architecture, Database & API Inspector
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {manifest
                ? `${manifest.appType} · ${manifest.frontend} · ${manifest.backend} · ${manifest.database}`
                : `${project.techStack} · ${project.files.length} workspace files`}
            </p>
          </div>

          <button
            type="button"
            disabled={isBusy}
            onClick={() =>
              onSendChatPrompt(
                'Upgrade this project into a complete full-stack architecture by adding or updating fullstack-manifest.json, a backend API (backend/server.js or backend/main.py) with scrypt/HMAC auth and strict input validation, SQL schema & migrations (database/schema.sql), .env.example, and standalone unit tests (tests/app.test.js) while preserving existing working UI.'
              )
            }
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <Sparkles className="w-3.5 h-3.5" />
            {hasFullStackArtifacts ? 'Upgrade Backend & Schema with AI' : 'Add Backend API & Database with AI'}
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
          <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
            <div className="text-slate-500 dark:text-slate-400">Backend Files</div>
            <div className="text-base font-semibold text-slate-900 dark:text-slate-100 tabular-nums mt-0.5">
              {detectedLayerFiles.backendFiles.length}
            </div>
          </div>
          <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
            <div className="text-slate-500 dark:text-slate-400">Database & Rules</div>
            <div className="text-base font-semibold text-slate-900 dark:text-slate-100 tabular-nums mt-0.5">
              {detectedLayerFiles.dbFiles.length}
            </div>
          </div>
          <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
            <div className="text-slate-500 dark:text-slate-400">API Endpoints</div>
            <div className="text-base font-semibold text-slate-900 dark:text-slate-100 tabular-nums mt-0.5">
              {manifest?.endpoints?.length ?? 0}
            </div>
          </div>
          <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
            <div className="text-slate-500 dark:text-slate-400">DB Entities</div>
            <div className="text-base font-semibold text-slate-900 dark:text-slate-100 tabular-nums mt-0.5">
              {manifest?.tables?.length ?? 0}
            </div>
          </div>
        </div>
      </div>

      {/* Layer Files Quick Jump */}
      {(detectedLayerFiles.backendFiles.length > 0 ||
        detectedLayerFiles.dbFiles.length > 0 ||
        detectedLayerFiles.testFiles.length > 0) && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-slate-100">
            <FileCode2 className="w-4 h-4 text-slate-500" />
            Generated Architecture Files
          </div>
          <div className="flex flex-wrap gap-2">
            {[
              ...detectedLayerFiles.backendFiles,
              ...detectedLayerFiles.dbFiles,
              ...detectedLayerFiles.envFiles,
              ...detectedLayerFiles.testFiles,
            ].map((f) => (
              <button
                key={f.path}
                type="button"
                onClick={() => {
                  onSelectFile(f.path);
                  onSwitchToCode();
                }}
                className="px-2.5 py-1 text-xs font-mono rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-blue-500 hover:text-blue-600 dark:hover:text-blue-400"
              >
                {f.path}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Requirement Analysis & Modular Completion Matrix */}
      {storedAppPlan && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
                <Layers className="w-4 h-4 text-blue-600" />
                Requirement Understanding & Module Completion Matrix
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {storedAppPlan.requirements.screens?.length || 0} planned screens ·{' '}
                Roles: {storedAppPlan.requirements.roles?.join(', ') || 'User'} ·{' '}
                AI Features: {storedAppPlan.requirements.aiFeatures?.join(', ') || 'None'}
              </p>
            </div>
            {onContinuePendingModules &&
              storedAppPlan.modules.some((m) => m.status === 'pending' || m.status === 'failed') && (
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => onContinuePendingModules()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  <Play className="w-3.5 h-3.5" />
                  Continue Pending Modules
                </button>
              )}
          </div>

          <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
            {storedAppPlan.modules.map((mod) => (
              <div key={mod.id} className="py-2.5 flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-0.5 min-w-0 flex-1">
                  <div className="flex items-center gap-2 font-medium text-slate-900 dark:text-slate-100">
                    {mod.status === 'verified' || mod.status === 'completed' ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                    ) : mod.status === 'failed' ? (
                      <XCircle className="w-3.5 h-3.5 text-red-600 shrink-0" />
                    ) : (
                      <span className="w-3.5 h-3.5 inline-flex items-center justify-center text-slate-400 shrink-0">
                        ·
                      </span>
                    )}
                    <span>
                      Module {mod.number}: {mod.title}
                    </span>
                    <span className="text-[11px] uppercase tracking-wide text-slate-400">
                      {mod.status}
                    </span>
                  </div>
                  <div className="text-slate-500 dark:text-slate-400">{mod.description}</div>
                  {mod.targetFiles?.length > 0 && (
                    <div className="font-mono text-[11px] text-slate-400 dark:text-slate-500">
                      Files: {mod.targetFiles.join(', ')}
                    </div>
                  )}
                </div>

                {onContinuePendingModules && (mod.status === 'pending' || mod.status === 'failed') && (
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => onContinuePendingModules([mod.id])}
                    className="px-2.5 py-1 text-xs font-medium rounded border border-blue-200 dark:border-blue-800 text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/40 disabled:opacity-50 shrink-0"
                  >
                    Build Module
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Endpoints & Schema from fullstack-manifest.json */}
      {manifest && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
              <Server className="w-4 h-4 text-slate-500" />
              Backend API Routes
            </div>
            {manifest.endpoints && manifest.endpoints.length > 0 ? (
              <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                {manifest.endpoints.map((ep, idx) => (
                  <div key={`${ep.method}-${ep.path}-${idx}`} className="py-2 flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="font-mono text-slate-900 dark:text-slate-100 truncate">
                        <span className="font-semibold text-blue-600 dark:text-blue-400 mr-2">
                          {ep.method}
                        </span>
                        {ep.path}
                      </div>
                      <div className="text-slate-500 dark:text-slate-400 mt-0.5">{ep.description}</div>
                    </div>
                    {ep.authRequired && (
                      <span className="text-[11px] text-amber-700 dark:text-amber-400 shrink-0">
                        Auth
                      </span>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                No REST endpoints listed in fullstack-manifest.json.
              </p>
            )}
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
              <Database className="w-4 h-4 text-slate-500" />
              Database Schema & Relationships
            </div>
            {manifest.tables && manifest.tables.length > 0 ? (
              <div className="space-y-3 text-xs">
                {manifest.tables.map((tbl) => (
                  <div
                    key={tbl.name}
                    className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1"
                  >
                    <div className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                      {tbl.name}
                    </div>
                    <div className="text-slate-600 dark:text-slate-400 font-mono text-[11px]">
                      {tbl.fields.join(' · ')}
                    </div>
                    {tbl.relationships && tbl.relationships.length > 0 && (
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        Relations: {tbl.relationships.join(', ')}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                No database tables listed in fullstack-manifest.json.
              </p>
            )}
          </div>
        </div>
      )}

      {/* Auth & Env Vars Summary */}
      {manifest && (manifest.authMethods?.length > 0 || manifest.envVars?.length > 0) && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
          <div className="space-y-1.5">
            <div className="flex items-center gap-1.5 font-semibold text-slate-900 dark:text-slate-100">
              <ShieldCheck className="w-4 h-4 text-slate-500" />
              Auth & Security Methods
            </div>
            <div className="text-slate-600 dark:text-slate-400">
              {manifest.authMethods?.length > 0
                ? manifest.authMethods.join(' · ')
                : 'Standard session protection'}
            </div>
          </div>
          <div className="space-y-1.5">
            <div className="flex items-center gap-1.5 font-semibold text-slate-900 dark:text-slate-100">
              <KeyRound className="w-4 h-4 text-slate-500" />
              Required Project Env Vars
            </div>
            <div className="font-mono text-slate-600 dark:text-slate-400">
              {manifest.envVars?.length > 0 ? manifest.envVars.join(', ') : 'None declared'}
            </div>
          </div>
        </div>
      )}

      {/* Live External API Connectivity Verifier */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
              <Plug className="w-4 h-4 text-slate-500" />
              External API & Database Connectivity Verifier
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Tests live server credentials and network handshakes honestly. Unconfigured providers report missing secrets without faking connections.
            </p>
          </div>
          <button
            type="button"
            disabled={Boolean(testingProvider)}
            onClick={handleTestAllConfigured}
            className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            Check All Services
          </button>
        </div>

        <div className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
          {INTEGRATION_PROVIDERS.map((prov) => {
            const res = integrationResults[prov.id];
            const isTesting = testingProvider === prov.id;
            return (
              <div key={prov.id} className="py-3 flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-0.5 min-w-0 flex-1">
                  <div className="flex items-center gap-2 font-medium text-slate-900 dark:text-slate-100">
                    <span>{prov.label}</span>
                    <span className="text-[11px] font-mono text-slate-400 dark:text-slate-500">
                      ({prov.envHint})
                    </span>
                  </div>
                  {res && (
                    <div className="flex items-start gap-1.5 text-slate-600 dark:text-slate-400">
                      {res.connected ? (
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                      ) : (
                        <XCircle
                          className={`w-3.5 h-3.5 shrink-0 mt-0.5 ${
                            res.status === 'not_configured' ? 'text-amber-600' : 'text-red-600'
                          }`}
                        />
                      )}
                      <span>
                        {res.message}
                        {res.missingEnvVars.length > 0 && ` Missing: ${res.missingEnvVars.join(', ')}.`}
                      </span>
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  disabled={Boolean(testingProvider)}
                  onClick={() => handleTestProvider(prov.id)}
                  className="inline-flex items-center gap-1.5 px-3 py-1 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  {isTesting && <Loader2 className="w-3 h-3 animate-spin" />}
                  {isTesting ? 'Checking...' : 'Test Connection'}
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
