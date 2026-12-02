import type {
  AiErrorCategory,
  AiModelId,
  AiProductGenerationResult,
  AiStatusResponse,
  AppGenerationConfig,
  BuildArtifactResult,
  CodeAssistAction,
  CodeAssistResult,
  DeploymentResult,
  DesignAssetItem,
  DesignColorToken,
  DocumentSection,
  GeneratedProjectPayload,
  GitHubSyncResult,
  HostCapabilitiesReport,
  IntegrationTestResult,
  PaymentGatewayConfig,
  PlanResult,
  ProjectCategory,
  ProjectFile,
  RasterAspectRatio,
  ServerSandboxRunResult,
  StructuredApiErrorPayload,
  SurgicalPatchResult,
  TutorRequestPayload,
  TutorResponsePayload,
  WorkspaceVerifyResult,
} from '../types';

export class ApiRequestError extends Error {
  status: number;
  errorCategory: AiErrorCategory;
  guidance?: string;
  suggestedModel?: AiModelId;
  retryable: boolean;
  retryAfterSeconds?: number;

  constructor(status: number, payload: StructuredApiErrorPayload) {
    super(payload.error || `Request failed with status ${status}`);
    this.name = 'ApiRequestError';
    this.status = status;
    this.errorCategory = payload.errorCategory || 'unknown';
    this.guidance = payload.guidance;
    this.suggestedModel = payload.suggestedModel;
    this.retryable = Boolean(payload.retryable);
    this.retryAfterSeconds = payload.retryAfterSeconds;
  }
}

const inflightRequests = new Map<string, Promise<unknown>>();
const CLIENT_REQUEST_TIMEOUT_MS = 120_000;

async function postJson<T>(url: string, body: unknown): Promise<T> {
  const bodyJson = JSON.stringify(body);
  const dedupeKey = `${url}:${bodyJson.length}:${bodyJson.slice(0, 256)}:${bodyJson.slice(-256)}`;
  const existing = inflightRequests.get(dedupeKey);
  if (existing) {
    return existing as Promise<T>;
  }

  const requestPromise = (async (): Promise<T> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), CLIENT_REQUEST_TIMEOUT_MS);

    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: bodyJson,
        signal: controller.signal,
      });
      const data = (await res.json().catch(() => ({}))) as StructuredApiErrorPayload & T;
      if (!res.ok) {
        throw new ApiRequestError(res.status, {
          error: data?.error || `Request failed with status ${res.status}`,
          errorCategory: data?.errorCategory,
          guidance: data?.guidance,
          suggestedModel: data?.suggestedModel,
          retryable: data?.retryable,
          retryAfterSeconds: data?.retryAfterSeconds,
        });
      }
      return data as T;
    } catch (err) {
      if (err instanceof ApiRequestError) {
        throw err;
      }
      if (err instanceof DOMException && err.name === 'AbortError') {
        throw new ApiRequestError(504, {
          error: 'The AI request timed out while waiting for a response.',
          errorCategory: 'model_availability',
          guidance:
            'The primary model may be experiencing high demand. Click Retry or switch to Gemini 3.1 Flash Lite.',
          suggestedModel: 'gemini-3.1-flash-lite',
          retryable: true,
          retryAfterSeconds: 5,
        });
      }
      throw new ApiRequestError(503, {
        error: err instanceof Error ? err.message : 'Network error communicating with AI server.',
        errorCategory: 'server',
        guidance: 'Verify your connection and click Retry, or switch to Gemini 3.1 Flash Lite.',
        suggestedModel: 'gemini-3.1-flash-lite',
        retryable: true,
        retryAfterSeconds: 5,
      });
    } finally {
      clearTimeout(timer);
      inflightRequests.delete(dedupeKey);
    }
  })();

  inflightRequests.set(dedupeKey, requestPromise);
  return requestPromise;
}

export async function fetchAiStatus(): Promise<AiStatusResponse> {
  const res = await fetch('/api/ai/status');
  if (!res.ok) {
    throw new Error('Unable to inspect AI service status.');
  }
  return (await res.json()) as AiStatusResponse;
}

export function requestProjectPlan(params: {
  prompt: string;
  category: ProjectCategory | 'auto';
  uploadedFiles?: ProjectFile[];
  appConfig?: AppGenerationConfig;
  model?: AiModelId;
}): Promise<PlanResult> {
  return postJson<PlanResult>('/api/ai/plan', params);
}

export function requestProjectGeneration(params: {
  prompt: string;
  category: ProjectCategory | 'auto';
  clarificationAnswers?: Record<string, string>;
  existingFiles?: ProjectFile[];
  appConfig?: AppGenerationConfig;
  model?: AiModelId;
}): Promise<GeneratedProjectPayload> {
  return postJson<GeneratedProjectPayload>('/api/ai/generate', params);
}

export function requestModuleGeneration(params: {
  prompt: string;
  category: ProjectCategory | 'auto';
  targetModules: import('../types').AppModuleSpec[];
  allModules: import('../types').AppModuleSpec[];
  requirements?: import('../types').RequirementAnalysisSpec;
  existingFiles: ProjectFile[];
  appConfig?: AppGenerationConfig;
  model?: AiModelId;
}): Promise<import('../types').ModuleGenerationResult> {
  return postJson<import('../types').ModuleGenerationResult>('/api/ai/generate-module', params);
}

export function requestDocumentExpansion(params: {
  documentJson: string;
  instruction?: string;
  model?: AiModelId;
}): Promise<{ newSections: DocumentSection[] }> {
  return postJson<{ newSections: DocumentSection[] }>('/api/ai/expand-document', params);
}

export function requestCodeAssist(params: {
  action: CodeAssistAction;
  prompt: string;
  activeFilePath?: string;
  selectedCode?: string;
  targetLanguage?: string;
  language?: string;
  skillLevel?: 'beginner' | 'intermediate' | 'advanced';
  errorLog?: string;
  files: ProjectFile[];
  model?: AiModelId;
}): Promise<CodeAssistResult> {
  return postJson<CodeAssistResult>('/api/ai/assist', params);
}

export function requestDesignRegeneration(params: {
  designJson: string;
  targetType: 'palette' | 'asset';
  assetId?: string;
  direction?: string;
  model?: AiModelId;
}): Promise<{
  palette?: DesignColorToken[];
  asset?: DesignAssetItem;
}> {
  return postJson('/api/ai/regenerate-design', params);
}

export function requestAiProductGeneration(params: {
  prompt: string;
  storeContext?: string;
  currency?: string;
  model?: AiModelId;
}): Promise<AiProductGenerationResult> {
  return postJson<AiProductGenerationResult>('/api/ai/product', params);
}

export async function fetchPaymentConfig(): Promise<PaymentGatewayConfig> {
  const res = await fetch('/api/payments/config');
  if (!res.ok) {
    return { stripeConfigured: false, razorpayConfigured: false, razorpayKeyId: null };
  }
  return (await res.json()) as PaymentGatewayConfig;
}

export interface ServerOrderCalculationInput {
  items: Array<{
    productId: string;
    title: string;
    unitPrice: number;
    quantity: number;
  }>;
  discountAmount: number;
  flatShippingRate: number;
  freeShippingThreshold: number;
  taxRatePercent: number;
  currency: string;
  customerEmail?: string;
  returnUrl?: string;
}

export function createStripeCheckoutSession(
  params: ServerOrderCalculationInput
): Promise<{ sessionId: string; checkoutUrl: string }> {
  return postJson('/api/payments/stripe/create-checkout-session', params);
}

export async function verifyStripeSession(sessionId: string): Promise<{
  paid: boolean;
  paymentStatus: string;
  paymentReference: string;
}> {
  const res = await fetch(
    `/api/payments/stripe/verify-session?session_id=${encodeURIComponent(sessionId)}`
  );
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data?.error || 'Stripe verification failed.');
  }
  return data;
}

export function createRazorpayOrder(
  params: ServerOrderCalculationInput
): Promise<{
  orderId: string;
  amountSubunit: number;
  currency: string;
  keyId: string;
}> {
  return postJson('/api/payments/razorpay/create-order', params);
}

export function verifyRazorpayPayment(params: {
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
}): Promise<{ verified: boolean; paymentReference: string }> {
  return postJson('/api/payments/razorpay/verify', params);
}

export async function fetchPlatformCapabilities(): Promise<HostCapabilitiesReport> {
  const res = await fetch('/api/platform/capabilities');
  if (!res.ok) {
    throw new Error('Failed to inspect host platform capabilities.');
  }
  return (await res.json()) as HostCapabilitiesReport;
}

export function testApiIntegration(provider: string): Promise<IntegrationTestResult> {
  return postJson<IntegrationTestResult>('/api/integrations/test', { provider });
}

export function verifyWorkspaceFiles(files: ProjectFile[]): Promise<WorkspaceVerifyResult> {
  return postJson<WorkspaceVerifyResult>('/api/workspace/verify', { files });
}

export function buildWorkspaceArtifact(params: {
  target: 'web_bundle' | 'html5_game_bundle' | 'android_apk' | 'android_aab' | 'ios_ipa';
  files: ProjectFile[];
  appName?: string;
  applicationId?: string;
  versionName?: string;
  versionCode?: number;
}): Promise<BuildArtifactResult> {
  return postJson<BuildArtifactResult>('/api/workspace/build-artifact', params);
}

export function scaffoldAndroidWrapper(params: {
  appName: string;
  applicationId: string;
  versionName: string;
  versionCode: number;
  entryHtmlPath?: string;
}): Promise<{ files: ProjectFile[] }> {
  return postJson<{ files: ProjectFile[] }>('/api/workspace/add-android-wrapper', params);
}

export function askAiTutor(payload: TutorRequestPayload): Promise<TutorResponsePayload> {
  return postJson<TutorResponsePayload>('/api/ai/tutor', payload);
}

export function deployWorkspaceProject(params: {
  provider: 'vercel' | 'netlify' | 'firebase_hosting' | 'cloud_run';
  files: ProjectFile[];
  projectTitle: string;
}): Promise<DeploymentResult> {
  return postJson<DeploymentResult>('/api/workspace/deploy', params);
}

export function requestSurgicalModification(params: {
  prompt: string;
  category: ProjectCategory | 'auto';
  existingFiles: ProjectFile[];
  entryPreviewFile?: string;
  model?: AiModelId;
}): Promise<SurgicalPatchResult> {
  return postJson<SurgicalPatchResult>('/api/ai/modify', params);
}

export function requestImageGeneration(params: {
  prompt: string;
  aspectRatio?: RasterAspectRatio;
  quality?: 'standard' | 'high';
  imageSize?: '1K' | '2K' | '4K';
  useSearch?: boolean;
}): Promise<{
  dataUrl: string;
  mimeType: string;
  modelUsed: string;
  caption?: string;
}> {
  return postJson('/api/ai/generate-image', params);
}

export function requestImageEdit(params: {
  prompt: string;
  referenceImageBase64: string;
  mimeType: string;
  aspectRatio?: RasterAspectRatio;
  quality?: 'standard' | 'high';
  imageSize?: '1K' | '2K' | '4K';
}): Promise<{
  dataUrl: string;
  mimeType: string;
  modelUsed: string;
  caption?: string;
}> {
  return postJson('/api/ai/edit-image', params);
}

export function executeServerSnippet(params: {
  code: string;
  language: 'javascript' | 'typescript' | 'python';
}): Promise<ServerSandboxRunResult> {
  return postJson<ServerSandboxRunResult>('/api/workspace/execute-snippet', params);
}

export function syncWorkspaceToGitHub(params: {
  files: ProjectFile[];
  repoName: string;
  branch?: string;
  commitMessage?: string;
}): Promise<GitHubSyncResult> {
  return postJson<GitHubSyncResult>('/api/workspace/github-sync', params);
}

export function scaffoldAndroidCiWorkflow(params: {
  appName: string;
}): Promise<{ files: ProjectFile[] }> {
  return postJson<{ files: ProjectFile[] }>('/api/workspace/add-android-ci', params);
}



