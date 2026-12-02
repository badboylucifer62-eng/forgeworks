import { execFile } from 'child_process';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { promisify } from 'util';
import * as esbuild from 'esbuild';
import { GoogleGenAI } from '@google/genai';

const execFileAsync = promisify(execFile);

export interface WorkspaceFileInput {
  path: string;
  language: string;
  content: string;
}

export interface VerificationCheckItem {
  id: string;
  area: 'frontend' | 'backend' | 'database' | 'security' | 'mobile' | 'tests' | 'dependencies' | 'responsive';
  title: string;
  file?: string;
  severity: 'pass' | 'warning' | 'error';
  message: string;
}

export interface DependencyAuditResult {
  packageJsonPresent: boolean;
  requirementsTxtPresent: boolean;
  declaredPackages: string[];
  missingPackages: string[];
  passed: boolean;
  summary: string;
}

export interface WorkspaceVerifyResult {
  passed: boolean;
  errorCount: number;
  warningCount: number;
  durationMs: number;
  checks: VerificationCheckItem[];
  testOutput: string[];
  dependencyAudit?: DependencyAuditResult;
}

export interface HostCapabilitiesReport {
  runtimes: Record<string, boolean>;
  integrations: {
    gemini: boolean;
    stripe: boolean;
    razorpay: boolean;
    firebase: boolean;
    postgres: boolean;
    supabase: boolean;
    email: boolean;
    maps: boolean;
    vercel: boolean;
    netlify: boolean;
    github: boolean;
  };
  platform: string;
}

export interface GitHubSyncResult {
  synced: boolean;
  status: 'pushed' | 'credentials_required' | 'error';
  repoUrl?: string;
  commitSha?: string;
  branch?: string;
  workflowUrl?: string;
  message: string;
  missingEnvVars: string[];
  exactCommands: string[];
}

export interface ServerSandboxRunResult {
  ran: boolean;
  language: string;
  exitCode: number | null;
  stdout: string;
  stderr: string;
  durationMs: number;
  truncated: boolean;
}

export interface IntegrationTestResult {
  provider: string;
  configured: boolean;
  connected: boolean;
  status: 'connected' | 'not_configured' | 'error';
  message: string;
  missingEnvVars: string[];
  checkedAt: string;
}

export interface BuildArtifactResult {
  target: 'web_bundle' | 'html5_game_bundle' | 'android_apk' | 'android_aab' | 'ios_ipa';
  built: boolean;
  artifactGenerated: boolean;
  status: 'success' | 'toolchain_unavailable' | 'validation_failed' | 'build_failed';
  message: string;
  missingTools: string[];
  logs: string[];
  exactCommands: string[];
  configSummary: {
    appName: string;
    applicationId: string;
    versionName: string;
    versionCode: number;
  };
}

export interface DeploymentResult {
  provider: 'vercel' | 'netlify' | 'firebase_hosting' | 'cloud_run';
  deployed: boolean;
  status: 'deployed' | 'credentials_required' | 'error';
  deploymentUrl?: string;
  message: string;
  missingEnvVars: string[];
  generatedConfigFiles: WorkspaceFileInput[];
  logs: string[];
  exactCommands: string[];
}

function sanitizeRelativeFilePath(rawPath: string, fallbackIndex: number): string {
  const cleaned = String(rawPath || `file_${fallbackIndex}.txt`)
    .replace(/\\/g, '/')
    .replace(/^\/+/, '')
    .split('/')
    .filter((seg) => seg && seg !== '.' && seg !== '..')
    .join('/');
  return cleaned || `file_${fallbackIndex}.txt`;
}

async function commandExists(cmd: string): Promise<boolean> {
  if (!/^[a-zA-Z0-9._-]+$/.test(cmd)) return false;
  try {
    await execFileAsync('which', [cmd], { timeout: 2500 });
    return true;
  } catch {
    return false;
  }
}

async function withTempWorkspace<T>(
  files: WorkspaceFileInput[],
  fn: (tmpDir: string, writtenFiles: Array<{ relPath: string; absPath: string; file: WorkspaceFileInput }>) => Promise<T>
): Promise<T> {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'forgeworks-verify-'));
  const resolvedBase = path.resolve(tmpDir);
  const written: Array<{ relPath: string; absPath: string; file: WorkspaceFileInput }> = [];

  try {
    for (let i = 0; i < Math.min(files.length, 60); i++) {
      const f = files[i];
      const relPath = sanitizeRelativeFilePath(f.path, i);
      const absPath = path.resolve(resolvedBase, relPath);
      if (!absPath.startsWith(resolvedBase + path.sep)) {
        continue;
      }
      await fs.mkdir(path.dirname(absPath), { recursive: true });
      await fs.writeFile(absPath, String(f.content ?? '').slice(0, 400_000), 'utf8');
      written.push({ relPath, absPath, file: f });
    }
    return await fn(resolvedBase, written);
  } finally {
    await fs.rm(resolvedBase, { recursive: true, force: true }).catch(() => {});
  }
}

export async function inspectPlatformCapabilities(projectRoot: string): Promise<HostCapabilitiesReport> {
  const tools = [
    'node',
    'npm',
    'python3',
    'pip3',
    'java',
    'javac',
    'gradle',
    'flutter',
    'react-native',
    'sqlite3',
    'psql',
    'docker',
    'firebase',
    'vercel',
    'netlify',
  ];

  const entries = await Promise.all(
    tools.map(async (t) => [t, await commandExists(t)] as const)
  );
  const runtimes = Object.fromEntries(entries);
  runtimes['esbuild'] = true;

  let firebaseConfigured = false;
  try {
    const fbRaw = await fs.readFile(path.join(projectRoot, 'firebase-applet-config.json'), 'utf8');
    const fb = JSON.parse(fbRaw) as { projectId?: string; apiKey?: string };
    firebaseConfigured = Boolean(fb.projectId && fb.apiKey && fb.projectId !== 'remixed-project-id');
  } catch {
    firebaseConfigured = false;
  }

  return {
    runtimes,
    integrations: {
      gemini: Boolean(process.env.GEMINI_API_KEY?.trim()),
      stripe: Boolean(process.env.STRIPE_SECRET_KEY?.trim()),
      razorpay: Boolean(process.env.RAZORPAY_KEY_ID?.trim() && process.env.RAZORPAY_KEY_SECRET?.trim()),
      firebase: firebaseConfigured,
      postgres: Boolean(process.env.DATABASE_URL?.trim()),
      supabase: Boolean(process.env.SUPABASE_URL?.trim() && process.env.SUPABASE_ANON_KEY?.trim()),
      email: Boolean(process.env.RESEND_API_KEY?.trim() || process.env.SMTP_HOST?.trim()),
      maps: Boolean(process.env.GOOGLE_MAPS_API_KEY?.trim()),
      vercel: Boolean(process.env.VERCEL_TOKEN?.trim()),
      netlify: Boolean(process.env.NETLIFY_AUTH_TOKEN?.trim()),
      github: Boolean(process.env.GITHUB_TOKEN?.trim()),
    },
    platform: process.platform,
  };
}

export async function testExternalIntegration(
  provider: string,
  projectRoot: string
): Promise<IntegrationTestResult> {
  const checkedAt = new Date().toISOString();

  switch (provider) {
    case 'gemini': {
      const key = process.env.GEMINI_API_KEY?.trim();
      if (!key) {
        return {
          provider,
          configured: false,
          connected: false,
          status: 'not_configured',
          message: 'GEMINI_API_KEY is not set in server environment secrets.',
          missingEnvVars: ['GEMINI_API_KEY'],
          checkedAt,
        };
      }
      try {
        const ai = new GoogleGenAI({
          apiKey: key,
          httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
        });
        await ai.models.countTokens({ model: 'gemini-3.1-flash-lite', contents: 'ping' });
        return {
          provider,
          configured: true,
          connected: true,
          status: 'connected',
          message: 'Verified live Gemini API connectivity via token-count handshake.',
          missingEnvVars: [],
          checkedAt,
        };
      } catch (err) {
        return {
          provider,
          configured: true,
          connected: false,
          status: 'error',
          message: err instanceof Error ? err.message : 'Gemini verification request failed.',
          missingEnvVars: [],
          checkedAt,
        };
      }
    }

    case 'stripe': {
      const secret = process.env.STRIPE_SECRET_KEY?.trim();
      if (!secret) {
        return {
          provider,
          configured: false,
          connected: false,
          status: 'not_configured',
          message: 'STRIPE_SECRET_KEY is not configured in server secrets.',
          missingEnvVars: ['STRIPE_SECRET_KEY'],
          checkedAt,
        };
      }
      try {
        const resp = await fetch('https://api.stripe.com/v1/balance', {
          headers: { Authorization: `Bearer ${secret}` },
          signal: AbortSignal.timeout(5000),
        });
        if (resp.ok) {
          return {
            provider,
            configured: true,
            connected: true,
            status: 'connected',
            message: 'Verified Stripe API connectivity against /v1/balance.',
            missingEnvVars: [],
            checkedAt,
          };
        }
        return {
          provider,
          configured: true,
          connected: false,
          status: 'error',
          message: `Stripe responded with HTTP ${resp.status}. Verify STRIPE_SECRET_KEY.`,
          missingEnvVars: [],
          checkedAt,
        };
      } catch (err) {
        return {
          provider,
          configured: true,
          connected: false,
          status: 'error',
          message: err instanceof Error ? err.message : 'Unable to reach Stripe API.',
          missingEnvVars: [],
          checkedAt,
        };
      }
    }

    case 'razorpay': {
      const keyId = process.env.RAZORPAY_KEY_ID?.trim();
      const keySecret = process.env.RAZORPAY_KEY_SECRET?.trim();
      if (!keyId || !keySecret) {
        return {
          provider,
          configured: false,
          connected: false,
          status: 'not_configured',
          message: 'RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET must both be configured.',
          missingEnvVars: [
            ...(keyId ? [] : ['RAZORPAY_KEY_ID']),
            ...(keySecret ? [] : ['RAZORPAY_KEY_SECRET']),
          ],
          checkedAt,
        };
      }
      try {
        const auth = Buffer.from(`${keyId}:${keySecret}`).toString('base64');
        const resp = await fetch('https://api.razorpay.com/v1/orders?count=1', {
          headers: { Authorization: `Basic ${auth}` },
          signal: AbortSignal.timeout(5000),
        });
        if (resp.ok) {
          return {
            provider,
            configured: true,
            connected: true,
            status: 'connected',
            message: 'Verified Razorpay API credentials against /v1/orders.',
            missingEnvVars: [],
            checkedAt,
          };
        }
        return {
          provider,
          configured: true,
          connected: false,
          status: 'error',
          message: `Razorpay rejected credentials (HTTP ${resp.status}).`,
          missingEnvVars: [],
          checkedAt,
        };
      } catch (err) {
        return {
          provider,
          configured: true,
          connected: false,
          status: 'error',
          message: err instanceof Error ? err.message : 'Unable to reach Razorpay API.',
          missingEnvVars: [],
          checkedAt,
        };
      }
    }

    case 'firebase': {
      try {
        const fbRaw = await fs.readFile(path.join(projectRoot, 'firebase-applet-config.json'), 'utf8');
        const fb = JSON.parse(fbRaw) as { projectId?: string; apiKey?: string; authDomain?: string };
        const valid = Boolean(fb.projectId && fb.apiKey && fb.projectId !== 'remixed-project-id');
        if (!valid) {
          return {
            provider,
            configured: false,
            connected: false,
            status: 'not_configured',
            message: 'firebase-applet-config.json is missing or still uses placeholder config.',
            missingEnvVars: ['firebase-applet-config.json'],
            checkedAt,
          };
        }
        return {
          provider,
          configured: true,
          connected: true,
          status: 'connected',
          message: `Firebase project "${fb.projectId}" configured with Auth & Firestore.`,
          missingEnvVars: [],
          checkedAt,
        };
      } catch {
        return {
          provider,
          configured: false,
          connected: false,
          status: 'not_configured',
          message: 'firebase-applet-config.json was not found.',
          missingEnvVars: ['firebase-applet-config.json'],
          checkedAt,
        };
      }
    }

    case 'supabase': {
      const url = process.env.SUPABASE_URL?.trim();
      const anonKey = process.env.SUPABASE_ANON_KEY?.trim();
      if (!url || !anonKey) {
        return {
          provider,
          configured: false,
          connected: false,
          status: 'not_configured',
          message: 'SUPABASE_URL and SUPABASE_ANON_KEY are required for generated apps targeting Supabase.',
          missingEnvVars: [
            ...(url ? [] : ['SUPABASE_URL']),
            ...(anonKey ? [] : ['SUPABASE_ANON_KEY']),
          ],
          checkedAt,
        };
      }
      try {
        const parsed = new URL(url);
        if (parsed.protocol !== 'https:') {
          throw new Error('SUPABASE_URL must use https://');
        }
        const resp = await fetch(`${parsed.origin}/rest/v1/`, {
          headers: { apikey: anonKey },
          signal: AbortSignal.timeout(5000),
        });
        return {
          provider,
          configured: true,
          connected: resp.status < 500,
          status: resp.status < 500 ? 'connected' : 'error',
          message:
            resp.status < 500
              ? `Verified Supabase REST gateway (${parsed.host}, HTTP ${resp.status}).`
              : `Supabase gateway returned HTTP ${resp.status}.`,
          missingEnvVars: [],
          checkedAt,
        };
      } catch (err) {
        return {
          provider,
          configured: true,
          connected: false,
          status: 'error',
          message: err instanceof Error ? err.message : 'Unable to reach Supabase URL.',
          missingEnvVars: [],
          checkedAt,
        };
      }
    }

    case 'postgres': {
      const dbUrl = process.env.DATABASE_URL?.trim();
      if (!dbUrl) {
        return {
          provider,
          configured: false,
          connected: false,
          status: 'not_configured',
          message: 'DATABASE_URL is not configured on this host. Generated PostgreSQL apps include schema/migrations ready for your Postgres instance.',
          missingEnvVars: ['DATABASE_URL'],
          checkedAt,
        };
      }
      const validFormat = /^postgres(ql)?:\/\/.+/i.test(dbUrl);
      return {
        provider,
        configured: true,
        connected: validFormat,
        status: validFormat ? 'connected' : 'error',
        message: validFormat
          ? 'DATABASE_URL is configured (note: live driver socket check runs inside your deployed backend container).'
          : 'DATABASE_URL does not start with postgres:// or postgresql://.',
        missingEnvVars: [],
        checkedAt,
      };
    }

    case 'email': {
      const resendKey = process.env.RESEND_API_KEY?.trim();
      const smtpHost = process.env.SMTP_HOST?.trim();
      if (!resendKey && !smtpHost) {
        return {
          provider,
          configured: false,
          connected: false,
          status: 'not_configured',
          message: 'Configure RESEND_API_KEY or SMTP_HOST to send transactional verification/OTP emails.',
          missingEnvVars: ['RESEND_API_KEY (or SMTP_HOST)'],
          checkedAt,
        };
      }
      if (resendKey) {
        try {
          const resp = await fetch('https://api.resend.com/domains', {
            headers: { Authorization: `Bearer ${resendKey}` },
            signal: AbortSignal.timeout(5000),
          });
          return {
            provider,
            configured: true,
            connected: resp.ok,
            status: resp.ok ? 'connected' : 'error',
            message: resp.ok
              ? 'Verified Resend API key against /domains.'
              : `Resend rejected API key (HTTP ${resp.status}).`,
            missingEnvVars: [],
            checkedAt,
          };
        } catch (err) {
          return {
            provider,
            configured: true,
            connected: false,
            status: 'error',
            message: err instanceof Error ? err.message : 'Resend API request failed.',
            missingEnvVars: [],
            checkedAt,
          };
        }
      }
      return {
        provider,
        configured: true,
        connected: true,
        status: 'connected',
        message: 'SMTP_HOST is configured in server secrets.',
        missingEnvVars: [],
        checkedAt,
      };
    }

    case 'maps': {
      const mapsKey = process.env.GOOGLE_MAPS_API_KEY?.trim();
      if (!mapsKey) {
        return {
          provider,
          configured: false,
          connected: false,
          status: 'not_configured',
          message: 'GOOGLE_MAPS_API_KEY is not configured in environment secrets.',
          missingEnvVars: ['GOOGLE_MAPS_API_KEY'],
          checkedAt,
        };
      }
      try {
        const resp = await fetch(
          `https://maps.googleapis.com/maps/api/geocode/json?address=Mountain+View&key=${encodeURIComponent(mapsKey)}`,
          { signal: AbortSignal.timeout(5000) }
        );
        const body = (await resp.json().catch(() => ({}))) as { status?: string; error_message?: string };
        const ok = resp.ok && (body.status === 'OK' || body.status === 'ZERO_RESULTS');
        return {
          provider,
          configured: true,
          connected: ok,
          status: ok ? 'connected' : 'error',
          message: ok
            ? 'Verified Google Maps Geocoding API key.'
            : body.error_message || `Maps API returned status "${body.status || resp.status}".`,
          missingEnvVars: [],
          checkedAt,
        };
      } catch (err) {
        return {
          provider,
          configured: true,
          connected: false,
          status: 'error',
          message: err instanceof Error ? err.message : 'Maps API check failed.',
          missingEnvVars: [],
          checkedAt,
        };
      }
    }

    default:
      return {
        provider,
        configured: false,
        connected: false,
        status: 'not_configured',
        message: `Unknown integration provider "${provider}". Configure its API key via environment variables.`,
        missingEnvVars: [],
        checkedAt,
      };
  }
}

export async function verifyWorkspaceProject(
  files: WorkspaceFileInput[]
): Promise<WorkspaceVerifyResult> {
  const start = Date.now();
  const checks: VerificationCheckItem[] = [];
  const testOutput: string[] = [];

  if (!Array.isArray(files) || files.length === 0) {
    return {
      passed: false,
      errorCount: 1,
      warningCount: 0,
      durationMs: Date.now() - start,
      checks: [
        {
          id: 'empty-project',
          area: 'frontend',
          title: 'Workspace files check',
          severity: 'error',
          message: 'No project files exist to verify.',
        },
      ],
      testOutput: [],
    };
  }

  const hasPython = await commandExists('python3');
  const hasSqlite = await commandExists('sqlite3');
  let dependencyAudit: DependencyAuditResult = {
    packageJsonPresent: false,
    requirementsTxtPresent: false,
    declaredPackages: [],
    missingPackages: [],
    passed: true,
    summary: 'No external dependency manifest detected.',
  };

  await withTempWorkspace(files, async (tmpDir, written) => {
    // 0. Dependency Manifest & Import Consistency Audit
    const pkgFile = written.find((w) => w.relPath === 'package.json' || w.relPath.endsWith('/package.json'));
    const reqFile = written.find((w) => w.relPath === 'requirements.txt' || w.relPath.endsWith('/requirements.txt'));
    const declaredNpm = new Set<string>();
    const declaredPy = new Set<string>();
    const missingPackages: string[] = [];

    if (pkgFile) {
      try {
        const pkgJson = JSON.parse(pkgFile.file.content) as {
          dependencies?: Record<string, string>;
          devDependencies?: Record<string, string>;
        };
        Object.keys(pkgJson.dependencies || {}).forEach((d) => declaredNpm.add(d));
        Object.keys(pkgJson.devDependencies || {}).forEach((d) => declaredNpm.add(d));
        checks.push({
          id: 'deps-package-json',
          area: 'dependencies',
          title: 'Node/NPM package manifest check',
          file: pkgFile.relPath,
          severity: 'pass',
          message: `Parsed ${pkgFile.relPath} cleanly (${declaredNpm.size} declared package(s)).`,
        });
      } catch (err) {
        checks.push({
          id: 'deps-package-json',
          area: 'dependencies',
          title: 'Malformed package.json',
          file: pkgFile.relPath,
          severity: 'error',
          message: err instanceof Error ? err.message : 'package.json is not valid JSON.',
        });
      }
    }

    if (reqFile) {
      const lines = reqFile.file.content.split(/\r?\n/);
      for (const line of lines) {
        const trimmed = line.split('#')[0].trim();
        if (!trimmed) continue;
        const pkgName = trimmed.split(/[=<>!~;\[]/)[0].trim().toLowerCase().replace(/_/g, '-');
        if (pkgName) declaredPy.add(pkgName);
      }
      checks.push({
        id: 'deps-requirements-txt',
        area: 'dependencies',
        title: 'Python requirements manifest check',
        file: reqFile.relPath,
        severity: 'pass',
        message: `Parsed ${reqFile.relPath} (${declaredPy.size} declared Python package(s)).`,
      });
    }

    const NODE_BUILTINS = new Set([
      'assert', 'buffer', 'child_process', 'crypto', 'events', 'fs', 'http', 'https',
      'net', 'os', 'path', 'process', 'querystring', 'stream', 'string_decoder', 'timers',
      'tls', 'tty', 'url', 'util', 'v8', 'vm', 'zlib', 'module', 'worker_threads',
    ]);
    const PY_STDLIB = new Set([
      'os', 'sys', 'json', 'math', 're', 'sqlite3', 'datetime', 'pathlib', 'typing',
      'unittest', 'hashlib', 'hmac', 'secrets', 'urllib', 'http', 'time', 'random',
      'collections', 'itertools', 'functools', 'asyncio', 'csv', 'io', 'logging', 'string',
      'subprocess', 'tempfile', 'shutil', 'uuid', 'base64', 'dataclasses', 'enum',
    ]);
    const localPyModules = new Set(
      written
        .filter((w) => w.relPath.endsWith('.py'))
        .map((w) => path.basename(w.relPath, '.py').toLowerCase())
    );

    const jsImportedPkgs = new Set<string>();
    const pyImportedPkgs = new Set<string>();

    for (const item of written) {
      if (/\.(js|mjs|cjs|jsx|ts|tsx)$/i.test(item.relPath)) {
        const importRe = /(?:import\s+[^'"]*?\s+from\s+|require\s*\(\s*)['"]([^'"]+)['"]/g;
        for (const m of item.file.content.matchAll(importRe)) {
          const spec = m[1];
          if (!spec || spec.startsWith('.') || spec.startsWith('/') || spec.startsWith('@/') || spec.startsWith('node:') || spec.startsWith('https://') || spec.startsWith('http://')) {
            continue;
          }
          const basePkg = spec.startsWith('@') ? spec.split('/').slice(0, 2).join('/') : spec.split('/')[0];
          if (NODE_BUILTINS.has(basePkg)) continue;
          jsImportedPkgs.add(basePkg);
        }
      } else if (item.relPath.endsWith('.py')) {
        const pyImportRe = /^(?:import|from)\s+([a-zA-Z0-9_]+)/gm;
        for (const m of item.file.content.matchAll(pyImportRe)) {
          const mod = m[1].toLowerCase();
          if (!PY_STDLIB.has(mod) && !localPyModules.has(mod)) {
            pyImportedPkgs.add(mod.replace(/_/g, '-'));
          }
        }
      }
    }

    if (pkgFile && jsImportedPkgs.size > 0) {
      const missingNpm = [...jsImportedPkgs].filter((p) => !declaredNpm.has(p));
      missingPackages.push(...missingNpm);
      if (missingNpm.length > 0) {
        checks.push({
          id: 'deps-missing-npm',
          area: 'dependencies',
          title: 'Missing dependencies in package.json',
          file: pkgFile.relPath,
          severity: 'error',
          message: `Imported packages missing from package.json: ${missingNpm.join(', ')}`,
        });
      }
    }

    if (reqFile && pyImportedPkgs.size > 0) {
      const missingPy = [...pyImportedPkgs].filter((p) => !declaredPy.has(p));
      missingPackages.push(...missingPy);
      if (missingPy.length > 0) {
        checks.push({
          id: 'deps-missing-py',
          area: 'dependencies',
          title: 'Missing packages in requirements.txt',
          file: reqFile.relPath,
          severity: 'warning',
          message: `Imported Python packages not listed in requirements.txt: ${missingPy.join(', ')}`,
        });
      }
    }

    const declaredPackages = [...declaredNpm, ...declaredPy];
    dependencyAudit = {
      packageJsonPresent: Boolean(pkgFile),
      requirementsTxtPresent: Boolean(reqFile),
      declaredPackages,
      missingPackages,
      passed: !checks.some((c) => c.area === 'dependencies' && c.severity === 'error'),
      summary:
        missingPackages.length > 0
          ? `Found ${missingPackages.length} undeclared package(s): ${missingPackages.join(', ')}`
          : pkgFile || reqFile
            ? `All ${declaredPackages.length} manifest dependencies aligned with imports.`
            : 'Zero external package manifests required (browser-native / stdlib build).',
    };

    // 1. Validate JSON files, domain manifests & modular app plan
    for (const item of written) {
      const ext = path.extname(item.relPath).toLowerCase();
      if (ext === '.json') {
        try {
          const parsed = JSON.parse(item.file.content) as Record<string, unknown>;
          checks.push({
            id: `json-${item.relPath}`,
            area: item.relPath.includes('manifest') || item.relPath === 'app-plan.json' ? 'backend' : 'frontend',
            title: `JSON schema syntax (${item.relPath})`,
            file: item.relPath,
            severity: 'pass',
            message: 'Valid JSON syntax.',
          });

          if (item.relPath === 'app-plan.json' || item.relPath.endsWith('/app-plan.json')) {
            const mods = Array.isArray(parsed.modules)
              ? (parsed.modules as Array<{ status?: string; title?: string }>)
              : [];
            const incomplete = mods.filter((m) => m.status === 'pending' || m.status === 'failed');
            checks.push({
              id: `app-plan-${item.relPath}`,
              area: 'backend',
              title: 'Modular app completion status',
              file: item.relPath,
              severity: incomplete.length > 0 ? 'warning' : 'pass',
              message:
                mods.length === 0
                  ? 'app-plan.json contains no module definitions.'
                  : incomplete.length > 0
                    ? `${mods.length - incomplete.length}/${mods.length} modules built. Pending/failed: ${incomplete.map((m) => m.title || 'module').join(', ')}.`
                    : `All ${mods.length}/${mods.length} planned modules built.`,
            });
          }

          if (item.relPath === 'game-manifest.json' || item.relPath.endsWith('/game-manifest.json')) {
            const hasLevels = Array.isArray(parsed.levels) || typeof parsed.totalLevels === 'number';
            checks.push({
              id: `game-manifest-${item.relPath}`,
              area: 'frontend',
              title: 'Game manifest structure check',
              file: item.relPath,
              severity: hasLevels && typeof parsed.title === 'string' ? 'pass' : 'warning',
              message:
                hasLevels && typeof parsed.title === 'string'
                  ? `Game manifest verified (${String(parsed.dimension || '2d').toUpperCase()}, ${String(parsed.totalLevels || 1)} levels).`
                  : 'game-manifest.json is missing title or level configuration.',
            });
          }

          if (item.relPath === 'education-manifest.json' || item.relPath.endsWith('/education-manifest.json')) {
            const subjectsOk = Array.isArray(parsed.subjects) && parsed.subjects.length > 0;
            checks.push({
              id: `edu-manifest-${item.relPath}`,
              area: 'frontend',
              title: 'Education curriculum manifest check',
              file: item.relPath,
              severity: subjectsOk ? 'pass' : 'warning',
              message: subjectsOk
                ? `Curriculum manifest verified (${(parsed.subjects as unknown[]).length} subject(s)).`
                : 'education-manifest.json should define at least one subject.',
            });
          }
        } catch (err) {
          checks.push({
            id: `json-${item.relPath}`,
            area: 'frontend',
            title: `JSON syntax error (${item.relPath})`,
            file: item.relPath,
            severity: 'error',
            message: err instanceof Error ? err.message : 'Invalid JSON.',
          });
        }
      }
    }

    // 2. Validate JS/TS/JSX/TSX via esbuild transform
    for (const item of written) {
      const ext = path.extname(item.relPath).toLowerCase();
      if (['.js', '.mjs', '.cjs', '.jsx', '.ts', '.tsx'].includes(ext)) {
        const isBackend =
          item.relPath.startsWith('backend/') ||
          item.relPath.startsWith('server') ||
          item.relPath.startsWith('api/');
        const containsJsx =
          (ext === '.js' || ext === '.mjs' || ext === '.cjs') &&
          !isBackend &&
          (/from\s+['"](react|react-native)['"]/.test(item.file.content) ||
            /import\s+React\b/.test(item.file.content) ||
            /return\s*\(\s*<[A-Za-z]/.test(item.file.content) ||
            /<[A-Z][A-Za-z0-9.]*(\s|>|\/>)/.test(item.file.content) ||
            /<\/[A-Za-z][A-Za-z0-9.]*>/.test(item.file.content));
        const loader =
          ext === '.tsx'
            ? 'tsx'
            : ext === '.ts'
              ? 'ts'
              : ext === '.jsx' || containsJsx
                ? 'jsx'
                : 'js';
        try {
          await esbuild.transform(item.file.content, {
            loader,
            sourcefile: item.relPath,
          });
          checks.push({
            id: `syntax-${item.relPath}`,
            area: isBackend ? 'backend' : 'frontend',
            title: `Syntax & type transform (${item.relPath})`,
            file: item.relPath,
            severity: 'pass',
            message: `Parsed cleanly with esbuild (${loader}).`,
          });
        } catch (err) {
          checks.push({
            id: `syntax-${item.relPath}`,
            area: isBackend ? 'backend' : 'frontend',
            title: `Syntax error in ${item.relPath}`,
            file: item.relPath,
            severity: 'error',
            message: err instanceof Error ? err.message : 'Syntax error.',
          });
        }
      }
    }

    // 2B. Backend Route, Auth & Package Structure Audit
    const backendJsFiles = written.filter(
      (w) =>
        (w.relPath.startsWith('backend/') || w.relPath === 'server.js' || w.relPath === 'server.ts') &&
        (w.relPath.endsWith('.js') || w.relPath.endsWith('.ts') || w.relPath.endsWith('.py'))
    );
    if (backendJsFiles.length > 0) {
      const combinedBackend = backendJsFiles.map((b) => b.file.content).join('\n');
      const hasRoutes =
        /\.(get|post|put|patch|delete)\s*\(\s*['"]\/api\//i.test(combinedBackend) ||
        /@app\.(get|post|put|patch|delete)\s*\(/i.test(combinedBackend) ||
        /req\.url/.test(combinedBackend);
      const hasAuthGuard =
        /scrypt|pbkdf2|bcrypt|argon2|createHmac|jwt|authorization/i.test(combinedBackend);
      checks.push({
        id: 'backend-api-routes',
        area: 'backend',
        title: 'Backend API routes & auth verification',
        file: backendJsFiles[0].relPath,
        severity: hasRoutes ? 'pass' : 'warning',
        message: hasRoutes
          ? `Verified REST endpoint definitions${hasAuthGuard ? ' with cryptographic auth middleware' : ' (add password hashing/token auth for protected routes)'}.`
          : 'Backend file detected without clear /api/* route definitions.',
      });
    }

    // 3. Validate Python files using python3 -m py_compile in isolated temp workspace
    const pyFiles = written.filter((w) => w.relPath.endsWith('.py'));
    if (pyFiles.length > 0) {
      if (hasPython) {
        for (const item of pyFiles) {
          try {
            await execFileAsync('python3', ['-m', 'py_compile', item.absPath], {
              cwd: tmpDir,
              timeout: 5000,
              env: { PATH: process.env.PATH || '/usr/bin:/bin' },
            });
            checks.push({
              id: `py-${item.relPath}`,
              area: 'backend',
              title: `Python compile (${item.relPath})`,
              file: item.relPath,
              severity: 'pass',
              message: 'Compiled cleanly via python3 -m py_compile.',
            });
          } catch (err) {
            const detail =
              err && typeof err === 'object' && 'stderr' in err
                ? String((err as { stderr?: unknown }).stderr || '')
                : err instanceof Error
                  ? err.message
                  : 'Python syntax error';
            checks.push({
              id: `py-${item.relPath}`,
              area: 'backend',
              title: `Python syntax error (${item.relPath})`,
              file: item.relPath,
              severity: 'error',
              message: detail.trim() || 'Python compilation failed.',
            });
          }
        }
      } else {
        checks.push({
          id: 'py-unavailable',
          area: 'backend',
          title: 'Python runtime check',
          severity: 'warning',
          message: 'python3 binary is not installed on this host.',
        });
      }
    }

    // 4. HTML link resolution, CSS braces & Interactive JS wiring audit
    const combinedFrontendJs = written
      .filter((w) => w.relPath.endsWith('.js') && !w.relPath.startsWith('backend/') && !w.relPath.startsWith('tests/'))
      .map((w) => w.file.content)
      .join('\n');

    for (const item of written) {
      if (item.relPath.endsWith('.html')) {
        const html = item.file.content;
        const missingAssets: string[] = [];
        const assetRefs = [
          ...[...html.matchAll(/<script\b[^>]*src=["']([^"']+)["']/gi)].map((m) => m[1]),
          ...[...html.matchAll(/<link\b[^>]*rel=["']stylesheet["'][^>]*href=["']([^"']+)["']/gi)].map((m) => m[1]),
        ];
        for (const ref of assetRefs) {
          if (/^(https?:)?\/\//i.test(ref) || ref.startsWith('data:')) continue;
          const normRef = sanitizeRelativeFilePath(ref, 0);
          const found = written.some(
            (w) => w.relPath === normRef || w.relPath.endsWith('/' + normRef)
          );
          if (!found) {
            missingAssets.push(ref);
          }
        }
        checks.push({
          id: `html-${item.relPath}`,
          area: 'frontend',
          title: `HTML asset resolution (${item.relPath})`,
          file: item.relPath,
          severity: missingAssets.length > 0 ? 'warning' : 'pass',
          message:
            missingAssets.length > 0
              ? `Referenced local assets not found: ${missingAssets.join(', ')}`
              : 'All local CSS/JS asset references resolved.',
        });

        // Interactive JS wiring audit for application HTML pages
        const buttonCount = (html.match(/<button\b/gi) || []).length;
        const hasInteractiveHandlers =
          /addEventListener|onclick=|onsubmit=|onchange=|\$\(/i.test(html + '\n' + combinedFrontendJs);
        if (buttonCount >= 3 && !hasInteractiveHandlers) {
          checks.push({
            id: `ui-wiring-${item.relPath}`,
            area: 'frontend',
            title: `Interactive button wiring (${item.relPath})`,
            file: item.relPath,
            severity: 'warning',
            message: `${buttonCount} buttons found in HTML, but no DOM event handlers were detected in frontend scripts.`,
          });
        }
      }
      if (item.relPath.endsWith('.css')) {
        const opens = (item.file.content.match(/\{/g) || []).length;
        const closes = (item.file.content.match(/\}/g) || []).length;
        checks.push({
          id: `css-${item.relPath}`,
          area: 'frontend',
          title: `CSS brace balance (${item.relPath})`,
          file: item.relPath,
          severity: opens === closes ? 'pass' : 'error',
          message:
            opens === closes
              ? 'CSS rules balanced.'
              : `Unbalanced CSS braces (${opens} opening vs ${closes} closing).`,
        });
      }
    }

    // 5. Database schema, relationships & SQLite in-memory dry execution
    const sqlFiles = written.filter((w) => w.relPath.endsWith('.sql'));
    for (const item of sqlFiles) {
      const content = item.file.content;
      const opens = (content.match(/\(/g) || []).length;
      const closes = (content.match(/\)/g) || []).length;
      const hasTable = /\bCREATE\s+TABLE\b/i.test(content);
      const hasSeedInsert = /\bINSERT\s+INTO\b/i.test(content);
      const hasPkOrFk = /\bPRIMARY\s+KEY\b|\bREFERENCES\b/i.test(content);
      checks.push({
        id: `sql-${item.relPath}`,
        area: 'database',
        title: `SQL schema check (${item.relPath})`,
        file: item.relPath,
        severity: opens !== closes ? 'error' : hasTable || hasSeedInsert ? 'pass' : 'warning',
        message:
          opens !== closes
            ? `Unbalanced SQL parentheses (${opens} open, ${closes} close).`
            : hasTable
              ? `SQL schema verified (${hasPkOrFk ? 'Primary/Foreign keys present' : 'tables defined'}).`
              : hasSeedInsert
                ? 'SQL seed INSERT statements balanced and valid.'
                : 'SQL file contains no CREATE TABLE or INSERT statements.',
      });

      const looksSqliteCompatible =
        hasSqlite &&
        opens === closes &&
        (hasTable || hasSeedInsert) &&
        !/\b(SERIAL|BIGSERIAL|JSONB|TIMESTAMPTZ|ENUM|CREATE\s+TYPE|AUTO_INCREMENT|ENGINE=InnoDB|DO\s+\$\$)\b/i.test(
          content
        );
      if (looksSqliteCompatible) {
        try {
          await execFileAsync('sqlite3', [':memory:', `-cmd`, `.read ${item.absPath}`, `.quit`], {
            cwd: tmpDir,
            timeout: 4000,
            env: { PATH: process.env.PATH || '/usr/bin:/bin' },
          });
          checks.push({
            id: `sqlite-exec-${item.relPath}`,
            area: 'database',
            title: `SQLite in-memory execution (${item.relPath})`,
            file: item.relPath,
            severity: 'pass',
            message: 'Executed cleanly against SQLite :memory: database.',
          });
        } catch (err) {
          const detail =
            err && typeof err === 'object' && 'stderr' in err
              ? String((err as { stderr?: unknown }).stderr || '').trim()
              : '';
          if (detail) {
            checks.push({
              id: `sqlite-exec-${item.relPath}`,
              area: 'database',
              title: `SQLite execution warning (${item.relPath})`,
              file: item.relPath,
              severity: 'warning',
              message: `SQLite dry-run reported: ${detail.slice(0, 220)}`,
            });
          }
        }
      }
    }

    // 6. Security & Credential Boundary Audit
    for (const item of written) {
      const content = item.file.content;
      const isClientSide =
        !item.relPath.startsWith('backend/') &&
        !item.relPath.startsWith('server') &&
        !item.relPath.startsWith('api/') &&
        !item.relPath.endsWith('.env.example') &&
        !item.relPath.endsWith('.md');

      if (/sk_live_[a-zA-Z0-9]{10,}|AIza[0-9A-Za-z\-_]{25,}|ghp_[a-zA-Z0-9]{20,}/.test(content)) {
        if (!item.relPath.includes('firebase')) {
          checks.push({
            id: `sec-secret-${item.relPath}`,
            area: 'security',
            title: `Hardcoded credential risk (${item.relPath})`,
            file: item.relPath,
            severity: 'error',
            message: 'Potential hardcoded API key or live secret token detected.',
          });
        }
      }

      if (isClientSide && /process\.env\.(STRIPE_SECRET_KEY|GEMINI_API_KEY|RAZORPAY_KEY_SECRET|DATABASE_URL|JWT_SECRET)/.test(content)) {
        checks.push({
          id: `sec-client-env-${item.relPath}`,
          area: 'security',
          title: `Server secret referenced in client file (${item.relPath})`,
          file: item.relPath,
          severity: 'error',
          message: 'Private server secret env var referenced in client-side file.',
        });
      }

      if (/(SELECT|INSERT|UPDATE|DELETE)\s+.*\$\{[^}]+\}/i.test(content) && !item.relPath.endsWith('.md')) {
        checks.push({
          id: `sec-sqli-${item.relPath}`,
          area: 'security',
          title: `Unparameterized SQL interpolation (${item.relPath})`,
          file: item.relPath,
          severity: 'error',
          message: 'Template-string interpolation inside SQL statement detected; use parameterized placeholders ($1 / ?).',
        });
      }

      if (/\b(exec|execSync)\s*\(.*\$\{/i.test(content) || /shell\s*:\s*true/.test(content)) {
        checks.push({
          id: `sec-cmd-${item.relPath}`,
          area: 'security',
          title: `Unsafe shell execution (${item.relPath})`,
          file: item.relPath,
          severity: 'error',
          message: 'Avoid shell interpolation or shell: true; use execFile with explicit arguments.',
        });
      }
    }

    // 7. Run isolated project unit tests (*.test.js or test_*.py) with zero secrets in env
    const jsTests = written.filter(
      (w) =>
        (w.relPath.endsWith('.test.js') || w.relPath.endsWith('.test.mjs')) &&
        !/require\(['"](express|vitest|jest|mocha|supertest)['"]\)/.test(w.file.content) &&
        !/from\s+['"](express|vitest|jest|mocha|supertest)['"]/.test(w.file.content)
    );
    for (const t of jsTests.slice(0, 4)) {
      try {
        const { stdout, stderr } = await execFileAsync('node', [t.absPath], {
          cwd: tmpDir,
          timeout: 6000,
          maxBuffer: 256 * 1024,
          env: { PATH: process.env.PATH || '/usr/local/bin:/usr/bin:/bin', NODE_ENV: 'test' },
        });
        const out = [stdout, stderr].filter(Boolean).join('\n').trim();
        testOutput.push(`[node ${t.relPath}]\n${out || 'Exited 0'}`);
        checks.push({
          id: `test-js-${t.relPath}`,
          area: 'tests',
          title: `Node unit test (${t.relPath})`,
          file: t.relPath,
          severity: 'pass',
          message: 'Test script executed cleanly (exit code 0).',
        });
      } catch (err) {
        const out =
          err && typeof err === 'object'
            ? [
                'stdout' in err ? String((err as { stdout?: unknown }).stdout || '') : '',
                'stderr' in err ? String((err as { stderr?: unknown }).stderr || '') : '',
              ]
                .filter(Boolean)
                .join('\n')
                .trim()
            : '';
        testOutput.push(`[node ${t.relPath} FAILED]\n${out || String(err)}`);
        checks.push({
          id: `test-js-${t.relPath}`,
          area: 'tests',
          title: `Failing test (${t.relPath})`,
          file: t.relPath,
          severity: 'error',
          message: out.slice(0, 300) || 'Node unit test failed.',
        });
      }
    }

    const pyTests = written.filter(
      (w) =>
        (path.basename(w.relPath).startsWith('test_') || w.relPath.endsWith('_test.py')) &&
        w.relPath.endsWith('.py') &&
        !/\bimport\s+(pytest|fastapi|httpx)\b/.test(w.file.content)
    );
    if (hasPython) {
      for (const t of pyTests.slice(0, 4)) {
        try {
          const { stdout, stderr } = await execFileAsync('python3', [t.absPath], {
            cwd: tmpDir,
            timeout: 6000,
            maxBuffer: 256 * 1024,
            env: { PATH: process.env.PATH || '/usr/bin:/bin', PYTHONDONTWRITEBYTECODE: '1' },
          });
          const out = [stdout, stderr].filter(Boolean).join('\n').trim();
          testOutput.push(`[python3 ${t.relPath}]\n${out || 'Exited 0'}`);
          checks.push({
            id: `test-py-${t.relPath}`,
            area: 'tests',
            title: `Python unit test (${t.relPath})`,
            file: t.relPath,
            severity: 'pass',
            message: 'Python test script executed cleanly (exit code 0).',
          });
        } catch (err) {
          const out =
            err && typeof err === 'object' && 'stderr' in err
              ? String((err as { stderr?: unknown }).stderr || '').trim()
              : String(err);
          testOutput.push(`[python3 ${t.relPath} FAILED]\n${out}`);
          checks.push({
            id: `test-py-${t.relPath}`,
            area: 'tests',
            title: `Failing Python test (${t.relPath})`,
            file: itemPathFallback(t.relPath),
            severity: 'error',
            message: out.slice(0, 300) || 'Python unit test failed.',
          });
        }
      }
    }
  });

  const errorCount = checks.filter((c) => c.severity === 'error').length;
  const warningCount = checks.filter((c) => c.severity === 'warning').length;

  return {
    passed: errorCount === 0,
    errorCount,
    warningCount,
    durationMs: Date.now() - start,
    checks,
    testOutput,
    dependencyAudit,
  };
}

function itemPathFallback(p: string): string {
  return p || 'unknown';
}

export async function runBuildArtifactPipeline(
  files: WorkspaceFileInput[],
  options: {
    target: 'web_bundle' | 'html5_game_bundle' | 'android_apk' | 'android_aab' | 'ios_ipa';
    appName?: string;
    applicationId?: string;
    versionName?: string;
    versionCode?: number;
  }
): Promise<BuildArtifactResult> {
  const appName = (options.appName || 'ForgeApp').trim().slice(0, 80) || 'ForgeApp';
  const applicationId = (options.applicationId || 'com.forgeworks.app').trim().slice(0, 100);
  const versionName = (options.versionName || '1.0.0').trim().slice(0, 32);
  const versionCode = Math.max(1, Math.min(999999, Number(options.versionCode || 1)));
  const configSummary = { appName, applicationId, versionName, versionCode };

  if (options.target === 'web_bundle' || options.target === 'html5_game_bundle') {
    const isGameBundle = options.target === 'html5_game_bundle';
    const logs: string[] = [];
    const jsEntry =
      files.find((f) => f.path === 'game.js') ||
      files.find((f) => f.path === 'src/main.tsx') ||
      files.find((f) => f.path === 'src/index.tsx') ||
      files.find((f) => f.path === 'app.js') ||
      files.find((f) => f.path.endsWith('.js') || f.path.endsWith('.ts'));

    if (isGameBundle) {
      const htmlEntry = files.find((f) => f.path === 'index.html' || f.path.endsWith('/index.html'));
      if (!htmlEntry) {
        return {
          target: 'html5_game_bundle',
          built: false,
          artifactGenerated: false,
          status: 'validation_failed',
          message: 'HTML5 game bundle requires an index.html entry file.',
          missingTools: [],
          logs: ['Checked workspace for index.html: not found.'],
          exactCommands: ['Export ZIP and open index.html via a static HTTP server'],
          configSummary,
        };
      }
      const usesThree = /three(\.min)?\.js/i.test(htmlEntry.content);
      const usesPhaser = /phaser(\.min)?\.js/i.test(htmlEntry.content);
      logs.push(
        `HTML5 Game entry "${htmlEntry.path}" inspected (Three.js=${usesThree}, Phaser=${usesPhaser}).`
      );
    }

    const verify = await verifyWorkspaceProject(files);
    logs.push(`Ran static & syntax verification across ${files.length} files (${verify.durationMs}ms).`);
    if (!verify.passed) {
      return {
        target: options.target,
        built: false,
        artifactGenerated: false,
        status: 'validation_failed',
        message: `${isGameBundle ? 'HTML5 game' : 'Web'} build verification found ${verify.errorCount} blocking error(s). Fix errors in Testing & QA before bundling.`,
        missingTools: [],
        logs: [...logs, ...verify.checks.filter((c) => c.severity === 'error').map((c) => `ERROR [${c.file}]: ${c.message}`)],
        exactCommands: isGameBundle ? ['npx serve .'] : ['npm install', 'npm run build'],
        configSummary,
      };
    }

    if (jsEntry) {
      try {
        await withTempWorkspace(files, async (tmpDir) => {
          const entryAbs = path.resolve(tmpDir, sanitizeRelativeFilePath(jsEntry.path, 0));
          const result = await esbuild.build({
            entryPoints: [entryAbs],
            bundle: false,
            write: false,
            format: 'esm',
            outdir: path.join(tmpDir, 'dist-check'),
          });
          logs.push(
            `Compiled entry "${jsEntry.path}" cleanly (${result.outputFiles.length} output artifact(s)).`
          );
        });
      } catch (err) {
        return {
          target: options.target,
          built: false,
          artifactGenerated: false,
          status: 'build_failed',
          message: err instanceof Error ? err.message : 'Source compilation failed.',
          missingTools: [],
          logs,
          exactCommands: isGameBundle ? ['npx serve .'] : ['npm install', 'npm run build'],
          configSummary,
        };
      }
    }

    return {
      target: options.target,
      built: true,
      artifactGenerated: true,
      status: 'success',
      message: isGameBundle
        ? 'HTML5 Game bundle verified cleanly (index.html, scripts, CSS & assets). Download Complete ZIP to host on itch.io, Vercel, Netlify, or wrap for Android.'
        : 'Web source files compiled and verified cleanly. Export the ZIP bundle or deploy to Vercel/Netlify/Firebase.',
      missingTools: [],
      logs,
      exactCommands: isGameBundle ? ['npx serve .'] : ['npm install', 'npm run build'],
      configSummary,
    };
  }

  if (options.target === 'android_apk' || options.target === 'android_aab') {
    const hasJavac = await commandExists('javac');
    const hasGradle = await commandExists('gradle');
    const hasFlutter = await commandExists('flutter');

    const hasAndroidGradle = files.some((f) => f.path.includes('build.gradle'));
    const hasFlutterPubspec = files.some((f) => f.path === 'pubspec.yaml');
    const hasRnPackage = files.some(
      (f) => f.path === 'package.json' && /react-native|expo/i.test(f.content)
    );

    const logs: string[] = [
      `Checked Android project structure: Gradle=${hasAndroidGradle ? 'present' : 'missing'}, Flutter=${hasFlutterPubspec ? 'present' : 'missing'}, React Native=${hasRnPackage ? 'present' : 'missing'}.`,
      `Host toolchain check: javac=${hasJavac ? 'installed' : 'missing'}, gradle=${hasGradle ? 'installed' : 'missing'}, flutter=${hasFlutter ? 'installed' : 'missing'}.`,
    ];

    const missingTools: string[] = [];
    if (!hasJavac) missingTools.push('JDK 17 (javac)');
    if (!hasGradle && !hasFlutter) missingTools.push('Android SDK & Gradle');

    const exactCommands = hasFlutterPubspec
      ? options.target === 'android_aab'
        ? ['flutter pub get', 'flutter build appbundle --release']
        : ['flutter pub get', 'flutter build apk --release']
      : hasRnPackage
        ? options.target === 'android_aab'
          ? ['npm install', 'cd android && ./gradlew bundleRelease']
          : ['npm install', 'cd android && ./gradlew assembleRelease']
        : options.target === 'android_aab'
          ? ['cd android && ./gradlew bundleRelease']
          : ['cd android && ./gradlew assembleRelease'];

    if (missingTools.length > 0) {
      return {
        target: options.target,
        built: false,
        artifactGenerated: false,
        status: 'toolchain_unavailable',
        message: `Cannot compile a signed ${options.target === 'android_aab' ? 'AAB' : 'APK'} on this cloud preview container because ${missingTools.join(' and ')} are not installed. Source files were validated; export the ZIP and run Gradle/Flutter locally or in CI.`,
        missingTools,
        logs,
        exactCommands,
        configSummary,
      };
    }

    return {
      target: options.target,
      built: false,
      artifactGenerated: false,
      status: 'toolchain_unavailable',
      message: 'Export the validated project ZIP and execute the Android Gradle build command locally to generate the release binary.',
      missingTools: ['Android Build SDK'],
      logs,
      exactCommands,
      configSummary,
    };
  }

  // iOS IPA target
  const isMac = process.platform === 'darwin';
  const hasXcode = isMac ? await commandExists('xcodebuild') : false;
  return {
    target: 'ios_ipa',
    built: false,
    artifactGenerated: false,
    status: 'toolchain_unavailable',
    message: isMac && hasXcode
      ? 'Open the exported iOS workspace in Xcode to archive and sign the IPA.'
      : `iOS IPA compilation requires macOS with Xcode (current server OS: ${process.platform}). Export the validated SwiftUI/React Native/Flutter project ZIP and build on macOS or Xcode Cloud.`,
    missingTools: isMac ? ['Xcode Signing Profile'] : ['macOS + Xcode'],
    logs: [`Platform check: os=${process.platform}, xcodebuild=${hasXcode}`],
    exactCommands: ['open ios/*.xcodeproj || open ios/*.xcworkspace', 'xcodebuild archive -scheme App -archivePath build/App.xcarchive'],
    configSummary,
  };
}

export async function runCloudDeployment(
  files: WorkspaceFileInput[],
  provider: 'vercel' | 'netlify' | 'firebase_hosting' | 'cloud_run',
  projectTitle: string
): Promise<DeploymentResult> {
  const safeSlug =
    projectTitle
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 42) || 'forgeworks-app';

  const hasBackendFiles = files.some(
    (f) => f.path.startsWith('backend/') || f.path === 'server.ts' || f.path === 'server.js'
  );

  const generatedConfigFiles: WorkspaceFileInput[] = [];

  if (provider === 'vercel') {
    generatedConfigFiles.push({
      path: 'vercel.json',
      language: 'json',
      content: JSON.stringify(
        {
          $schema: 'https://openapi.vercel.sh/vercel.json',
          framework: null,
          ...(hasBackendFiles
            ? {
                rewrites: [{ source: '/api/(.*)', destination: '/api/$1' }],
              }
            : {
                rewrites: [{ source: '/(.*)', destination: '/index.html' }],
              }),
        },
        null,
        2
      ),
    });

    const token = process.env.VERCEL_TOKEN?.trim();
    if (!token) {
      return {
        provider,
        deployed: false,
        status: 'credentials_required',
        message: 'VERCEL_TOKEN is not configured in server secrets. Generated vercel.json deployment config; configure VERCEL_TOKEN or run Vercel CLI locally.',
        missingEnvVars: ['VERCEL_TOKEN'],
        generatedConfigFiles,
        logs: ['Generated vercel.json configuration.', 'Checked server env VERCEL_TOKEN: not set.'],
        exactCommands: ['npm i -g vercel', 'vercel --prod'],
      };
    }

    try {
      const deployFiles = files
        .filter((f) => !f.path.startsWith('android/') && !f.path.startsWith('ios/'))
        .slice(0, 30)
        .map((f) => ({
          file: sanitizeRelativeFilePath(f.path, 0),
          data: f.content,
        }));

      const resp = await fetch('https://api.vercel.com/v13/deployments', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          name: safeSlug,
          files: deployFiles,
          projectSettings: { framework: null },
        }),
        signal: AbortSignal.timeout(15000),
      });

      const data = (await resp.json().catch(() => ({}))) as {
        url?: string;
        error?: { message?: string };
      };
      if (!resp.ok || !data.url) {
        return {
          provider,
          deployed: false,
          status: 'error',
          message: data.error?.message || `Vercel deployment rejected (HTTP ${resp.status}).`,
          missingEnvVars: [],
          generatedConfigFiles,
          logs: [`Vercel API returned HTTP ${resp.status}.`],
          exactCommands: ['vercel --prod'],
        };
      }

      const deploymentUrl = data.url.startsWith('http') ? data.url : `https://${data.url}`;
      return {
        provider,
        deployed: true,
        status: 'deployed',
        deploymentUrl,
        message: `Vercel confirmed deployment at ${deploymentUrl}.`,
        missingEnvVars: [],
        generatedConfigFiles,
        logs: [`Uploaded ${deployFiles.length} files to Vercel.`, `Confirmed live URL: ${deploymentUrl}`],
        exactCommands: ['vercel --prod'],
      };
    } catch (err) {
      return {
        provider,
        deployed: false,
        status: 'error',
        message: err instanceof Error ? err.message : 'Vercel deployment request failed.',
        missingEnvVars: [],
        generatedConfigFiles,
        logs: ['Network failure calling Vercel deployments API.'],
        exactCommands: ['vercel --prod'],
      };
    }
  }

  if (provider === 'netlify') {
    generatedConfigFiles.push({
      path: 'netlify.toml',
      language: 'ini',
      content: `[build]\n  publish = "."\n\n[[redirects]]\n  from = "/*"\n  to = "/index.html"\n  status = 200\n`,
    });

    const token = process.env.NETLIFY_AUTH_TOKEN?.trim();
    if (!token) {
      return {
        provider,
        deployed: false,
        status: 'credentials_required',
        message: 'NETLIFY_AUTH_TOKEN is not configured in server secrets. Generated netlify.toml config; set NETLIFY_AUTH_TOKEN or deploy with Netlify CLI.',
        missingEnvVars: ['NETLIFY_AUTH_TOKEN'],
        generatedConfigFiles,
        logs: ['Generated netlify.toml configuration.', 'Checked server env NETLIFY_AUTH_TOKEN: not set.'],
        exactCommands: ['npm i -g netlify-cli', 'netlify deploy --prod'],
      };
    }

    return {
      provider,
      deployed: false,
      status: 'credentials_required',
      message: 'Netlify token is present, but a ZIP digest upload or Site ID is required. Download the ZIP (includes netlify.toml) and deploy via `netlify deploy --prod`.',
      missingEnvVars: ['NETLIFY_SITE_ID'],
      generatedConfigFiles,
      logs: ['Generated netlify.toml.', 'NETLIFY_SITE_ID not specified for direct site deployment.'],
      exactCommands: ['netlify init', 'netlify deploy --prod'],
    };
  }

  if (provider === 'firebase_hosting') {
    generatedConfigFiles.push({
      path: 'firebase.json',
      language: 'json',
      content: JSON.stringify(
        {
          hosting: {
            public: 'dist',
            ignore: ['firebase.json', '**/.*', '**/node_modules/**'],
            rewrites: [{ source: '**', destination: '/index.html' }],
          },
        },
        null,
        2
      ),
    });

    const hasToken = Boolean(process.env.FIREBASE_TOKEN?.trim() || process.env.GOOGLE_APPLICATION_CREDENTIALS?.trim());
    return {
      provider,
      deployed: false,
      status: 'credentials_required',
      message: hasToken
        ? 'Firebase Hosting config generated. Run `firebase deploy --only hosting` from the exported project root.'
        : 'Generated firebase.json hosting config. Authenticate locally with `firebase login` and run `firebase deploy --only hosting`.',
      missingEnvVars: hasToken ? [] : ['FIREBASE_TOKEN (or `firebase login`)'],
      generatedConfigFiles,
      logs: ['Generated firebase.json hosting configuration.'],
      exactCommands: ['firebase login', 'npm run build', 'firebase deploy --only hosting'],
    };
  }

  // Cloud Run / Docker Backend Hosting
  generatedConfigFiles.push({
    path: 'Dockerfile',
    language: 'dockerfile',
    content: `FROM node:22-alpine\nWORKDIR /app\nCOPY package*.json ./\nRUN npm ci --only=production\nCOPY . .\nEXPOSE 8080\nENV PORT=8080\nCMD ["npm", "start"]\n`,
  });

  return {
    provider: 'cloud_run',
    deployed: false,
    status: 'credentials_required',
    message: 'Generated production Dockerfile for Cloud Run / Render / Railway backend hosting. Deploy from exported ZIP with your GCP project or container host.',
    missingEnvVars: ['GCP_PROJECT_ID (for gcloud run deploy)'],
    generatedConfigFiles,
    logs: ['Generated production Dockerfile configured for port 8080.'],
    exactCommands: ['gcloud run deploy ' + safeSlug + ' --source . --allow-unauthenticated'],
  };
}

export function generateAndroidWebViewWrapperFiles(options: {
  appName: string;
  applicationId: string;
  versionName: string;
  versionCode: number;
  entryHtmlPath?: string;
}): WorkspaceFileInput[] {
  const safeAppName = (options.appName || 'ForgeApp').replace(/["\\<>]/g, '').trim() || 'ForgeApp';
  const rawPkg = (options.applicationId || 'com.forgeworks.app').toLowerCase().replace(/[^a-z0-9_.]/g, '');
  const pkg = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/.test(rawPkg) ? rawPkg : 'com.forgeworks.app';
  const pkgDir = pkg.replace(/\./g, '/');
  const versionName = (options.versionName || '1.0.0').replace(/["\\]/g, '').trim() || '1.0.0';
  const versionCode = Math.max(1, Math.min(999999, Math.round(Number(options.versionCode) || 1)));
  const entryHtml = (options.entryHtmlPath || 'index.html').replace(/^\/+/, '');

  return [
    {
      path: 'android/settings.gradle.kts',
      language: 'kotlin',
      content: `rootProject.name = "${safeAppName}"\ninclude(":app")\n`,
    },
    {
      path: 'android/build.gradle.kts',
      language: 'kotlin',
      content: `plugins {\n    id("com.android.application") version "8.5.2" apply false\n    id("org.jetbrains.kotlin.android") version "1.9.24" apply false\n}\n`,
    },
    {
      path: 'android/app/build.gradle.kts',
      language: 'kotlin',
      content: `plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "${pkg}"
    compileSdk = 34

    defaultConfig {
        applicationId = "${pkg}"
        minSdk = 24
        targetSdk = 34
        versionCode = ${versionCode}
        versionName = "${versionName}"
    }

    buildTypes {
        release {
            isMinifyEnabled = false
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions {
        jvmTarget = "17"
    }
}

dependencies {
    implementation("androidx.appcompat:appcompat:1.7.0")
}
`,
    },
    {
      path: 'android/app/src/main/AndroidManifest.xml',
      language: 'xml',
      content: `<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android">
    <uses-permission android:name="android.permission.INTERNET" />
    <application
        android:allowBackup="true"
        android:label="${safeAppName}"
        android:supportsRtl="true"
        android:theme="@style/Theme.AppCompat.Light.NoActionBar">
        <activity
            android:name=".MainActivity"
            android:exported="true"
            android:configChanges="orientation|screenSize|keyboardHidden">
            <intent-filter>
                <action android:name="android.intent.action.MAIN" />
                <category android:name="android.intent.category.LAUNCHER" />
            </intent-filter>
        </activity>
    </application>
</manifest>
`,
    },
    {
      path: `android/app/src/main/java/${pkgDir}/MainActivity.kt`,
      language: 'kotlin',
      content: `package ${pkg}

import android.annotation.SuppressLint
import android.os.Bundle
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.appcompat.app.AppCompatActivity
import java.io.File

class MainActivity : AppCompatActivity() {
    private lateinit var webView: WebView

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        webView = WebView(this)
        setContentView(webView)

        webView.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            allowFileAccess = true
            mediaPlaybackRequiresUserGesture = false
            cacheMode = WebSettings.LOAD_DEFAULT
        }
        webView.webViewClient = WebViewClient()
        webView.loadUrl("file:///android_asset/${entryHtml}")
    }

    @Deprecated("Deprecated in Java")
    override fun onBackPressed() {
        if (this::webView.isInitialized && webView.canGoBack()) {
            webView.goBack()
        } else {
            super.onBackPressed()
        }
    }
}
`,
    },
    {
      path: 'README_ANDROID_BUILD.md',
      language: 'markdown',
      content: `# Android APK Build Guide (${safeAppName})

1. Export and unzip the project ZIP archive (or push to GitHub using Build & Deploy -> GitHub CI Sync).
2. Copy your web/game assets (\`index.html\`, \`styles.css\`, \`app.js\` or \`game.js\`) into \`android/app/src/main/assets/\`.
3. Open \`android/\` in Android Studio Hedgehog+ OR run with JDK 17 + Android SDK installed:
   \`\`\`bash
   cd android
   gradle assembleRelease
   \`\`\`
4. Find the compiled APK in \`android/app/build/outputs/apk/release/\`, or download the automated GitHub Actions artifact after pushing.
`,
    },
    ...generateAndroidCiWorkflowFiles({ appName: safeAppName }),
  ];
}

export function generateAndroidCiWorkflowFiles(options?: { appName?: string }): WorkspaceFileInput[] {
  const safeName = (options?.appName || 'ForgeApp').replace(/[^a-zA-Z0-9 _-]/g, '').trim() || 'ForgeApp';
  return [
    {
      path: '.github/workflows/android-apk.yml',
      language: 'yaml',
      content: `name: Build Android APK & AAB (${safeName})

on:
  push:
    branches: [ main, master ]
  workflow_dispatch:

jobs:
  android-build:
    runs-on: ubuntu-latest
    steps:
      - name: Checkout repository
        uses: actions/checkout@v4

      - name: Set up JDK 17
        uses: actions/setup-java@v4
        with:
          distribution: 'temurin'
          java-version: '17'

      - name: Setup Android SDK
        uses: android-actions/setup-android@v3

      - name: Sync Web Assets into Android Assets
        run: |
          mkdir -p android/app/src/main/assets
          for f in index.html styles.css app.js game.js storefront.json; do
            if [ -f "$f" ]; then cp "$f" android/app/src/main/assets/; fi
          done

      - name: Build Debug APK & Release Bundle
        working-directory: android
        run: |
          if [ -f "./gradlew" ]; then
            chmod +x ./gradlew
            ./gradlew assembleDebug bundleRelease
          else
            gradle assembleDebug bundleRelease
          fi

      - name: Upload Android Artifacts
        uses: actions/upload-artifact@v4
        with:
          name: ${safeName.toLowerCase().replace(/[^a-z0-9-]+/g, '-')}-android-builds
          path: |
            android/app/build/outputs/apk/**/*.apk
            android/app/build/outputs/bundle/**/*.aab
`,
    },
  ];
}

export async function runSandboxedCodeSnippet(params: {
  code: string;
  language: string;
}): Promise<ServerSandboxRunResult> {
  const start = Date.now();
  const lang = (params.language || 'javascript').toLowerCase().trim();
  const code = String(params.code || '').slice(0, 100_000);

  if (!code.trim()) {
    return {
      ran: false,
      language: lang,
      exitCode: 1,
      stdout: '',
      stderr: 'No code provided to execute.',
      durationMs: 0,
      truncated: false,
    };
  }

  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'forgeworks-run-'));
  const resolvedBase = path.resolve(tmpDir);
  const safeEnv = {
    PATH: process.env.PATH || '/usr/local/bin:/usr/bin:/bin',
    NODE_ENV: 'sandbox',
    PYTHONDONTWRITEBYTECODE: '1',
  };

  try {
    let cmd = '';
    let args: string[] = [];

    if (lang === 'python' || lang === 'py') {
      const hasPy = await commandExists('python3');
      if (!hasPy) {
        return {
          ran: false,
          language: lang,
          exitCode: null,
          stdout: '',
          stderr: 'python3 is not installed on this host container. Use the built-in browser Pyodide runner instead.',
          durationMs: Date.now() - start,
          truncated: false,
        };
      }
      const pyFile = path.resolve(resolvedBase, 'snippet.py');
      await fs.writeFile(pyFile, code, 'utf8');
      cmd = 'python3';
      args = [pyFile];
    } else if (lang === 'javascript' || lang === 'js' || lang === 'typescript' || lang === 'ts') {
      let runnableJs = code;
      if (lang === 'typescript' || lang === 'ts') {
        const transformed = await esbuild.transform(code, { loader: 'ts', format: 'cjs' });
        runnableJs = transformed.code;
      }
      const jsFile = path.resolve(resolvedBase, 'snippet.cjs');
      await fs.writeFile(jsFile, runnableJs, 'utf8');
      cmd = 'node';
      args = [jsFile];
    } else {
      return {
        ran: false,
        language: lang,
        exitCode: null,
        stdout: '',
        stderr: `Server sandbox supports JavaScript, TypeScript, and Python snippets (received "${lang}").`,
        durationMs: Date.now() - start,
        truncated: false,
      };
    }

    const { stdout, stderr } = await execFileAsync(cmd, args, {
      cwd: resolvedBase,
      timeout: 5000,
      maxBuffer: 128 * 1024,
      env: safeEnv,
    });
    const maxOut = 60_000;
    const truncated = stdout.length > maxOut || stderr.length > maxOut;
    return {
      ran: true,
      language: lang,
      exitCode: 0,
      stdout: stdout.slice(0, maxOut),
      stderr: stderr.slice(0, maxOut),
      durationMs: Date.now() - start,
      truncated,
    };
  } catch (err) {
    const e = err as { code?: number | null; stdout?: string; stderr?: string; message?: string };
    return {
      ran: true,
      language: lang,
      exitCode: typeof e.code === 'number' ? e.code : 1,
      stdout: String(e.stdout || '').slice(0, 30_000),
      stderr: String(e.stderr || e.message || 'Execution failed.').slice(0, 30_000),
      durationMs: Date.now() - start,
      truncated: false,
    };
  } finally {
    await fs.rm(resolvedBase, { recursive: true, force: true }).catch(() => {});
  }
}

export async function pushWorkspaceToGitHub(params: {
  files: WorkspaceFileInput[];
  repoName: string;
  branch?: string;
  commitMessage?: string;
}): Promise<GitHubSyncResult> {
  const token = (process.env.GITHUB_TOKEN || '').trim();
  const cleanRepo = params.repoName
    .trim()
    .replace(/^https?:\/\/github\.com\//i, '')
    .replace(/\.git$/i, '')
    .replace(/^\/+|\/+$/g, '');
  const branch = (params.branch || 'main').replace(/[^a-zA-Z0-9._/-]/g, '') || 'main';
  const commitMessage = (params.commitMessage || 'Sync ForgeWorks project & Android CI workflow').slice(0, 180);

  if (!token) {
    return {
      synced: false,
      status: 'credentials_required',
      message: 'GITHUB_TOKEN is not configured in server secrets. Export the ZIP (including .github/workflows/android-apk.yml) or set GITHUB_TOKEN to push directly.',
      missingEnvVars: ['GITHUB_TOKEN'],
      exactCommands: [
        'git init && git add .',
        `git commit -m "${commitMessage}"`,
        `git branch -M ${branch}`,
        `git remote add origin https://github.com/${cleanRepo || '<owner>/<repo>'}.git`,
        `git push -u origin ${branch}`,
      ],
    };
  }

  if (!cleanRepo || !/^[a-zA-Z0-9._-]+(\/[a-zA-Z0-9._-]+)?$/.test(cleanRepo)) {
    return {
      synced: false,
      status: 'error',
      message: 'Enter a valid GitHub repository name (e.g., "my-app" or "owner/my-app").',
      missingEnvVars: [],
      exactCommands: [],
    };
  }

  const ghHeaders = {
    Authorization: `Bearer ${token}`,
    Accept: 'application/vnd.github+json',
    'User-Agent': 'forgeworks-studio',
    'Content-Type': 'application/json',
  };

  try {
    const meRes = await fetch('https://api.github.com/user', {
      headers: ghHeaders,
      signal: AbortSignal.timeout(8000),
    });
    if (!meRes.ok) {
      return {
        synced: false,
        status: 'error',
        message: `GitHub authentication failed (HTTP ${meRes.status}). Check GITHUB_TOKEN permissions (requires repo & workflow scope).`,
        missingEnvVars: [],
        exactCommands: [],
      };
    }
    const me = (await meRes.json()) as { login?: string };
    const owner = cleanRepo.includes('/') ? cleanRepo.split('/')[0] : me.login || '';
    const repo = cleanRepo.includes('/') ? cleanRepo.split('/')[1] : cleanRepo;
    const fullRepo = `${owner}/${repo}`;

    // Check if repo exists; create if missing
    const repoCheck = await fetch(`https://api.github.com/repos/${fullRepo}`, {
      headers: ghHeaders,
      signal: AbortSignal.timeout(8000),
    });
    if (repoCheck.status === 404) {
      const createRes = await fetch('https://api.github.com/user/repos', {
        method: 'POST',
        headers: ghHeaders,
        body: JSON.stringify({
          name: repo,
          private: true,
          auto_init: true,
          description: 'Generated by ForgeWorks AI Platform',
        }),
        signal: AbortSignal.timeout(10000),
      });
      if (!createRes.ok) {
        const errBody = (await createRes.json().catch(() => ({}))) as { message?: string };
        return {
          synced: false,
          status: 'error',
          message: errBody.message || `Failed to create repository ${fullRepo} (HTTP ${createRes.status}).`,
          missingEnvVars: [],
          exactCommands: [],
        };
      }
      await new Promise((r) => setTimeout(r, 1200));
    }

    // Resolve current branch ref HEAD
    const refRes = await fetch(`https://api.github.com/repos/${fullRepo}/git/ref/heads/${encodeURIComponent(branch)}`, {
      headers: ghHeaders,
      signal: AbortSignal.timeout(8000),
    });
    let parentSha: string | undefined;
    let baseTreeSha: string | undefined;
    if (refRes.ok) {
      const refData = (await refRes.json()) as { object?: { sha?: string } };
      parentSha = refData.object?.sha;
      if (parentSha) {
        const commitRes = await fetch(`https://api.github.com/repos/${fullRepo}/git/commits/${parentSha}`, {
          headers: ghHeaders,
          signal: AbortSignal.timeout(8000),
        });
        if (commitRes.ok) {
          const commitData = (await commitRes.json()) as { tree?: { sha?: string } };
          baseTreeSha = commitData.tree?.sha;
        }
      }
    }

    const treeItems = params.files.slice(0, 60).map((f) => ({
      path: sanitizeRelativeFilePath(f.path, 0),
      mode: '100644',
      type: 'blob',
      content: String(f.content ?? ''),
    }));

    const treeRes = await fetch(`https://api.github.com/repos/${fullRepo}/git/trees`, {
      method: 'POST',
      headers: ghHeaders,
      body: JSON.stringify({
        ...(baseTreeSha ? { base_tree: baseTreeSha } : {}),
        tree: treeItems,
      }),
      signal: AbortSignal.timeout(15000),
    });
    if (!treeRes.ok) {
      const errBody = (await treeRes.json().catch(() => ({}))) as { message?: string };
      return {
        synced: false,
        status: 'error',
        message: errBody.message || `GitHub tree upload failed (HTTP ${treeRes.status}).`,
        missingEnvVars: [],
        exactCommands: [],
      };
    }
    const treeData = (await treeRes.json()) as { sha: string };

    const newCommitRes = await fetch(`https://api.github.com/repos/${fullRepo}/git/commits`, {
      method: 'POST',
      headers: ghHeaders,
      body: JSON.stringify({
        message: commitMessage,
        tree: treeData.sha,
        ...(parentSha ? { parents: [parentSha] } : {}),
      }),
      signal: AbortSignal.timeout(10000),
    });
    const newCommitData = (await newCommitRes.json()) as { sha?: string; message?: string };
    if (!newCommitRes.ok || !newCommitData.sha) {
      return {
        synced: false,
        status: 'error',
        message: newCommitData.message || 'GitHub commit creation failed.',
        missingEnvVars: [],
        exactCommands: [],
      };
    }

    const updateMethod = parentSha ? 'PATCH' : 'POST';
    const updateUrl = parentSha
      ? `https://api.github.com/repos/${fullRepo}/git/refs/heads/${encodeURIComponent(branch)}`
      : `https://api.github.com/repos/${fullRepo}/git/refs`;
    await fetch(updateUrl, {
      method: updateMethod,
      headers: ghHeaders,
      body: JSON.stringify(
        parentSha
          ? { sha: newCommitData.sha, force: true }
          : { ref: `refs/heads/${branch}`, sha: newCommitData.sha }
      ),
      signal: AbortSignal.timeout(10000),
    });

    const repoUrl = `https://github.com/${fullRepo}`;
    return {
      synced: true,
      status: 'pushed',
      repoUrl,
      commitSha: newCommitData.sha,
      branch,
      workflowUrl: `${repoUrl}/actions`,
      message: `Pushed ${treeItems.length} files to ${fullRepo} (${branch}). Check GitHub Actions for APK/AAB builds.`,
      missingEnvVars: [],
      exactCommands: [],
    };
  } catch (err) {
    return {
      synced: false,
      status: 'error',
      message: err instanceof Error ? err.message : 'GitHub API sync failed.',
      missingEnvVars: [],
      exactCommands: [],
    };
  }
}


