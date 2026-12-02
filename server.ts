import dotenv from 'dotenv';
dotenv.config();

import express from 'express';
import type { Request, Response } from 'express';
import crypto from 'crypto';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import {
  generateAndroidCiWorkflowFiles,
  generateAndroidWebViewWrapperFiles,
  inspectPlatformCapabilities,
  pushWorkspaceToGitHub,
  runBuildArtifactPipeline,
  runCloudDeployment,
  runSandboxedCodeSnippet,
  testExternalIntegration,
  verifyWorkspaceProject,
} from './server/fullstackEngine';
import { createEmailAuthEngine } from './server/emailAuthEngine';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const MODEL_PRIMARY: AiModelId = 'gemini-4-hydrogen';
const MODEL_FALLBACK: AiModelId = 'gemini-3.1-flash-lite';
const ALLOWED_MODELS: readonly AiModelId[] = [MODEL_PRIMARY, MODEL_FALLBACK];

const MAX_PROMPT_CHARS = 100_000;
const DIRECT_PROMPT_THRESHOLD_CHARS = 28_000;
const SAFE_SINGLE_REQUEST_TOTAL_CHARS = 48_000;

type AiModelId = 'gemini-4-hydrogen' | 'gemini-3.1-flash-lite';
type AiErrorCategory =
  | 'model_availability'
  | 'quota'
  | 'rate_limit'
  | 'auth'
  | 'server'
  | 'validation'
  | 'payload_too_large'
  | 'unknown';

interface StructuredErrorResponse {
  status: number;
  payload: {
    error: string;
    errorCategory: AiErrorCategory;
    guidance: string;
    suggestedModel?: AiModelId;
    retryable: boolean;
    retryAfterSeconds?: number;
  };
}

function sanitizeModel(input: unknown, fallback: AiModelId = MODEL_PRIMARY): AiModelId {
  if (typeof input === 'string') {
    const trimmed = input.trim();
    if (trimmed === MODEL_PRIMARY) return MODEL_PRIMARY;
    if (trimmed === MODEL_FALLBACK) return MODEL_FALLBACK;
  }
  return fallback;
}

const CONFIGURED_PRIMARY_MODEL: AiModelId = sanitizeModel(process.env.AI_PRIMARY_MODEL, MODEL_PRIMARY);
const CONFIGURED_FALLBACK_MODEL: AiModelId = sanitizeModel(process.env.AI_FALLBACK_MODEL, MODEL_FALLBACK);

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured in server environment secrets.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function parseAiError(error: unknown): StructuredErrorResponse {
  const raw = error instanceof Error ? error.message : String(error);
  const lower = raw.toLowerCase();
  const statusHint =
    typeof error === 'object' && error !== null && 'status' in error
      ? Number((error as { status?: unknown }).status)
      : 0;

  if (raw.includes('GEMINI_API_KEY')) {
    return {
      status: 500,
      payload: {
        error: raw,
        errorCategory: 'auth',
        guidance: 'Configure GEMINI_API_KEY in server environment secrets before calling AI endpoints.',
        retryable: false,
      },
    };
  }

  if (
    statusHint === 401 ||
    statusHint === 403 ||
    raw.includes('403') ||
    raw.includes('401') ||
    raw.includes('PERMISSION_DENIED') ||
    raw.includes('UNAUTHENTICATED') ||
    raw.includes('API_KEY_INVALID')
  ) {
    return {
      status: 403,
      payload: {
        error: 'Gemini API authentication failed.',
        errorCategory: 'auth',
        guidance: 'Verify your Gemini API key and project permissions in Settings > Secrets.',
        retryable: false,
      },
    };
  }

  if (
    lower.includes('quota') ||
    lower.includes('billing') ||
    lower.includes('limit: 0') ||
    lower.includes('exceeded your current quota') ||
    lower.includes('daily limit')
  ) {
    return {
      status: 429,
      payload: {
        error: 'AI model quota exhausted.',
        errorCategory: 'quota',
        guidance:
          'Your quota for the current model has been reached. Wait for quota reset, retry later, or switch to Gemini 3.1 Flash Lite.',
        suggestedModel: MODEL_FALLBACK,
        retryable: true,
        retryAfterSeconds: 30,
      },
    };
  }

  if (
    statusHint === 429 ||
    raw.includes('429') ||
    raw.includes('RESOURCE_EXHAUSTED') ||
    lower.includes('rate limit') ||
    lower.includes('too many requests')
  ) {
    return {
      status: 429,
      payload: {
        error: 'AI rate limit reached.',
        errorCategory: 'rate_limit',
        guidance:
          'Too many requests in a short window. Wait 10-15 seconds and retry, or switch to Gemini 3.1 Flash Lite for faster capacity.',
        suggestedModel: MODEL_FALLBACK,
        retryable: true,
        retryAfterSeconds: 12,
      },
    };
  }

  if (
    statusHint === 413 ||
    lower.includes('maximum number of tokens') ||
    lower.includes('token limit') ||
    lower.includes('context length') ||
    lower.includes('request payload size') ||
    lower.includes('input is too long')
  ) {
    return {
      status: 413,
      payload: {
        error: 'The combined prompt and project context exceeded the model request size limit.',
        errorCategory: 'payload_too_large',
        guidance:
          'Reduce attached file sizes or split the instruction into focused steps under 100,000 characters.',
        suggestedModel: CONFIGURED_FALLBACK_MODEL,
        retryable: false,
      },
    };
  }

  if (
    lower.includes('timed out') ||
    lower.includes('timeout') ||
    lower.includes('etimedout') ||
    lower.includes('deadline_exceeded') ||
    lower.includes('aborterror') ||
    lower.includes('aborted')
  ) {
    return {
      status: 504,
      payload: {
        error: 'AI request timed out while waiting for a response.',
        errorCategory: 'model_availability',
        guidance:
          'The selected model took too long to respond under load. Click Retry or switch to Gemini 3.1 Flash Lite for faster responses.',
        suggestedModel: CONFIGURED_FALLBACK_MODEL,
        retryable: true,
        retryAfterSeconds: 5,
      },
    };
  }

  if (
    statusHint === 503 ||
    statusHint === 502 ||
    statusHint === 504 ||
    statusHint === 404 ||
    raw.includes('503') ||
    raw.includes('502') ||
    raw.includes('504') ||
    raw.includes('404') ||
    raw.includes('UNAVAILABLE') ||
    raw.includes('NOT_FOUND') ||
    lower.includes('overloaded') ||
    lower.includes('high demand') ||
    lower.includes('model not found') ||
    lower.includes('temporarily unavailable') ||
    lower.includes('econnreset') ||
    lower.includes('fetch failed')
  ) {
    return {
      status: 503,
      payload: {
        error: 'The AI model is currently experiencing high demand or is temporarily unavailable.',
        errorCategory: 'model_availability',
        guidance:
          'Wait a few seconds and click Retry, or switch to Gemini 3.1 Flash Lite for higher availability.',
        suggestedModel: CONFIGURED_FALLBACK_MODEL,
        retryable: true,
        retryAfterSeconds: 8,
      },
    };
  }

  return {
    status: 500,
    payload: {
      error: 'The AI service encountered a temporary internal error.',
      errorCategory: 'server',
      guidance:
        'Retry in a few seconds or switch to Gemini 3.1 Flash Lite.',
      suggestedModel: CONFIGURED_FALLBACK_MODEL,
      retryable: true,
      retryAfterSeconds: 5,
    },
  };
}

function delayMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function computeBackoffMs(attempt: number): number {
  const base = 700 * Math.pow(2, attempt);
  const jitter = Math.floor(Math.random() * 250);
  return base + jitter;
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`${label} timed out after ${Math.round(timeoutMs / 1000)}s`));
    }, timeoutMs);

    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

function adaptConfigForModel(
  config: Record<string, unknown>,
  model: AiModelId
): Record<string, unknown> {
  if (model !== MODEL_FALLBACK) {
    return config;
  }
  const cloned = { ...config };
  if (cloned.thinkingConfig && typeof cloned.thinkingConfig === 'object') {
    cloned.thinkingConfig = { thinkingLevel: ThinkingLevel.LOW };
  }
  return cloned;
}

async function callGeminiWithResilience(
  ai: GoogleGenAI,
  params: {
    contents: string | Array<Record<string, unknown>>;
    config: Record<string, unknown>;
  },
  requestedModel?: AiModelId
) {
  const primaryModel = requestedModel ? sanitizeModel(requestedModel, CONFIGURED_PRIMARY_MODEL) : CONFIGURED_PRIMARY_MODEL;
  let lastError: unknown;
  let attemptCount = 0;
  const maxPrimaryAttempts = primaryModel === CONFIGURED_FALLBACK_MODEL ? 3 : 2;
  const contentCharLen =
    typeof params.contents === 'string'
      ? params.contents.length
      : JSON.stringify(params.contents).length;

  const timeoutMs =
    contentCharLen > 40_000
      ? 55_000
      : contentCharLen > 18_000
        ? 40_000
        : primaryModel === MODEL_FALLBACK
          ? 22_000
          : 24_000;

  for (let attempt = 0; attempt < maxPrimaryAttempts; attempt++) {
    attemptCount++;
    try {
      const response = await withTimeout(
        ai.models.generateContent({
          model: primaryModel,
          contents: params.contents,
          config: adaptConfigForModel(params.config, primaryModel),
        }),
        timeoutMs,
        `Gemini (${primaryModel})`
      );
      return { response, usedModel: primaryModel, fallbackUsed: false, attemptCount };
    } catch (err) {
      lastError = err;
      const errMsg = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
      const timedOut = errMsg.includes('timed out');
      const classified = parseAiError(err);
      const isTransient =
        classified.payload.errorCategory === 'rate_limit' ||
        classified.payload.errorCategory === 'model_availability' ||
        classified.payload.errorCategory === 'server';

      // If primary timed out once and we have a fallback model, skip waiting and fail over immediately
      if (timedOut && primaryModel !== CONFIGURED_FALLBACK_MODEL) {
        break;
      }

      if (!isTransient || attempt === maxPrimaryAttempts - 1) {
        break;
      }

      await delayMs(computeBackoffMs(attempt));
    }
  }

  const classifiedPrimary = parseAiError(lastError);
  const canFallback =
    primaryModel !== CONFIGURED_FALLBACK_MODEL &&
    (classifiedPrimary.payload.errorCategory === 'model_availability' ||
      classifiedPrimary.payload.errorCategory === 'rate_limit' ||
      classifiedPrimary.payload.errorCategory === 'quota' ||
      classifiedPrimary.payload.errorCategory === 'server');

  if (canFallback) {
    for (let fbAttempt = 0; fbAttempt < 2; fbAttempt++) {
      attemptCount++;
      try {
        const response = await withTimeout(
          ai.models.generateContent({
            model: CONFIGURED_FALLBACK_MODEL,
            contents: params.contents,
            config: adaptConfigForModel(params.config, CONFIGURED_FALLBACK_MODEL),
          }),
          Math.max(24_000, timeoutMs),
          `Gemini fallback (${CONFIGURED_FALLBACK_MODEL})`
        );
        return {
          response,
          usedModel: CONFIGURED_FALLBACK_MODEL,
          fallbackUsed: true,
          attemptCount,
        };
      } catch (fbErr) {
        lastError = fbErr;
        if (fbAttempt === 0) {
          await delayMs(computeBackoffMs(0));
        }
      }
    }
  }

  throw lastError;
}

interface PromptProcessingResult {
  effectivePrompt: string;
  info: {
    originalChars: number;
    estimatedTokens: number;
    measuredInputTokens?: number;
    strategy: 'direct' | 'chunked_synthesis';
    chunkCount: number;
    note: string;
  };
}

function splitPromptPreservingStructure(
  text: string,
  maxChunkChars = 16_000,
  overlapChars = 350
): string[] {
  if (text.length <= maxChunkChars) return [text];

  const chunks: string[] = [];
  let cursor = 0;

  while (cursor < text.length) {
    const targetEnd = Math.min(text.length, cursor + maxChunkChars);
    let splitAt = targetEnd;

    if (targetEnd < text.length) {
      // Prefer splitting on double-newline (section/paragraph boundary), then single newline
      const minSplit = cursor + Math.floor(maxChunkChars * 0.55);
      const dblNewline = text.lastIndexOf('\n\n', targetEnd);
      if (dblNewline >= minSplit) {
        splitAt = dblNewline + 2;
      } else {
        const singleNewline = text.lastIndexOf('\n', targetEnd);
        if (singleNewline >= minSplit) {
          splitAt = singleNewline + 1;
        }
      }
    }

    chunks.push(text.slice(cursor, splitAt));
    if (splitAt >= text.length) break;
    cursor = Math.max(cursor + 1, splitAt - overlapChars);
  }

  return chunks;
}

async function preparePromptForModel(
  ai: GoogleGenAI,
  rawPrompt: string,
  existingContextChars: number,
  preferredModel: AiModelId
): Promise<PromptProcessingResult> {
  const originalChars = rawPrompt.length;
  const estimatedTokens = Math.ceil(originalChars / 3.5);
  let measuredInputTokens: number | undefined;

  if (originalChars > DIRECT_PROMPT_THRESHOLD_CHARS) {
    try {
      const countRes = await withTimeout(
        ai.models.countTokens({
          model: preferredModel,
          contents: rawPrompt,
        }),
        4_500,
        'countTokens'
      );
      if (typeof countRes?.totalTokens === 'number') {
        measuredInputTokens = countRes.totalTokens;
      }
    } catch {
      // Fall back to deterministic char-based estimate if countTokens is unavailable
    }
  }

  const shouldUseDirect =
    originalChars <= DIRECT_PROMPT_THRESHOLD_CHARS &&
    originalChars + existingContextChars <= SAFE_SINGLE_REQUEST_TOTAL_CHARS;

  if (shouldUseDirect) {
    return {
      effectivePrompt: rawPrompt,
      info: {
        originalChars,
        estimatedTokens,
        measuredInputTokens,
        strategy: 'direct',
        chunkCount: 1,
        note: `Processed full ${originalChars.toLocaleString('en-US')}-character prompt directly in a single request.`,
      },
    };
  }

  // Structure-aware multi-chunk specification synthesis for large prompts (up to 100,000 chars)
  const chunks = splitPromptPreservingStructure(rawPrompt, 16_000, 350);
  const batchSize = 3;
  const distilledSections: string[] = [];

  for (let i = 0; i < chunks.length; i += batchSize) {
    const batch = chunks.slice(i, i + batchSize);
    const batchResults = await Promise.all(
      batch.map(async (chunk, idx) => {
        const chunkNum = i + idx + 1;
        try {
          const { response } = await callGeminiWithResilience(
            ai,
            {
              contents: `You are preparing Chunk ${chunkNum} of ${chunks.length} from a large user specification (${originalChars.toLocaleString('en-US')} total characters).
Extract ALL concrete technical requirements, features, UI sections, data models, API routes, file paths, code logic, constraints, formatting rules, and edge cases from this chunk WITHOUT omitting any instructions. Preserve exact symbol names, URLs, numbers, and code snippets where present.

--- CHUNK ${chunkNum}/${chunks.length} ---
${chunk}`,
              config: {
                thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
              },
            },
            CONFIGURED_FALLBACK_MODEL
          );
          const summaryText = (response.text || '').trim();
          return `### Section ${chunkNum}/${chunks.length} Requirements\n${
            summaryText || chunk.slice(0, 3500)
          }`;
        } catch {
          // If a distillation call fails, preserve bounded head/tail excerpts explicitly instead of failing silently
          return `### Section ${chunkNum}/${chunks.length} (Direct Excerpt)\n${chunk.slice(0, 2500)}\n...\n${chunk.slice(-1500)}`;
        }
      })
    );
    distilledSections.push(...batchResults);
  }

  const openingExcerpt = rawPrompt.slice(0, 3500);
  const closingExcerpt = originalChars > 7000 ? rawPrompt.slice(-3500) : '';

  const effectivePrompt = [
    `[LARGE PROMPT SYNTHESIS — Original length: ${originalChars.toLocaleString('en-US')} characters (~${(measuredInputTokens ?? estimatedTokens).toLocaleString('en-US')} tokens) across ${chunks.length} structured chunks]`,
    `--- OPENING INSTRUCTIONS (VERBATIM) ---\n${openingExcerpt}`,
    `--- SYNTHESIZED REQUIREMENTS FROM ALL ${chunks.length} CHUNKS ---\n${distilledSections.join('\n\n')}`,
    closingExcerpt ? `--- CLOSING INSTRUCTIONS (VERBATIM) ---\n${closingExcerpt}` : '',
  ]
    .filter(Boolean)
    .join('\n\n');

  return {
    effectivePrompt,
    info: {
      originalChars,
      estimatedTokens,
      measuredInputTokens,
      strategy: 'chunked_synthesis',
      chunkCount: chunks.length,
      note: `Synthesized ${originalChars.toLocaleString('en-US')} characters (~${(measuredInputTokens ?? estimatedTokens).toLocaleString('en-US')} tokens) across ${chunks.length} structure-preserving chunks plus verbatim opening/closing instructions.`,
    },
  };
}

function safeJsonParse<T>(rawText: string | undefined, fallbackMsg: string): T {
  if (!rawText) {
    throw new Error(fallbackMsg);
  }
  const cleaned = rawText
    .trim()
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/\s*```$/i, '');
  return JSON.parse(cleaned) as T;
}

const VALID_CATEGORIES = ['website', 'mobile_app', 'document', 'game', 'code', 'design'] as const;
type CategoryType = (typeof VALID_CATEGORIES)[number];

function sanitizeCategory(input: unknown): CategoryType | 'auto' {
  if (typeof input === 'string' && (VALID_CATEGORIES as readonly string[]).includes(input)) {
    return input as CategoryType;
  }
  return 'auto';
}

function formatAppConfigContext(rawConfig: unknown): string {
  if (!rawConfig || typeof rawConfig !== 'object') return '';
  const cfg = rawConfig as Record<string, unknown>;
  const archetype = typeof cfg.archetype === 'string' ? cfg.archetype : 'auto';
  const frontend = typeof cfg.frontend === 'string' ? cfg.frontend : 'auto';
  const backend = typeof cfg.backend === 'string' ? cfg.backend : 'auto';
  const database = typeof cfg.database === 'string' ? cfg.database : 'auto';
  const difficultyPreset = typeof cfg.difficultyPreset === 'string' ? cfg.difficultyPreset : '';
  const levelCount = typeof cfg.levelCount === 'number' && cfg.levelCount > 0 ? cfg.levelCount : 0;
  const tutorLanguage = typeof cfg.tutorLanguage === 'string' ? cfg.tutorLanguage : '';
  const examTrack = typeof cfg.examTrack === 'string' ? cfg.examTrack : '';
  const authFeatures = Array.isArray(cfg.authFeatures)
    ? cfg.authFeatures.map((v) => String(v)).filter(Boolean)
    : [];
  const apiIntegrations = Array.isArray(cfg.apiIntegrations)
    ? cfg.apiIntegrations.map((v) => String(v)).filter(Boolean)
    : [];

  const isAllDefault =
    archetype === 'auto' &&
    frontend === 'auto' &&
    backend === 'auto' &&
    database === 'auto' &&
    !difficultyPreset &&
    !levelCount &&
    !tutorLanguage &&
    !examTrack &&
    authFeatures.length === 0 &&
    apiIntegrations.length === 0;

  if (isAllDefault) return '';

  return [
    'Requested Platform Architecture & Domain Configuration:',
    `- App Archetype: ${archetype}`,
    `- Frontend Stack: ${frontend}`,
    `- Backend Engine: ${backend}`,
    `- Database Engine: ${database}`,
    ...(examTrack ? [`- Education Exam / Learning Track: ${examTrack}`] : []),
    ...(tutorLanguage ? [`- Primary Instruction / Tutor Language: ${tutorLanguage}`] : []),
    ...(difficultyPreset ? [`- Game Difficulty Preset: ${difficultyPreset}`] : []),
    ...(levelCount ? [`- Target Puzzle / Game Levels: ${levelCount}`] : []),
    `- Auth & Security Features: ${authFeatures.length > 0 ? authFeatures.join(', ') : 'standard'}`,
    `- External API Integrations: ${apiIntegrations.length > 0 ? apiIntegrations.join(', ') : 'none'}`,
  ].join('\n');
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '10mb' }));
  app.use((err: unknown, _req: Request, res: Response, next: (e?: unknown) => void) => {
    if (err && typeof err === 'object' && 'type' in err) {
      const errType = String((err as { type?: unknown }).type);
      if (errType === 'entity.too.large') {
        res.status(413).json({
          error: 'Request payload exceeds the 10MB server limit.',
          errorCategory: 'payload_too_large',
          guidance: 'Keep prompts under 100,000 characters and reduce large attached files.',
          retryable: false,
        });
        return;
      }
      if (errType === 'entity.parse.failed') {
        res.status(400).json({
          error: 'Malformed JSON payload sent to API.',
          errorCategory: 'validation',
          guidance: 'Verify request encoding and retry.',
          retryable: false,
        });
        return;
      }
    }
    next(err);
  });

  const emailAuthEngine = createEmailAuthEngine();
  app.use('/api/auth', emailAuthEngine.createRouter());

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true, service: 'forgeworks-api' });
  });

  app.get('/api/ai/status', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      apiKeyConfigured: Boolean(process.env.GEMINI_API_KEY),
      primaryModel: CONFIGURED_PRIMARY_MODEL,
      fallbackModel: CONFIGURED_FALLBACK_MODEL,
      supportedModels: ALLOWED_MODELS,
      maxPromptChars: MAX_PROMPT_CHARS,
      directPromptThresholdChars: DIRECT_PROMPT_THRESHOLD_CHARS,
    });
  });

  // 1. Plan, Requirement Understanding & Modular App Architecture endpoint
  app.post('/api/ai/plan', async (req: Request, res: Response) => {
    try {
      const prompt = typeof req.body?.prompt === 'string' ? req.body.prompt : '';
      const requestedCategory = sanitizeCategory(req.body?.category);
      const uploadedFileNames = Array.isArray(req.body?.uploadedFiles)
        ? req.body.uploadedFiles.map((f: { path?: string }) => String(f.path || '')).slice(0, 20)
        : [];

      if (!prompt.trim() || prompt.length > MAX_PROMPT_CHARS) {
        res.status(400).json({
          error: !prompt.trim()
            ? 'Prompt is required.'
            : `Prompt exceeds the 100,000-character limit (received ${prompt.length.toLocaleString('en-US')} characters).`,
          errorCategory: 'validation',
          guidance: 'Enter a prompt between 1 and 100,000 characters.',
          retryable: false,
        });
        return;
      }

      const preferredModel = sanitizeModel(req.body?.model);
      const appConfigContext = formatAppConfigContext(req.body?.appConfig);
      const ai = getAiClient();
      const prepared = await preparePromptForModel(ai, prompt, 0, preferredModel);
      const { response } = await callGeminiWithResilience(
        ai,
        {
          contents: `User Request:
${prepared.effectivePrompt}
Selected Category Hint: ${requestedCategory}
${appConfigContext ? `\n${appConfigContext}` : ''}
Uploaded Context Files: ${uploadedFileNames.length > 0 ? uploadedFileNames.join(', ') : 'None'}

Analyze this request as a principal full-stack software architect, mobile engineer, database architect, and product designer.
Extract complete requirements and produce an autonomous modular build plan:
1. Best category from: website, mobile_app, document, game, code, design.
   - CRITICAL CATEGORY RULE: Choose "mobile_app" ONLY when the user explicitly requests Android, iOS, APK, IPA, Flutter, React Native, Kotlin, or Swift mobile apps. For any general "Application", "Platform", "Portal", "Dashboard", "SaaS", or "Exam Preparation Application" without explicit mobile OS/framework keywords, choose "website" (HTML5/CSS3/Vanilla JS frontend + Node.js/Express backend + SQL database) so it launches live immediately in the interactive browser preview ("index.html").
2. Recommended full-stack technology stack (frontend, backend, database, auth, AI/external integrations).
   - CRITICAL AI STACK RULE: All AI features (AI Tutor, Doubt Solver, Chatbot, Content Analyzer) MUST use ForgeWorks' built-in Gemini AI endpoint ("POST /api/ai/tutor" powered by @google/genai), NEVER OpenAI or external third-party LLM APIs.
3. Complete structured "requirements":
   - appSummary, appCategory, targetAudience[], roles[] (e.g., ["Student", "Admin"] or ["Customer", "Merchant"]), screens[] (every required screen/page), frontendTech, backendTech, databaseEngine, apisRequired[] (every REST route or external API), aiFeatures[].
   - If the request involves Government Exams / Competitive Exams / Education (SSC, Banking, Railway, UPSC, etc.), ALSO populate examPatterns[] with realistic exam name, durationMinutes, totalQuestions, marksPerQuestion, negativeMarking, and subjects[].
4. Structured "modules" array: Break complex applications into 5-7 explicit buildable modules with numbered order (number: 1..N), concise id, title, description, targetFiles[] (within clean <= 22 total workspace files), and initial status "pending".
   - For "website" full-stack apps, ALWAYS target browser-runnable vanilla HTML/CSS/JS paths ("index.html", "styles.css", "app.js", "js/*.js") rather than React Native "src/screens/*.js" paths!
   - Example modules for Full-Stack / Exam Web Apps:
     1) Database Schema & Seed Data (database/schema.sql, database/seed.sql)
     2) Backend REST API & Auth (backend/server.js, backend/package.json, fullstack-manifest.json)
     3) Frontend Shell, Navigation & Student/User Auth (index.html, styles.css, app.js)
     4) Core Curriculum, GK & Current Affairs Modules (education-manifest.json, js/syllabus-gk.js)
     5) Interactive Practice, PYQs, Mock Tests & Analytics (js/exam-engine.js)
     6) AI Personal Tutor, Study Planner & Printable PDF Notes (js/tutor-planner.js)
     7) Admin CRUD Dashboard & Automated Unit Tests (js/admin-dashboard.js, tests/app.test.js)
5. Set needsClarification=true ONLY if genuinely ambiguous (like "build an app" with zero details). For detailed prompts, set needsClarification=false and output the complete modular plan!
6. Provide a 3-5 stage autonomous build summary in "stages" plus "honestNotes" about native SDK/secret boundaries.`,
          config: {
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                category: {
                  type: Type.STRING,
                  enum: ['website', 'mobile_app', 'document', 'game', 'code', 'design'],
                },
                recommendedTechStack: { type: Type.STRING },
                needsClarification: { type: Type.BOOLEAN },
                reasoning: { type: Type.STRING },
                requirements: {
                  type: Type.OBJECT,
                  properties: {
                    appSummary: { type: Type.STRING },
                    appCategory: { type: Type.STRING },
                    targetAudience: { type: Type.ARRAY, items: { type: Type.STRING } },
                    roles: { type: Type.ARRAY, items: { type: Type.STRING } },
                    screens: { type: Type.ARRAY, items: { type: Type.STRING } },
                    frontendTech: { type: Type.STRING },
                    backendTech: { type: Type.STRING },
                    databaseEngine: { type: Type.STRING },
                    apisRequired: { type: Type.ARRAY, items: { type: Type.STRING } },
                    aiFeatures: { type: Type.ARRAY, items: { type: Type.STRING } },
                    examPatterns: {
                      type: Type.ARRAY,
                      items: {
                        type: Type.OBJECT,
                        properties: {
                          examName: { type: Type.STRING },
                          durationMinutes: { type: Type.INTEGER },
                          totalQuestions: { type: Type.INTEGER },
                          marksPerQuestion: { type: Type.NUMBER },
                          negativeMarking: { type: Type.NUMBER },
                          subjects: { type: Type.ARRAY, items: { type: Type.STRING } },
                        },
                        required: [
                          'examName',
                          'durationMinutes',
                          'totalQuestions',
                          'marksPerQuestion',
                          'negativeMarking',
                          'subjects',
                        ],
                      },
                    },
                  },
                  required: [
                    'appSummary',
                    'appCategory',
                    'targetAudience',
                    'roles',
                    'screens',
                    'frontendTech',
                    'backendTech',
                    'databaseEngine',
                    'apisRequired',
                    'aiFeatures',
                  ],
                },
                modules: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      id: { type: Type.STRING },
                      number: { type: Type.INTEGER },
                      title: { type: Type.STRING },
                      description: { type: Type.STRING },
                      targetFiles: { type: Type.ARRAY, items: { type: Type.STRING } },
                      status: {
                        type: Type.STRING,
                        enum: ['pending', 'building', 'completed', 'verified', 'failed'],
                      },
                    },
                    required: ['id', 'number', 'title', 'description', 'targetFiles', 'status'],
                  },
                },
                questions: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      id: { type: Type.STRING },
                      question: { type: Type.STRING },
                      options: { type: Type.ARRAY, items: { type: Type.STRING } },
                    },
                    required: ['id', 'question', 'options'],
                  },
                },
                stages: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      id: { type: Type.STRING },
                      title: { type: Type.STRING },
                      description: { type: Type.STRING },
                      status: { type: Type.STRING, enum: ['pending', 'in_progress', 'done'] },
                    },
                    required: ['id', 'title', 'description', 'status'],
                  },
                },
                honestNotes: { type: Type.STRING },
              },
              required: [
                'category',
                'recommendedTechStack',
                'needsClarification',
                'reasoning',
                'requirements',
                'modules',
                'questions',
                'stages',
                'honestNotes',
              ],
            },
          },
        },
        preferredModel
      );

      const parsed = safeJsonParse<Record<string, unknown>>(
        response.text,
        'AI returned an empty plan response.'
      );
      res.json({ ...parsed, promptProcessing: prepared.info });
    } catch (error) {
      const parsedErr = parseAiError(error);
      res.status(parsedErr.status).json(parsedErr.payload);
    }
  });

  // 2. Full Project Generation & Iterative Modification endpoint
  app.post('/api/ai/generate', async (req: Request, res: Response) => {
    try {
      const prompt = typeof req.body?.prompt === 'string' ? req.body.prompt : '';
      const categoryHint = sanitizeCategory(req.body?.category);
      const answers =
        req.body?.clarificationAnswers && typeof req.body.clarificationAnswers === 'object'
          ? JSON.stringify(req.body.clarificationAnswers)
          : '';
      const existingFiles = Array.isArray(req.body?.existingFiles)
        ? req.body.existingFiles
            .slice(0, 20)
            .map((f: { path?: string; language?: string; content?: string }) => ({
              path: String(f.path || ''),
              language: String(f.language || 'plaintext'),
              content: String(f.content || '').slice(0, 40000),
            }))
        : [];
      const mode = existingFiles.length > 0 ? 'modify' : 'create';

      if (!prompt.trim() || prompt.length > MAX_PROMPT_CHARS) {
        res.status(400).json({
          error: !prompt.trim()
            ? 'Prompt is required.'
            : `Prompt exceeds the 100,000-character limit (received ${prompt.length.toLocaleString('en-US')} characters).`,
          errorCategory: 'validation',
          guidance: 'Enter a prompt between 1 and 100,000 characters.',
          retryable: false,
        });
        return;
      }

      const systemInstruction = `You are ForgeWorks, an expert full-stack software engineer, UI/UX designer, mobile developer, technical writer, and 2D/3D game engineer.
Your job is to generate COMPLETE, FUNCTIONAL, TESTABLE digital products with zero placeholder stubs, zero TODO comments, and zero broken external image URLs (never use unsplash.com or picsum.photos; use crisp inline SVG graphics, CSS gradients, or procedural canvas/Three.js textures instead).

CATEGORY RULES (Keep total generated files <= 22 per project so every file persists cleanly):
1. "website":
   - THREE MODES inside "website":
     MODE A — Storefront / Marketing Website (e.g., Online Retail Store, Portfolio, Restaurant, Agency, Marketplace, Landing Page, Blog, or when editing an existing storefront.json):
       * Generate BOTH:
         a) "storefront.json": Valid JSON matching:
            {
              "version": 1,
              "siteType": "business" | "portfolio" | "ecommerce" | "educational" | "blog" | "landing" | "saas" | "restaurant" | "agency" | "marketplace",
              "brandName": string, "tagline": string,
              "theme": { "primaryColor": string, "accentColor": string, "backgroundColor": "#FAF9F6", "surfaceColor": "#FFFFFF", "textColor": "#0F172A", "displayFont": "Plus Jakarta Sans" | "Playfair Display" | "Space Grotesk" | "Instrument Serif", "bodyFont": "Inter" | "DM Sans" | "IBM Plex Sans", "galleryLayout": "grid-3" | "grid-4" | "editorial" },
              "navigation": [{ "label": "Home", "page": "home" }, { "label": "Shop", "page": "catalog" }, { "label": "Wishlist", "page": "wishlist" }, { "label": "Orders", "page": "orders" }, { "label": "Account", "page": "account" }, { "label": "Contact", "page": "contact" }, { "label": "Admin", "page": "admin" }],
              "sections": [{ "id": string, "type": "hero" | "featured" | "catalog" | "features" | "story" | "testimonials" | "faq" | "contact" | "custom", "title": string, "subtitle": string, "body": string, "ctaLabel": string, "ctaTarget": string, "visible": true, "columns": 3, "imageUrl": "fashion_hero" | "workspace" | "ecommerce", "items": [{ "id": string, "title": string, "description": string, "meta": string }] }],
              "storeConfig": { "currency": "USD" | "INR" | "EUR" | "GBP", "currencySymbol": "$" | "₹" | "€" | "£", "taxRatePercent": number, "flatShippingRate": number, "freeShippingThreshold": number, "stripeEnabled": true, "razorpayEnabled": true, "codEnabled": true, "contactEmail": string, "supportPhone": string, "address": string },
              "products": [6+ realistic products with id, title, slug, description, category, price, discountPrice, stock, sku, featured, rating, reviewCount, variations, imageUrl ("jacket" | "sneaker" | "watch" | "skincare" | "fashion_hero" | "workspace" | "ecommerce"), seoTitle, seoDescription, seoKeywords],
              "coupons": [{ "id": string, "code": string, "discountType": "percent" | "fixed", "value": number, "minOrderAmount": number, "active": true }],
              "reviews": [{ "id": string, "productId": string, "authorName": string, "rating": 5, "comment": string, "verifiedPurchase": true, "createdAt": string }]
            }
         b) Standalone multi-file web code: "index.html", "styles.css", "app.js", "README.md".
       * If backend/database architecture is ALSO requested for a store, ALSO include "fullstack-manifest.json", "backend/server.js", "database/schema.sql", and "tests/app.test.js".

     MODE B — Full-Stack Web Application / PWA / SaaS / Booking / Banking Demo / Social / Productivity / Utility / AI-Powered App (when prompt or appConfig asks for a full-stack app, backend API, database, authentication, SaaS dashboard, booking system, banking-style demo, social feed, or PWA rather than a retail store):
       * Do NOT emit "storefront.json". Instead generate a COMPLETE full-stack application with:
         a) Interactive runnable browser frontend: "index.html", "styles.css", "app.js" (and modular "js/*.js" files if complex, loaded BEFORE "app.js" via <script src="js/..."></script>). Must include multi-screen navigation, interactive forms with client+server validation, loading/empty/error states, user dashboard, settings/profile, role/auth login/register views, and ZERO dead buttons! Frontend calls real /api/* endpoints AND uses a clean localStorage persistence adapter ONLY when /api/* is unavailable inside a standalone about:srcdoc preview (clearly showing "Preview Mode" vs "Live Backend"). Include "manifest.webmanifest" + "sw.js" if PWA is requested.
         b) Real backend API ("backend/server.js" + "backend/package.json" for Node.js/Express, OR "backend/main.py" + "backend/requirements.txt" if Python/FastAPI is requested) plus "backend/.env.example". Backend MUST use crypto.scryptSync / pbkdf2 password hashing, HMAC/token auth middleware, RBAC checks, strict input validation, parameterized queries ($1 or ? — NEVER template-string SQL interpolation like \`SELECT ... \${var}\`), /api/health route, and NEVER hardcode secrets.
         c) Real database schema, migrations & seed data ("database/schema.sql", "database/seed.sql", or "firestore.rules" + "firebase-blueprint.json" when Firebase is chosen).
         d) "fullstack-manifest.json": Valid JSON strictly matching:
            {
              "appType": string,
              "frontend": string,
              "backend": string,
              "database": string,
              "authMethods": string[],
              "integrations": string[],
              "endpoints": [{ "method": string, "path": string, "description": string, "authRequired": boolean }],
              "tables": [{ "name": string, "fields": string[], "relationships": string[] }],
              "envVars": string[]
            }
         e) Standalone runnable unit test file using ONLY built-in stdlib ("tests/app.test.js" using only node:assert/node:crypto — NO express/vitest/jest imports; OR "tests/test_app.py" using only Python unittest — NO pytest/fastapi imports) so our verification runner executes real passing unit tests.
         f) "README.md" + deployment config ("vercel.json" or "Dockerfile").

     MODE C — AI Education, Government Exam Prep & Learning Platform (for SSC CGL/CHSL, Banking IBPS/SBI PO, UPSC CSE, Railway RRB NTPC, State Govt Exams, Online Learning, AI Tutor, School/College, Quiz & Practice, Language Learning, Mathematics, Coding Education, or Online Courses):
       * NEVER emit "storefront.json". Emit a COMPLETE, PRODUCTION-GRADE modular education & exam preparation app with:
         a) "education-manifest.json": Valid JSON matching:
            {
              "appName": string,
              "examTrack": string,
              "targetLevel": "Beginner to Advanced",
              "supportedExams": string[] (e.g. ["SSC CGL", "Banking IBPS PO", "Railway RRB NTPC"]),
              "examPatterns": [{ "examName": string, "durationMinutes": number, "totalQuestions": number, "marksPerQuestion": number, "negativeMarking": number, "subjects": string[] }],
              "subjects": [{ "id": string, "name": string, "chapters": [{ "id": string, "title": string, "level": "beginner" | "intermediate" | "advanced", "summary": string }] }],
              "features": string[],
              "hasAiTutor": true,
              "hasMockExams": true,
              "hasStudyPlanner": true,
              "hasGkAndCurrentAffairs": true,
              "hasPyqs": true,
              "hasAdminDashboard": true,
              "hasPdfNotes": true
            }
         b) Complete interactive modular frontend ("index.html", "styles.css", "app.js" plus modular JS data/feature scripts if helpful — keep ALL local <script src="..."> in "index.html" matching real workspace files!) covering ALL required modules with ZERO dead buttons:
            - Exam Switcher & Configurable Exam Pattern Manager (switch between SSC, Banking, Railway, UPSC or custom exam patterns with section breakdown & negative marking)
            - Student Dashboard & Performance Analytics (overall readiness %, study streak, accuracy breakdown chart via inline SVG/Canvas, weak-topic alerts)
            - Complete Subjects -> Chapters -> Topics Explorer with Beginner, Intermediate, and Advanced lessons + worked formulas/examples (items A, B, C)
            - Static General Knowledge (GK) Encyclopedia (Polity, History, Geography, Economy, General Science) & Daily Current Affairs Feed (date filter, category filter, bookmarks, quick CA quiz) (items F, G)
            - Topic-wise Practice Questions + Previous Year Questions (PYQs) Archive with Exam / Year / Tier filter & step-by-step solutions (items H, I)
            - Timed Mock Test Runner (countdown timer, positive & configurable negative marking, question palette with Answered/Marked/Not Visited states, instant scorecard & answer review) (items J, K)
            - AI Personal Tutor & Doubt Solver panel (multi-turn Q&A + language selector + wired to POST /api/ai/tutor powered by Gemini with structured step-by-step fallback if run outside proxy — NEVER reference OpenAI) (items D, E)
            - Personalized Study Planner (editable weekly schedule persisted cleanly) & Printable PDF Study Materials (chapter-wise clean study sheets + Print/Download Note button via window.print() / Blob download) (items L, O)
            - Full Role-Switched Admin Dashboard (add/edit/delete Subjects, Practice Questions, PYQs, Daily Current Affairs items, Mock Tests, and Notices — immediately reflected in Student views!) (item N)
         c) Full-stack layer: "fullstack-manifest.json", "backend/server.js" (Express with crypto.scryptSync/HMAC auth, input validation, parameterized SQL, routes for /api/health, /api/auth/register, /api/auth/login, /api/exams, /api/subjects, /api/gk, /api/current-affairs, /api/questions, /api/pyqs, /api/tests/submit, /api/progress, /api/study-plan, /api/tutor/ask, /api/admin/*), "backend/package.json", "backend/.env.example", "database/schema.sql" (users, exams, subjects, chapters, gk_topics, current_affairs, questions, pyqs, test_attempts, study_plans, user_progress), "database/seed.sql", "tests/app.test.js" (stdlib-only node:assert tests verifying scoring, negative marking, password hashing, and exam pattern validation!), and "README.md".
         d) JAVASCRIPT FORMAT RULE: Write plain browser-compatible JavaScript (NO JSX in .js files, and NO ES module "import"/"export" keywords inside classic <script src="..."> browser files — attach shared helpers onto window.AppModules cleanly).
   - "entryPreviewFile" MUST be "index.html".

2. "mobile_app":
   - Generate ALL of:
     a) "preview/app-simulator.html": A complete, touch-interactive mobile application simulator (login/signup/OTP flow, bottom navigation tabs, interactive multi-screen dashboard & settings, form submission, loading/error states; if educational mobile app is requested, include Syllabus, Quiz Runner, AI Tutor chat & Progress Dashboard!) so the user can test the app live in our Android/iOS device frame.
     b) Native/Cross-platform mobile source files matching the requested stack:
        - If Flutter requested: "lib/main.dart", "pubspec.yaml", "android/app/build.gradle", "ios/Runner/Info.plist".
        - If React Native requested: "App.tsx", "package.json", "android/app/build.gradle", "ios/ContentView.swift".
        - Default Android/iOS native: "android/app/src/main/java/com/forgeapp/MainActivity.kt" (real Jetpack Compose), "android/app/src/main/AndroidManifest.xml", "android/app/build.gradle.kts", "ios/ContentView.swift" (SwiftUI).
     c) If backend/database/auth is applicable, include "fullstack-manifest.json" (with "mobileConfig": { "appName": string, "applicationId": string, "versionName": "1.0.0", "versionCode": 1, "framework": string }), "backend/server.js" (or "backend/main.py"), "database/schema.sql", "tests/app.test.js" (stdlib-only), and "README_BUILD.md" with exact Gradle/Flutter/Xcode build commands. (Also include "education-manifest.json" if educational!)
   - "entryPreviewFile" MUST be "preview/app-simulator.html".

3. "document":
   - Generate:
     a) "document.json": A valid JSON string conforming strictly to:
        {
          "title": string,
          "subtitle": string,
          "author": string,
          "date": string,
          "documentType": string (e.g. "Executive Business Report", "Resume", "Proposal", "Ebook", "Presentation Deck", "Spreadsheet Workbook"),
          "templateKind"?: "report" | "resume" | "letter" | "educational" | "presentation" | "spreadsheet",
          "accentColor": string (hex color like "#1D4ED8"),
          "targetPages": number (if the user asked for 50 pages, set 50 and include 10-14 deep initial chapters; note in summary/limitations that additional chapters can be appended via the Expand Document button),
          "sections": [
            {
              "id": string,
              "heading": string,
              "level": 1 | 2 | 3,
              "paragraphs": string[],
              "bullets"?: string[],
              "table"?: { "headers": string[], "rows": string[][] },
              "chart"?: { "title": string, "type": "bar" | "line" | "pie", "labels": string[], "values": number[], "unit"?: string },
              "callout"?: string
            }
          ],
          "slides"?: [ (POPULATE when user asks for slides/deck/presentation)
            {
              "id": string,
              "title": string,
              "subtitle"?: string,
              "layout": "title" | "content" | "two_column" | "metrics",
              "bullets": string[],
              "speakerNotes"?: string,
              "metricCards"?: [{ "label": string, "value": string }]
            }
          ],
          "sheets"?: [ (POPULATE when user asks for Excel/spreadsheet/financial model/CSV workbook)
            {
              "id": string,
              "name": string,
              "columns": string[],
              "rows": (string | number)[][]
            }
          ]
        }
     b) "document.md": Clean Markdown version of the document.
   - "entryPreviewFile" MUST be "document.json".
   - Make content thorough, data-rich, and executive-ready with real tables and chart datasets.

4. "game":
   - Generate a COMPLETE, playable browser game with:
     a) "game-manifest.json": Valid JSON strictly matching:
        {
          "title": string,
          "dimension": "2d" | "3d",
          "genre": string (e.g., "Number Puzzle", "Sudoku", "Memory Match", "Word Puzzle", "3D Adventure", "2D Platformer", "Arcade"),
          "engine": "Canvas 2D" | "Phaser 3" | "Three.js WebGL",
          "themePalette": { "background": string, "primary": string, "accent": string },
          "difficulty": "easy" | "medium" | "hard" | "expert",
          "totalLevels": number (set to 50 or 100 or exact count requested by user!),
          "controlsSummary": string,
          "hasSoundFx": true,
          "hasTimer": true,
          "hasHints": true,
          "levels": [8-12 representative starter/milestone GameLevelSpec objects with levelNumber, title, difficulty ("easy"|"medium"|"hard"|"expert"), timeLimitSeconds, targetScore, seedOrLayout, hintText]
        }
     b) Playable browser game files: "index.html", "styles.css", "game.js", "README.md".
        - IMPORTANT GAME ARCHITECTURE RULES (apply to ALL games):
          * Implement clean finite state machine ('TITLE_MENU' | 'PLAYING' | 'PAUSED' | 'ROUND_SUMMARY' | 'GAME_OVER'), instant Restart button without page reload, persistent high scores/unlocked levels in localStorage, synthesized Web Audio API sound effects (with a Mute toggle — ZERO broken external .mp3/.wav links), and expose read-only state via window.__GAME_STATE__ = () => ({ state, level, score, difficulty }).
          * For PUZZLE & BRAIN GAMES (Number Puzzles, Logic Grids, Math Puzzles, Sudoku, Memory, Word, Matching, Quiz):
            - If 50, 100, or N levels are requested, write a clean DETERMINISTIC PROCEDURAL LEVEL GENERATOR function generateLevel(levelNum, difficulty) inside "game.js" so ALL 50 or 100 levels are genuinely solvable, progressively challenging, and playable immediately without bloating JSON!
            - MUST include: Level Selector (browse unlocked or practice any level 1..totalLevels), Difficulty Selector ("Easy" | "Medium" | "Hard" | "Expert"), Countdown Timer, Score & Streak counter, Reveal Hint button, Reset Level button, Next Level transition modal, and accessible >=44px clickable/keyboard tile targets.
          * For 2D ARCADE / PLATFORMER / SNAKE / TIC-TAC-TOE / PHASER GAMES:
            - Use HTML5 Canvas 2D (or Phaser 3 via <script src="https://cdn.jsdelivr.net/npm/phaser@3.80.1/dist/phaser.min.js"></script> in index.html BEFORE game.js) with 60fps delta-time loop, collision detection, particle feedback, keyboard (WASD/Arrows/Space) + mobile touch buttons.
          * For 3D GAMES (3D Puzzle, 3D Educational, 3D Adventure, 3D Racing, 3D Interactive Learning):
            - Load Three.js via <script src="https://unpkg.com/three@0.160.0/build/three.min.js"></script> in index.html BEFORE <script src="game.js"></script>. Build PBR MeshStandardMaterial geometry, Three-Point Lighting (Ambient + Key Directional + Rim), smooth lerp camera, HUD overlay, WebGL context-loss recovery listener ('webglcontextlost'), keyboard + touch controls, and Restart button.
            - If Unity or Godot scripts are requested, ALSO include "unity/GameController.cs" or "godot/PlayerController.gd" alongside the playable Three.js browser build.
          * Include "tests/app.test.js" (stdlib-only unit tests verifying level generation/scoring determinism!) when generating multi-level puzzle or logic games.
   - "entryPreviewFile" MUST be "index.html".

5. "code":
   - Support all major languages and stacks (Python, HTML5, CSS3, JavaScript, TypeScript, React, Next.js, Node.js, Java, C, C++, C#, PHP, Ruby, Go, Rust, Kotlin, Swift, Dart, Flutter, React Native, SQL, R, MATLAB, Shell/Bash, Solidity, Lua, Assembly).
   - Generate complete, modular, runnable multi-file project structures for Websites, Web Apps, APIs, Database Systems, Desktop Apps, Mobile Apps, Automation Scripts, or Algorithms—plus a "README.md" explaining architecture, dependencies, run commands, and tests. If web-runnable, include an "index.html" test harness; otherwise set "entryPreviewFile" to the main source file path.

6. "design":
   - Generate:
     a) "design-system.json": A valid JSON string conforming strictly to:
        {
          "brandName": string,
          "styleDirection": string,
          "displayFont": string,
          "bodyFont": string,
          "palette": [{ "name": string, "hex": string, "role": string }],
          "assets": [
            {
              "id": string,
              "name": string,
              "kind": "logo" | "banner" | "icon_set" | "illustration",
              "filePath": string,
              "description": string,
              "svg": string (complete valid <svg xmlns="http://www.w3.org/2000/svg" viewBox="...">...</svg> markup with rich vector shapes, typography/paths, and cohesive palette colors)
            }
          ]
        }
     b) Matching individual ".svg" files (e.g. "assets/logo.svg", "assets/banner.svg", "assets/icon-set.svg", "assets/illustration.svg") and a "preview.html" UI component specimen page.
   - "entryPreviewFile" MUST be "design-system.json".

Always verify every file is syntactically valid, complete, and consistent across references. Return honest "limitations" (e.g., browser sandbox constraints, native SDK build requirements, or API keys needed for external services).`;

      const existingFilesText = existingFiles
        .map((f: { path: string; language: string; content: string }) => `--- ${f.path} (${f.language}) ---\n${f.content}`)
        .join('\n\n');
      const preferredModel = sanitizeModel(req.body?.model);
      const appConfigContext = formatAppConfigContext(req.body?.appConfig);
      const ai = getAiClient();
      const prepared = await preparePromptForModel(
        ai,
        prompt,
        existingFilesText.length,
        preferredModel
      );

      const userMessage =
        mode === 'modify'
          ? `Mode: MODIFY EXISTING PROJECT
Category Hint: ${categoryHint}
${appConfigContext ? `${appConfigContext}\n` : ''}Modification Instruction:
${prepared.effectivePrompt}
${answers ? `Clarification Answers: ${answers}` : ''}

Current Project Files:
${existingFilesText}

Return the complete updated project file set (preserving untouched files and updating/adding modified files cleanly, <= 22 files total).`
          : `Mode: CREATE NEW PROJECT
Category Hint: ${categoryHint}
${appConfigContext ? `${appConfigContext}\n` : ''}User Prompt:
${prepared.effectivePrompt}
${answers ? `Clarification Answers: ${answers}` : ''}

Build the complete project now (<= 22 files total).`;

      const { response } = await callGeminiWithResilience(
        ai,
        {
          contents: userMessage,
          config: {
            systemInstruction,
            thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM },
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                title: { type: Type.STRING },
                category: {
                  type: Type.STRING,
                  enum: ['website', 'mobile_app', 'document', 'game', 'code', 'design'],
                },
                techStack: { type: Type.STRING },
                summary: { type: Type.STRING },
                entryPreviewFile: { type: Type.STRING },
                files: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      path: { type: Type.STRING },
                      language: { type: Type.STRING },
                      content: { type: Type.STRING },
                    },
                    required: ['path', 'language', 'content'],
                  },
                },
                buildAndDeployNotes: { type: Type.STRING },
                limitations: { type: Type.STRING },
              },
              required: [
                'title',
                'category',
                'techStack',
                'summary',
                'entryPreviewFile',
                'files',
                'buildAndDeployNotes',
                'limitations',
              ],
            },
          },
        },
        preferredModel
      );

      const generated = safeJsonParse<{
        title: string;
        category: CategoryType;
        techStack: string;
        summary: string;
        entryPreviewFile: string;
        files: Array<{ path: string; language: string; content: string }>;
        buildAndDeployNotes: string;
        limitations: string;
      }>(response.text, 'AI returned an empty project payload.');

      if (!Array.isArray(generated.files) || generated.files.length === 0) {
        res.status(500).json({ error: 'AI generation produced no files. Please try again with a more specific prompt.' });
        return;
      }

      res.json({ ...generated, promptProcessing: prepared.info });
    } catch (error) {
      const parsedErr = parseAiError(error);
      res.status(parsedErr.status).json(parsedErr.payload);
    }
  });

  // 2A. Surgical Diff Modification endpoint (returns only changed/added files + deletedPaths)
  app.post('/api/ai/modify', async (req: Request, res: Response) => {
    try {
      const prompt = typeof req.body?.prompt === 'string' ? req.body.prompt : '';
      const category = sanitizeCategory(req.body?.category);
      const entryPreviewFile =
        typeof req.body?.entryPreviewFile === 'string' ? req.body.entryPreviewFile : 'index.html';
      const existingFiles: Array<{ path: string; language: string; content: string }> = Array.isArray(
        req.body?.existingFiles
      )
        ? req.body.existingFiles
            .slice(0, 35)
            .map((f: { path?: string; language?: string; content?: string }) => ({
              path: String(f.path || ''),
              language: String(f.language || 'plaintext'),
              content: String(f.content || '').slice(0, 40000),
            }))
        : [];

      if (!prompt.trim() || prompt.length > MAX_PROMPT_CHARS) {
        res.status(400).json({
          error: !prompt.trim()
            ? 'Modification instruction is required.'
            : `Prompt exceeds the 100,000-character limit (received ${prompt.length.toLocaleString('en-US')} characters).`,
          errorCategory: 'validation',
          guidance: 'Enter a modification instruction between 1 and 100,000 characters.',
          retryable: false,
        });
        return;
      }

      if (existingFiles.length === 0) {
        res.status(400).json({
          error: 'Existing project files are required for surgical modification.',
          errorCategory: 'validation',
          retryable: false,
        });
        return;
      }

      const fileIndex = existingFiles
        .map((f) => `- ${f.path} (${f.language}, ${f.content.length} chars)`)
        .join('\n');
      const existingContext = existingFiles
        .map((f) => `--- ${f.path} (${f.language}) ---\n${f.content}`)
        .join('\n\n');

      const preferredModel = sanitizeModel(req.body?.model);
      const ai = getAiClient();
      const prepared = await preparePromptForModel(ai, prompt, existingContext.length, preferredModel);

      const { response } = await callGeminiWithResilience(
        ai,
        {
          contents: `You are performing a SURGICAL DIFF EDIT on an existing ForgeWorks "${category}" project (entryPreviewFile: ${entryPreviewFile}).

Workspace File Index:
${fileIndex}

Modification Instruction:
${prepared.effectivePrompt}

Current Project Files:
${existingContext}

SURGICAL EDIT RULES:
1. ONLY return files in "updatedFiles" that you actually modified or newly created. Do NOT repeat untouched files in "updatedFiles".
2. Every file in "updatedFiles" MUST contain the COMPLETE updated file content (never ellipses or "...rest unchanged...").
3. If an existing file should be removed, list its exact path in "deletedPaths" (otherwise return []).
4. Preserve existing storefront.json / document.json / design-system.json / game-manifest.json schemas if present, keeping HTML/CSS/JS references consistent across files.
5. Never introduce unsplash.com or picsum.photos URLs, hardcoded secrets, or TODO stubs.`,
          config: {
            thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM },
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                summary: { type: Type.STRING },
                title: { type: Type.STRING },
                entryPreviewFile: { type: Type.STRING },
                updatedFiles: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      path: { type: Type.STRING },
                      language: { type: Type.STRING },
                      content: { type: Type.STRING },
                    },
                    required: ['path', 'language', 'content'],
                  },
                },
                deletedPaths: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                },
              },
              required: ['summary', 'updatedFiles', 'deletedPaths'],
            },
          },
        },
        preferredModel
      );

      const parsed = safeJsonParse<{
        summary: string;
        title?: string;
        entryPreviewFile?: string;
        updatedFiles: Array<{ path: string; language: string; content: string }>;
        deletedPaths: string[];
      }>(response.text, 'AI returned an empty modification patch.');

      res.json({
        mode: 'surgical_patch',
        summary: parsed.summary || 'Applied surgical modifications.',
        ...(parsed.title ? { title: parsed.title } : {}),
        ...(parsed.entryPreviewFile ? { entryPreviewFile: parsed.entryPreviewFile } : {}),
        updatedFiles: Array.isArray(parsed.updatedFiles) ? parsed.updatedFiles : [],
        deletedPaths: Array.isArray(parsed.deletedPaths) ? parsed.deletedPaths : [],
        promptProcessing: prepared.info,
      });
    } catch (error) {
      const parsedErr = parseAiError(error);
      res.status(parsedErr.status).json(parsedErr.payload);
    }
  });

  // 2C. Gemini Raster Image Generation & Image-to-Image Editing (Nano Banana models)
  const ALLOWED_IMAGE_ASPECTS = new Set(['1:1', '16:9', '9:16', '4:3', '3:4', '3:2', '2:3']);

  app.post('/api/ai/generate-image', async (req: Request, res: Response) => {
    try {
      const prompt = typeof req.body?.prompt === 'string' ? req.body.prompt.trim() : '';
      const rawAspect = typeof req.body?.aspectRatio === 'string' ? req.body.aspectRatio : '1:1';
      const aspectRatio = ALLOWED_IMAGE_ASPECTS.has(rawAspect) ? rawAspect : '1:1';
      const quality = req.body?.quality === 'high' ? 'high' : 'standard';
      const rawSize = typeof req.body?.imageSize === 'string' ? req.body.imageSize : '1K';
      const imageSize = rawSize === '2K' || rawSize === '4K' ? rawSize : '1K';
      const useSearch = Boolean(req.body?.useSearch);

      if (!prompt || prompt.length > 10_000) {
        res.status(400).json({
          error: !prompt
            ? 'Image generation prompt is required.'
            : 'Image prompt must be 10,000 characters or fewer.',
          errorCategory: 'validation',
          retryable: false,
        });
        return;
      }

      const useNanoBananaPro =
        quality === 'high' || imageSize === '2K' || imageSize === '4K' || useSearch;
      const imageModel = useNanoBananaPro ? 'gemini-nano-banana-2.1' : 'gemini-3.1-flash-lite-image';

      const ai = getAiClient();
      const imageConfig: Record<string, string> = { aspectRatio };
      if (imageModel === 'gemini-nano-banana-2.1') {
        imageConfig.imageSize = imageSize;
      }

      const response = await withTimeout(
        ai.models.generateContent({
          model: imageModel,
          contents: prompt,
          config: {
            imageConfig,
            ...(imageModel === 'gemini-nano-banana-2.1' && useSearch
              ? { tools: [{ googleSearch: {} }] }
              : {}),
          },
        }),
        45_000,
        `Gemini Image (${imageModel})`
      );

      const parts = response.candidates?.[0]?.content?.parts ?? [];
      let imageDataUrl = '';
      let mimeType = 'image/png';
      const captionParts: string[] = [];

      for (const part of parts) {
        if (part.inlineData?.data) {
          mimeType = part.inlineData.mimeType || 'image/png';
          imageDataUrl = `data:${mimeType};base64,${part.inlineData.data}`;
        } else if (typeof part.text === 'string' && part.text.trim()) {
          captionParts.push(part.text.trim());
        }
      }

      if (!imageDataUrl) {
        res.status(502).json({
          error: 'The image model did not return image bytes for that prompt.',
          errorCategory: 'server',
          guidance: 'Try refining the prompt with clear visual subjects and composition.',
          retryable: true,
        });
        return;
      }

      res.json({
        dataUrl: imageDataUrl,
        mimeType,
        modelUsed: imageModel,
        caption: captionParts.join('\n').trim() || undefined,
      });
    } catch (error) {
      const parsedErr = parseAiError(error);
      if (parsedErr.payload.errorCategory === 'auth' || parsedErr.payload.errorCategory === 'quota') {
        parsedErr.payload.guidance = `${parsedErr.payload.guidance} Gemini raster image models require a billed Gemini API key.`;
      }
      res.status(parsedErr.status).json(parsedErr.payload);
    }
  });

  app.post('/api/ai/edit-image', async (req: Request, res: Response) => {
    try {
      const prompt = typeof req.body?.prompt === 'string' ? req.body.prompt.trim() : '';
      const rawAspect = typeof req.body?.aspectRatio === 'string' ? req.body.aspectRatio : '1:1';
      const aspectRatio = ALLOWED_IMAGE_ASPECTS.has(rawAspect) ? rawAspect : '1:1';
      const quality = req.body?.quality === 'high' ? 'high' : 'standard';
      const rawSize = typeof req.body?.imageSize === 'string' ? req.body.imageSize : '1K';
      const imageSize = rawSize === '2K' || rawSize === '4K' ? rawSize : '1K';
      const mimeType = String(req.body?.mimeType || 'image/png').toLowerCase();
      const rawBase64 = String(req.body?.referenceImageBase64 || '').replace(
        /^data:[^;]+;base64,/,
        ''
      );

      if (!prompt || prompt.length > 10_000) {
        res.status(400).json({
          error: 'Image edit instruction (1-10,000 characters) is required.',
          errorCategory: 'validation',
          retryable: false,
        });
        return;
      }
      if (!['image/png', 'image/jpeg', 'image/webp'].includes(mimeType)) {
        res.status(400).json({
          error: 'Reference image must be PNG, JPEG, or WebP.',
          errorCategory: 'validation',
          retryable: false,
        });
        return;
      }
      if (!rawBase64 || rawBase64.length > 5_500_000) {
        res.status(400).json({
          error: 'Reference image is missing or exceeds 4MB.',
          errorCategory: 'validation',
          retryable: false,
        });
        return;
      }

      const imageModel =
        quality === 'high' || imageSize === '2K' || imageSize === '4K'
          ? 'gemini-nano-banana-2.1'
          : 'gemini-3.1-flash-lite-image';

      const ai = getAiClient();
      const imageConfig: Record<string, string> = { aspectRatio };
      if (imageModel === 'gemini-nano-banana-2.1') {
        imageConfig.imageSize = imageSize;
      }

      const response = await withTimeout(
        ai.models.generateContent({
          model: imageModel,
          contents: [
            { inlineData: { mimeType, data: rawBase64 } },
            { text: prompt },
          ],
          config: { imageConfig },
        }),
        45_000,
        `Gemini Image Edit (${imageModel})`
      );

      const parts = response.candidates?.[0]?.content?.parts ?? [];
      let imageDataUrl = '';
      let outMime = 'image/png';
      const captionParts: string[] = [];

      for (const part of parts) {
        if (part.inlineData?.data) {
          outMime = part.inlineData.mimeType || 'image/png';
          imageDataUrl = `data:${outMime};base64,${part.inlineData.data}`;
        } else if (typeof part.text === 'string' && part.text.trim()) {
          captionParts.push(part.text.trim());
        }
      }

      if (!imageDataUrl) {
        res.status(502).json({
          error: 'Image editing model returned no image output.',
          errorCategory: 'server',
          retryable: true,
        });
        return;
      }

      res.json({
        dataUrl: imageDataUrl,
        mimeType: outMime,
        modelUsed: imageModel,
        caption: captionParts.join('\n').trim() || undefined,
      });
    } catch (error) {
      const parsedErr = parseAiError(error);
      res.status(parsedErr.status).json(parsedErr.payload);
    }
  });

  // 2B. Autonomous Modular App Expansion / Continuation endpoint
  app.post('/api/ai/generate-module', async (req: Request, res: Response) => {
    try {
      const prompt = typeof req.body?.prompt === 'string' ? req.body.prompt : '';
      const category = sanitizeCategory(req.body?.category);
      const rawTargetModules = Array.isArray(req.body?.targetModules)
        ? req.body.targetModules
        : req.body?.moduleSpec
          ? [req.body.moduleSpec]
          : [];
      interface TargetModuleInput {
        id: string;
        number: number;
        title: string;
        description: string;
        targetFiles: string[];
      }
      const targetModules: TargetModuleInput[] = rawTargetModules
        .slice(0, 4)
        .map((m: Record<string, unknown>) => ({
          id: String(m?.id || 'mod'),
          number: Number(m?.number || 1),
          title: String(m?.title || 'Application Module'),
          description: String(m?.description || ''),
          targetFiles: Array.isArray(m?.targetFiles) ? m.targetFiles.map(String) : [],
        }));

      const allModules = Array.isArray(req.body?.allModules)
        ? req.body.allModules.slice(0, 12)
        : targetModules;
      const requirements =
        req.body?.requirements && typeof req.body.requirements === 'object'
          ? JSON.stringify(req.body.requirements).slice(0, 8000)
          : '';
      const existingFiles = Array.isArray(req.body?.existingFiles)
        ? req.body.existingFiles
            .slice(0, 22)
            .map((f: { path?: string; language?: string; content?: string }) => ({
              path: String(f.path || ''),
              language: String(f.language || 'plaintext'),
              content: String(f.content || '').slice(0, 32000),
            }))
        : [];

      if (!prompt.trim() || targetModules.length === 0) {
        res.status(400).json({
          error: 'Prompt and at least one target module specification are required.',
          errorCategory: 'validation',
          retryable: false,
        });
        return;
      }
      if (prompt.length > MAX_PROMPT_CHARS) {
        res.status(400).json({
          error: `Prompt exceeds the 100,000-character limit.`,
          errorCategory: 'validation',
          retryable: false,
        });
        return;
      }

      const preferredModel = sanitizeModel(req.body?.model);
      const appConfigContext = formatAppConfigContext(req.body?.appConfig);
      const ai = getAiClient();
      const existingContext = existingFiles
        .map((f: { path: string; language: string; content: string }) => `--- ${f.path} (${f.language}) ---\n${f.content}`)
        .join('\n\n');
      const prepared = await preparePromptForModel(ai, prompt, existingContext.length, preferredModel);

      const moduleFocusList = targetModules
        .map(
          (m) =>
            `- Module ${m.number} (${m.id}): ${m.title} — ${m.description} [Files: ${
              m.targetFiles.length > 0 ? m.targetFiles.join(', ') : 'integrated cleanly'
            }]`
        )
        .join('\n');

      const { response, usedModel, fallbackUsed } = await callGeminiWithResilience(
        ai,
        {
          contents: `Original Project Specification (${category}):
${prepared.effectivePrompt}
${appConfigContext ? `\n${appConfigContext}` : ''}
${requirements ? `\nStructured Requirements:\n${requirements}` : ''}

All Planned App Modules:
${JSON.stringify(allModules, null, 2).slice(0, 4000)}

CURRENT TARGET MODULES TO BUILD & DEEPEN NOW:
${moduleFocusList}

Existing Workspace Files:
${existingContext}

AUTONOMOUS MODULAR BUILD INSTRUCTIONS:
1. Return ONLY the new or updated files needed to completely implement and wire the CURRENT TARGET MODULES cleanly into the existing application (do not omit existing working functionality in files you modify, and never emit duplicate .jsx copies of existing .js files!).
2. Keep total project file count <= 22 across existing + new files. For "website" apps, use plain browser-compatible JS ("js/*.js", "app.js" with NO JSX and NO ES import/export inside classic <script> scripts) and ensure "index.html" includes every local <script src="..."> tag placed BEFORE <script src="app.js"></script>!
3. Eliminate ALL placeholders, TODOs, and dead buttons. Every tab, filter, form, button, modal, chart, printable note button, AI Tutor call (wired to POST /api/ai/tutor, never OpenAI), and Admin CRUD action must execute real working JavaScript state + API calls cleanly.
4. Backend/SQL rules: Keep all SQL parameterized ($1 / ?), keep secrets out of client files, preserve crypto.scryptSync / HMAC auth in backend/server.js.
5. Include or update "tests/app.test.js" (using ONLY node:assert / node:crypto — zero external imports!) testing the new module functions, scoring/negative marking, validation, or CRUD logic so our verification runner passes cleanly.`,
          config: {
            thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM },
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                summary: { type: Type.STRING },
                completedModuleIds: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                },
                updatedFiles: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      path: { type: Type.STRING },
                      language: { type: Type.STRING },
                      content: { type: Type.STRING },
                    },
                    required: ['path', 'language', 'content'],
                  },
                },
              },
              required: ['summary', 'completedModuleIds', 'updatedFiles'],
            },
          },
        },
        preferredModel
      );

      const parsed = safeJsonParse<{
        summary: string;
        completedModuleIds: string[];
        updatedFiles: Array<{ path: string; language: string; content: string }>;
      }>(response.text, 'AI returned an empty modular build payload.');

      res.json({
        moduleId: targetModules[0].id,
        moduleStatus: 'completed',
        summary: parsed.summary || `Completed ${targetModules.map((m) => m.title).join(', ')}`,
        files: Array.isArray(parsed.updatedFiles) ? parsed.updatedFiles : [],
        completedModuleIds:
          Array.isArray(parsed.completedModuleIds) && parsed.completedModuleIds.length > 0
            ? parsed.completedModuleIds
            : targetModules.map((m) => m.id),
        usedModel,
        fallbackUsed,
      });
    } catch (error) {
      const parsedErr = parseAiError(error);
      res.status(parsedErr.status).json(parsedErr.payload);
    }
  });

  // 3. Expand Long Document endpoint (for building 20-50+ page PDF reports cleanly)
  app.post('/api/ai/expand-document', async (req: Request, res: Response) => {
    try {
      const documentJson = typeof req.body?.documentJson === 'string' ? req.body.documentJson : '';
      const rawInstruction =
        typeof req.body?.instruction === 'string' ? req.body.instruction : '';
      const instruction = rawInstruction.trim()
        ? rawInstruction
        : 'Add 6 deep, data-rich chapters continuing the analysis with financial tables, operational metrics, and charts.';

      if (!documentJson) {
        res.status(400).json({ error: 'documentJson is required.' });
        return;
      }
      if (rawInstruction.length > MAX_PROMPT_CHARS) {
        res.status(400).json({
          error: `Instruction exceeds the 100,000-character limit (received ${rawInstruction.length.toLocaleString('en-US')} characters).`,
          errorCategory: 'validation',
          retryable: false,
        });
        return;
      }

      const preferredModel = sanitizeModel(req.body?.model);
      const ai = getAiClient();
      const { response } = await callGeminiWithResilience(
        ai,
        {
          contents: `Existing Document JSON:
${documentJson.slice(0, 60000)}

Instruction: ${instruction}

Generate 6 new, non-overlapping sections/chapters that logically continue and deepen this document. Include multi-paragraph prose, bullet lists, tables, and chart datasets where relevant.`,
          config: {
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                newSections: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      id: { type: Type.STRING },
                      heading: { type: Type.STRING },
                      level: { type: Type.INTEGER },
                      paragraphs: { type: Type.ARRAY, items: { type: Type.STRING } },
                      bullets: { type: Type.ARRAY, items: { type: Type.STRING } },
                      callout: { type: Type.STRING },
                      table: {
                        type: Type.OBJECT,
                        properties: {
                          headers: { type: Type.ARRAY, items: { type: Type.STRING } },
                          rows: {
                            type: Type.ARRAY,
                            items: { type: Type.ARRAY, items: { type: Type.STRING } },
                          },
                        },
                      },
                      chart: {
                        type: Type.OBJECT,
                        properties: {
                          title: { type: Type.STRING },
                          type: { type: Type.STRING, enum: ['bar', 'line', 'pie'] },
                          labels: { type: Type.ARRAY, items: { type: Type.STRING } },
                          values: { type: Type.ARRAY, items: { type: Type.NUMBER } },
                          unit: { type: Type.STRING },
                        },
                      },
                    },
                    required: ['id', 'heading', 'level', 'paragraphs'],
                  },
                },
              },
              required: ['newSections'],
            },
          },
        },
        preferredModel
      );

      const parsed = safeJsonParse(response.text, 'Failed to expand document sections.');
      res.json(parsed);
    } catch (error) {
      const parsedErr = parseAiError(error);
      res.status(parsedErr.status).json(parsedErr.payload);
    }
  });

  // 4. AI Coding Assistant & IDE Tutor/Debugger endpoint
  app.post('/api/ai/assist', async (req: Request, res: Response) => {
    try {
      const action = typeof req.body?.action === 'string' ? req.body.action : 'chat';
      const prompt = typeof req.body?.prompt === 'string' ? req.body.prompt : '';
      const activeFilePath = typeof req.body?.activeFilePath === 'string' ? req.body.activeFilePath : '';
      const selectedCode = typeof req.body?.selectedCode === 'string' ? req.body.selectedCode.slice(0, 30000) : '';
      const targetLanguage = typeof req.body?.targetLanguage === 'string' ? req.body.targetLanguage.trim() : '';
      const language = typeof req.body?.language === 'string' ? req.body.language.trim() : '';
      const skillLevel =
        req.body?.skillLevel === 'beginner' || req.body?.skillLevel === 'advanced'
          ? req.body.skillLevel
          : 'intermediate';
      const errorLog = typeof req.body?.errorLog === 'string' ? req.body.errorLog.slice(0, 20000) : '';
      const files = Array.isArray(req.body?.files)
        ? req.body.files.slice(0, 15).map((f: { path?: string; language?: string; content?: string }) => ({
            path: String(f.path || ''),
            language: String(f.language || 'plaintext'),
            content: String(f.content || '').slice(0, 35000),
          }))
        : [];

      if (prompt.length > MAX_PROMPT_CHARS) {
        res.status(400).json({
          error: `Prompt exceeds the 100,000-character limit (received ${prompt.length.toLocaleString('en-US')} characters).`,
          errorCategory: 'validation',
          guidance: 'Shorten the prompt to 100,000 characters or fewer and retry.',
          retryable: false,
        });
        return;
      }

      if (!prompt.trim() && !errorLog && !selectedCode) {
        res.status(400).json({
          error: 'A prompt, selection, or error log is required.',
          errorCategory: 'validation',
          retryable: false,
        });
        return;
      }

      const preferredModel = sanitizeModel(req.body?.model, CONFIGURED_PRIMARY_MODEL);
      const systemInstruction = `You are ForgeWorks Advanced Code Assistant, AI Debugging Assistant, and Multi-Language Coding Tutor.
Supported Languages & Frameworks: Python, HTML5, CSS3, JavaScript, TypeScript, Java, C, C++, C#, PHP, Ruby, Go, Rust, Kotlin, Swift, Dart, SQL, R, MATLAB, Shell/Bash, React, Node.js, Next.js, Flutter, React Native, Solidity, Lua, and Assembly.
Target Coding Level: ${skillLevel.toUpperCase()} (adjust terminology, abstraction depth, code comments, and teaching tone accordingly).

STEP 1 — ISSUE CLASSIFICATION (CRITICAL):
First, detect whether the user's input (User Request or Runtime / Diagnostic Error Log) is:
A) "ai_service_error": An AI model availability, quota, or rate-limit error (for example: HTTP 503 UNAVAILABLE, model overloaded, high demand, 404 model not found, 429 RESOURCE_EXHAUSTED, API rate limit reached, quota exhausted, billing/daily limit).
   If "ai_service_error":
   - Set "requestCategory": "ai_service_error".
   - Identify specifically in "summary", "explanation", and "whyItOccurred" whether it is a model availability, quota, or rate-limit error.
   - Guide the user to wait briefly and retry later, or switch to a more reliable/lighter model ("gemini-3.1-flash-lite").
   - Set "suggestedModel": "gemini-3.1-flash-lite", "updatedFiles": [], "fileStructure": [], and populate "setupSteps" with concrete recovery steps (wait and retry, switch model in the selector, reduce prompt/file context size, or verify quota).
B) "coding_request": Any code generation, debugging, refactoring, security audit, test creation, conversion, simulation, tutoring, or explanation request.
   If "coding_request":
   - Set "requestCategory": "coding_request".
   - Whenever code generation, debugging, fixing, testing, or conversion produces or modifies code:
     1) Provide COMPLETE, runnable code in "updatedFiles" with zero placeholders, zero TODOs, proper indentation/syntax, and clear inline comments explaining key logic.
     2) Populate "simulatedOutput" with the exact expected output of running the generated/fixed code!
     3) Populate "fileStructure" with the exact list of project file/folder paths (e.g. ["main.py", "tests/test_main.py"]).
     4) Populate "setupSteps" with ordered, runnable setup and execution steps (install commands, environment setup, run/test commands).
     5) For Python requests (especially fundamentals, beginner programs, syntax explanations, or exercises):
        - Write clean PEP 8 Python with proper 4-space indentation and beginner-friendly comments.
        - Make scripts immediately runnable inside the browser Pyodide sandbox without blocking on interactive \`input()\`: define clean functions and call them with clear sample inputs inside \`if __name__ == "__main__":\` (unless interactive \`input()\` is explicitly requested).
        - Populate "lineWalkthrough" explaining key lines in plain language and include 1-2 practical "exercises" when teaching or explaining Python fundamentals.

Action Guidelines (when requestCategory is "coding_request"):
- "explain": Provide a clear walkthrough of architecture, control flow, state, and edge cases at the ${skillLevel} level. Also populate lineWalkthrough with step-by-step line breakdowns and simulatedOutput if runnable. Return updatedFiles: [].
- "tutor": Teach the active file or topic at the ${skillLevel} level! Populate:
  1. "explanation": Simple-language concept breakdown + practical examples.
  2. "lineWalkthrough": Line-by-line or block-by-block walkthrough with exact lineRange (e.g. "1-4"), snippet, and clear explanation.
  3. "simulatedOutput": Expected console output of the active code.
  4. "exercises": 2 practical coding exercises/challenges in ${language || 'the active language'} with title, difficulty ("${skillLevel}"), prompt, hint, filename (e.g. "exercises/challenge_1.py"), and starterCode so the user can open and solve them in the IDE.
  Return updatedFiles: [].
- "debug" / "fix": Act as an expert AI Debugging Assistant. Detect ALL syntax errors, logical errors, null/bounds bugs, and runtime issues. Populate:
  1. "summary" & "explanation": Simple-language overview of what went wrong.
  2. "whyItOccurred": Clear explanation of why the error(s) happened and how to prevent them.
  3. "issuesFound": Every bug with severity, file, lineHint, numeric lineNumber (1-indexed), description, whyItOccurred, and suggestedFix.
  4. "updatedFiles": COMPLETE corrected file(s) with clear comments and zero placeholders or TODOs.
  5. "simulatedOutput": Expected output after applying the fix.
  6. "fileStructure" & "setupSteps": Affected file paths and verification/run steps.
- "refactor": Improve modularity, readability, performance, and type safety for the ${skillLevel} level without breaking public interfaces. Return COMPLETE commented updated file(s) in updatedFiles plus fileStructure, simulatedOutput, and setupSteps.
- "audit": Perform a thorough security, reliability, and edge-case audit (XSS, injection, memory/bounds safety, error handling, null safety, resource leaks, accessibility). List every issue in issuesFound with lineNumber and suggestedFix, and return patched file(s) in updatedFiles.
- "tests": Generate comprehensive, runnable unit tests covering happy paths, boundary conditions, and error cases. For JavaScript/TypeScript projects, generate a self-contained runnable browser test file (e.g. "tests/unit.test.js") with NO require() or external npm imports, using global \`assert\` (\`assert.ok\`, \`assert.strictEqual\`, \`assert.deepStrictEqual\`, \`assert.throws\`) and logging PASS/FAIL summaries via \`console.log\` so it runs immediately in the built-in JS Run Console. For Python, use standard \`unittest\` or \`assert\` statements runnable in Pyodide. Include simulatedOutput, fileStructure, and setupSteps.
- "convert": Translate the active file accurately into ${targetLanguage || 'the requested language'} using idiomatic patterns and return the new converted file in updatedFiles with its proper extension, plus simulatedOutput, fileStructure, and setupSteps.
- "simulate": Perform a deterministic, honest dry-run trace of the active file's expected console stdout/stderr without executing anything on the server. Put the exact traced console lines inside "simulatedOutput", and note any compile-time or runtime warnings in "issuesFound". Return updatedFiles: [].
- "custom" / "chat": Fulfill the user's specific request (generate complete runnable programs, fundamentals, modules, HTML/CSS/JS pages, APIs, database schemas, scripts, or refactorings at the ${skillLevel} level). Include complete commented code in updatedFiles, clear beginner-friendly explanation, expected simulatedOutput, fileStructure, and setupSteps whenever code generation or edits are requested, or [] for pure conceptual Q&A.`;

      const filesText = files
        .map((f: { path: string; language: string; content: string }) => `--- ${f.path} (${f.language}) ---\n${f.content}`)
        .join('\n\n');
      const ai = getAiClient();
      const prepared = prompt
        ? await preparePromptForModel(ai, prompt, filesText.length + selectedCode.length + errorLog.length, preferredModel)
        : null;
      const { response, usedModel, fallbackUsed, attemptCount } = await callGeminiWithResilience(
        ai,
        {
          contents: `Action: ${action}
Skill Level: ${skillLevel}
Active File: ${activeFilePath || 'N/A'} (${language || 'auto'})
${targetLanguage ? `Target Language: ${targetLanguage}` : ''}
${selectedCode ? `Highlighted Code Selection:\n\`\`\`\n${selectedCode}\n\`\`\`` : ''}
Runtime / Diagnostic Error Log: ${errorLog || 'None'}
User Request:
${prepared ? prepared.effectivePrompt : ''}

Project Files:
${filesText}`,
          config: {
            systemInstruction,
            thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM },
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                requestCategory: {
                  type: Type.STRING,
                  enum: ['ai_service_error', 'coding_request'],
                },
                summary: { type: Type.STRING },
                explanation: { type: Type.STRING },
                whyItOccurred: { type: Type.STRING },
                simulatedOutput: { type: Type.STRING },
                suggestedModel: {
                  type: Type.STRING,
                  enum: ['gemini-4-hydrogen', 'gemini-3.1-flash-lite'],
                },
                fileStructure: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                },
                setupSteps: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                },
                issuesFound: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      severity: { type: Type.STRING, enum: ['error', 'warning', 'info'] },
                      file: { type: Type.STRING },
                      lineHint: { type: Type.STRING },
                      lineNumber: { type: Type.INTEGER },
                      whyItOccurred: { type: Type.STRING },
                      suggestedFix: { type: Type.STRING },
                      description: { type: Type.STRING },
                    },
                    required: ['severity', 'file', 'description'],
                  },
                },
                lineWalkthrough: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      lineRange: { type: Type.STRING },
                      snippet: { type: Type.STRING },
                      explanation: { type: Type.STRING },
                    },
                    required: ['lineRange', 'snippet', 'explanation'],
                  },
                },
                exercises: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      title: { type: Type.STRING },
                      difficulty: { type: Type.STRING, enum: ['beginner', 'intermediate', 'advanced'] },
                      prompt: { type: Type.STRING },
                      hint: { type: Type.STRING },
                      filename: { type: Type.STRING },
                      starterCode: { type: Type.STRING },
                    },
                    required: ['title', 'difficulty', 'prompt', 'hint', 'filename', 'starterCode'],
                  },
                },
                updatedFiles: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      path: { type: Type.STRING },
                      language: { type: Type.STRING },
                      content: { type: Type.STRING },
                    },
                    required: ['path', 'language', 'content'],
                  },
                },
              },
              required: ['requestCategory', 'summary', 'explanation', 'issuesFound', 'updatedFiles'],
            },
          },
        },
        preferredModel
      );

      const parsed = safeJsonParse<Record<string, unknown>>(
        response.text,
        'AI assistant returned an empty response.'
      );
      res.json({
        ...parsed,
        usedModel,
        fallbackUsed,
        attemptCount,
        ...(prepared ? { promptProcessing: prepared.info } : {}),
      });
    } catch (error) {
      const parsedErr = parseAiError(error);
      res.status(parsedErr.status).json(parsedErr.payload);
    }
  });

  // 5. Regenerate individual Design Studio element
  app.post('/api/ai/regenerate-design', async (req: Request, res: Response) => {
    try {
      const designJson = typeof req.body?.designJson === 'string' ? req.body.designJson : '';
      const targetType = req.body?.targetType === 'palette' ? 'palette' : 'asset';
      const assetId = typeof req.body?.assetId === 'string' ? req.body.assetId : '';
      const direction = typeof req.body?.direction === 'string' ? req.body.direction : '';
      if (direction.length > MAX_PROMPT_CHARS) {
        res.status(400).json({
          error: `Creative direction exceeds the 100,000-character limit (received ${direction.length.toLocaleString('en-US')} characters).`,
          errorCategory: 'validation',
          retryable: false,
        });
        return;
      }
      const preferredModel = sanitizeModel(req.body?.model);

      const ai = getAiClient();
      const preparedDirection = direction.trim()
        ? await preparePromptForModel(ai, direction, Math.min(40_000, designJson.length), preferredModel)
        : null;
      const { response } = await callGeminiWithResilience(
        ai,
        {
          contents: `Current Design System JSON:
${designJson.slice(0, 40000)}

Target to Regenerate: ${targetType}${assetId ? ` (Asset ID: ${assetId})` : ''}
Creative Direction: ${preparedDirection ? preparedDirection.effectivePrompt : 'Fresh, modern, cohesive variation matching the brand.'}

Return either a refreshed 5-color palette OR a refreshed high-craft inline SVG asset (complete valid <svg xmlns="http://www.w3.org/2000/svg" viewBox="...">...</svg> markup).`,
          config: {
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                palette: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      name: { type: Type.STRING },
                      hex: { type: Type.STRING },
                      role: { type: Type.STRING },
                    },
                    required: ['name', 'hex', 'role'],
                  },
                },
                asset: {
                  type: Type.OBJECT,
                  properties: {
                    id: { type: Type.STRING },
                    name: { type: Type.STRING },
                    kind: { type: Type.STRING, enum: ['logo', 'banner', 'icon_set', 'illustration'] },
                    filePath: { type: Type.STRING },
                    description: { type: Type.STRING },
                    svg: { type: Type.STRING },
                  },
                },
              },
            },
          },
        },
        preferredModel
      );

      const parsed = safeJsonParse(response.text, 'Failed to regenerate design element.');
      res.json(parsed);
    } catch (error) {
      const parsedErr = parseAiError(error);
      res.status(parsedErr.status).json(parsedErr.payload);
    }
  });

  // 6. AI Product Generator endpoint
  app.post('/api/ai/product', async (req: Request, res: Response) => {
    try {
      const prompt = typeof req.body?.prompt === 'string' ? req.body.prompt : '';
      const storeContext = typeof req.body?.storeContext === 'string' ? req.body.storeContext.slice(0, 600) : '';
      const currency = typeof req.body?.currency === 'string' ? req.body.currency : 'USD';
      const preferredModel = sanitizeModel(req.body?.model);

      if (!prompt.trim() || prompt.length > MAX_PROMPT_CHARS) {
        res.status(400).json({
          error: !prompt.trim()
            ? 'Product idea prompt is required.'
            : `Product idea prompt exceeds the 100,000-character limit (received ${prompt.length.toLocaleString('en-US')} characters).`,
          errorCategory: 'validation',
          guidance: 'Enter a product prompt between 1 and 100,000 characters.',
          retryable: false,
        });
        return;
      }

      const ai = getAiClient();
      const prepared = await preparePromptForModel(ai, prompt, storeContext.length, preferredModel);
      const { response } = await callGeminiWithResilience(
        ai,
        {
          contents: `Store Context: ${storeContext || 'Modern Online Store'}
Currency: ${currency}
Product Idea / Prompt:
${prepared.effectivePrompt}

Generate a complete, conversion-ready product listing including:
- Compelling product title, URL slug, SKU, and detailed description
- Suggested category, realistic retail price, optional promotional discountPrice (or null), and starting stock
- Realistic product variations (e.g., Size, Color, Material, Storage, Volume)
- Complete SEO metadata (seoTitle <= 60 chars, seoDescription <= 155 chars, comma-separated seoKeywords)
- suggestedImageKey chosen strictly from: jacket | sneaker | watch | skincare | fashion_hero | workspace
- A clean, bespoke inline SVG product illustration (<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300">...</svg>) matching the product.`,
          config: {
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                title: { type: Type.STRING },
                slug: { type: Type.STRING },
                description: { type: Type.STRING },
                category: { type: Type.STRING },
                price: { type: Type.NUMBER },
                discountPrice: { type: Type.NUMBER },
                stock: { type: Type.INTEGER },
                sku: { type: Type.STRING },
                featured: { type: Type.BOOLEAN },
                variations: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      name: { type: Type.STRING },
                      options: { type: Type.ARRAY, items: { type: Type.STRING } },
                    },
                    required: ['name', 'options'],
                  },
                },
                seoTitle: { type: Type.STRING },
                seoDescription: { type: Type.STRING },
                seoKeywords: { type: Type.STRING },
                suggestedImageKey: {
                  type: Type.STRING,
                  enum: ['jacket', 'sneaker', 'watch', 'skincare', 'fashion_hero', 'workspace'],
                },
                imageSvg: { type: Type.STRING },
              },
              required: [
                'title',
                'slug',
                'description',
                'category',
                'price',
                'stock',
                'sku',
                'featured',
                'variations',
                'seoTitle',
                'seoDescription',
                'seoKeywords',
                'suggestedImageKey',
                'imageSvg',
              ],
            },
          },
        },
        preferredModel
      );

      const parsed = safeJsonParse<Record<string, unknown>>(
        response.text,
        'AI returned an empty product payload.'
      );
      res.json({ ...parsed, promptProcessing: prepared.info });
    } catch (error) {
      const parsedErr = parseAiError(error);
      res.status(parsedErr.status).json(parsedErr.payload);
    }
  });

  // 6B. Advanced Multimodal AI Tutor & Doubt-Solving Engine
  app.post('/api/ai/tutor', async (req: Request, res: Response) => {
    try {
      const message = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
      const subject = typeof req.body?.subject === 'string' ? req.body.subject.trim().slice(0, 120) : 'General Studies';
      const examOrLevel =
        typeof req.body?.examOrLevel === 'string' ? req.body.examOrLevel.trim().slice(0, 120) : 'Intermediate';
      const language =
        typeof req.body?.language === 'string' ? req.body.language.trim().slice(0, 60) : 'English';
      const rawMode = typeof req.body?.mode === 'string' ? req.body.mode : 'teach';
      const mode =
        rawMode === 'solve_doubt' ||
        rawMode === 'generate_mcq' ||
        rawMode === 'evaluate_answer' ||
        rawMode === 'study_plan'
          ? rawMode
          : 'teach';
      const studentAnswer =
        typeof req.body?.studentAnswer === 'string' ? req.body.studentAnswer.trim().slice(0, 12000) : '';
      const preferredModel = sanitizeModel(req.body?.model);

      if (!message && !req.body?.imageData) {
        res.status(400).json({
          error: 'Please enter a topic, question, or attach a problem image.',
          errorCategory: 'validation',
          retryable: false,
        });
        return;
      }
      if (message.length > MAX_PROMPT_CHARS) {
        res.status(400).json({
          error: `Tutor prompt exceeds the 100,000-character limit.`,
          errorCategory: 'validation',
          retryable: false,
        });
        return;
      }

      const rawHistory = Array.isArray(req.body?.history) ? req.body.history.slice(-10) : [];
      const historyBlock = rawHistory
        .map((turn: unknown) => {
          const item = (turn && typeof turn === 'object' ? turn : {}) as Record<string, unknown>;
          const role = item.role === 'model' ? 'Tutor' : 'Student';
          const text = String(item.text || '').slice(0, 2000);
          return text ? `${role}: ${text}` : '';
        })
        .filter(Boolean)
        .join('\n');

      let validatedImagePart: { inlineData: { mimeType: string; data: string } } | null = null;
      if (req.body?.imageData && typeof req.body.imageData === 'object') {
        const mimeType = String(req.body.imageData.mimeType || '').toLowerCase();
        const rawBase64 = String(req.body.imageData.base64 || '');
        const cleanBase64 = rawBase64.replace(/^data:[^;]+;base64,/, '');
        if (!['image/png', 'image/jpeg', 'image/webp'].includes(mimeType)) {
          res.status(400).json({
            error: 'Unsupported image format. Upload a PNG, JPEG, or WebP image.',
            errorCategory: 'validation',
            retryable: false,
          });
          return;
        }
        if (cleanBase64.length > 5_500_000) {
          res.status(413).json({
            error: 'Image attachment exceeds the 4MB limit.',
            errorCategory: 'payload_too_large',
            retryable: false,
          });
          return;
        }
        if (cleanBase64.length > 0) {
          validatedImagePart = { inlineData: { mimeType, data: cleanBase64 } };
        }
      }

      const tutorPromptText = `You are an expert personal AI Teacher & Academic Coach inside an education platform.
Respond strictly in ${language}.
Subject / Domain: ${subject}
Exam / Skill Level: ${examOrLevel}
Teaching Mode: ${mode}

${historyBlock ? `Recent Conversation Context:\n${historyBlock}\n` : ''}
Student Request / Question:
${message || 'Solve and explain the attached question image step-by-step.'}
${studentAnswer ? `\nStudent's Submitted Answer to Evaluate:\n${studentAnswer}` : ''}

Instructions:
1. Teach clearly and patiently in ${language}. Break down concepts step by step ("stepByStepSteps").
2. Provide 1-3 worked examples or formulas/code snippets ("examples").
3. Generate 2-3 high-yield practice MCQs ("practiceMcqs") relevant to ${subject} (${examOrLevel}) with 4 options each, 0-based "correctIndex", and a concise "explanation".
4. If Teaching Mode is "evaluate_answer" OR studentAnswer is provided, populate "answerEvaluation" fairly identifying exact mistakes and showing the corrected approach. Otherwise omit "answerEvaluation".
5. Identify 1-3 "weakTopicsRecommended" to practice next and set "suggestedNextTopic".`;

      const contents: string | Array<Record<string, unknown>> = validatedImagePart
        ? [validatedImagePart, { text: tutorPromptText }]
        : tutorPromptText;

      const ai = getAiClient();
      const { response, usedModel, fallbackUsed } = await callGeminiWithResilience(
        ai,
        {
          contents,
          config: {
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                reply: { type: Type.STRING },
                stepByStepSteps: { type: Type.ARRAY, items: { type: Type.STRING } },
                examples: { type: Type.ARRAY, items: { type: Type.STRING } },
                practiceMcqs: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      id: { type: Type.STRING },
                      question: { type: Type.STRING },
                      options: { type: Type.ARRAY, items: { type: Type.STRING } },
                      correctIndex: { type: Type.INTEGER },
                      explanation: { type: Type.STRING },
                      difficulty: { type: Type.STRING, enum: ['beginner', 'intermediate', 'advanced'] },
                    },
                    required: ['id', 'question', 'options', 'correctIndex', 'explanation', 'difficulty'],
                  },
                },
                answerEvaluation: {
                  type: Type.OBJECT,
                  properties: {
                    isCorrect: { type: Type.BOOLEAN },
                    scorePercent: { type: Type.INTEGER },
                    mistakeSummary: { type: Type.STRING },
                    correctedApproach: { type: Type.STRING },
                  },
                  required: ['isCorrect', 'scorePercent', 'mistakeSummary', 'correctedApproach'],
                },
                weakTopicsRecommended: { type: Type.ARRAY, items: { type: Type.STRING } },
                suggestedNextTopic: { type: Type.STRING },
              },
              required: [
                'reply',
                'stepByStepSteps',
                'examples',
                'practiceMcqs',
                'weakTopicsRecommended',
                'suggestedNextTopic',
              ],
            },
          },
        },
        preferredModel
      );

      const parsed = safeJsonParse<Record<string, unknown>>(
        response.text,
        'AI Tutor returned an empty response.'
      );
      res.json({ ...parsed, usedModel, fallbackUsed });
    } catch (error) {
      const parsedErr = parseAiError(error);
      res.status(parsedErr.status).json(parsedErr.payload);
    }
  });

  // 7. Payment Gateway Configuration & Real Provider Endpoints (Stripe & Razorpay)
  interface CheckoutCartItemInput {
    productId: string;
    title: string;
    unitPrice: number;
    quantity: number;
  }

  function calculateServerOrderTotals(body: Record<string, unknown>) {
    const rawItems = Array.isArray(body?.items) ? body.items : [];
    const items: CheckoutCartItemInput[] = rawItems
      .slice(0, 50)
      .map((item: unknown) => {
        const obj = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
        return {
          productId: String(obj.productId || ''),
          title: String(obj.title || 'Item').slice(0, 120),
          unitPrice: Math.max(0, Number(obj.unitPrice || 0)),
          quantity: Math.max(1, Math.min(99, Math.round(Number(obj.quantity || 1)))),
        };
      })
      .filter((i) => i.unitPrice >= 0 && i.quantity > 0);

    if (items.length === 0) {
      throw new Error('At least one valid cart item is required.');
    }

    const subtotal = Number(
      items.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0).toFixed(2)
    );
    const couponDiscount = Math.max(0, Math.min(subtotal, Number(body?.discountAmount || 0)));
    const discountedSubtotal = Math.max(0, subtotal - couponDiscount);
    const flatShipping = Math.max(0, Number(body?.flatShippingRate || 0));
    const freeThreshold = Math.max(0, Number(body?.freeShippingThreshold || 0));
    const shippingAmount =
      freeThreshold > 0 && discountedSubtotal >= freeThreshold ? 0 : flatShipping;
    const taxRate = Math.max(0, Math.min(50, Number(body?.taxRatePercent || 0)));
    const taxAmount = Number(((discountedSubtotal * taxRate) / 100).toFixed(2));
    const total = Number((discountedSubtotal + shippingAmount + taxAmount).toFixed(2));

    return { items, subtotal, couponDiscount, shippingAmount, taxAmount, total };
  }

  app.get('/api/payments/config', (_req: Request, res: Response) => {
    const stripeKey = process.env.STRIPE_SECRET_KEY || '';
    const razorpayKeyId = process.env.RAZORPAY_KEY_ID || '';
    const razorpaySecret = process.env.RAZORPAY_KEY_SECRET || '';
    res.json({
      stripeConfigured: Boolean(stripeKey.trim()),
      razorpayConfigured: Boolean(razorpayKeyId.trim() && razorpaySecret.trim()),
      razorpayKeyId: razorpayKeyId.trim() || null,
    });
  });

  app.post('/api/payments/stripe/create-checkout-session', async (req: Request, res: Response) => {
    const stripeSecret = (process.env.STRIPE_SECRET_KEY || '').trim();
    if (!stripeSecret) {
      res.status(503).json({
        errorCategory: 'payment_not_configured',
        error: 'Stripe payment gateway is not configured on this server.',
        guidance:
          'Configure STRIPE_SECRET_KEY in environment secrets to enable live or test Stripe Checkout sessions, or choose Cash on Delivery if enabled.',
      });
      return;
    }

    try {
      const totals = calculateServerOrderTotals((req.body || {}) as Record<string, unknown>);
      const currency = String(req.body?.currency || 'usd').toLowerCase().slice(0, 3);
      const customerEmail =
        typeof req.body?.customerEmail === 'string' ? req.body.customerEmail.trim().slice(0, 180) : '';
      const rawReturnUrl =
        typeof req.body?.returnUrl === 'string' && req.body.returnUrl.startsWith('http')
          ? req.body.returnUrl
          : process.env.APP_URL || `http://localhost:${PORT}`;

      const successUrl = `${rawReturnUrl}${rawReturnUrl.includes('?') ? '&' : '?'}stripe_session_id={CHECKOUT_SESSION_ID}`;
      const cancelUrl = `${rawReturnUrl}${rawReturnUrl.includes('?') ? '&' : '?'}stripe_cancelled=1`;

      const params = new URLSearchParams();
      params.append('mode', 'payment');
      params.append('success_url', successUrl);
      params.append('cancel_url', cancelUrl);
      if (customerEmail) {
        params.append('customer_email', customerEmail);
      }

      // Line item reflects server-recalculated total breakdown honestly
      params.append('line_items[0][price_data][currency]', currency);
      params.append('line_items[0][price_data][product_data][name]', `Store Order (${totals.items.length} items)`);
      params.append(
        'line_items[0][price_data][unit_amount]',
        String(Math.max(50, Math.round(totals.total * 100)))
      );
      params.append('line_items[0][quantity]', '1');

      const stripeRes = await fetch('https://api.stripe.com/v1/checkout/sessions', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${stripeSecret}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: params.toString(),
      });

      const data = (await stripeRes.json()) as {
        id?: string;
        url?: string;
        error?: { message?: string };
      };
      if (!stripeRes.ok || !data.id || !data.url) {
        res.status(stripeRes.status >= 400 ? stripeRes.status : 502).json({
          errorCategory: 'payment_gateway_error',
          error: data.error?.message || 'Stripe rejected Checkout Session creation.',
          guidance: 'Verify your STRIPE_SECRET_KEY and currency configuration.',
        });
        return;
      }

      res.json({
        sessionId: data.id,
        checkoutUrl: data.url,
        serverCalculated: totals,
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Invalid checkout request.',
      });
    }
  });

  app.get('/api/payments/stripe/verify-session', async (req: Request, res: Response) => {
    const stripeSecret = (process.env.STRIPE_SECRET_KEY || '').trim();
    if (!stripeSecret) {
      res.status(503).json({
        errorCategory: 'payment_not_configured',
        error: 'Stripe payment gateway is not configured on this server.',
      });
      return;
    }

    const sessionId = typeof req.query?.session_id === 'string' ? req.query.session_id.trim() : '';
    if (!sessionId || !/^cs_[a-zA-Z0-9_]+$/.test(sessionId)) {
      res.status(400).json({ error: 'Valid Stripe session_id is required.' });
      return;
    }

    try {
      const stripeRes = await fetch(
        `https://api.stripe.com/v1/checkout/sessions/${encodeURIComponent(sessionId)}`,
        {
          headers: { Authorization: `Bearer ${stripeSecret}` },
        }
      );
      const data = (await stripeRes.json()) as {
        id?: string;
        payment_status?: string;
        payment_intent?: string;
        error?: { message?: string };
      };
      if (!stripeRes.ok) {
        res.status(stripeRes.status).json({
          error: data.error?.message || 'Failed to verify Stripe session.',
        });
        return;
      }
      res.json({
        paid: data.payment_status === 'paid',
        paymentStatus: data.payment_status || 'unpaid',
        paymentReference: data.payment_intent || data.id || sessionId,
      });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Unable to reach Stripe verification API.',
      });
    }
  });

  app.post('/api/payments/razorpay/create-order', async (req: Request, res: Response) => {
    const keyId = (process.env.RAZORPAY_KEY_ID || '').trim();
    const keySecret = (process.env.RAZORPAY_KEY_SECRET || '').trim();
    if (!keyId || !keySecret) {
      res.status(503).json({
        errorCategory: 'payment_not_configured',
        error: 'Razorpay payment gateway is not configured on this server.',
        guidance:
          'Configure RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET in environment secrets to enable live or test Razorpay orders, or choose Cash on Delivery if enabled.',
      });
      return;
    }

    try {
      const totals = calculateServerOrderTotals((req.body || {}) as Record<string, unknown>);
      const currency = String(req.body?.currency || 'INR').toUpperCase().slice(0, 3);
      const amountSubunit = Math.max(100, Math.round(totals.total * 100));
      const basicAuth = Buffer.from(`${keyId}:${keySecret}`).toString('base64');

      const rzRes = await fetch('https://api.razorpay.com/v1/orders', {
        method: 'POST',
        headers: {
          Authorization: `Basic ${basicAuth}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          amount: amountSubunit,
          currency,
          receipt: `rcpt_${Date.now().toString(36)}`,
        }),
      });

      const data = (await rzRes.json()) as {
        id?: string;
        amount?: number;
        currency?: string;
        error?: { description?: string };
      };
      if (!rzRes.ok || !data.id) {
        res.status(rzRes.status >= 400 ? rzRes.status : 502).json({
          errorCategory: 'payment_gateway_error',
          error: data.error?.description || 'Razorpay rejected order creation.',
          guidance: 'Verify RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET in server secrets.',
        });
        return;
      }

      res.json({
        orderId: data.id,
        amountSubunit: data.amount || amountSubunit,
        currency: data.currency || currency,
        keyId,
        serverCalculated: totals,
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Invalid Razorpay order request.',
      });
    }
  });

  app.post('/api/payments/razorpay/verify', (req: Request, res: Response) => {
    const keySecret = (process.env.RAZORPAY_KEY_SECRET || '').trim();
    if (!keySecret) {
      res.status(503).json({
        errorCategory: 'payment_not_configured',
        error: 'Razorpay payment gateway is not configured on this server.',
      });
      return;
    }

    const orderId = typeof req.body?.razorpay_order_id === 'string' ? req.body.razorpay_order_id : '';
    const paymentId = typeof req.body?.razorpay_payment_id === 'string' ? req.body.razorpay_payment_id : '';
    const signature = typeof req.body?.razorpay_signature === 'string' ? req.body.razorpay_signature : '';

    if (!orderId || !paymentId || !signature) {
      res.status(400).json({ error: 'razorpay_order_id, razorpay_payment_id, and razorpay_signature are required.' });
      return;
    }

    const expectedHex = crypto
      .createHmac('sha256', keySecret)
      .update(`${orderId}|${paymentId}`)
      .digest('hex');

    const sigBuf = Buffer.from(signature, 'utf8');
    const expBuf = Buffer.from(expectedHex, 'utf8');
    const verified = sigBuf.length === expBuf.length && crypto.timingSafeEqual(sigBuf, expBuf);

    if (!verified) {
      res.status(400).json({ verified: false, error: 'Razorpay payment signature verification failed.' });
      return;
    }

    res.json({
      verified: true,
      paymentReference: paymentId,
    });
  });

  // 8. Full-Stack Platform Capabilities, Integration Connectivity, Verification, Build & Cloud Deploy
  app.get('/api/platform/capabilities', async (_req: Request, res: Response) => {
    try {
      const report = await inspectPlatformCapabilities(__dirname);
      res.json(report);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to inspect host capabilities.',
      });
    }
  });

  app.post('/api/integrations/test', async (req: Request, res: Response) => {
    const provider = typeof req.body?.provider === 'string' ? req.body.provider.trim().toLowerCase() : '';
    if (!provider || !/^[a-z0-9_-]{2,32}$/.test(provider)) {
      res.status(400).json({ error: 'Valid integration provider name is required.' });
      return;
    }
    try {
      const result = await testExternalIntegration(provider, __dirname);
      res.json(result);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Integration connectivity check failed.',
      });
    }
  });

  app.post('/api/workspace/verify', async (req: Request, res: Response) => {
    const rawFiles = Array.isArray(req.body?.files) ? req.body.files : [];
    const files = rawFiles.slice(0, 60).map((f: { path?: unknown; language?: unknown; content?: unknown }) => ({
      path: String(f?.path || ''),
      language: String(f?.language || 'plaintext'),
      content: String(f?.content || ''),
    }));
    try {
      const result = await verifyWorkspaceProject(files);
      res.json(result);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Workspace verification failed.',
      });
    }
  });

  app.post('/api/workspace/build-artifact', async (req: Request, res: Response) => {
    const rawFiles = Array.isArray(req.body?.files) ? req.body.files : [];
    const files = rawFiles.slice(0, 60).map((f: { path?: unknown; language?: unknown; content?: unknown }) => ({
      path: String(f?.path || ''),
      language: String(f?.language || 'plaintext'),
      content: String(f?.content || ''),
    }));
    const rawTarget = typeof req.body?.target === 'string' ? req.body.target : 'web_bundle';
    const target =
      rawTarget === 'html5_game_bundle' ||
      rawTarget === 'android_apk' ||
      rawTarget === 'android_aab' ||
      rawTarget === 'ios_ipa'
        ? rawTarget
        : 'web_bundle';

    try {
      const result = await runBuildArtifactPipeline(files, {
        target,
        appName: typeof req.body?.appName === 'string' ? req.body.appName : undefined,
        applicationId: typeof req.body?.applicationId === 'string' ? req.body.applicationId : undefined,
        versionName: typeof req.body?.versionName === 'string' ? req.body.versionName : undefined,
        versionCode: typeof req.body?.versionCode === 'number' ? req.body.versionCode : undefined,
      });
      res.json(result);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Build pipeline check failed.',
      });
    }
  });

  app.post('/api/workspace/add-android-wrapper', (req: Request, res: Response) => {
    try {
      const files = generateAndroidWebViewWrapperFiles({
        appName: typeof req.body?.appName === 'string' ? req.body.appName : 'ForgeApp',
        applicationId: typeof req.body?.applicationId === 'string' ? req.body.applicationId : 'com.forgeworks.app',
        versionName: typeof req.body?.versionName === 'string' ? req.body.versionName : '1.0.0',
        versionCode: typeof req.body?.versionCode === 'number' ? req.body.versionCode : 1,
        entryHtmlPath: typeof req.body?.entryHtmlPath === 'string' ? req.body.entryHtmlPath : 'index.html',
      });
      res.json({ files });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to scaffold Android WebView wrapper.',
      });
    }
  });

  app.post('/api/workspace/deploy', async (req: Request, res: Response) => {
    const rawFiles = Array.isArray(req.body?.files) ? req.body.files : [];
    const files = rawFiles.slice(0, 60).map((f: { path?: unknown; language?: unknown; content?: unknown }) => ({
      path: String(f?.path || ''),
      language: String(f?.language || 'plaintext'),
      content: String(f?.content || ''),
    }));
    const rawProvider = typeof req.body?.provider === 'string' ? req.body.provider : 'vercel';
    const provider =
      rawProvider === 'netlify' ||
      rawProvider === 'firebase_hosting' ||
      rawProvider === 'cloud_run'
        ? rawProvider
        : 'vercel';
    const projectTitle = typeof req.body?.projectTitle === 'string' ? req.body.projectTitle : 'ForgeApp';

    try {
      const result = await runCloudDeployment(files, provider, projectTitle);
      res.json(result);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Deployment operation failed.',
      });
    }
  });

  app.post('/api/workspace/execute-snippet', async (req: Request, res: Response) => {
    const code = typeof req.body?.code === 'string' ? req.body.code : '';
    const rawLang = typeof req.body?.language === 'string' ? req.body.language.toLowerCase() : '';
    const language =
      rawLang === 'python' || rawLang === 'py'
        ? 'python'
        : rawLang === 'typescript' || rawLang === 'ts'
          ? 'typescript'
          : 'javascript';

    if (!code.trim() || code.length > 60_000) {
      res.status(400).json({
        error: !code.trim()
          ? 'Code snippet is required.'
          : 'Snippet exceeds 60,000-character server sandbox limit.',
      });
      return;
    }

    try {
      const result = await runSandboxedCodeSnippet({ code, language });
      res.json(result);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Server sandbox execution failed.',
      });
    }
  });

  app.post('/api/workspace/github-sync', async (req: Request, res: Response) => {
    const rawFiles = Array.isArray(req.body?.files) ? req.body.files : [];
    const files = rawFiles.slice(0, 60).map((f: { path?: unknown; language?: unknown; content?: unknown }) => ({
      path: String(f?.path || ''),
      language: String(f?.language || 'plaintext'),
      content: String(f?.content || ''),
    }));
    const repoName = typeof req.body?.repoName === 'string' ? req.body.repoName : 'forgeworks-app';
    const branch = typeof req.body?.branch === 'string' ? req.body.branch : 'main';
    const commitMessage =
      typeof req.body?.commitMessage === 'string' ? req.body.commitMessage : 'ForgeWorks workspace sync';

    try {
      const result = await pushWorkspaceToGitHub({ files, repoName, branch, commitMessage });
      res.json(result);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'GitHub sync failed.',
      });
    }
  });

  app.post('/api/workspace/add-android-ci', (req: Request, res: Response) => {
    try {
      const appName = typeof req.body?.appName === 'string' ? req.body.appName : 'ForgeApp';
      const files = generateAndroidCiWorkflowFiles({ appName });
      res.json({ files });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to scaffold Android CI workflow.',
      });
    }
  });

  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`ForgeWorks server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start ForgeWorks server:', err);
  process.exit(1);
});
