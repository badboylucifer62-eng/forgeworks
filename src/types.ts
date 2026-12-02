export type ProjectCategory =
  | 'website'
  | 'mobile_app'
  | 'document'
  | 'game'
  | 'code'
  | 'design';

export interface ProjectFile {
  id?: string;
  path: string;
  language: string;
  content: string;
}

export interface ProjectVersion {
  id: string;
  projectId: string;
  ownerId: string;
  versionNumber: number;
  label: string;
  summary: string;
  entryPreviewFile: string;
  files: ProjectFile[];
  createdAt: Date | null;
}

export interface ProjectRecord {
  id: string;
  ownerId: string;
  title: string;
  category: ProjectCategory;
  techStack: string;
  summary: string;
  entryPreviewFile: string;
  buildAndDeployNotes: string;
  limitations: string;
  currentVersion: number;
  fileCount: number;
  files: ProjectFile[];
  versions: ProjectVersion[];
  createdAt: Date | null;
  updatedAt: Date | null;
  isLocalDraft?: boolean;
}

export interface ClarifyingQuestion {
  id: string;
  question: string;
  options: string[];
}

export interface BuildStage {
  id: string;
  title: string;
  description: string;
  status: 'pending' | 'in_progress' | 'done';
}

export interface PromptProcessingInfo {
  originalChars: number;
  estimatedTokens: number;
  measuredInputTokens?: number;
  strategy: 'direct' | 'chunked_synthesis';
  chunkCount: number;
  note: string;
}

export type ModuleBuildStatus =
  | 'pending'
  | 'building'
  | 'completed'
  | 'verified'
  | 'failed';

export interface AppModuleSpec {
  id: string;
  number: number;
  title: string;
  description: string;
  targetFiles: string[];
  status: ModuleBuildStatus;
  verificationNotes?: string;
}

export interface ExamPatternSpec {
  examName: string;
  durationMinutes: number;
  totalQuestions: number;
  marksPerQuestion: number;
  negativeMarking: number;
  subjects: string[];
}

export interface RequirementAnalysisSpec {
  appSummary: string;
  appCategory: string;
  targetAudience: string[];
  roles: string[];
  screens: string[];
  frontendTech: string;
  backendTech: string;
  databaseEngine: string;
  apisRequired: string[];
  aiFeatures: string[];
  examPatterns?: ExamPatternSpec[];
}

export interface AppPlanFilePayload {
  appSummary: string;
  techStack: string;
  requirements: RequirementAnalysisSpec;
  modules: AppModuleSpec[];
  updatedAt: string;
}

export interface ModuleGenerationResult {
  moduleId: string;
  moduleStatus: ModuleBuildStatus;
  summary: string;
  files: ProjectFile[];
  completedModuleIds: string[];
  usedModel?: string;
  fallbackUsed?: boolean;
}

export interface PlanResult {
  category: ProjectCategory;
  recommendedTechStack: string;
  needsClarification: boolean;
  reasoning: string;
  questions: ClarifyingQuestion[];
  stages: BuildStage[];
  requirements?: RequirementAnalysisSpec;
  modules?: AppModuleSpec[];
  honestNotes: string;
  promptProcessing?: PromptProcessingInfo;
}

export interface GeneratedProjectPayload {
  title: string;
  category: ProjectCategory;
  techStack: string;
  summary: string;
  entryPreviewFile: string;
  files: ProjectFile[];
  buildAndDeployNotes: string;
  limitations: string;
  requirements?: RequirementAnalysisSpec;
  modules?: AppModuleSpec[];
  promptProcessing?: PromptProcessingInfo;
}

export interface DocumentChart {
  title: string;
  type: 'bar' | 'line' | 'pie';
  labels: string[];
  values: number[];
  unit?: string;
}

export interface DocumentTable {
  headers: string[];
  rows: string[][];
}

export interface DocumentSection {
  id: string;
  heading: string;
  level: 1 | 2 | 3;
  paragraphs: string[];
  bullets?: string[];
  table?: DocumentTable;
  chart?: DocumentChart;
  callout?: string;
}

export type DocumentTemplateKind =
  | 'report'
  | 'resume'
  | 'letter'
  | 'educational'
  | 'presentation'
  | 'spreadsheet';

export interface DocumentSlide {
  id: string;
  layout: 'title' | 'content' | 'two_column' | 'metrics';
  title: string;
  subtitle?: string;
  bullets: string[];
  speakerNotes?: string;
  metricCards?: Array<{ label: string; value: string }>;
}

export interface DocumentSpreadsheet {
  id: string;
  name: string;
  columns: string[];
  rows: Array<Array<string | number>>;
}

export interface StructuredDocument {
  title: string;
  subtitle: string;
  author: string;
  date: string;
  documentType: string;
  templateKind?: DocumentTemplateKind;
  accentColor: string;
  targetPages?: number;
  sections: DocumentSection[];
  slides?: DocumentSlide[];
  sheets?: DocumentSpreadsheet[];
}

export interface DesignColorToken {
  name: string;
  hex: string;
  role: string;
}

export interface DesignAssetItem {
  id: string;
  name: string;
  kind: 'logo' | 'banner' | 'icon_set' | 'illustration';
  filePath: string;
  description: string;
  svg: string;
}

export type RasterArtboardPreset = 'poster' | 'social' | 'ui_mockup' | 'hero' | 'product';
export type RasterAspectRatio = '1:1' | '3:4' | '4:3' | '9:16' | '16:9';

export interface DesignRasterAsset {
  id: string;
  name: string;
  artboardPreset: RasterArtboardPreset;
  aspectRatio: RasterAspectRatio;
  imageSize?: '1K' | '2K' | '4K';
  modelUsed: string;
  prompt: string;
  dataUrl: string;
  storageUrl?: string;
  createdAt: string;
}

export interface StructuredDesignSystem {
  brandName: string;
  styleDirection: string;
  displayFont: string;
  bodyFont: string;
  palette: DesignColorToken[];
  assets: DesignAssetItem[];
  rasterAssets?: DesignRasterAsset[];
}

export interface DiagnosticIssue {
  file: string;
  severity: 'error' | 'warning' | 'info';
  message: string;
}

export interface ChatTurn {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: number;
  plan?: PlanResult;
  clarificationAnswers?: Record<string, string>;
}

export type SkillLevel = 'beginner' | 'intermediate' | 'advanced';

export type AiModelId = 'gemini-4-hydrogen' | 'gemini-3.1-flash-lite';

export type AiErrorCategory =
  | 'model_availability'
  | 'quota'
  | 'rate_limit'
  | 'auth'
  | 'server'
  | 'validation'
  | 'payload_too_large'
  | 'unknown';

export interface StructuredApiErrorPayload {
  error: string;
  errorCategory?: AiErrorCategory;
  guidance?: string;
  suggestedModel?: AiModelId;
  retryable?: boolean;
  retryAfterSeconds?: number;
}

export type CodeAssistAction =
  | 'explain'
  | 'tutor'
  | 'debug'
  | 'fix'
  | 'refactor'
  | 'audit'
  | 'tests'
  | 'convert'
  | 'simulate'
  | 'custom'
  | 'chat';

export interface CodeAssistIssue {
  severity: 'error' | 'warning' | 'info';
  file: string;
  lineHint?: string;
  lineNumber?: number;
  whyItOccurred?: string;
  suggestedFix?: string;
  description: string;
}

export interface TutorLineStep {
  lineRange: string;
  snippet: string;
  explanation: string;
}

export interface CodingExercise {
  title: string;
  difficulty: SkillLevel;
  prompt: string;
  hint: string;
  filename: string;
  starterCode: string;
}

export interface CodeAssistResult {
  requestCategory?: 'ai_service_error' | 'coding_request';
  summary: string;
  explanation: string;
  whyItOccurred?: string;
  fileStructure?: string[];
  setupSteps?: string[];
  issuesFound: CodeAssistIssue[];
  updatedFiles: ProjectFile[];
  lineWalkthrough?: TutorLineStep[];
  exercises?: CodingExercise[];
  simulatedOutput?: string;
  suggestedModel?: AiModelId;
  usedModel?: string;
  fallbackUsed?: boolean;
  attemptCount?: number;
  promptProcessing?: PromptProcessingInfo;
}

export interface AiStatusResponse {
  ok: boolean;
  apiKeyConfigured: boolean;
  primaryModel: AiModelId;
  fallbackModel: AiModelId;
  supportedModels: AiModelId[];
  maxPromptChars?: number;
  directPromptThresholdChars?: number;
}

export type WebsiteType =
  | 'business'
  | 'portfolio'
  | 'ecommerce'
  | 'educational'
  | 'blog'
  | 'landing'
  | 'saas'
  | 'restaurant'
  | 'agency'
  | 'marketplace';

export interface ProductVariation {
  name: string;
  options: string[];
}

export interface StoreProduct {
  id: string;
  title: string;
  slug: string;
  description: string;
  category: string;
  price: number;
  discountPrice?: number | null;
  stock: number;
  sku: string;
  featured: boolean;
  rating: number;
  reviewCount: number;
  variations: ProductVariation[];
  imageUrl: string;
  imageSvg?: string;
  seoTitle: string;
  seoDescription: string;
  seoKeywords: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface StoreReview {
  id: string;
  productId: string;
  authorName: string;
  rating: number;
  comment: string;
  verifiedPurchase: boolean;
  createdAt: string;
}

export interface StoreCoupon {
  id: string;
  code: string;
  discountType: 'percent' | 'fixed';
  value: number;
  minOrderAmount: number;
  active: boolean;
  expiresAt?: string;
}

export interface StoreCustomer {
  id: string;
  name: string;
  email: string;
  phone: string;
  address: string;
  city: string;
  postalCode: string;
  country: string;
  orderCount: number;
  totalSpent: number;
  createdAt: string;
}

export interface StoreOrderItem {
  productId: string;
  title: string;
  sku: string;
  price: number;
  quantity: number;
  selectedVariations?: Record<string, string>;
  imageUrl?: string;
}

export type PaymentProviderType = 'stripe' | 'razorpay' | 'cod';
export type PaymentStatusType = 'awaiting_payment' | 'paid' | 'pending_cod' | 'failed';
export type FulfillmentStatusType = 'pending' | 'processing' | 'shipped' | 'delivered' | 'cancelled';

export interface StoreOrder {
  id: string;
  orderNumber: string;
  customerId: string;
  customerName: string;
  customerEmail: string;
  shippingAddress: string;
  items: StoreOrderItem[];
  subtotal: number;
  discountAmount: number;
  couponCode?: string;
  shippingAmount: number;
  taxAmount: number;
  total: number;
  paymentProvider: PaymentProviderType;
  paymentStatus: PaymentStatusType;
  paymentReference?: string;
  fulfillmentStatus: FulfillmentStatusType;
  trackingNumber?: string;
  createdAt: string;
  updatedAt: string;
}

export type WebsiteSectionType =
  | 'hero'
  | 'featured'
  | 'catalog'
  | 'features'
  | 'story'
  | 'testimonials'
  | 'faq'
  | 'contact'
  | 'custom';

export interface WebsiteSectionItem {
  id: string;
  title: string;
  description: string;
  meta?: string;
}

export interface WebsiteSection {
  id: string;
  type: WebsiteSectionType;
  title: string;
  subtitle: string;
  body: string;
  ctaLabel: string;
  ctaTarget: string;
  visible: boolean;
  columns?: 2 | 3 | 4;
  imageUrl?: string;
  items?: WebsiteSectionItem[];
}

export interface StoreTheme {
  primaryColor: string;
  accentColor: string;
  backgroundColor: string;
  surfaceColor: string;
  textColor: string;
  displayFont: string;
  bodyFont: string;
  galleryLayout: 'grid-3' | 'grid-4' | 'editorial';
}

export interface StoreSettings {
  currency: 'USD' | 'INR' | 'EUR' | 'GBP';
  currencySymbol: string;
  taxRatePercent: number;
  flatShippingRate: number;
  freeShippingThreshold: number;
  stripeEnabled: boolean;
  razorpayEnabled: boolean;
  codEnabled: boolean;
  contactEmail: string;
  supportPhone: string;
  address: string;
}

export interface StoreNavigationItem {
  label: string;
  page: 'home' | 'catalog' | 'cart' | 'wishlist' | 'account' | 'orders' | 'contact' | 'admin';
}

export interface StructuredStorefront {
  version: number;
  siteType: WebsiteType;
  brandName: string;
  tagline: string;
  theme: StoreTheme;
  navigation: StoreNavigationItem[];
  sections: WebsiteSection[];
  storeConfig: StoreSettings;
  products: StoreProduct[];
  coupons: StoreCoupon[];
  reviews: StoreReview[];
  customers: StoreCustomer[];
  orders: StoreOrder[];
}

export interface AiProductGenerationResult {
  title: string;
  slug: string;
  description: string;
  category: string;
  price: number;
  discountPrice?: number | null;
  stock: number;
  sku: string;
  featured: boolean;
  variations: ProductVariation[];
  seoTitle: string;
  seoDescription: string;
  seoKeywords: string;
  suggestedImageKey: 'jacket' | 'sneaker' | 'watch' | 'skincare' | 'fashion_hero' | 'workspace';
  imageSvg: string;
  promptProcessing?: PromptProcessingInfo;
}

export interface PaymentGatewayConfig {
  stripeConfigured: boolean;
  razorpayConfigured: boolean;
  razorpayKeyId: string | null;
}

export type AppArchetype =
  | 'auto'
  | 'web_app'
  | 'pwa'
  | 'ecommerce'
  | 'android_app'
  | 'ios_app'
  | 'cross_platform_mobile'
  | 'educational'
  | 'ssc_exam'
  | 'banking_exam'
  | 'upsc_exam'
  | 'railway_exam'
  | 'online_course'
  | 'ai_tutor_app'
  | 'school_college'
  | 'quiz_practice'
  | 'language_learning'
  | 'math_learning'
  | 'coding_education'
  | 'game_2d'
  | 'game_3d'
  | 'puzzle_game'
  | 'social_media'
  | 'business'
  | 'banking_demo'
  | 'booking'
  | 'ai_powered'
  | 'productivity'
  | 'utility'
  | 'saas'
  | 'custom';

export type FrontendStackChoice =
  | 'auto'
  | 'react_tailwind'
  | 'nextjs'
  | 'react_native'
  | 'flutter'
  | 'html_css_js'
  | 'phaser_canvas'
  | 'threejs_webgl';

export type BackendStackChoice =
  | 'auto'
  | 'node_express'
  | 'python_fastapi'
  | 'none';

export type DatabaseEngineChoice =
  | 'auto'
  | 'sqlite'
  | 'postgresql'
  | 'mysql'
  | 'mongodb'
  | 'firebase'
  | 'supabase';

export interface AppGenerationConfig {
  archetype: AppArchetype;
  frontend: FrontendStackChoice;
  backend: BackendStackChoice;
  database: DatabaseEngineChoice;
  authFeatures: string[];
  apiIntegrations: string[];
  autonomousPipeline: boolean;
  difficultyPreset?: 'easy' | 'medium' | 'hard' | 'expert';
  levelCount?: number;
  tutorLanguage?: string;
  examTrack?: string;
}

export interface FullStackManifestEndpoint {
  method: string;
  path: string;
  description: string;
  authRequired?: boolean;
}

export interface FullStackManifestTable {
  name: string;
  fields: string[];
  relationships?: string[];
}

export interface FullStackManifest {
  appType: string;
  frontend: string;
  backend: string;
  database: string;
  authMethods: string[];
  integrations: string[];
  endpoints: FullStackManifestEndpoint[];
  tables: FullStackManifestTable[];
  envVars: string[];
  mobileConfig?: {
    appName: string;
    applicationId: string;
    versionName: string;
    versionCode: number;
    framework: string;
  };
}

export type QcStageId =
  | 'planning'
  | 'generating'
  | 'installing_dependencies'
  | 'testing'
  | 'fixing_errors'
  | 'build_successful'
  | 'build_failed'
  | 'ready_for_export';

export interface PipelineStepState {
  id: string;
  label: string;
  detail: string;
  status: 'pending' | 'running' | 'completed' | 'warning' | 'failed';
  durationMs?: number;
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

export interface ResponsiveViewportCheck {
  viewport: 'mobile_375' | 'desktop_1280';
  widthPx: number;
  scrollWidth: number;
  hasHorizontalOverflow: boolean;
  clippedInteractiveCount: number;
  tinyTouchTargetCount: number;
  passed: boolean;
  details: string[];
}

export interface ResponsiveAuditResult {
  applicable: boolean;
  ranAt: string;
  passed: boolean;
  mobile: ResponsiveViewportCheck;
  desktop: ResponsiveViewportCheck;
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

export interface QualityControlReport {
  currentStage: QcStageId;
  stages: PipelineStepState[];
  exportGatePassed: boolean;
  blockingReasons: string[];
  dependencyAudit?: DependencyAuditResult;
  responsiveAudit?: ResponsiveAuditResult;
  lastVerifiedAt?: string;
}

export interface SurgicalPatchResult {
  mode: 'surgical_patch' | 'full_replace';
  title?: string;
  summary: string;
  techStack?: string;
  entryPreviewFile?: string;
  updatedFiles: ProjectFile[];
  deletedPaths: string[];
  promptProcessing?: PromptProcessingInfo;
  buildAndDeployNotes?: string;
  limitations?: string;
}

export interface PendingPatchReview {
  id: string;
  instruction: string;
  summary: string;
  updatedFiles: ProjectFile[];
  deletedPaths: string[];
  baseFiles: ProjectFile[];
  createdAt: number;
}

export interface CloudStorageAsset {
  id: string;
  name: string;
  contentType: string;
  sizeBytes: number;
  downloadUrl: string;
  storagePath: string;
  uploadedAt: string;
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
    github?: boolean;
  };
  platform: string;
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
  generatedConfigFiles: ProjectFile[];
  logs: string[];
  exactCommands: string[];
}

export type TutorMode =
  | 'teach'
  | 'solve_doubt'
  | 'generate_mcq'
  | 'evaluate_answer'
  | 'study_plan';

export interface TutorPracticeMcq {
  id: string;
  question: string;
  options: string[];
  correctIndex: number;
  explanation: string;
  difficulty: 'beginner' | 'intermediate' | 'advanced';
}

export interface TutorAnswerEvaluation {
  isCorrect: boolean;
  scorePercent: number;
  mistakeSummary: string;
  correctedApproach: string;
}

export interface TutorResponsePayload {
  reply: string;
  stepByStepSteps: string[];
  examples: string[];
  practiceMcqs: TutorPracticeMcq[];
  answerEvaluation?: TutorAnswerEvaluation;
  weakTopicsRecommended: string[];
  suggestedNextTopic: string;
  usedModel?: string;
  fallbackUsed?: boolean;
}

export interface TutorRequestPayload {
  message: string;
  history?: Array<{ role: 'user' | 'model'; text: string }>;
  subject: string;
  examOrLevel: string;
  language: string;
  mode: TutorMode;
  studentAnswer?: string;
  imageData?: {
    mimeType: string;
    base64: string;
  };
  model?: AiModelId;
}

export interface TutorMessage {
  id: string;
  role: 'user' | 'model';
  text: string;
  imagePreviewUrl?: string;
  language?: string;
  response?: TutorResponsePayload;
  timestamp: number;
}

export interface GameLevelSpec {
  levelNumber: number;
  title: string;
  difficulty: 'easy' | 'medium' | 'hard' | 'expert';
  timeLimitSeconds: number;
  targetScore: number;
  seedOrLayout: string;
  hintText: string;
}

export interface GameStudioManifest {
  title: string;
  dimension: '2d' | '3d';
  genre: string;
  engine: string;
  themePalette: {
    background: string;
    primary: string;
    accent: string;
  };
  difficulty: 'easy' | 'medium' | 'hard' | 'expert';
  totalLevels: number;
  controlsSummary: string;
  hasSoundFx: boolean;
  hasTimer: boolean;
  hasHints: boolean;
  levels: GameLevelSpec[];
}

export interface EducationTopicSpec {
  id: string;
  title: string;
  level: 'beginner' | 'intermediate' | 'advanced';
  summary: string;
}

export interface EducationSubjectSpec {
  id: string;
  name: string;
  chapters: EducationTopicSpec[];
}

export interface EducationManifest {
  appName: string;
  examTrack: string;
  targetLevel: string;
  subjects: EducationSubjectSpec[];
  features: string[];
  hasAiTutor: boolean;
  hasMockExams: boolean;
  hasStudyPlanner: boolean;
  supportedExams?: string[];
  examPatterns?: ExamPatternSpec[];
  hasGkAndCurrentAffairs?: boolean;
  hasPyqs?: boolean;
  hasAdminDashboard?: boolean;
  hasPdfNotes?: boolean;
}



