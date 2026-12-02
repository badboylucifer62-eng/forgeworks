import React, { useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  Code2,
  Copy,
  Download,
  FileText,
  FolderOpen,
  Gamepad2,
  Globe,
  GraduationCap,
  Layers,
  Loader2,
  Palette,
  Paperclip,
  Search,
  Smartphone,
  Sparkles,
  Store,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import {
  CREATION_CATEGORIES,
  FEATURED_BLUEPRINTS,
  PLATFORM_MODULES,
  SPECIALIZED_BLUEPRINTS,
} from '../data/blueprints';
import type {
  AppArchetype,
  AppGenerationConfig,
  BackendStackChoice,
  DatabaseEngineChoice,
  FrontendStackChoice,
  PipelineStepState,
  ProjectCategory,
  ProjectFile,
  ProjectRecord,
  WebsiteType,
} from '../types';
import { exportProjectAsZip } from '../utils/exportUtils';
import { WEBSITE_TYPE_META } from '../utils/storefrontTemplates';
import { MAX_PROMPT_CHARS } from '../utils/promptLimits';
import { PromptCounterBar } from './PromptCounterBar';

interface CreationDashboardProps {
  projects: ProjectRecord[];
  loadingProjects: boolean;
  isSignedIn: boolean;
  isGenerating: boolean;
  pipelineSteps?: PipelineStepState[];
  onStartCreation: (params: {
    prompt: string;
    category: ProjectCategory | 'auto';
    mode: 'plan' | 'build';
    uploadedFiles: ProjectFile[];
    appConfig?: AppGenerationConfig;
  }) => void;
  onOpenProject: (project: ProjectRecord) => void;
  onRenameProject: (projectId: string, newTitle: string) => void;
  onDuplicateProject: (project: ProjectRecord) => void;
  onDeleteProject: (project: ProjectRecord) => void;
  onSignIn: () => void;
  onOpenIdeWorkspace: () => void;
  onOpenWebsiteBuilder: (siteType?: WebsiteType) => void;
  onOpenAiTutor: () => void;
  onOpenCapabilities?: () => void;
}

const CATEGORY_ICONS: Record<ProjectCategory, React.ComponentType<{ className?: string }>> = {
  website: Globe,
  mobile_app: Smartphone,
  document: FileText,
  game: Gamepad2,
  code: Code2,
  design: Palette,
};

interface HeroPromptComposerProps {
  selectedCategory: ProjectCategory | 'auto';
  onSelectCategory: (cat: ProjectCategory | 'auto') => void;
  isGenerating: boolean;
  pipelineSteps?: PipelineStepState[];
  prefillRequest: { text: string; nonce: number } | null;
  onStartCreation: (params: {
    prompt: string;
    category: ProjectCategory | 'auto';
    mode: 'plan' | 'build';
    uploadedFiles: ProjectFile[];
    appConfig?: AppGenerationConfig;
  }) => void;
  onOpenIdeWorkspace: () => void;
  onOpenWebsiteBuilder: (siteType?: WebsiteType) => void;
  onOpenAiTutor: () => void;
}

const ARCHETYPE_OPTIONS: Array<{ id: AppArchetype; label: string }> = [
  { id: 'auto', label: 'Auto-Detect App Type' },
  { id: 'ssc_exam', label: 'SSC Exam Preparation App' },
  { id: 'banking_exam', label: 'Banking (IBPS / SBI) Exam App' },
  { id: 'upsc_exam', label: 'UPSC Preparation App' },
  { id: 'railway_exam', label: 'Railway (RRB) Exam App' },
  { id: 'ai_tutor_app', label: 'AI Personal Tutor App' },
  { id: 'online_course', label: 'Online Course / LMS Platform' },
  { id: 'school_college', label: 'School & College Learning App' },
  { id: 'quiz_practice', label: 'Quiz & Mock Exam App' },
  { id: 'language_learning', label: 'Language Learning App' },
  { id: 'math_learning', label: 'Mathematics Learning App' },
  { id: 'coding_education', label: 'Coding Education App' },
  { id: 'puzzle_game', label: 'Multi-Level Puzzle / Brain Game' },
  { id: 'game_2d', label: '2D Arcade / Platformer Game' },
  { id: 'game_3d', label: '3D Interactive Game (Three.js)' },
  { id: 'web_app', label: 'Full-Stack Web App' },
  { id: 'pwa', label: 'Progressive Web App (PWA)' },
  { id: 'ecommerce', label: 'E-commerce Store' },
  { id: 'saas', label: 'SaaS Platform' },
  { id: 'android_app', label: 'Android Application' },
  { id: 'ios_app', label: 'iOS Application' },
  { id: 'cross_platform_mobile', label: 'Cross-Platform Mobile' },
  { id: 'booking', label: 'Booking Application' },
  { id: 'banking_demo', label: 'Banking-Style Demo App' },
  { id: 'social_media', label: 'Social Media App' },
  { id: 'educational', label: 'Educational Platform' },
  { id: 'business', label: 'Business App' },
  { id: 'ai_powered', label: 'AI-Powered App' },
  { id: 'productivity', label: 'Productivity App' },
  { id: 'utility', label: 'Utility Tool App' },
  { id: 'custom', label: 'Custom Full-Stack App' },
];

const GAME_QUICK_GENRES = [
  {
    label: 'Number Puzzle (100 Levels)',
    prompt:
      'Create a number puzzle game with 100 progressive solvable levels using a deterministic procedural level generator, Easy/Medium/Hard/Expert difficulty, score, timer, reveal hint, restart, level selector, Web Audio sound effects, and localStorage progress.',
  },
  {
    label: 'Memory Match (50 Levels)',
    prompt:
      'Create a 50-level visual memory matching card game with increasing grid sizes, Easy/Medium/Hard/Expert timer presets, combo scoring, hints, Web Audio SFX, and saved high scores.',
  },
  {
    label: 'Sudoku & Logic Grid',
    prompt:
      'Build an interactive Sudoku & Logic puzzle game with 50 solvable levels across Easy/Medium/Hard/Expert modes, mistake counter, cell candidate notes, hint solver, timer, and synthesized Web Audio sound effects.',
  },
  {
    label: 'Word & Quiz Puzzle',
    prompt:
      'Create a 50-level word unscrambling and trivia brain game with timed rounds, clue hints, streak bonuses, Web Audio SFX, and restart/level progression.',
  },
  {
    label: '2D Platformer (Phaser / Canvas)',
    prompt:
      'Build a playable 2D platformer arcade game with Phaser 3 or Canvas 2D featuring multi-stage levels, moving platforms, collectibles, enemy patrols, smooth jumping physics, keyboard + touch controls, and Web Audio SFX.',
  },
  {
    label: '3D Adventure (Three.js)',
    prompt:
      'Create a playable 3D adventure exploration game in Three.js with glowing collectible artifacts, obstacle platforms, PBR materials, dynamic lighting, smooth chase camera, HUD score & timer, Web Audio SFX, and keyboard + touch controls.',
  },
];

const AUTH_OPTIONS = ['Email/Password', 'Google Sign-In', 'JWT Session', 'RBAC Admin Roles', 'OTP Verification'];
const INTEGRATION_OPTIONS = ['Stripe / Razorpay', 'AI Models', 'Transactional Email', 'Maps & Location', 'Cloud Storage'];

const SIMPLE_PROMPT_EXAMPLES: Array<{ label: string; category: ProjectCategory | 'auto'; prompt: string }> = [
  { label: 'Coffee shop website', category: 'website', prompt: 'Coffee shop website with menu, story, and online bean order form' },
  { label: 'Habit & task tracker', category: 'website', prompt: 'Clean habit and daily task tracker web app with streaks and categories' },
  { label: '2D space shooter', category: 'game', prompt: 'Playable 2D arcade space shooter game with waves, power-ups, and high score' },
  { label: 'Software engineer resume', category: 'document', prompt: 'Modern senior software engineer resume with skills, experience, and impact metrics' },
  { label: 'Minimal tech logo kit', category: 'design', prompt: 'Minimal geometric brand logo, hero banner, and color palette for a fintech app' },
];

const HeroPromptComposer: React.FC<HeroPromptComposerProps> = React.memo(({
  selectedCategory,
  onSelectCategory,
  isGenerating,
  pipelineSteps = [],
  prefillRequest,
  onStartCreation,
  onOpenIdeWorkspace,
  onOpenWebsiteBuilder,
  onOpenAiTutor,
}) => {
  const [prompt, setPrompt] = useState('');
  const [uploadedFiles, setUploadedFiles] = useState<ProjectFile[]>([]);
  const [localError, setLocalError] = useState<string | null>(null);
  const [showDevConfig, setShowDevConfig] = useState(false);
  const [appConfig, setAppConfig] = useState<AppGenerationConfig>({
    archetype: 'auto',
    frontend: 'auto',
    backend: 'auto',
    database: 'auto',
    authFeatures: [],
    apiIntegrations: [],
    autonomousPipeline: true,
    difficultyPreset: 'medium',
    levelCount: 50,
    tutorLanguage: 'English',
  });
  const fileInputRef = useRef<HTMLInputElement>(null);

  React.useEffect(() => {
    if (prefillRequest) {
      setPrompt(prefillRequest.text);
      setLocalError(null);
    }
  }, [prefillRequest]);

  const isOverLimit = prompt.length > MAX_PROMPT_CHARS;
  const isEmpty = !prompt.trim();

  const handleUploadFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (!fileList) return;
    const loaded: ProjectFile[] = [];
    for (const file of Array.from(fileList).slice(0, 10)) {
      if (file.size > 350_000) continue;
      const content = await file.text();
      const ext = file.name.split('.').pop()?.toLowerCase() || 'plaintext';
      loaded.push({ path: file.name, language: ext, content });
    }
    setUploadedFiles((prev) => [...prev, ...loaded]);
    e.target.value = '';
  };

  const toggleSelection = (key: 'authFeatures' | 'apiIntegrations', item: string) => {
    setAppConfig((prev) => {
      const list = prev[key];
      return {
        ...prev,
        [key]: list.includes(item) ? list.filter((v) => v !== item) : [...list, item],
      };
    });
  };

  const handleSubmit = (mode: 'plan' | 'build') => {
    if (isEmpty || isGenerating) return;
    if (isOverLimit) {
      setLocalError(
        `Your prompt is ${prompt.length.toLocaleString('en-US')} characters, which exceeds the ${MAX_PROMPT_CHARS.toLocaleString('en-US')}-character maximum.`
      );
      return;
    }
    setLocalError(null);
    onStartCreation({
      prompt: prompt.trim(),
      category: selectedCategory,
      mode,
      uploadedFiles,
      appConfig,
    });
  };

  return (
    <section className="space-y-6">
      <div className="max-w-3xl space-y-2">
        <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-slate-900 dark:text-slate-100 [text-wrap:balance]">
          Build complete websites, apps, reports, games, and design systems from one prompt.
        </h1>
        <p className="text-base text-slate-600 dark:text-slate-400 leading-relaxed">
          Describe what you want to create or upload existing source files. ForgeWorks plans the architecture, writes runnable code, validates output, and prepares exportable builds.
        </p>
      </div>

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5 space-y-4">
        {/* Category Selector Tabs */}
        <div className="flex flex-wrap items-center gap-1.5 pb-3 border-b border-slate-200 dark:border-slate-800">
          <button
            type="button"
            onClick={() => onSelectCategory('auto')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              selectedCategory === 'auto'
                ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            Auto-Detect
          </button>
          {CREATION_CATEGORIES.map((cat) => {
            const Icon = CATEGORY_ICONS[cat.id];
            const active = selectedCategory === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => onSelectCategory(cat.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {cat.shortLabel}
              </button>
            );
          })}
        </div>

        <textarea
          rows={5}
          value={prompt}
          onChange={(e) => {
            setPrompt(e.target.value);
            if (localError) setLocalError(null);
          }}
          onKeyDown={(e) => {
            if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
              handleSubmit('build');
            }
          }}
          placeholder={
            selectedCategory === 'auto'
              ? 'Describe your project (supports up to 100,000 characters with full line breaks & code blocks) — e.g. "Create an online clothing store", "Build an Android educational application", "Generate a 50-page PDF business report"...'
              : CREATION_CATEGORIES.find((c) => c.id === selectedCategory)?.examplePrompt
          }
          className={`w-full bg-transparent text-sm sm:text-base text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 resize-y min-h-[112px] max-h-[420px] focus:outline-none leading-relaxed ${
            isOverLimit ? 'ring-1 ring-red-400 rounded-md p-2 -m-1' : ''
          }`}
        />

        <PromptCounterBar value={prompt} />

        {selectedCategory === 'auto' && !prompt.trim() && (
          <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
            <span className="mr-1 font-medium text-slate-600 dark:text-slate-300">Quick simple prompts:</span>
            {SIMPLE_PROMPT_EXAMPLES.map((ex) => (
              <button
                key={ex.label}
                type="button"
                onClick={() => {
                  onSelectCategory(ex.category);
                  setPrompt(ex.prompt);
                  setLocalError(null);
                }}
                className="px-2 py-1 rounded-md border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-blue-500 hover:text-blue-600 dark:hover:text-blue-400 transition-colors"
              >
                {ex.label}
              </button>
            ))}
          </div>
        )}

        {localError && (
          <div className="px-3 py-2 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
            {localError}
          </div>
        )}

        {selectedCategory === 'website' && (
          <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2">
            <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
              <span>10 Website & Store Archetypes (click to prefill prompt or double-click to launch directly)</span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {WEBSITE_TYPE_META.map((wt) => (
                <button
                  key={wt.id}
                  type="button"
                  onClick={() => {
                    setPrompt(wt.defaultPrompt);
                    setLocalError(null);
                  }}
                  onDoubleClick={() => onOpenWebsiteBuilder(wt.id)}
                  className="px-2.5 py-1 text-xs rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-blue-500 hover:text-blue-600 dark:hover:text-blue-400"
                  title="Click to load prompt · Double-click to open directly"
                >
                  {wt.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {selectedCategory === 'game' && (
          <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              2D, 3D & Multi-Level Puzzle Game Presets (click to load prompt)
            </div>
            <div className="flex flex-wrap gap-1.5">
              {GAME_QUICK_GENRES.map((g) => (
                <button
                  key={g.label}
                  type="button"
                  onClick={() => {
                    setPrompt(g.prompt);
                    setLocalError(null);
                  }}
                  className="px-2.5 py-1 text-xs rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-blue-500 hover:text-blue-600 dark:hover:text-blue-400"
                >
                  {g.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {uploadedFiles.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
            {uploadedFiles.map((f) => (
              <div
                key={f.path}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-mono rounded-md bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300"
              >
                <span>{f.path}</span>
                <button
                  type="button"
                  onClick={() =>
                    setUploadedFiles((prev) => prev.filter((item) => item.path !== f.path))
                  }
                  className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            ))}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowDevConfig((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                showDevConfig
                  ? 'border-blue-500 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300'
                  : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              Full-Stack & Mobile Stack
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              <Paperclip className="w-3.5 h-3.5" />
              Attach Source Files
            </button>
            <button
              type="button"
              onClick={onOpenAiTutor}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-blue-200 dark:border-blue-800 bg-blue-50/70 dark:bg-blue-950/30 text-blue-700 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-900/40 whitespace-nowrap shrink-0"
            >
              <GraduationCap className="w-3.5 h-3.5" />
              AI Tutor Studio
            </button>
            <button
              type="button"
              onClick={() => onOpenWebsiteBuilder('ecommerce')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              <Store className="w-3.5 h-3.5" />
              Open Store Builder
            </button>
            <button
              type="button"
              onClick={onOpenIdeWorkspace}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              <Code2 className="w-3.5 h-3.5" />
              Open Code IDE
            </button>
            <input
              ref={fileInputRef}
              type="file"
              multiple
              onChange={handleUploadFiles}
              className="hidden"
            />
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => handleSubmit('plan')}
              disabled={isEmpty || isOverLimit || isGenerating}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              Plan & Clarify
            </button>
            <button
              type="button"
              onClick={() => handleSubmit('build')}
              disabled={isEmpty || isOverLimit || isGenerating}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              {isGenerating ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  Building...
                </>
              ) : (
                <>
                  <Sparkles className="w-3.5 h-3.5" />
                  Generate Project
                </>
              )}
            </button>
          </div>
        </div>

        {/* Collapsible Developer Full-Stack Configurator */}
        {showDevConfig && (
          <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-4 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <label className="space-y-1">
                <span className="text-slate-600 dark:text-slate-400 font-medium">App Type</span>
                <select
                  value={appConfig.archetype}
                  onChange={(e) =>
                    setAppConfig((p) => ({ ...p, archetype: e.target.value as AppArchetype }))
                  }
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                >
                  {ARCHETYPE_OPTIONS.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="space-y-1">
                <span className="text-slate-600 dark:text-slate-400 font-medium">Frontend</span>
                <select
                  value={appConfig.frontend}
                  onChange={(e) =>
                    setAppConfig((p) => ({
                      ...p,
                      frontend: e.target.value as FrontendStackChoice,
                    }))
                  }
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                >
                  <option value="auto">Auto-Select Frontend</option>
                  <option value="react_tailwind">React + Tailwind CSS</option>
                  <option value="nextjs">Next.js + TypeScript</option>
                  <option value="html_css_js">HTML5 / CSS3 / Vanilla JS</option>
                  <option value="phaser_canvas">Phaser 3 / Canvas 2D (Games)</option>
                  <option value="threejs_webgl">Three.js WebGL (3D Games)</option>
                  <option value="react_native">React Native (Mobile)</option>
                  <option value="flutter">Flutter / Dart (Mobile)</option>
                </select>
              </label>

              <label className="space-y-1">
                <span className="text-slate-600 dark:text-slate-400 font-medium">Backend Engine</span>
                <select
                  value={appConfig.backend}
                  onChange={(e) =>
                    setAppConfig((p) => ({
                      ...p,
                      backend: e.target.value as BackendStackChoice,
                    }))
                  }
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                >
                  <option value="auto">Auto-Select Backend</option>
                  <option value="node_express">Node.js + Express REST API</option>
                  <option value="python_fastapi">Python + FastAPI</option>
                  <option value="none">Frontend / Client-Only</option>
                </select>
              </label>

              <label className="space-y-1">
                <span className="text-slate-600 dark:text-slate-400 font-medium">Database Engine</span>
                <select
                  value={appConfig.database}
                  onChange={(e) =>
                    setAppConfig((p) => ({
                      ...p,
                      database: e.target.value as DatabaseEngineChoice,
                    }))
                  }
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                >
                  <option value="auto">Auto-Select Database</option>
                  <option value="postgresql">PostgreSQL (SQL + Migrations)</option>
                  <option value="sqlite">SQLite (Embedded SQL)</option>
                  <option value="mysql">MySQL</option>
                  <option value="mongodb">MongoDB / Mongoose</option>
                  <option value="firebase">Firebase Auth + Firestore</option>
                  <option value="supabase">Supabase (Postgres + Auth)</option>
                </select>
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <label className="space-y-1">
                <span className="text-slate-600 dark:text-slate-400 font-medium">
                  Tutor / App Language
                </span>
                <select
                  value={appConfig.tutorLanguage || 'English'}
                  onChange={(e) =>
                    setAppConfig((p) => ({ ...p, tutorLanguage: e.target.value }))
                  }
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                >
                  <option value="English">English</option>
                  <option value="Hindi">Hindi</option>
                  <option value="Bilingual (English + Hindi)">Bilingual (English + Hindi)</option>
                  <option value="Spanish">Spanish</option>
                  <option value="French">French</option>
                </select>
              </label>

              <label className="space-y-1">
                <span className="text-slate-600 dark:text-slate-400 font-medium">
                  Game Difficulty Preset
                </span>
                <select
                  value={appConfig.difficultyPreset || 'medium'}
                  onChange={(e) =>
                    setAppConfig((p) => ({
                      ...p,
                      difficultyPreset: e.target.value as AppGenerationConfig['difficultyPreset'],
                    }))
                  }
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                >
                  <option value="easy">Easy</option>
                  <option value="medium">Medium</option>
                  <option value="hard">Hard</option>
                  <option value="expert">Expert</option>
                </select>
              </label>

              <label className="space-y-1">
                <span className="text-slate-600 dark:text-slate-400 font-medium">
                  Puzzle / Game Levels Count
                </span>
                <input
                  type="number"
                  min={1}
                  max={250}
                  value={appConfig.levelCount || 50}
                  onChange={(e) =>
                    setAppConfig((p) => ({
                      ...p,
                      levelCount: Math.max(1, Math.min(250, Number(e.target.value) || 50)),
                    }))
                  }
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 tabular-nums"
                />
              </label>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <div className="text-slate-600 dark:text-slate-400 font-medium">
                  Auth & Security Modules
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {AUTH_OPTIONS.map((item) => {
                    const active = appConfig.authFeatures.includes(item);
                    return (
                      <button
                        key={item}
                        type="button"
                        onClick={() => toggleSelection('authFeatures', item)}
                        className={`px-2.5 py-1 rounded-md border transition-colors ${
                          active
                            ? 'bg-blue-600 text-white border-blue-600'
                            : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-slate-400'
                        }`}
                      >
                        {item}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="text-slate-600 dark:text-slate-400 font-medium">
                  API Integrations
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {INTEGRATION_OPTIONS.map((item) => {
                    const active = appConfig.apiIntegrations.includes(item);
                    return (
                      <button
                        key={item}
                        type="button"
                        onClick={() => toggleSelection('apiIntegrations', item)}
                        className={`px-2.5 py-1 rounded-md border transition-colors ${
                          active
                            ? 'bg-blue-600 text-white border-blue-600'
                            : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-slate-400'
                        }`}
                      >
                        {item}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <label className="inline-flex items-center gap-2 text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={appConfig.autonomousPipeline}
                onChange={(e) =>
                  setAppConfig((p) => ({ ...p, autonomousPipeline: e.target.checked }))
                }
                className="rounded border-slate-300 text-blue-600"
              />
              <span>
                Run Autonomous Verification & Self-Healing Pipeline (automatically checks syntax, SQL schemas, security boundaries, unit tests, and auto-fixes errors before opening preview)
              </span>
            </label>
          </div>
        )}

        {/* Live Autonomous Pipeline Progress During Generation */}
        {isGenerating && pipelineSteps.length > 0 && (
          <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
            <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
              Autonomous Build Progress
            </div>
            <div
              className={`grid grid-cols-1 sm:grid-cols-2 ${
                pipelineSteps.length >= 5 ? 'lg:grid-cols-5' : 'lg:grid-cols-4'
              } gap-2.5 text-xs`}
            >
              {pipelineSteps.map((step) => (
                <div
                  key={step.id}
                  className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex items-start gap-2"
                >
                  {step.status === 'running' ? (
                    <Loader2 className="w-3.5 h-3.5 text-blue-600 animate-spin shrink-0 mt-0.5" />
                  ) : step.status === 'completed' ? (
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                  ) : step.status === 'failed' ? (
                    <XCircle className="w-3.5 h-3.5 text-red-600 shrink-0 mt-0.5" />
                  ) : (
                    <span className="w-3.5 h-3.5 inline-flex items-center justify-center text-slate-400 shrink-0">
                      ·
                    </span>
                  )}
                  <div className="min-w-0">
                    <div className="font-medium text-slate-900 dark:text-slate-100">
                      {step.label}
                    </div>
                    {step.detail && (
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {step.detail}
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </section>
  );
});

export const CreationDashboard: React.FC<CreationDashboardProps> = ({
  projects,
  loadingProjects,
  isSignedIn,
  isGenerating,
  pipelineSteps = [],
  onStartCreation,
  onOpenProject,
  onRenameProject,
  onDuplicateProject,
  onDeleteProject,
  onSignIn,
  onOpenIdeWorkspace,
  onOpenWebsiteBuilder,
  onOpenAiTutor,
  onOpenCapabilities,
}) => {
  const [selectedCategory, setSelectedCategory] = useState<ProjectCategory | 'auto'>('auto');
  const [prefillRequest, setPrefillRequest] = useState<{ text: string; nonce: number } | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [tableCategoryFilter, setTableCategoryFilter] = useState<ProjectCategory | 'all'>('all');
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameText, setRenameText] = useState('');
  const [imgErrors, setImgErrors] = useState<Record<string, boolean>>({});

  const filteredProjects = useMemo(() => {
    return projects.filter((p) => {
      const matchesCat = tableCategoryFilter === 'all' || p.category === tableCategoryFilter;
      const q = searchQuery.trim().toLowerCase();
      const matchesSearch =
        !q ||
        p.title.toLowerCase().includes(q) ||
        p.techStack.toLowerCase().includes(q) ||
        p.summary.toLowerCase().includes(q);
      return matchesCat && matchesSearch;
    });
  }, [projects, tableCategoryFilter, searchQuery]);

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-12">
      {/* Hero Composer */}
      <HeroPromptComposer
        selectedCategory={selectedCategory}
        onSelectCategory={setSelectedCategory}
        isGenerating={isGenerating}
        pipelineSteps={pipelineSteps}
        prefillRequest={prefillRequest}
        onStartCreation={onStartCreation}
        onOpenIdeWorkspace={onOpenIdeWorkspace}
        onOpenWebsiteBuilder={onOpenWebsiteBuilder}
        onOpenAiTutor={onOpenAiTutor}
      />

      {/* Featured Blueprints */}
      <section className="space-y-4">
        <div className="flex items-baseline justify-between">
          <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
            Featured Creation Blueprints
          </h2>
          <span className="text-xs text-slate-500 dark:text-slate-400">
            Click any blueprint to launch generation
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
          {FEATURED_BLUEPRINTS.map((bp) => {
            const Icon = CATEGORY_ICONS[bp.category];
            const hasImgErr = imgErrors[bp.id];
            return (
              <div
                key={bp.id}
                className="group bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden flex flex-col hover:border-slate-300 dark:hover:border-slate-700 transition-colors"
              >
                <div className="aspect-[4/3] bg-slate-100 dark:bg-slate-800 overflow-hidden">
                  {!hasImgErr ? (
                    <img
                      src={bp.imagePath}
                      alt={bp.title}
                      loading="lazy"
                      decoding="async"
                      referrerPolicy="no-referrer"
                      onError={() => setImgErrors((prev) => ({ ...prev, [bp.id]: true }))}
                      className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-200"
                    />
                  ) : (
                    <div className="w-full h-full flex flex-col items-center justify-center p-4 text-slate-400">
                      <Icon className="w-8 h-8 mb-2" />
                      <span className="text-xs font-medium">{bp.title}</span>
                    </div>
                  )}
                </div>

                <div className="p-4 flex-1 flex flex-col justify-between space-y-3">
                  <div className="space-y-1">
                    <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                      {bp.subtitle}
                    </div>
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {bp.title}
                    </h3>
                  </div>

                  <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedCategory(bp.category);
                        setPrefillRequest({ text: bp.prompt, nonce: Date.now() });
                      }}
                      className="text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
                    >
                      Edit Prompt
                    </button>
                    <button
                      type="button"
                      disabled={isGenerating}
                      onClick={() =>
                        onStartCreation({
                          prompt: bp.prompt,
                          category: bp.category,
                          mode: 'build',
                          uploadedFiles: [],
                        })
                      }
                      className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline disabled:opacity-50"
                    >
                      Build Now
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Specialized Education, Exam Prep & 2D/3D Puzzle Game Blueprints */}
      <section className="space-y-4">
        <div className="flex items-baseline justify-between">
          <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
            Education, AI Tutor & 2D/3D Puzzle Game Templates
          </h2>
          <span className="text-xs text-slate-500 dark:text-slate-400">
            One-prompt full-stack learning apps & multi-level playable games
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {SPECIALIZED_BLUEPRINTS.map((spec) => (
            <div
              key={spec.id}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-col justify-between space-y-3 hover:border-slate-300 dark:hover:border-slate-700 transition-colors"
            >
              <div className="space-y-1.5">
                <div className="text-[11px] font-medium text-blue-600 dark:text-blue-400">
                  {spec.badge}
                </div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {spec.title}
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                  {spec.description}
                </p>
              </div>
              <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedCategory(spec.category);
                    setPrefillRequest({ text: spec.prompt, nonce: Date.now() });
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                  className="text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
                >
                  Edit Prompt
                </button>
                <button
                  type="button"
                  disabled={isGenerating}
                  onClick={() =>
                    onStartCreation({
                      prompt: spec.prompt,
                      category: spec.category,
                      mode: 'build',
                      uploadedFiles: [],
                    })
                  }
                  className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline disabled:opacity-50"
                >
                  Build Now
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Unified 14-Module Workspace Directory */}
      <section className="space-y-4">
        <div className="flex items-baseline justify-between">
          <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
            Platform Studios & Engineering Modules
          </h2>
          <span className="text-xs text-slate-500 dark:text-slate-400">
            Click any module to launch or load its builder workspace
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-7 gap-2.5">
          {PLATFORM_MODULES.map((mod) => (
            <button
              key={mod.id}
              type="button"
              onClick={() => {
                if (mod.actionType === 'website_builder') {
                  onOpenWebsiteBuilder('ecommerce');
                } else if (mod.actionType === 'ide') {
                  onOpenIdeWorkspace();
                } else if (mod.actionType === 'ai_tutor') {
                  onOpenAiTutor();
                } else if (mod.actionType === 'capabilities' && onOpenCapabilities) {
                  onOpenCapabilities();
                } else {
                  setSelectedCategory(mod.category || 'auto');
                  if (mod.prefillPrompt) {
                    setPrefillRequest({ text: mod.prefillPrompt, nonce: Date.now() });
                  }
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }
              }}
              className="p-3 text-left rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-blue-500 transition-colors space-y-1"
            >
              <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                {mod.title}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                {mod.subtitle}
              </div>
            </button>
          ))}
        </div>
      </section>

      {/* Saved Projects Management Table */}
      <section id="projects-section" className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
              Your Projects
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {isSignedIn
                ? 'Synced to your cloud workspace with version history.'
                : 'Sign in with Google to save, duplicate, and sync projects across sessions.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search projects..."
                className="pl-8 pr-3 py-1.5 text-xs rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 w-48"
              />
            </div>

            <select
              value={tableCategoryFilter}
              onChange={(e) => setTableCategoryFilter(e.target.value as ProjectCategory | 'all')}
              className="px-3 py-1.5 text-xs rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300"
            >
              <option value="all">All Categories</option>
              {CREATION_CATEGORIES.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.shortLabel}
                </option>
              ))}
            </select>

            {!isSignedIn && (
              <button
                type="button"
                onClick={onSignIn}
                className="px-3 py-1.5 text-xs font-medium rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:opacity-90 whitespace-nowrap shrink-0"
              >
                Sign In to Sync
              </button>
            )}
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          {loadingProjects ? (
            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {[1, 2, 3].map((i) => (
                <div key={i} className="px-4 py-3.5 flex items-center justify-between animate-pulse">
                  <div className="h-4 w-48 bg-slate-200 dark:bg-slate-800 rounded" />
                  <div className="h-4 w-24 bg-slate-200 dark:bg-slate-800 rounded" />
                </div>
              ))}
            </div>
          ) : filteredProjects.length === 0 ? (
            <div className="p-10 text-center space-y-2">
              <FolderOpen className="w-7 h-7 text-slate-400 mx-auto" />
              <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                {projects.length === 0 ? 'No saved projects yet' : 'No matching projects'}
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-sm mx-auto">
                {projects.length === 0
                  ? 'Generate your first website, mobile app, PDF report, 3D game, or design kit using the prompt composer above.'
                  : 'Try clearing your search filter or selecting All Categories.'}
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                    <th className="py-2.5 px-4 font-medium">Project</th>
                    <th className="py-2.5 px-4 font-medium">Category</th>
                    <th className="py-2.5 px-4 font-medium">Tech Stack</th>
                    <th className="py-2.5 px-4 font-medium text-right">Files</th>
                    <th className="py-2.5 px-4 font-medium text-right">Version</th>
                    <th className="py-2.5 px-4 font-medium text-right">Updated</th>
                    <th className="py-2.5 px-4 font-medium text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {filteredProjects.map((project) => {
                    const Icon = CATEGORY_ICONS[project.category] || Globe;
                    const isRenaming = renamingId === project.id;
                    return (
                      <tr
                        key={project.id}
                        className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors"
                      >
                        <td className="py-2.5 px-4">
                          {isRenaming ? (
                            <form
                              onSubmit={(e) => {
                                e.preventDefault();
                                onRenameProject(project.id, renameText);
                                setRenamingId(null);
                              }}
                              className="flex items-center gap-1.5"
                            >
                              <input
                                type="text"
                                value={renameText}
                                onChange={(e) => setRenameText(e.target.value)}
                                className="px-2 py-1 text-xs rounded border border-blue-500 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                                autoFocus
                              />
                              <button
                                type="submit"
                                className="px-2 py-1 text-xs rounded bg-blue-600 text-white"
                              >
                                Save
                              </button>
                            </form>
                          ) : (
                            <button
                              type="button"
                              onClick={() => onOpenProject(project)}
                              className="font-medium text-slate-900 dark:text-slate-100 hover:text-blue-600 dark:hover:text-blue-400 text-left"
                            >
                              {project.title}
                              {project.isLocalDraft ? ' (Local Draft)' : ''}
                            </button>
                          )}
                        </td>
                        <td className="py-2.5 px-4 text-slate-600 dark:text-slate-400">
                          <span className="inline-flex items-center gap-1.5">
                            <Icon className="w-3.5 h-3.5" />
                            {CREATION_CATEGORIES.find((c) => c.id === project.category)?.shortLabel ||
                              project.category}
                          </span>
                        </td>
                        <td className="py-2.5 px-4 text-slate-600 dark:text-slate-400 max-w-[200px] truncate">
                          {project.techStack || 'Standard'}
                        </td>
                        <td className="py-2.5 px-4 text-right tabular-nums text-slate-600 dark:text-slate-400">
                          {project.fileCount}
                        </td>
                        <td className="py-2.5 px-4 text-right tabular-nums text-slate-600 dark:text-slate-400">
                          v{project.currentVersion}
                        </td>
                        <td className="py-2.5 px-4 text-right tabular-nums text-slate-500 dark:text-slate-400">
                          {project.updatedAt
                            ? project.updatedAt.toLocaleDateString()
                            : 'Just now'}
                        </td>
                        <td className="py-2.5 px-4 text-right">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => onOpenProject(project)}
                              className="px-2 py-1 text-xs font-medium rounded text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/40"
                            >
                              Open
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setRenamingId(project.id);
                                setRenameText(project.title);
                              }}
                              className="px-2 py-1 text-xs text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
                            >
                              Rename
                            </button>
                            <button
                              type="button"
                              onClick={() => onDuplicateProject(project)}
                              title="Duplicate"
                              className="p-1 text-slate-500 hover:text-slate-900 dark:hover:text-slate-100"
                            >
                              <Copy className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => exportProjectAsZip(project)}
                              title="Download ZIP"
                              className="p-1 text-slate-500 hover:text-slate-900 dark:hover:text-slate-100"
                            >
                              <Download className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onDeleteProject(project)}
                              title="Delete"
                              className="p-1 text-slate-500 hover:text-red-600"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>
    </div>
  );
};
