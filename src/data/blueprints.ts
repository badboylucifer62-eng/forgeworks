import type { ProjectCategory } from '../types';
import ecommerceImg from '../assets/images/template_ecommerce_web_1795789909997.jpg';
import mobileAppImg from '../assets/images/template_mobile_app_1795789911724.jpg';
import bizReportImg from '../assets/images/template_business_report_1795789912240.jpg';
import racing3dImg from '../assets/images/template_3d_racing_1795789911675.jpg';

export interface CreationCategoryMeta {
  id: ProjectCategory;
  label: string;
  shortLabel: string;
  description: string;
  examplePrompt: string;
}

export interface FeaturedBlueprint {
  id: string;
  title: string;
  category: ProjectCategory;
  subtitle: string;
  prompt: string;
  imagePath: string;
  techStack: string;
}

export const CREATION_CATEGORIES: CreationCategoryMeta[] = [
  {
    id: 'website',
    label: 'Website & E-commerce Builder',
    shortLabel: 'Websites & Stores',
    description:
      'Complete 10-archetype websites & online stores with drag-and-drop builder, AI product generator, cart, checkout, Stripe/Razorpay gateways, and admin dashboard.',
    examplePrompt:
      'Create an online clothing store with menswear, womenswear, size and color variations, shopping bag, coupons, customer login, and admin dashboard.',
  },
  {
    id: 'mobile_app',
    label: 'Mobile App Builder',
    shortLabel: 'Mobile Apps',
    description: 'Interactive Android & iOS prototypes with Kotlin/Swift source and APK build guides.',
    examplePrompt: 'Build an Android educational application for learning astrophysics with quizzes, progress streaks, and sign-in.',
  },
  {
    id: 'document',
    label: 'PDF & Document Studio',
    shortLabel: 'PDF & Docs',
    description: 'Multi-page reports, resumes, proposals, and ebooks with tables, charts, and PDF export.',
    examplePrompt: 'Generate a 50-page PDF business report on global clean-energy grid infrastructure with financial tables and regional charts.',
  },
  {
    id: 'game',
    label: '2D & 3D Game Engine',
    shortLabel: '2D/3D Games',
    description: 'Playable Three.js 3D worlds and Canvas 2D arcade games with physics, HUD, and audio.',
    examplePrompt: 'Create a realistic 3D racing game set on a coastal night highway with reflections, checkpoints, and engine audio.',
  },
  {
    id: 'code',
    label: 'AI Coding Assistant',
    shortLabel: 'Code Assistant',
    description: 'Generate, debug, refactor, and explain multi-language code or uploaded project files.',
    examplePrompt: 'Build a TypeScript rate-limiter middleware and token-bucket benchmark suite with full unit tests.',
  },
  {
    id: 'design',
    label: 'AI Design Studio',
    shortLabel: 'Design Studio',
    description: 'Scalable vector logos, banners, icon sets, brand palettes, and UI component kits.',
    examplePrompt: 'Design a futuristic geometric brand identity with SVG logo, hero banner, icon set, and accessible color tokens for an aerospace startup.',
  },
];

export const FEATURED_BLUEPRINTS: FeaturedBlueprint[] = [
  {
    id: 'bp-ecommerce',
    title: 'Online Clothing & Retail Store',
    category: 'website',
    subtitle: 'Storefront · Cart · Checkout · Admin',
    prompt:
      'Create an online clothing store for tailored outerwear, minimalist sneakers, and accessories with product variations, customer reviews, wishlist, shopping cart, coupon codes, checkout page, customer login/registration, order tracking, and admin dashboard.',
    imagePath: ecommerceImg,
    techStack: 'Storefront Studio · Stripe/Razorpay · Firestore',
  },
  {
    id: 'bp-mobile-edu',
    title: 'Astrophysics Learning App',
    category: 'mobile_app',
    subtitle: 'Android Compose + Interactive Preview',
    prompt: 'Build an Android educational application for astronomy and physics students featuring login screen, lesson modules, interactive quiz with instant scoring, streak tracker, and Jetpack Compose + AndroidManifest source files.',
    imagePath: mobileAppImg,
    techStack: 'Kotlin Jetpack Compose · Interactive Simulator',
  },
  {
    id: 'bp-biz-report',
    title: '50-Page Executive Report',
    category: 'document',
    subtitle: 'Multi-Chapter PDF · Tables & Charts',
    prompt: 'Generate a 50-page PDF business report analyzing 2026 Enterprise AI & Cloud Infrastructure Adoption, including executive summary, regional revenue tables, multi-year forecast charts, risk matrix, and operational roadmap.',
    imagePath: bizReportImg,
    techStack: 'Structured Document · jsPDF · Word Export',
  },
  {
    id: 'bp-3d-racing',
    title: 'Coastal Night 3D Racer',
    category: 'game',
    subtitle: 'Playable Three.js WebGL · Physics & Audio',
    prompt: 'Create a realistic 3D racing game on a coastal night highway using Three.js with dynamic headlights, streetlamps, AI traffic cars, speed HUD, lap timer, Web Audio engine sound, and keyboard + touch steering.',
    imagePath: racing3dImg,
    techStack: 'Three.js WebGL · Web Audio API',
  },
];

export interface SpecializedBlueprint {
  id: string;
  title: string;
  category: ProjectCategory;
  badge: string;
  description: string;
  prompt: string;
  techStack: string;
}

export const SPECIALIZED_BLUEPRINTS: SpecializedBlueprint[] = [
  {
    id: 'spec-ssc-cgl',
    title: 'Gov Exam Prep: SSC, Banking & Railway',
    category: 'website',
    badge: 'Full-Stack · AI Tutor · Admin',
    description:
      'Complete SSC, Banking & Railway exam preparation app with subjects & syllabus, GK, Daily Current Affairs, PYQs, timed mock tests, AI Tutor, student & admin dashboards, PDF notes, Express backend, and SQL database.',
    prompt:
      'Create a complete Government Exam Preparation Application with SSC, Banking and Railway examinations, complete subjects and syllabus, AI Tutor, GK, Daily Current Affairs, practice questions, mock tests, student dashboard, admin dashboard, backend and database integration.',
    techStack: 'Modular Web · AI Tutor · Express · SQL',
  },
  {
    id: 'spec-puzzle-100',
    title: '100-Level Number & Logic Puzzle',
    category: 'game',
    badge: 'Puzzle Game · 100 Levels',
    description:
      'Deterministic 100-level progressive number puzzle game with Easy/Medium/Hard/Expert modes, countdown timer, score tracker, reveal hints, Web Audio SFX, and saved level unlocks.',
    prompt:
      'Create a number puzzle game with 100 progressive solvable levels using a deterministic procedural level generator, Easy/Medium/Hard/Expert difficulty presets, score and streak tracker, countdown timer, hint system, level selector, restart button, Web Audio sound effects with mute toggle, and localStorage progress saving.',
    techStack: 'Canvas/DOM Engine · Web Audio · 100 Levels',
  },
  {
    id: 'spec-banking-upsc',
    title: 'Banking & UPSC Mock Exam + Tutor',
    category: 'website',
    badge: 'Exam Prep · AI Tutor',
    description:
      'Interactive IBPS/SBI PO and UPSC Prelims preparation portal with topic-wise question banks, multi-language AI tutor, answer evaluation, and weekly revision calendar.',
    prompt:
      'Build an AI-powered Banking IBPS PO & UPSC Prelims preparation app featuring subject-wise syllabus explorer, beginner-to-advanced conceptual notes, interactive AI Personal Tutor supporting step-by-step doubt solving, practice MCQ generator, timed mock examinations, weak-topic analytics, and PostgreSQL/Express API backend.',
    techStack: 'Education Studio · AI Tutor · Express · SQL',
  },
  {
    id: 'spec-3d-edu-adventure',
    title: '3D Interactive Orbital Explorer Game',
    category: 'game',
    badge: '3D Three.js · Educational',
    description:
      'Playable 3D Three.js space navigation and quiz checkpoint game with PBR planets, smooth chase camera, HUD telemetry, and Web Audio feedback.',
    prompt:
      'Create a playable 3D educational space adventure game using Three.js where players pilot a spacecraft across a 3D solar system, fly through orbital checkpoints, answer quick astronomy puzzle challenges to unlock sectors, with Three-Point Lighting, HUD telemetry, Web Audio SFX, and keyboard + touch controls.',
    techStack: 'Three.js WebGL · 3D Educational · Web Audio',
  },
  {
    id: 'spec-email-otp-auth',
    title: 'Email-Only Login + Backup 6-Digit OTP',
    category: 'website',
    badge: 'scrypt · Remember Me · Rate-Limited OTP',
    description:
      'Full-stack email-only authentication portal with scrypt password hashing, 30-day Remember Me signed sessions, on-demand 6-digit OTP (2-minute expiry), and per-IP/email rate limiting.',
    prompt:
      'Build a full-stack email-only login system for my website with email plus password login, scrypt password hashing, a Remember Me checkbox (30-day HttpOnly session), and a rate-limited backup 6-digit OTP with 2-minute expiry shown only when needed, complete with Express backend, SQL schema, and stdlib unit tests.',
    techStack: 'React / HTML5 · Express · scrypt · Rate-Limited OTP',
  },
];

export interface PlatformModuleMeta {
  id: string;
  title: string;
  subtitle: string;
  actionType: 'category' | 'website_builder' | 'ide' | 'ai_tutor' | 'capabilities';
  category?: ProjectCategory | 'auto';
  prefillPrompt?: string;
}

export const PLATFORM_MODULES: PlatformModuleMeta[] = [
  {
    id: 'mod-website',
    title: 'Website & Store Builder',
    subtitle: '10 archetypes, cart & Stripe/Razorpay',
    actionType: 'website_builder',
  },
  {
    id: 'mod-edu',
    title: 'Education App Builder',
    subtitle: 'SSC, Banking, UPSC, Courses & Exams',
    actionType: 'category',
    category: 'website',
    prefillPrompt:
      'Create an AI-powered online learning and exam preparation platform with complete subjects, chapters, AI Tutor, MCQ mock tests, student analytics dashboard, study planner, and printable notes.',
  },
  {
    id: 'mod-app',
    title: 'Application Builder',
    subtitle: 'Android, iOS, Flutter, React Native & SaaS',
    actionType: 'category',
    category: 'mobile_app',
  },
  {
    id: 'mod-game',
    title: '2D & 3D Game Builder',
    subtitle: 'Three.js 3D, Phaser 3 & Canvas 2D',
    actionType: 'category',
    category: 'game',
  },
  {
    id: 'mod-puzzle',
    title: 'Puzzle Game Builder',
    subtitle: '50-100+ level number, logic & word games',
    actionType: 'category',
    category: 'game',
    prefillPrompt:
      'Create a number and logic puzzle game with 100 levels, Easy/Medium/Hard/Expert difficulty, score, timer, hint system, restart, and Web Audio sound effects.',
  },
  {
    id: 'mod-tutor',
    title: 'AI Tutor Engine',
    subtitle: 'Multimodal doubts, MCQs & evaluation',
    actionType: 'ai_tutor',
  },
  {
    id: 'mod-backend',
    title: 'Backend Builder',
    subtitle: 'Express & FastAPI APIs + auth',
    actionType: 'category',
    category: 'website',
    prefillPrompt:
      'Build a full-stack web application with Node.js Express REST API, crypto scrypt authentication, role-based access control, parameterized PostgreSQL queries, and stdlib unit tests.',
  },
  {
    id: 'mod-db',
    title: 'Database Manager',
    subtitle: 'SQL schemas, migrations & seeds',
    actionType: 'ide',
  },
  {
    id: 'mod-api',
    title: 'API & Integrations',
    subtitle: 'Live Gemini, Stripe, Razorpay & DB checks',
    actionType: 'capabilities',
  },
  {
    id: 'mod-editor',
    title: 'Multi-Language IDE',
    subtitle: '28+ languages, Pyodide & AI debugger',
    actionType: 'ide',
  },
  {
    id: 'mod-preview',
    title: 'Live Preview Sandbox',
    subtitle: 'Responsive frames & runtime error fix',
    actionType: 'category',
    category: 'website',
  },
  {
    id: 'mod-testing',
    title: 'Testing & Debugging',
    subtitle: 'esbuild, py_compile, SQL & unit tests',
    actionType: 'ide',
  },
  {
    id: 'mod-apk',
    title: 'APK & HTML5 Packaging',
    subtitle: 'Gradle WebView wrapper & build checks',
    actionType: 'category',
    category: 'mobile_app',
  },
  {
    id: 'mod-deploy',
    title: 'Cloud Deployment',
    subtitle: 'Vercel, Netlify, Firebase & Docker',
    actionType: 'capabilities',
  },
];


