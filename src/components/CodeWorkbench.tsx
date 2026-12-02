import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  Bot,
  Braces,
  Bug,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  Eye,
  FileCode2,
  FilePlus,
  FlaskConical,
  FolderArchive,
  GraduationCap,
  Loader2,
  Play,
  Replace,
  RotateCw,
  Search,
  ShieldAlert,
  Sparkles,
  Square,
  Terminal,
  Trash2,
  Upload,
  Wand2,
  WrapText,
  Wrench,
  X,
} from 'lucide-react';
import type {
  AiModelId,
  CodeAssistAction,
  CodeAssistResult,
  CodingExercise,
  ProjectFile,
  SkillLevel,
  StructuredApiErrorPayload,
} from '../types';
import { buildPreviewHtml, runProjectDiagnostics } from '../utils/previewBundler';
import {
  buildJsSandboxRunnerHtml,
  buildPythonPyodideSandboxHtml,
  buildSqlSandboxRunnerHtml,
  computeLineDiff,
  getDiffStats,
} from '../utils/codeDiff';
import {
  detectLanguageSpec,
  getLanguageSpecById,
  IDE_LANGUAGES,
} from '../utils/languageRegistry';
import {
  getAutocompleteSuggestions,
  tokenizeCodeLine,
  type CompletionCandidate,
  type TokenKind,
} from '../utils/syntaxHighlight';
import { findMatchesInText, formatCodeByLanguage } from '../utils/codeFormatter';
import { PromptCounterBar } from './PromptCounterBar';
import { MAX_PROMPT_CHARS } from '../utils/promptLimits';
import { executeServerSnippet } from '../services/aiClient';

interface CodeWorkbenchProps {
  files: ProjectFile[];
  activeFilePath: string;
  entryPreviewFile?: string;
  preferredModel: AiModelId;
  onChangePreferredModel: (model: AiModelId) => void;
  lastAiError?: StructuredApiErrorPayload | null;
  onClearAiError?: () => void;
  onSelectFile: (path: string) => void;
  onChangeFileContent: (path: string, content: string) => void;
  onAddFile: (file: ProjectFile) => void;
  onDeleteFile: (path: string) => void;
  onUploadFiles: (files: ProjectFile[]) => void;
  onRunAiAction: (params: {
    action: CodeAssistAction;
    filePath: string;
    prompt?: string;
    selectedCode?: string;
    targetLanguage?: string;
    language?: string;
    skillLevel?: SkillLevel;
    errorLog?: string;
    autoApply?: boolean;
    modelOverride?: AiModelId;
  }) => Promise<CodeAssistResult | null>;
  onApplyAiFiles: (updatedFiles: ProjectFile[], label: string) => Promise<void> | void;
  onExportProject?: () => void;
  onSwitchToFullPreview?: () => void;
  aiBusy?: boolean;
}

interface SandboxLogEntry {
  level: 'log' | 'info' | 'warn' | 'error' | 'done';
  text: string;
}

const TOKEN_CLASSES: Record<TokenKind, string> = {
  plain: 'text-slate-800 dark:text-slate-200',
  keyword: 'text-blue-700 dark:text-blue-400 font-medium',
  string: 'text-emerald-700 dark:text-emerald-400',
  comment: 'text-slate-400 dark:text-slate-500 italic',
  number: 'text-amber-700 dark:text-amber-400',
  type: 'text-teal-700 dark:text-teal-300',
  function: 'text-indigo-700 dark:text-indigo-300',
};

const QUICK_AI_PRESETS: Array<{ label: string; action: CodeAssistAction; prompt: string }> = [
  {
    label: 'Add validation',
    action: 'custom',
    prompt: 'Add thorough input validation, defensive bounds checks, and clean error handling.',
  },
  {
    label: 'Types & docs',
    action: 'custom',
    prompt: 'Add clear docstrings/comments and tighten type safety without changing public behavior.',
  },
  {
    label: 'Optimize',
    action: 'refactor',
    prompt: 'Optimize time and memory complexity and eliminate redundant work.',
  },
  {
    label: 'Edge cases',
    action: 'audit',
    prompt: 'Audit for null/undefined dereferences, off-by-one bugs, and security issues.',
  },
];

const PROJECT_STARTER_PROMPTS = [
  { label: 'API Service', prompt: 'Build a complete REST API service with routing, validation, error middleware, and tests.' },
  { label: 'Database Schema', prompt: 'Design a normalized relational SQL schema with tables, indexes, seed rows, and analytical queries.' },
  { label: 'Automation Script', prompt: 'Create a complete CLI automation script with argument parsing, logging, and dry-run mode.' },
  { label: 'Desktop / GUI App', prompt: 'Create a complete desktop application module with state management, views, and persistence.' },
];

const PYTHON_FUNDAMENTAL_TOPICS = [
  {
    label: 'Variables & Data Types',
    prompt:
      'Generate a complete, runnable Python fundamentals program demonstrating variables, strings, integers, floats, booleans, type conversion, and f-strings with beginner-friendly comments, expected output, line-by-line explanation, and 1 practice exercise.',
  },
  {
    label: 'Loops & Conditionals',
    prompt:
      'Generate a complete, runnable Python program demonstrating if/elif/else conditionals, for loops, while loops, and list comprehensions with clear comments, expected output, and line-by-line explanation.',
  },
  {
    label: 'Functions & Recursion',
    prompt:
      'Generate a complete, runnable Python program demonstrating functions, default arguments, return values, and recursion (factorial and Fibonacci) with beginner-friendly explanation and expected output.',
  },
  {
    label: 'Lists, Tuples & Dicts',
    prompt:
      'Generate a complete, runnable Python program demonstrating lists, dictionaries, sets, and tuples with practical CRUD operations, comments, and expected output.',
  },
  {
    label: 'Error Handling (try/except)',
    prompt:
      'Generate a complete, runnable Python program demonstrating try/except/else/finally error handling, custom exceptions, and input validation with beginner-friendly explanations.',
  },
  {
    label: 'OOP Classes & Objects',
    prompt:
      'Generate a complete, runnable Python program demonstrating classes, __init__, instance methods, inheritance, and properties with clear comments and expected output.',
  },
];

export const CodeWorkbench: React.FC<CodeWorkbenchProps> = ({
  files,
  activeFilePath,
  entryPreviewFile,
  preferredModel,
  onChangePreferredModel,
  lastAiError,
  onClearAiError,
  onSelectFile,
  onChangeFileContent,
  onAddFile,
  onDeleteFile,
  onUploadFiles,
  onRunAiAction,
  onApplyAiFiles,
  onExportProject,
  onSwitchToFullPreview,
  aiBusy,
}) => {
  const [openTabs, setOpenTabs] = useState<string[]>(() =>
    activeFilePath ? [activeFilePath] : files[0] ? [files[0].path] : []
  );
  const [newFileName, setNewFileName] = useState('');
  const [showNewFileInput, setShowNewFileInput] = useState(false);
  const [fileSearch, setFileSearch] = useState('');
  const [wordWrap, setWordWrap] = useState(false);
  const [copiedFile, setCopiedFile] = useState(false);
  const [editorNotice, setEditorNotice] = useState<string | null>(null);
  const [cursorPos, setCursorPos] = useState({ line: 1, col: 1 });
  const [selectedCode, setSelectedCode] = useState('');
  const [highlightedLine, setHighlightedLine] = useState<number | null>(null);

  // Multi-language & skill level state
  const [languageOverride, setLanguageOverride] = useState<Record<string, string>>({});
  const [skillLevel, setSkillLevel] = useState<SkillLevel>('intermediate');
  const [targetLanguage, setTargetLanguage] = useState('Python');

  // Find & Replace bar
  const [findOpen, setFindOpen] = useState(false);
  const [findQuery, setFindQuery] = useState('');
  const [replaceQuery, setReplaceQuery] = useState('');
  const [findCaseSensitive, setFindCaseSensitive] = useState(false);
  const [activeMatchIdx, setActiveMatchIdx] = useState(0);

  // Autocomplete popup
  const [completions, setCompletions] = useState<CompletionCandidate[]>([]);
  const [completionPrefix, setCompletionPrefix] = useState('');
  const [completionIndex, setCompletionIndex] = useState(0);

  // AI Assistant & IDE drawer
  const [commandInput, setCommandInput] = useState('');
  const [assistResult, setAssistResult] = useState<CodeAssistResult | null>(null);
  const [pendingChanges, setPendingChanges] = useState<ProjectFile[]>([]);
  const [diffFilePath, setDiffFilePath] = useState<string>('');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerTab, setDrawerTab] = useState<'ai' | 'console' | 'preview' | 'debug' | 'tutor' | 'diff'>('ai');
  const [revealedHints, setRevealedHints] = useState<Record<number, boolean>>({});
  const [dismissedAiNotice, setDismissedAiNotice] = useState(false);
  const [lastAssistParams, setLastAssistParams] = useState<{
    action: CodeAssistAction;
    filePath: string;
    prompt?: string;
    selectedCode?: string;
    targetLanguage?: string;
    language?: string;
    skillLevel?: SkillLevel;
    errorLog?: string;
  } | null>(null);

  // Sandbox runner state
  const [sandboxRunId, setSandboxRunId] = useState<string>('');
  const [sandboxSrcDoc, setSandboxSrcDoc] = useState<string>('');
  const [sandboxLogs, setSandboxLogs] = useState<SandboxLogEntry[]>([]);
  const [isExecuting, setIsExecuting] = useState(false);
  const [previewSeed, setPreviewSeed] = useState(0);

  const uploadRef = useRef<HTMLInputElement>(null);
  const editorRef = useRef<HTMLTextAreaElement>(null);
  const gutterRef = useRef<HTMLDivElement>(null);
  const highlightRef = useRef<HTMLDivElement>(null);
  const commandInputRef = useRef<HTMLTextAreaElement>(null);
  const findInputRef = useRef<HTMLInputElement>(null);
  const execTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const assistInFlightRef = useRef(false);

  const activeFile = useMemo(
    () => files.find((f) => f.path === activeFilePath) || files[0],
    [files, activeFilePath]
  );

  const activeLanguageSpec = useMemo(() => {
    if (!activeFile) return getLanguageSpecById('javascript');
    const override = languageOverride[activeFile.path];
    if (override) return getLanguageSpecById(override);
    return detectLanguageSpec(activeFile.path, activeFile.language);
  }, [activeFile, languageOverride]);

  const diagnostics = useMemo(() => runProjectDiagnostics(files), [files]);

  const flaggedLinesMap = useMemo(() => {
    const map = new Map<number, 'error' | 'warning'>();
    if (!activeFile) return map;
    if (assistResult?.issuesFound) {
      for (const iss of assistResult.issuesFound) {
        if (iss.file === activeFile.path || iss.file === activeFile.path.split('/').pop()) {
          const ln =
            iss.lineNumber ||
            Number(iss.lineHint?.match(/\d+/)?.[0] || 0);
          if (ln > 0) {
            map.set(ln, iss.severity === 'error' ? 'error' : 'warning');
          }
        }
      }
    }
    return map;
  }, [activeFile, assistResult]);

  useEffect(() => {
    if (!activeFile) return;
    setOpenTabs((prev) => (prev.includes(activeFile.path) ? prev : [...prev, activeFile.path]));
  }, [activeFile]);

  useEffect(() => {
    setOpenTabs((prev) => prev.filter((p) => files.some((f) => f.path === p)));
  }, [files]);

  useEffect(() => {
    const handler = (ev: MessageEvent) => {
      if (
        ev.data &&
        ev.data.source === 'forgeworks-sandbox' &&
        ev.data.runId === sandboxRunId
      ) {
        const level = ev.data.level as SandboxLogEntry['level'];
        setSandboxLogs((prev) => [
          ...prev,
          { level, text: String(ev.data.text || '') },
        ]);
        if (level === 'done') {
          setIsExecuting(false);
          if (execTimeoutRef.current) {
            clearTimeout(execTimeoutRef.current);
            execTimeoutRef.current = null;
          }
        }
      }
    };
    window.addEventListener('message', handler);
    return () => window.removeEventListener('message', handler);
  }, [sandboxRunId]);

  useEffect(() => {
    const onKeyDown = (ev: KeyboardEvent) => {
      if ((ev.metaKey || ev.ctrlKey) && ev.key.toLowerCase() === 'k') {
        ev.preventDefault();
        commandInputRef.current?.focus();
      } else if ((ev.metaKey || ev.ctrlKey) && ev.key.toLowerCase() === 'f') {
        ev.preventDefault();
        setFindOpen(true);
        setTimeout(() => findInputRef.current?.focus(), 20);
      } else if (ev.key === 'Escape') {
        if (completions.length > 0) {
          setCompletions([]);
        } else if (findOpen) {
          setFindOpen(false);
        } else if (drawerOpen) {
          setDrawerOpen(false);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [drawerOpen, findOpen, completions.length]);

  useEffect(() => {
    setEditorNotice(null);
    setSelectedCode('');
    setCompletions([]);
    setHighlightedLine(null);
    setCursorPos({ line: 1, col: 1 });
  }, [activeFilePath]);

  useEffect(() => {
    return () => {
      if (execTimeoutRef.current) clearTimeout(execTimeoutRef.current);
    };
  }, []);

  const filteredFiles = useMemo(() => {
    const q = fileSearch.trim().toLowerCase();
    if (!q) return files.map((f) => ({ file: f, contentMatches: 0 }));
    return files
      .map((f) => {
        const pathMatch = f.path.toLowerCase().includes(q);
        const contentLower = f.content.toLowerCase();
        let count = 0;
        let idx = contentLower.indexOf(q);
        while (idx !== -1 && count < 99) {
          count++;
          idx = contentLower.indexOf(q, idx + q.length);
        }
        if (!pathMatch && count === 0) return null;
        return { file: f, contentMatches: count };
      })
      .filter((item): item is { file: ProjectFile; contentMatches: number } => item !== null);
  }, [files, fileSearch]);

  const findMatches = useMemo(
    () => (activeFile ? findMatchesInText(activeFile.content, findQuery, findCaseSensitive) : []),
    [activeFile, findQuery, findCaseSensitive]
  );

  const lines = useMemo(
    () => (activeFile ? activeFile.content.split('\n') : []),
    [activeFile]
  );

  const tokenizedLines = useMemo(
    () => lines.map((line) => tokenizeCodeLine(line, activeLanguageSpec)),
    [lines, activeLanguageSpec]
  );

  const activeDiffFile = useMemo(
    () => pendingChanges.find((f) => f.path === diffFilePath) || pendingChanges[0],
    [pendingChanges, diffFilePath]
  );

  const activeDiffLines = useMemo(() => {
    if (!activeDiffFile) return [];
    const existing = files.find((f) => f.path === activeDiffFile.path);
    return computeLineDiff(existing?.content || '', activeDiffFile.content);
  }, [activeDiffFile, files]);

  const activeDiffStats = useMemo(() => getDiffStats(activeDiffLines), [activeDiffLines]);

  const hasHtmlPreview = useMemo(
    () =>
      files.some((f) => f.path.toLowerCase().endsWith('.html')) ||
      activeLanguageSpec.executionMode === 'html-preview',
    [files, activeLanguageSpec.executionMode]
  );

  const previewHtmlDoc = useMemo(() => {
    if (!hasHtmlPreview) return '';
    if (activeFile?.path.toLowerCase().endsWith('.html')) {
      return buildPreviewHtml(files, activeFile.path);
    }
    if (entryPreviewFile && entryPreviewFile.toLowerCase().endsWith('.html')) {
      return buildPreviewHtml(files, entryPreviewFile);
    }
    const htmlFile = files.find((f) => f.path.toLowerCase().endsWith('.html'));
    return htmlFile ? buildPreviewHtml(files, htmlFile.path) : '';
  }, [files, activeFile, entryPreviewFile, hasHtmlPreview]);

  const jumpToLine = (lineNum: number) => {
    if (!activeFile || !editorRef.current || lineNum < 1) return;
    const allLines = activeFile.content.split('\n');
    const clamped = Math.min(lineNum, allLines.length);
    let offset = 0;
    for (let i = 0; i < clamped - 1; i++) {
      offset += allLines[i].length + 1;
    }
    const el = editorRef.current;
    el.focus();
    el.selectionStart = offset;
    el.selectionEnd = offset + (allLines[clamped - 1]?.length || 0);
    const targetTop = Math.max(0, (clamped - 4) * 24);
    el.scrollTop = targetTop;
    if (gutterRef.current) gutterRef.current.scrollTop = targetTop;
    if (highlightRef.current) highlightRef.current.scrollTop = targetTop;
    setHighlightedLine(clamped);
    setCursorPos({ line: clamped, col: 1 });
  };

  const handleCreateFile = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = newFileName.trim().replace(/^\/+/, '');
    if (!cleaned) return;
    if (files.some((f) => f.path === cleaned)) {
      onSelectFile(cleaned);
      setShowNewFileInput(false);
      setNewFileName('');
      return;
    }
    const spec = detectLanguageSpec(cleaned);
    onAddFile({
      path: cleaned,
      language: spec.id,
      content: '',
    });
    onSelectFile(cleaned);
    setNewFileName('');
    setShowNewFileInput(false);
  };

  const handleCreateFromLanguage = (langId: string) => {
    const spec = getLanguageSpecById(langId);
    let candidate = spec.defaultFilename;
    let counter = 2;
    while (files.some((f) => f.path === candidate)) {
      const dot = spec.defaultFilename.lastIndexOf('.');
      candidate =
        dot > 0
          ? `${spec.defaultFilename.slice(0, dot)}_${counter}${spec.defaultFilename.slice(dot)}`
          : `${spec.defaultFilename}_${counter}`;
      counter++;
    }
    onAddFile({
      path: candidate,
      language: spec.id,
      content: spec.starterCode,
    });
    onSelectFile(candidate);
  };

  const handleUploadChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;
    const imported: ProjectFile[] = [];
    for (const file of Array.from(fileList).slice(0, 15)) {
      if (file.size > 350_000) continue;
      const text = await file.text();
      const spec = detectLanguageSpec(file.name);
      imported.push({
        path: file.name,
        language: spec.id,
        content: text,
      });
    }
    if (imported.length > 0) {
      onUploadFiles(imported);
      onSelectFile(imported[0].path);
    }
    e.target.value = '';
  };

  const updateCursorAndSelection = (updateAutocomplete = false) => {
    const el = editorRef.current;
    if (!el) return;
    const start = el.selectionStart || 0;
    const end = el.selectionEnd || 0;
    const before = el.value.slice(0, start);
    const linesBefore = before.split('\n');
    setCursorPos({
      line: linesBefore.length,
      col: (linesBefore[linesBefore.length - 1]?.length || 0) + 1,
    });
    setSelectedCode(end > start ? el.value.slice(start, end) : '');

    if (updateAutocomplete && start === end) {
      const tokenMatch = before.match(/([a-zA-Z_@$#][a-zA-Z0-9_.:]{1,32})$/);
      if (tokenMatch) {
        const prefix = tokenMatch[1];
        const items = getAutocompleteSuggestions(prefix, activeLanguageSpec, el.value);
        setCompletionPrefix(prefix);
        setCompletions(items);
        setCompletionIndex(0);
      } else {
        setCompletions([]);
      }
    } else if (start !== end) {
      setCompletions([]);
    }
  };

  const applyCompletion = (candidate: CompletionCandidate) => {
    const el = editorRef.current;
    if (!el || !activeFile) return;
    const start = el.selectionStart || 0;
    const replaceStart = Math.max(0, start - completionPrefix.length);
    const next =
      el.value.slice(0, replaceStart) + candidate.insertText + el.value.slice(start);
    onChangeFileContent(activeFile.path, next);
    setCompletions([]);
    const nextCaret = replaceStart + candidate.insertText.length;
    requestAnimationFrame(() => {
      if (editorRef.current) {
        editorRef.current.selectionStart = nextCaret;
        editorRef.current.selectionEnd = nextCaret;
        updateCursorAndSelection(false);
      }
    });
  };

  const handleEditorKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (!activeFile) return;

    // Trigger manual autocomplete with Ctrl+Space
    if (e.ctrlKey && e.code === 'Space') {
      e.preventDefault();
      const el = e.currentTarget;
      const before = el.value.slice(0, el.selectionStart || 0);
      const tokenMatch = before.match(/([a-zA-Z_@$#][a-zA-Z0-9_.:]*)$/);
      const prefix = tokenMatch ? tokenMatch[1] : '';
      const pool = prefix
        ? getAutocompleteSuggestions(prefix, activeLanguageSpec, el.value)
        : activeLanguageSpec.keywords.slice(0, 8).map((k) => ({
            label: k,
            detail: 'keyword',
            insertText: k,
          }));
      setCompletionPrefix(prefix);
      setCompletions(pool);
      setCompletionIndex(0);
      return;
    }

    if (completions.length > 0) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setCompletionIndex((i) => (i + 1) % completions.length);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setCompletionIndex((i) => (i - 1 + completions.length) % completions.length);
        return;
      }
      if (e.key === 'Tab' || e.key === 'Enter') {
        e.preventDefault();
        applyCompletion(completions[completionIndex] || completions[0]);
        return;
      }
    }

    // Tab indentation
    if (e.key === 'Tab') {
      e.preventDefault();
      const el = e.currentTarget;
      const start = el.selectionStart;
      const end = el.selectionEnd;
      const next = el.value.slice(0, start) + '  ' + el.value.slice(end);
      onChangeFileContent(activeFile.path, next);
      requestAnimationFrame(() => {
        if (editorRef.current) {
          editorRef.current.selectionStart = start + 2;
          editorRef.current.selectionEnd = start + 2;
          updateCursorAndSelection(false);
        }
      });
      return;
    }

    // Automatic smart indentation on Enter
    if (e.key === 'Enter') {
      e.preventDefault();
      const el = e.currentTarget;
      const start = el.selectionStart;
      const end = el.selectionEnd;
      const before = el.value.slice(0, start);
      const currentLineStart = before.lastIndexOf('\n') + 1;
      const currentLine = before.slice(currentLineStart);
      const baseIndent = currentLine.match(/^(\s*)/)?.[1] || '';
      const trimmedEnd = currentLine.trimEnd();
      const shouldIncrease = /[\{\[\(:]$/.test(trimmedEnd);
      const extraIndent = shouldIncrease ? '  ' : '';
      const insertion = '\n' + baseIndent + extraIndent;
      const next = el.value.slice(0, start) + insertion + el.value.slice(end);
      onChangeFileContent(activeFile.path, next);
      const nextCaret = start + insertion.length;
      requestAnimationFrame(() => {
        if (editorRef.current) {
          editorRef.current.selectionStart = nextCaret;
          editorRef.current.selectionEnd = nextCaret;
          updateCursorAndSelection(false);
        }
      });
    }
  };

  const runAssistRequest = async (
    params: {
      action: CodeAssistAction;
      filePath: string;
      prompt?: string;
      selectedCode?: string;
      targetLanguage?: string;
      language?: string;
      skillLevel?: SkillLevel;
      errorLog?: string;
    },
    modelOverride?: AiModelId
  ) => {
    if (assistInFlightRef.current || aiBusy) return;
    assistInFlightRef.current = true;
    setLastAssistParams(params);
    setDismissedAiNotice(false);
    setDrawerOpen(true);
    if (params.action !== 'simulate') {
      setDrawerTab('ai');
    }

    try {
      const result = await onRunAiAction({
        ...params,
        autoApply: false,
        modelOverride,
      });

      if (result) {
        setAssistResult(result);
        setRevealedHints({});
        setDrawerOpen(true);

        if (result.requestCategory === 'ai_service_error') {
          setPendingChanges([]);
          setDrawerTab('ai');
        } else if (params.action === 'simulate' && result.simulatedOutput) {
          setSandboxLogs([
            {
              level: 'info',
              text: `Simulated execution trace (${activeLanguageSpec.label}) — no untrusted code executed on server:`,
            },
            { level: 'log', text: result.simulatedOutput },
            { level: 'done', text: 'Trace complete.' },
          ]);
          setDrawerTab('console');
        } else if (params.action === 'tutor') {
          setPendingChanges([]);
          setDrawerTab('tutor');
        } else if (params.action === 'debug' || params.action === 'audit') {
          if (result.updatedFiles?.length) {
            setPendingChanges(result.updatedFiles);
            setDiffFilePath(result.updatedFiles[0].path);
          } else {
            setPendingChanges([]);
          }
          setDrawerTab('debug');
        } else if (result.updatedFiles && result.updatedFiles.length > 0) {
          setPendingChanges(result.updatedFiles);
          setDiffFilePath(result.updatedFiles[0].path);
          setDrawerTab('ai');
        } else {
          setPendingChanges([]);
          setDrawerTab('ai');
        }
      } else {
        setDrawerOpen(true);
        setDrawerTab('ai');
      }
    } finally {
      assistInFlightRef.current = false;
    }
  };

  const triggerAssist = async (
    action: CodeAssistAction,
    customPrompt?: string,
    extraTargetLang?: string
  ) => {
    if (!activeFile || aiBusy || assistInFlightRef.current) return;
    if (customPrompt && customPrompt.length > MAX_PROMPT_CHARS) {
      setEditorNotice(
        `Prompt exceeds the ${MAX_PROMPT_CHARS.toLocaleString('en-US')}-character limit by ${(
          customPrompt.length - MAX_PROMPT_CHARS
        ).toLocaleString('en-US')} characters.`
      );
      return;
    }
    const diagText = diagnostics.map((d) => `${d.file}: ${d.message}`).join('\n');
    await runAssistRequest({
      action,
      filePath: activeFile.path,
      prompt: customPrompt,
      selectedCode: selectedCode || undefined,
      targetLanguage: extraTargetLang,
      language: activeLanguageSpec.label,
      skillLevel,
      errorLog: action === 'fix' || action === 'debug' ? diagText : undefined,
    });
  };

  const handleRunCode = () => {
    if (!activeFile) return;
    const mode = activeLanguageSpec.executionMode;

    if (mode === 'html-preview') {
      setPreviewSeed((s) => s + 1);
      setDrawerOpen(true);
      setDrawerTab('preview');
      return;
    }

    if (mode === 'ai-simulate') {
      setDrawerOpen(true);
      setDrawerTab('console');
      setSandboxLogs([
        {
          level: 'info',
          text: `${activeLanguageSpec.label} requires a native compiler/runtime locally and is never executed on the main server. Tracing expected execution output with AI...`,
        },
      ]);
      void triggerAssist(
        'simulate',
        `Trace the expected stdout/stderr and any bugs for ${activeFile.path} (${activeLanguageSpec.label})`
      );
      return;
    }

    const runId = `run_${Date.now().toString(36)}`;
    setSandboxRunId(runId);
    setSandboxLogs([]);
    setIsExecuting(true);

    if (execTimeoutRef.current) clearTimeout(execTimeoutRef.current);
    execTimeoutRef.current = setTimeout(() => {
      setSandboxLogs((prev) => [
        ...prev,
        { level: 'warn', text: 'Execution timed out after 15 seconds and was stopped.' },
      ]);
      setSandboxSrcDoc('');
      setIsExecuting(false);
    }, 15_000);

    if (mode === 'python-pyodide') {
      setSandboxSrcDoc(buildPythonPyodideSandboxHtml(activeFile.content, runId));
    } else if (mode === 'sql-sandbox') {
      setSandboxSrcDoc(buildSqlSandboxRunnerHtml(activeFile.content, runId));
    } else {
      setSandboxSrcDoc(
        buildJsSandboxRunnerHtml(activeFile.content, runId, mode === 'ts-sandbox')
      );
    }

    setDrawerOpen(true);
    setDrawerTab('console');
  };

  const handleStopExecution = () => {
    if (execTimeoutRef.current) {
      clearTimeout(execTimeoutRef.current);
      execTimeoutRef.current = null;
    }
    setSandboxSrcDoc('');
    setIsExecuting(false);
    setSandboxLogs((prev) => [...prev, { level: 'warn', text: 'Execution stopped by user.' }]);
  };

  const canRunOnServerSandbox =
    activeLanguageSpec.id === 'javascript' ||
    activeLanguageSpec.id === 'typescript' ||
    activeLanguageSpec.id === 'python';

  const handleRunOnServerSandbox = async () => {
    if (!activeFile || !canRunOnServerSandbox || isExecuting) return;
    setDrawerOpen(true);
    setDrawerTab('console');
    setIsExecuting(true);
    setSandboxLogs([
      {
        level: 'info',
        text: `Running ${activeFile.path} (${activeLanguageSpec.label}) inside isolated temporary server process...`,
      },
    ]);
    try {
      const lang =
        activeLanguageSpec.id === 'python'
          ? 'python'
          : activeLanguageSpec.id === 'typescript'
            ? 'typescript'
            : 'javascript';
      const result = await executeServerSnippet({ code: activeFile.content, language: lang });
      const entries: SandboxLogEntry[] = [
        {
          level: 'info',
          text: `Server sandbox (${result.language}) finished in ${result.durationMs}ms (exit code ${
            result.exitCode ?? 'null'
          })`,
        },
      ];
      if (result.stdout) {
        entries.push({ level: 'log', text: result.stdout });
      }
      if (result.stderr) {
        entries.push({ level: 'error', text: result.stderr });
      }
      if (!result.stdout && !result.stderr) {
        entries.push({ level: 'log', text: '(No stdout/stderr output)' });
      }
      entries.push({ level: 'done', text: 'Server sandbox execution complete.' });
      setSandboxLogs(entries);
    } catch (err) {
      setSandboxLogs((prev) => [
        ...prev,
        { level: 'error', text: err instanceof Error ? err.message : 'Server execution failed.' },
        { level: 'done', text: 'Server sandbox execution halted.' },
      ]);
    } finally {
      setIsExecuting(false);
    }
  };

  const handleAcceptAll = async () => {
    if (pendingChanges.length === 0) return;
    await onApplyAiFiles(
      pendingChanges,
      assistResult?.summary || `AI code updates (${pendingChanges.length} files)`
    );
    const firstNew = pendingChanges[0]?.path;
    if (firstNew) onSelectFile(firstNew);
    setPendingChanges([]);
    setDrawerTab('debug');
  };

  const handleAcceptSingleFile = async (fileToApply: ProjectFile) => {
    await onApplyAiFiles([fileToApply], `AI update: ${fileToApply.path}`);
    onSelectFile(fileToApply.path);
    const remaining = pendingChanges.filter((f) => f.path !== fileToApply.path);
    setPendingChanges(remaining);
    if (remaining.length > 0) {
      setDiffFilePath(remaining[0].path);
    } else {
      setDrawerTab('debug');
    }
  };

  const handleFormatActiveFile = () => {
    if (!activeFile) return;
    try {
      const formatted = formatCodeByLanguage(
        activeFile.content,
        activeLanguageSpec.id,
        activeFile.path
      );
      onChangeFileContent(activeFile.path, formatted);
      setEditorNotice(null);
    } catch (err) {
      setEditorNotice(err instanceof Error ? err.message : 'Unable to format file syntax.');
    }
  };

  const handleCopyFile = async () => {
    if (!activeFile) return;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(activeFile.content);
      } else {
        const ta = document.createElement('textarea');
        ta.value = activeFile.content;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        ta.remove();
      }
      setCopiedFile(true);
      setTimeout(() => setCopiedFile(false), 1500);
    } catch {
      setEditorNotice('Clipboard access is blocked in this browser frame.');
    }
  };

  const handleDownloadFile = () => {
    if (!activeFile) return;
    const blob = new Blob([activeFile.content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = activeFile.path.split('/').pop() || 'code.txt';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleReplaceCurrent = () => {
    if (!activeFile || findMatches.length === 0) return;
    const match = findMatches[activeMatchIdx % findMatches.length];
    if (!match) return;
    const next =
      activeFile.content.slice(0, match.start) +
      replaceQuery +
      activeFile.content.slice(match.end);
    onChangeFileContent(activeFile.path, next);
  };

  const handleReplaceAll = () => {
    if (!activeFile || !findQuery || findMatches.length === 0) return;
    const escaped = findQuery.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(escaped, findCaseSensitive ? 'g' : 'gi');
    const next = activeFile.content.replace(regex, replaceQuery);
    onChangeFileContent(activeFile.path, next);
  };

  const handleLoadExercise = (ex: CodingExercise) => {
    const cleanPath = ex.filename.replace(/^\/+/, '') || `challenge_${Date.now()}.txt`;
    const existing = files.find((f) => f.path === cleanPath);
    if (existing) {
      onChangeFileContent(cleanPath, ex.starterCode);
    } else {
      onAddFile({
        path: cleanPath,
        language: detectLanguageSpec(cleanPath).id,
        content: ex.starterCode,
      });
    }
    onSelectFile(cleanPath);
  };

  const sandboxErrorText = sandboxLogs
    .filter((l) => l.level === 'error')
    .map((l) => l.text)
    .join('\n');

  const closeTab = (pathToClose: string, e: React.MouseEvent) => {
    e.stopPropagation();
    const remaining = openTabs.filter((p) => p !== pathToClose);
    setOpenTabs(remaining);
    if (activeFile?.path === pathToClose && remaining.length > 0) {
      onSelectFile(remaining[0]);
    }
  };

  return (
    <div className="h-full flex flex-col md:flex-row bg-white dark:bg-slate-900 min-h-0">
      {/* File Explorer Sidebar */}
      <aside className="w-full md:w-64 border-b md:border-b-0 md:border-r border-slate-200 dark:border-slate-800 flex flex-col shrink-0 max-h-56 md:max-h-none">
        <div className="px-3 py-2.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-slate-700 dark:text-slate-300 tabular-nums">
            Explorer ({files.length})
          </span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setShowNewFileInput((v) => !v)}
              title="New file"
              className="p-1 rounded text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <FilePlus className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => uploadRef.current?.click()}
              title="Upload source files"
              className="p-1 rounded text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <Upload className="w-3.5 h-3.5" />
            </button>
            <input
              ref={uploadRef}
              type="file"
              multiple
              onChange={handleUploadChange}
              className="hidden"
            />
          </div>
        </div>

        {/* Create Starter File by Language */}
        <div className="p-2 border-b border-slate-200 dark:border-slate-800 space-y-1.5">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={fileSearch}
              onChange={(e) => setFileSearch(e.target.value)}
              placeholder="Filter files or code..."
              className="w-full pl-8 pr-2.5 py-1 text-xs rounded-md bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-500"
            />
          </div>
          <div className="flex items-center gap-1">
            <select
              aria-label="New file from language template"
              defaultValue=""
              onChange={(e) => {
                if (e.target.value) {
                  handleCreateFromLanguage(e.target.value);
                  e.target.value = '';
                }
              }}
              className="w-full px-2 py-1 text-[11px] rounded-md bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300"
            >
              <option value="">+ New template file (28 languages)...</option>
              {IDE_LANGUAGES.map((lang) => (
                <option key={lang.id} value={lang.id}>
                  {lang.label} (.{lang.extension})
                </option>
              ))}
            </select>
          </div>
        </div>

        {showNewFileInput && (
          <form
            onSubmit={handleCreateFile}
            className="p-2 border-b border-slate-200 dark:border-slate-800 flex gap-1.5"
          >
            <input
              type="text"
              value={newFileName}
              onChange={(e) => setNewFileName(e.target.value)}
              placeholder="e.g. api/server.py"
              className="flex-1 min-w-0 px-2 py-1 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              autoFocus
            />
            <button
              type="submit"
              className="px-2 py-1 text-xs font-medium rounded bg-blue-600 text-white"
            >
              Add
            </button>
          </form>
        )}

        <div className="flex-1 overflow-y-auto p-1.5 space-y-0.5">
          {filteredFiles.map(({ file, contentMatches }) => {
            const isActive = activeFile?.path === file.path;
            const hasPending = pendingChanges.some((p) => p.path === file.path);
            return (
              <div
                key={file.path}
                className={`group flex items-center justify-between gap-1 px-2.5 py-1.5 rounded-md text-xs cursor-pointer transition-colors ${
                  isActive
                    ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 font-medium'
                    : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
                onClick={() => onSelectFile(file.path)}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <FileCode2 className="w-3.5 h-3.5 shrink-0 opacity-70" />
                  <span className="truncate font-mono text-[11px]">{file.path}</span>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  {hasPending && (
                    <span className="text-[10px] font-mono text-amber-600 dark:text-amber-400">
                      M
                    </span>
                  )}
                  {contentMatches > 0 && (
                    <span className="text-[10px] font-mono tabular-nums text-slate-500">
                      {contentMatches}
                    </span>
                  )}
                  {files.length > 1 && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onDeleteFile(file.path);
                      }}
                      title="Delete file"
                      className="opacity-0 group-hover:opacity-100 p-0.5 rounded text-slate-400 hover:text-red-600"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {/* Diagnostics Summary */}
        <div className="p-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-slate-700 dark:text-slate-300">Diagnostics</span>
            {diagnostics.filter((d) => d.severity !== 'info').length === 0 ? (
              <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
                <CheckCircle2 className="w-3.5 h-3.5" />
                Clean
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 text-red-600 dark:text-red-400 tabular-nums">
                <AlertCircle className="w-3.5 h-3.5" />
                {diagnostics.filter((d) => d.severity !== 'info').length} issues
              </span>
            )}
          </div>
          {diagnostics.slice(0, 3).map((d, i) => (
            <button
              key={i}
              type="button"
              onClick={() => {
                if (files.some((f) => f.path === d.file)) {
                  onSelectFile(d.file);
                }
              }}
              className="block w-full text-left text-[11px] text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 leading-snug"
            >
              <span className="font-mono text-slate-800 dark:text-slate-200">{d.file}:</span>{' '}
              {d.message}
            </button>
          ))}
          {diagnostics.filter((d) => d.severity !== 'info').length > 0 && (
            <button
              type="button"
              disabled={aiBusy}
              onClick={() => triggerAssist('debug', 'Debug and fix all project diagnostics')}
              className="w-full py-1 text-[11px] font-medium rounded border border-red-200 dark:border-red-900/60 bg-white dark:bg-slate-900 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 disabled:opacity-50"
            >
              Auto-Debug Issues
            </button>
          )}
        </div>
      </aside>

      {/* Main IDE Editor, Execution & Assistant Area */}
      <div className="flex-1 flex flex-col min-w-0 min-h-0">
        {activeFile ? (
          <>
            {/* Open File Tabs */}
            {openTabs.length > 0 && (
              <div className="px-2 pt-1.5 border-b border-slate-200 dark:border-slate-800 bg-slate-100/70 dark:bg-slate-950 flex items-center gap-1 overflow-x-auto">
                {openTabs.map((tabPath) => {
                  const isActive = tabPath === activeFile.path;
                  const shortName = tabPath.split('/').pop() || tabPath;
                  return (
                    <div
                      key={tabPath}
                      onClick={() => onSelectFile(tabPath)}
                      className={`group inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-mono rounded-t-md border border-b-0 cursor-pointer whitespace-nowrap shrink-0 ${
                        isActive
                          ? 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 font-medium'
                          : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                      }`}
                    >
                      <span>{shortName}</span>
                      {openTabs.length > 1 && (
                        <button
                          type="button"
                          onClick={(e) => closeTab(tabPath, e)}
                          aria-label={`Close ${shortName}`}
                          className="opacity-60 hover:opacity-100 p-0.5 rounded"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {/* Primary IDE Toolbar */}
            <div className="px-4 py-2 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 bg-slate-50/70 dark:bg-slate-950/60">
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600 dark:text-slate-400 min-w-0">
                <select
                  aria-label="Active language mode"
                  value={activeLanguageSpec.id}
                  onChange={(e) =>
                    setLanguageOverride((prev) => ({
                      ...prev,
                      [activeFile.path]: e.target.value,
                    }))
                  }
                  className="px-2 py-1 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200"
                >
                  {IDE_LANGUAGES.map((lang) => (
                    <option key={lang.id} value={lang.id}>
                      {lang.label}
                    </option>
                  ))}
                </select>

                <select
                  aria-label="Coding skill level"
                  value={skillLevel}
                  onChange={(e) => setSkillLevel(e.target.value as SkillLevel)}
                  className="px-2 py-1 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300"
                >
                  <option value="beginner">Level: Beginner</option>
                  <option value="intermediate">Level: Intermediate</option>
                  <option value="advanced">Level: Advanced</option>
                </select>

                <select
                  aria-label="AI model selector"
                  value={preferredModel}
                  onChange={(e) => onChangePreferredModel(e.target.value as AiModelId)}
                  className="px-2 py-1 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300"
                >
                  <option value="gemini-4-hydrogen">Model: Gemini 4 Hydrogen</option>
                  <option value="gemini-3.1-flash-lite">Model: Gemini 3.1 Flash Lite</option>
                </select>

                <span aria-hidden="true">·</span>
                <span className="tabular-nums whitespace-nowrap">
                  {lines.length} lines · Ln {cursorPos.line}, Col {cursorPos.col}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {isExecuting ? (
                  <button
                    type="button"
                    onClick={handleStopExecution}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md bg-red-600 text-white hover:bg-red-700 whitespace-nowrap shrink-0"
                  >
                    <Square className="w-3 h-3" />
                    Stop
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleRunCode}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md bg-emerald-600 text-white hover:bg-emerald-700 whitespace-nowrap shrink-0"
                  >
                    <Play className="w-3 h-3" />
                    Run Code
                  </button>
                )}

                <button
                  type="button"
                  disabled={aiBusy}
                  onClick={() => triggerAssist('debug', `Debug ${activeFile.path} and explain why any errors occur`)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md border border-amber-300 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-950/60 disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  <Bug className="w-3.5 h-3.5" />
                  Debug Code
                </button>

                <button
                  type="button"
                  disabled={aiBusy}
                  onClick={() =>
                    triggerAssist(
                      'tutor',
                      `Teach ${activeFile.path} line by line at a ${skillLevel} level with exercises`
                    )
                  }
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md border border-blue-200 dark:border-blue-800 bg-blue-50/70 dark:bg-blue-950/30 text-blue-700 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-950/60 disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  <GraduationCap className="w-3.5 h-3.5" />
                  Explain Code
                </button>

                <button
                  type="button"
                  onClick={handleFormatActiveFile}
                  title="Format code"
                  className="inline-flex items-center gap-1 px-2 py-1 text-xs rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
                >
                  <Braces className="w-3.5 h-3.5" />
                  Format
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setFindOpen((v) => !v);
                    setTimeout(() => findInputRef.current?.focus(), 20);
                  }}
                  title="Find and replace (Ctrl/Cmd+F)"
                  className={`inline-flex items-center gap-1 px-2 py-1 text-xs rounded-md border whitespace-nowrap shrink-0 ${
                    findOpen
                      ? 'border-blue-300 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300'
                      : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  <Replace className="w-3.5 h-3.5" />
                  Find
                </button>

                <button
                  type="button"
                  onClick={() => setWordWrap((w) => !w)}
                  title="Toggle word wrap"
                  className={`inline-flex items-center gap-1 px-2 py-1 text-xs rounded-md border whitespace-nowrap shrink-0 ${
                    wordWrap
                      ? 'border-blue-300 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300'
                      : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  <WrapText className="w-3.5 h-3.5" />
                  Wrap
                </button>

                <button
                  type="button"
                  onClick={handleCopyFile}
                  className="inline-flex items-center gap-1 px-2 py-1 text-xs rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
                >
                  {copiedFile ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedFile ? 'Copied' : 'Copy Code'}
                </button>

                <button
                  type="button"
                  onClick={handleDownloadFile}
                  title="Download current file"
                  className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-slate-800"
                >
                  <Download className="w-3.5 h-3.5" />
                </button>

                {onExportProject && (
                  <button
                    type="button"
                    onClick={onExportProject}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:opacity-90 whitespace-nowrap shrink-0"
                  >
                    <FolderArchive className="w-3.5 h-3.5" />
                    Download Project
                  </button>
                )}
              </div>
            </div>

            {editorNotice && (
              <div className="px-4 py-1.5 bg-red-50 dark:bg-red-950/50 border-b border-red-200 dark:border-red-900 flex items-center justify-between text-xs text-red-700 dark:text-red-300">
                <span>{editorNotice}</span>
                <button
                  type="button"
                  onClick={() => setEditorNotice(null)}
                  className="p-0.5 rounded hover:bg-red-100 dark:hover:bg-red-900"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {/* AI Availability / Quota / Rate-Limit Guidance Strip */}
            {(lastAiError || (assistResult?.requestCategory === 'ai_service_error' && !dismissedAiNotice)) && (
              <div className="px-4 py-2.5 bg-amber-50 dark:bg-amber-950/40 border-b border-amber-200 dark:border-amber-900 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div className="space-y-0.5 min-w-0 flex-1">
                  <div className="font-semibold text-amber-900 dark:text-amber-200">
                    {lastAiError
                      ? lastAiError.errorCategory === 'quota'
                        ? 'AI Quota Limit Detected'
                        : lastAiError.errorCategory === 'rate_limit'
                          ? 'AI Rate Limit Reached'
                          : lastAiError.errorCategory === 'model_availability'
                            ? 'Model Temporarily Unavailable'
                            : lastAiError.errorCategory === 'auth'
                              ? 'AI Authentication Issue'
                              : 'AI Service Error'
                      : 'AI Service Error Detected in Prompt'}
                    {lastAiError?.retryAfterSeconds ? (
                      <span className="ml-2 font-normal text-amber-700 dark:text-amber-300 tabular-nums">
                        (Suggested wait: ~{lastAiError.retryAfterSeconds}s)
                      </span>
                    ) : null}
                  </div>
                  <p className="text-amber-800 dark:text-amber-300 leading-snug">
                    {lastAiError
                      ? lastAiError.guidance || lastAiError.error
                      : assistResult?.summary ||
                        'This issue looks like a model availability, quota, or rate-limit error. Wait briefly and retry, or switch to Gemini 3.1 Flash Lite.'}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  {lastAssistParams && (!lastAiError || lastAiError.retryable !== false) && (
                    <button
                      type="button"
                      disabled={aiBusy}
                      onClick={() => void runAssistRequest(lastAssistParams)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md border border-amber-300 dark:border-amber-700 bg-white dark:bg-slate-900 text-amber-900 dark:text-amber-200 hover:bg-amber-100 dark:hover:bg-amber-900/50 disabled:opacity-50 whitespace-nowrap shrink-0"
                    >
                      <RotateCw className="w-3 h-3" />
                      Retry
                    </button>
                  )}
                  {preferredModel !== 'gemini-3.1-flash-lite' && (
                    <button
                      type="button"
                      disabled={aiBusy}
                      onClick={() => {
                        onChangePreferredModel('gemini-3.1-flash-lite');
                        if (lastAssistParams) {
                          void runAssistRequest(lastAssistParams, 'gemini-3.1-flash-lite');
                        }
                      }}
                      className="px-2.5 py-1 text-xs font-medium rounded-md bg-amber-600 text-white hover:bg-amber-700 disabled:opacity-50 whitespace-nowrap shrink-0"
                    >
                      Switch to Flash Lite{lastAssistParams ? ' & Retry' : ''}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setDismissedAiNotice(true);
                      onClearAiError?.();
                    }}
                    aria-label="Dismiss AI notice"
                    className="p-1 rounded text-amber-700 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-900/60"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )}

            {/* Find & Replace Strip */}
            {findOpen && (
              <div className="px-4 py-2 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 flex flex-wrap items-center gap-2 text-xs">
                <input
                  ref={findInputRef}
                  type="text"
                  value={findQuery}
                  onChange={(e) => {
                    setFindQuery(e.target.value);
                    setActiveMatchIdx(0);
                  }}
                  placeholder="Find text..."
                  className="px-2.5 py-1 text-xs rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 w-44"
                />
                <input
                  type="text"
                  value={replaceQuery}
                  onChange={(e) => setReplaceQuery(e.target.value)}
                  placeholder="Replace with..."
                  className="px-2.5 py-1 text-xs rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 w-44"
                />
                <button
                  type="button"
                  onClick={() => setFindCaseSensitive((c) => !c)}
                  className={`px-2 py-1 rounded border text-[11px] font-mono ${
                    findCaseSensitive
                      ? 'border-blue-500 bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
                      : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400'
                  }`}
                >
                  Aa
                </button>
                <span className="text-[11px] text-slate-500 tabular-nums">
                  {findMatches.length > 0
                    ? `${(activeMatchIdx % findMatches.length) + 1} of ${findMatches.length}`
                    : '0 matches'}
                </span>
                <button
                  type="button"
                  disabled={findMatches.length === 0}
                  onClick={() => {
                    const nextIdx = (activeMatchIdx + 1) % findMatches.length;
                    setActiveMatchIdx(nextIdx);
                    jumpToLine(findMatches[nextIdx].line);
                  }}
                  className="px-2 py-1 rounded border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 disabled:opacity-40"
                >
                  Next
                </button>
                <button
                  type="button"
                  disabled={findMatches.length === 0}
                  onClick={handleReplaceCurrent}
                  className="px-2 py-1 rounded border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 disabled:opacity-40"
                >
                  Replace
                </button>
                <button
                  type="button"
                  disabled={findMatches.length === 0}
                  onClick={handleReplaceAll}
                  className="px-2 py-1 rounded border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 disabled:opacity-40"
                >
                  Replace All
                </button>
                <button
                  type="button"
                  onClick={() => setFindOpen(false)}
                  className="ml-auto p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {/* AI Coding Assistant Command Bar & Action Strip */}
            <div className="px-4 py-2 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-2">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!commandInput.trim() || commandInput.length > MAX_PROMPT_CHARS) return;
                  triggerAssist('custom', commandInput.trim());
                  setCommandInput('');
                }}
                className="space-y-1.5"
              >
                <div className="flex flex-wrap items-start gap-2">
                  <div className="flex-1 min-w-[220px] relative">
                    <Sparkles className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 absolute left-3 top-2.5" />
                    <textarea
                      ref={commandInputRef}
                      rows={1}
                      value={commandInput}
                      onChange={(e) => setCommandInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !e.shiftKey) {
                          e.preventDefault();
                          if (
                            !aiBusy &&
                            commandInput.trim() &&
                            commandInput.length <= MAX_PROMPT_CHARS
                          ) {
                            triggerAssist('custom', commandInput.trim());
                            setCommandInput('');
                          }
                        }
                      }}
                      placeholder={
                        selectedCode
                          ? `Ask AI about selected code (${selectedCode.split('\n').length} lines)...`
                          : `Generate, edit, debug, or learn ${activeLanguageSpec.label} code (Ctrl/Cmd+K, Shift+Enter for newline)...`
                      }
                      className={`w-full pl-8 pr-3 py-1.5 text-xs rounded-lg bg-slate-50 dark:bg-slate-950 border text-slate-900 dark:text-slate-100 focus:outline-none resize-y min-h-[34px] max-h-32 ${
                        commandInput.length > MAX_PROMPT_CHARS
                          ? 'border-red-400 dark:border-red-600 focus:border-red-500'
                          : 'border-slate-200 dark:border-slate-800 focus:border-blue-500'
                      }`}
                    />
                  </div>
                  {selectedCode && (
                    <div className="inline-flex items-center gap-1.5 text-[11px] font-mono text-blue-600 dark:text-blue-400 tabular-nums whitespace-nowrap shrink-0 mt-1.5">
                      <span>{selectedCode.split('\n').length} lines selected</span>
                      <button
                        type="button"
                        onClick={() => setSelectedCode('')}
                        title="Clear selection scope"
                        className="p-0.5 rounded hover:bg-blue-50 dark:hover:bg-blue-950/60"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  )}
                  <button
                    type="submit"
                    disabled={
                      !commandInput.trim() ||
                      commandInput.length > MAX_PROMPT_CHARS ||
                      aiBusy
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap shrink-0"
                  >
                    {aiBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Wand2 className="w-3.5 h-3.5" />}
                    {aiBusy ? 'Generating...' : 'Generate Code'}
                  </button>
                </div>
                <PromptCounterBar value={commandInput} compact />
              </form>

              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => triggerAssist('refactor', `Refactor and optimize ${activeFile.path}`)}
                  disabled={aiBusy}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  Refactor
                </button>
                <button
                  type="button"
                  onClick={() =>
                    triggerAssist('audit', `Run security, edge-case, and reliability audit on ${activeFile.path}`)
                  }
                  disabled={aiBusy}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  <ShieldAlert className="w-3 h-3" />
                  Security Audit
                </button>
                <button
                  type="button"
                  onClick={() => triggerAssist('tests', `Generate runnable unit tests for ${activeFile.path}`)}
                  disabled={aiBusy}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  <FlaskConical className="w-3 h-3" />
                  Generate Tests
                </button>

                <div className="inline-flex items-center gap-1 pl-1">
                  <select
                    value={targetLanguage}
                    onChange={(e) => setTargetLanguage(e.target.value)}
                    aria-label="Target language for conversion"
                    className="px-2 py-1 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-200"
                  >
                    {IDE_LANGUAGES.map((lang) => (
                      <option key={lang.id} value={lang.label}>
                        {lang.label}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() =>
                      triggerAssist(
                        'convert',
                        `Convert ${activeFile.path} to ${targetLanguage}`,
                        targetLanguage
                      )
                    }
                    disabled={aiBusy}
                    className="px-2.5 py-1 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0"
                  >
                    Convert
                  </button>
                </div>

                <select
                  aria-label="Python Fundamentals quick topics"
                  defaultValue=""
                  disabled={aiBusy}
                  onChange={(e) => {
                    const topic = PYTHON_FUNDAMENTAL_TOPICS.find((t) => t.label === e.target.value);
                    if (topic) {
                      void runAssistRequest({
                        action: 'custom',
                        filePath: activeFile.path.endsWith('.py') ? activeFile.path : 'main.py',
                        language: 'Python',
                        skillLevel,
                        prompt: `${topic.prompt} Target skill level: ${skillLevel}.`,
                      });
                      e.target.value = '';
                    }
                  }}
                  className="px-2 py-1 text-xs rounded-md border border-blue-200 dark:border-blue-800 bg-blue-50/50 dark:bg-blue-950/30 text-blue-800 dark:text-blue-200"
                >
                  <option value="">Python Fundamentals...</option>
                  {PYTHON_FUNDAMENTAL_TOPICS.map((t) => (
                    <option key={t.label} value={t.label}>
                      {t.label}
                    </option>
                  ))}
                </select>

                <select
                  aria-label="Generate project archetype"
                  defaultValue=""
                  disabled={aiBusy}
                  onChange={(e) => {
                    const chosen = PROJECT_STARTER_PROMPTS.find((p) => p.label === e.target.value);
                    if (chosen) {
                      void triggerAssist(
                        'custom',
                        `${chosen.prompt} Use ${activeLanguageSpec.label} at ${skillLevel} level and generate complete files.`
                      );
                      e.target.value = '';
                    }
                  }}
                  className="px-2 py-1 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-200"
                >
                  <option value="">Build Module...</option>
                  {PROJECT_STARTER_PROMPTS.map((p) => (
                    <option key={p.label} value={p.label}>
                      {p.label}
                    </option>
                  ))}
                </select>

                <div className="hidden 2xl:flex items-center gap-1 pl-2 border-l border-slate-200 dark:border-slate-800">
                  {QUICK_AI_PRESETS.map((preset) => (
                    <button
                      key={preset.label}
                      type="button"
                      disabled={aiBusy}
                      onClick={() => triggerAssist(preset.action, preset.prompt)}
                      className="px-2 py-1 text-[11px] text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 rounded transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={() => setDrawerOpen((o) => !o)}
                  className="ml-auto inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/40 whitespace-nowrap shrink-0"
                >
                  {drawerOpen ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
                  AI & Output Panel
                  {pendingChanges.length > 0 ? ` (${pendingChanges.length} diffs)` : ''}
                </button>
              </div>
            </div>

            {/* Syntax-Highlighted, Line-Numbered Code Editor */}
            <div className="flex-1 flex min-h-0 overflow-hidden bg-white dark:bg-slate-950 relative">
              {!wordWrap && (
                <div
                  ref={gutterRef}
                  aria-hidden="true"
                  className="w-12 py-4 pr-2 text-right font-mono text-xs leading-6 text-slate-400 dark:text-slate-600 select-none overflow-hidden border-r border-slate-100 dark:border-slate-800/80 bg-slate-50/50 dark:bg-slate-950 tabular-nums shrink-0"
                >
                  {lines.map((_, idx) => {
                    const lineNum = idx + 1;
                    const flag = flaggedLinesMap.get(lineNum);
                    const isJumped = highlightedLine === lineNum;
                    return (
                      <div
                        key={idx}
                        className={`pr-1 ${
                          flag === 'error'
                            ? 'text-red-600 dark:text-red-400 font-semibold bg-red-50 dark:bg-red-950/50'
                            : flag === 'warning'
                              ? 'text-amber-600 dark:text-amber-400 font-semibold bg-amber-50 dark:bg-amber-950/40'
                              : isJumped
                                ? 'text-blue-600 dark:text-blue-400 font-semibold'
                                : ''
                        }`}
                      >
                        {lineNum}
                      </div>
                    );
                  })}
                </div>
              )}

              <div className="flex-1 relative min-w-0 min-h-0 overflow-hidden">
                {!wordWrap && (
                  <div
                    ref={highlightRef}
                    aria-hidden="true"
                    className="absolute inset-0 p-4 font-mono text-xs leading-6 whitespace-pre overflow-hidden pointer-events-none select-none"
                  >
                    {tokenizedLines.map((lineTokens, lineIdx) => {
                      const lineNum = lineIdx + 1;
                      const flag = flaggedLinesMap.get(lineNum);
                      const isJumped = highlightedLine === lineNum;
                      return (
                        <div
                          key={lineIdx}
                          className={
                            flag === 'error'
                              ? 'bg-red-50/70 dark:bg-red-950/35'
                              : flag === 'warning'
                                ? 'bg-amber-50/60 dark:bg-amber-950/25'
                                : isJumped
                                  ? 'bg-blue-50/70 dark:bg-blue-950/30'
                                  : ''
                          }
                        >
                          {lineTokens.length === 0 || (lineTokens.length === 1 && lineTokens[0].text === '') ? (
                            ' '
                          ) : (
                            lineTokens.map((tok, ti) => (
                              <span key={ti} className={TOKEN_CLASSES[tok.kind]}>
                                {tok.text}
                              </span>
                            ))
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}

                <textarea
                  ref={editorRef}
                  value={activeFile.content}
                  onChange={(e) => {
                    onChangeFileContent(activeFile.path, e.target.value);
                    updateCursorAndSelection(true);
                  }}
                  onScroll={(e) => {
                    const top = e.currentTarget.scrollTop;
                    const left = e.currentTarget.scrollLeft;
                    if (gutterRef.current && !wordWrap) {
                      gutterRef.current.scrollTop = top;
                    }
                    if (highlightRef.current && !wordWrap) {
                      highlightRef.current.scrollTop = top;
                      highlightRef.current.scrollLeft = left;
                    }
                  }}
                  onKeyDown={handleEditorKeyDown}
                  onKeyUp={() => updateCursorAndSelection(false)}
                  onClick={() => updateCursorAndSelection(false)}
                  onSelect={() => updateCursorAndSelection(false)}
                  spellCheck={false}
                  wrap={wordWrap ? 'soft' : 'off'}
                  className={`relative z-10 w-full h-full p-4 font-mono text-xs leading-6 resize-none focus:outline-none overflow-auto ${
                    wordWrap
                      ? 'bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-200'
                      : 'bg-transparent text-transparent caret-slate-900 dark:caret-white whitespace-pre selection:bg-blue-500/20'
                  }`}
                />

                {/* Intelligent Autocomplete Popup */}
                {completions.length > 0 && (
                  <div className="absolute bottom-3 right-4 z-20 w-64 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg overflow-hidden">
                    <div className="px-2.5 py-1 border-b border-slate-100 dark:border-slate-800 text-[10px] text-slate-500 dark:text-slate-400 flex items-center justify-between">
                      <span>Suggestions ({activeLanguageSpec.label})</span>
                      <span>Tab / Enter</span>
                    </div>
                    <div className="max-h-44 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/60">
                      {completions.map((cand, idx) => (
                        <button
                          key={cand.label}
                          type="button"
                          onMouseDown={(e) => {
                            e.preventDefault();
                            applyCompletion(cand);
                          }}
                          className={`w-full px-2.5 py-1.5 text-left flex items-center justify-between gap-2 text-xs ${
                            idx === completionIndex
                              ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
                              : 'text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                          }`}
                        >
                          <span className="font-mono truncate">{cand.label}</span>
                          <span className="text-[10px] text-slate-400 shrink-0">{cand.detail}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Collapsible IDE Output Console, Live Preview, Debugger, AI Tutor & Diffs Drawer */}
            {drawerOpen && (
              <div className="h-80 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 flex flex-col shrink-0">
                <div className="px-4 py-1.5 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1 overflow-x-auto">
                    <button
                      type="button"
                      onClick={() => setDrawerTab('ai')}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                        drawerTab === 'ai'
                          ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                          : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                    >
                      <Bot className="w-3 h-3" />
                      AI Response
                    </button>

                    <button
                      type="button"
                      onClick={() => setDrawerTab('console')}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                        drawerTab === 'console'
                          ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                          : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                    >
                      <Terminal className="w-3 h-3" />
                      Code Output
                    </button>

                    {hasHtmlPreview && (
                      <button
                        type="button"
                        onClick={() => setDrawerTab('preview')}
                        className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                          drawerTab === 'preview'
                            ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                            : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                        }`}
                      >
                        <Eye className="w-3 h-3" />
                        Live Preview
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => setDrawerTab('debug')}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                        drawerTab === 'debug'
                          ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                          : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                    >
                      <Bug className="w-3 h-3" />
                      Debug & Findings
                    </button>

                    <button
                      type="button"
                      onClick={() => setDrawerTab('tutor')}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                        drawerTab === 'tutor'
                          ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                          : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                    >
                      <BookOpen className="w-3 h-3" />
                      AI Tutor & Exercises
                    </button>

                    {pendingChanges.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setDrawerTab('diff')}
                        className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                          drawerTab === 'diff'
                            ? 'bg-blue-600 text-white'
                            : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                        }`}
                      >
                        Proposed Diffs ({pendingChanges.length})
                      </button>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    {drawerTab === 'diff' && pendingChanges.length > 0 && (
                      <>
                        <button
                          type="button"
                          onClick={handleAcceptAll}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md bg-emerald-600 text-white hover:bg-emerald-700 whitespace-nowrap shrink-0"
                        >
                          <Check className="w-3.5 h-3.5" />
                          Accept All Changes
                        </button>
                        <button
                          type="button"
                          onClick={() => setPendingChanges([])}
                          className="px-2.5 py-1 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
                        >
                          Discard
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() => setDrawerOpen(false)}
                      className="p-1 rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <div className="flex-1 overflow-y-auto p-3 text-xs">
                  {/* Tab 0: Unified AI Response Panel */}
                  {drawerTab === 'ai' && (
                    <div className="space-y-3 max-w-4xl">
                      {aiBusy && (
                        <div className="p-3 rounded-lg border border-blue-200 dark:border-blue-900 bg-blue-50/70 dark:bg-blue-950/30 flex items-center gap-2.5 text-blue-800 dark:text-blue-200">
                          <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                          <span>
                            Generating {lastAssistParams?.language || activeLanguageSpec.label} response using{' '}
                            {preferredModel === 'gemini-3.1-flash-lite'
                              ? 'Gemini 3.1 Flash Lite'
                              : 'Gemini 4 Hydrogen'}
                            ...
                          </span>
                        </div>
                      )}

                      {!aiBusy && lastAiError && (
                        <div className="p-3 rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 space-y-2">
                          <div className="font-semibold text-amber-900 dark:text-amber-200">
                            {lastAiError.error}
                          </div>
                          <p className="text-amber-800 dark:text-amber-300 leading-relaxed">
                            {lastAiError.guidance}
                          </p>
                          <div className="flex flex-wrap items-center gap-2 pt-1">
                            {lastAssistParams && lastAiError.retryable !== false && (
                              <button
                                type="button"
                                onClick={() => void runAssistRequest(lastAssistParams)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md border border-amber-400 dark:border-amber-700 bg-white dark:bg-slate-900 text-amber-900 dark:text-amber-200 hover:bg-amber-100 dark:hover:bg-amber-900/50"
                              >
                                <RotateCw className="w-3 h-3" />
                                Retry
                              </button>
                            )}
                            {preferredModel !== 'gemini-3.1-flash-lite' && lastAssistParams && (
                              <button
                                type="button"
                                onClick={() => {
                                  onChangePreferredModel('gemini-3.1-flash-lite');
                                  void runAssistRequest(lastAssistParams, 'gemini-3.1-flash-lite');
                                }}
                                className="px-2.5 py-1 text-xs font-medium rounded-md bg-amber-600 text-white hover:bg-amber-700"
                              >
                                Switch to Flash Lite & Retry
                              </button>
                            )}
                          </div>
                        </div>
                      )}

                      {!aiBusy && assistResult ? (
                        <>
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="font-semibold text-slate-900 dark:text-slate-100">
                              {assistResult.summary || 'AI Code Assistant Response'}
                            </div>
                            <div className="flex flex-wrap items-center gap-2">
                              {assistResult.usedModel && (
                                <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                                  Model: {assistResult.usedModel}
                                  {assistResult.fallbackUsed ? ' (auto-fallback)' : ''}
                                </span>
                              )}
                              {pendingChanges.length > 0 && (
                                <>
                                  <button
                                    type="button"
                                    onClick={handleAcceptAll}
                                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md bg-emerald-600 text-white hover:bg-emerald-700 whitespace-nowrap"
                                  >
                                    <Check className="w-3.5 h-3.5" />
                                    Apply Code ({pendingChanges.length} file{pendingChanges.length > 1 ? 's' : ''})
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setDrawerTab('diff')}
                                    className="px-2.5 py-1 text-xs font-medium rounded-md border border-blue-300 dark:border-blue-800 text-blue-700 dark:text-blue-300 hover:bg-blue-50 dark:hover:bg-blue-950/40 whitespace-nowrap"
                                  >
                                    Review Diffs
                                  </button>
                                </>
                              )}
                            </div>
                          </div>

                          {assistResult.explanation && (
                            <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 whitespace-pre-wrap text-slate-700 dark:text-slate-300 leading-relaxed">
                              {assistResult.explanation}
                            </div>
                          )}

                          {assistResult.simulatedOutput && (
                            <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 space-y-1.5">
                              <div className="font-semibold text-slate-800 dark:text-slate-200">
                                Expected Output
                              </div>
                              <pre className="font-mono text-[11px] text-emerald-700 dark:text-emerald-300 bg-slate-50 dark:bg-slate-900 p-2.5 rounded overflow-x-auto whitespace-pre-wrap">
                                {assistResult.simulatedOutput}
                              </pre>
                            </div>
                          )}

                          {assistResult.fileStructure && assistResult.fileStructure.length > 0 && (
                            <div className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 space-y-1">
                              <div className="font-semibold text-slate-800 dark:text-slate-200">
                                File Structure
                              </div>
                              <ul className="font-mono text-[11px] text-slate-600 dark:text-slate-400 space-y-0.5">
                                {assistResult.fileStructure.map((fp, idx) => (
                                  <li key={idx}>{fp}</li>
                                ))}
                              </ul>
                            </div>
                          )}

                          {assistResult.setupSteps && assistResult.setupSteps.length > 0 && (
                            <div className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 space-y-1">
                              <div className="font-semibold text-slate-800 dark:text-slate-200">
                                {assistResult.requestCategory === 'ai_service_error'
                                  ? 'Recovery Steps'
                                  : 'Setup & Run Steps'}
                              </div>
                              <ol className="list-decimal list-inside space-y-1 text-slate-700 dark:text-slate-300">
                                {assistResult.setupSteps.map((step, idx) => (
                                  <li key={idx}>{step}</li>
                                ))}
                              </ol>
                            </div>
                          )}
                        </>
                      ) : (
                        !aiBusy &&
                        !lastAiError && (
                          <div className="text-slate-500 dark:text-slate-400">
                            Enter a coding prompt and click "Generate Code", choose a topic from "Python Fundamentals...", or click "Debug Code" / "Explain Code" to inspect the AI response here.
                          </div>
                        )
                      )}
                    </div>
                  )}

                  {/* Tab 1: Code Output */}
                  {drawerTab === 'console' && (
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-slate-600 dark:text-slate-400">
                          Isolated Browser Sandbox · {activeLanguageSpec.label} ({activeLanguageSpec.executionMode})
                        </span>
                        <div className="flex items-center gap-1.5">
                          {isExecuting ? (
                            <button
                              type="button"
                              onClick={handleStopExecution}
                              className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium rounded bg-red-600 text-white hover:bg-red-700 whitespace-nowrap shrink-0"
                            >
                              <Square className="w-3 h-3" />
                              Stop
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={handleRunCode}
                              className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium rounded border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
                            >
                              <RotateCw className="w-3 h-3" />
                              Re-run
                            </button>
                          )}
                          {canRunOnServerSandbox && (
                            <button
                              type="button"
                              disabled={isExecuting}
                              onClick={() => void handleRunOnServerSandbox()}
                              className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium rounded border border-blue-200 dark:border-blue-800 bg-blue-50/70 dark:bg-blue-950/30 text-blue-700 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-950/60 disabled:opacity-50 whitespace-nowrap shrink-0"
                            >
                              <Terminal className="w-3 h-3" />
                              Run on Server
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={aiBusy}
                            onClick={() =>
                              triggerAssist(
                                'simulate',
                                `Simulate expected output for ${activeFile.path} (${activeLanguageSpec.label})`
                              )
                            }
                            className="px-2 py-1 text-xs font-medium rounded border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0"
                          >
                            Trace Output with AI
                          </button>
                          {sandboxLogs.length > 0 && (
                            <button
                              type="button"
                              onClick={() => setSandboxLogs([])}
                              className="px-2 py-1 text-xs font-medium rounded border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
                            >
                              Clear
                            </button>
                          )}
                          {sandboxErrorText && (
                            <button
                              type="button"
                              disabled={aiBusy}
                              onClick={() =>
                                void runAssistRequest({
                                  action: 'debug',
                                  filePath: activeFile.path,
                                  language: activeLanguageSpec.label,
                                  skillLevel,
                                  prompt: `Debug and fix this execution error in ${activeFile.path}`,
                                  errorLog: sandboxErrorText,
                                })
                              }
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded bg-amber-600 text-white hover:bg-amber-700 disabled:opacity-50 whitespace-nowrap shrink-0"
                            >
                              <Wrench className="w-3 h-3" />
                              Debug Error with AI
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 p-3 font-mono text-[11px] space-y-1 min-h-32">
                        {sandboxLogs.length === 0 ? (
                          <div className="text-slate-400">
                            Click "Run Code" to run JavaScript, TypeScript, Python (Pyodide WASM), SQL, or HTML/CSS/JS inside the isolated browser sandbox—or trace compiled languages safely with AI.
                          </div>
                        ) : (
                          sandboxLogs.map((entry, idx) => (
                            <div
                              key={idx}
                              className={
                                entry.level === 'error'
                                  ? 'text-red-600 dark:text-red-400 whitespace-pre-wrap'
                                  : entry.level === 'warn'
                                    ? 'text-amber-600 dark:text-amber-400 whitespace-pre-wrap'
                                    : entry.level === 'info'
                                      ? 'text-blue-600 dark:text-blue-400 whitespace-pre-wrap'
                                      : entry.level === 'done'
                                        ? 'text-slate-400 pt-1 border-t border-slate-100 dark:border-slate-800'
                                        : 'text-slate-800 dark:text-slate-200 whitespace-pre-wrap'
                              }
                            >
                              {entry.text}
                            </div>
                          ))
                        )}
                      </div>
                    </div>
                  )}

                  {/* Tab 2: Live Preview */}
                  {drawerTab === 'preview' && hasHtmlPreview && (
                    <div className="h-full flex flex-col gap-2">
                      <div className="flex items-center justify-between">
                        <span className="text-slate-600 dark:text-slate-400">
                          HTML5 / CSS3 / JS Live Preview
                        </span>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setPreviewSeed((s) => s + 1)}
                            className="inline-flex items-center gap-1 px-2 py-1 text-xs rounded border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200"
                          >
                            <RotateCw className="w-3 h-3" />
                            Reload
                          </button>
                          {onSwitchToFullPreview && (
                            <button
                              type="button"
                              onClick={onSwitchToFullPreview}
                              className="px-2.5 py-1 text-xs rounded bg-blue-600 text-white hover:bg-blue-700"
                            >
                              Full Preview Tab
                            </button>
                          )}
                        </div>
                      </div>
                      <iframe
                        key={previewSeed}
                        title="IDE Live HTML Preview"
                        sandbox="allow-scripts allow-forms allow-modals"
                        srcDoc={previewHtmlDoc}
                        className="w-full flex-1 min-h-44 rounded-lg border border-slate-200 dark:border-slate-800 bg-white"
                      />
                    </div>
                  )}

                  {/* Tab 3: Debug & Findings */}
                  {drawerTab === 'debug' && (
                    <div className="space-y-3 max-w-4xl">
                      {assistResult ? (
                        <>
                          <div className="flex flex-wrap items-baseline justify-between gap-2">
                            {assistResult.summary && (
                              <div className="font-semibold text-slate-900 dark:text-slate-100">
                                {assistResult.summary}
                              </div>
                            )}
                            {assistResult.usedModel && (
                              <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                                Model: {assistResult.usedModel}
                              </span>
                            )}
                          </div>
                          {assistResult.whyItOccurred && (
                            <div className="p-2.5 rounded-lg border border-amber-200 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/30 text-slate-800 dark:text-slate-200 space-y-1">
                              <div className="font-semibold text-amber-800 dark:text-amber-300">
                                {assistResult.requestCategory === 'ai_service_error'
                                  ? 'Detected AI Service Cause'
                                  : 'Why This Occurred'}
                              </div>
                              <div className="leading-relaxed">{assistResult.whyItOccurred}</div>
                            </div>
                          )}
                          {assistResult.issuesFound && assistResult.issuesFound.length > 0 && (
                            <div className="space-y-1.5">
                              <div className="font-semibold text-slate-700 dark:text-slate-300">
                                Findings ({assistResult.issuesFound.length})
                              </div>
                              <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-950">
                                {assistResult.issuesFound.map((issue, idx) => (
                                  <div key={idx} className="p-2.5 flex items-start justify-between gap-3">
                                    <div className="flex items-start gap-2.5 min-w-0">
                                      <span
                                        className={`font-mono text-[11px] font-semibold uppercase shrink-0 ${
                                          issue.severity === 'error'
                                            ? 'text-red-600 dark:text-red-400'
                                            : issue.severity === 'warning'
                                              ? 'text-amber-600 dark:text-amber-400'
                                              : 'text-blue-600 dark:text-blue-400'
                                        }`}
                                      >
                                        {issue.severity}
                                      </span>
                                      <div className="space-y-1 min-w-0">
                                        <div className="font-mono text-[11px] text-slate-700 dark:text-slate-300">
                                          {issue.file}
                                          {issue.lineNumber
                                            ? ` · Line ${issue.lineNumber}`
                                            : issue.lineHint
                                              ? ` · ${issue.lineHint}`
                                              : ''}
                                        </div>
                                        <div className="text-slate-700 dark:text-slate-300">
                                          {issue.description}
                                        </div>
                                        {issue.whyItOccurred && (
                                          <div className="text-slate-500 dark:text-slate-400">
                                            Cause: {issue.whyItOccurred}
                                          </div>
                                        )}
                                        {issue.suggestedFix && (
                                          <div className="text-emerald-700 dark:text-emerald-400">
                                            Fix: {issue.suggestedFix}
                                          </div>
                                        )}
                                      </div>
                                    </div>
                                    {issue.lineNumber && (
                                      <button
                                        type="button"
                                        onClick={() => jumpToLine(issue.lineNumber!)}
                                        className="px-2 py-1 text-[11px] rounded border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
                                      >
                                        Go to Ln {issue.lineNumber}
                                      </button>
                                    )}
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}
                          <div className="whitespace-pre-wrap text-slate-700 dark:text-slate-300 leading-relaxed">
                            {assistResult.explanation}
                          </div>
                          {assistResult.fileStructure && assistResult.fileStructure.length > 0 && (
                            <div className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 space-y-1.5">
                              <div className="font-semibold text-slate-800 dark:text-slate-200">
                                File Structure
                              </div>
                              <ul className="font-mono text-[11px] text-slate-600 dark:text-slate-400 space-y-0.5">
                                {assistResult.fileStructure.map((fp, i) => (
                                  <li key={i}>{fp}</li>
                                ))}
                              </ul>
                            </div>
                          )}
                          {assistResult.setupSteps && assistResult.setupSteps.length > 0 && (
                            <div className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 space-y-1.5">
                              <div className="font-semibold text-slate-800 dark:text-slate-200">
                                {assistResult.requestCategory === 'ai_service_error'
                                  ? 'Recommended Recovery Steps'
                                  : 'Setup & Run Steps'}
                              </div>
                              <ol className="list-decimal list-inside space-y-1 text-slate-700 dark:text-slate-300">
                                {assistResult.setupSteps.map((step, i) => (
                                  <li key={i} className="leading-relaxed">
                                    {step}
                                  </li>
                                ))}
                              </ol>
                            </div>
                          )}
                        </>
                      ) : (
                        <div className="text-slate-500 dark:text-slate-400">
                          Click "Debug Code" or "Security Audit" to analyze syntax, logic bugs, root causes, and auto-generated fixes.
                        </div>
                      )}
                    </div>
                  )}

                  {/* Tab 4: AI Coding Tutor & Practice Exercises */}
                  {drawerTab === 'tutor' && (
                    <div className="space-y-4 max-w-4xl">
                      {assistResult ? (
                        <>
                          {assistResult.explanation && (
                            <div className="space-y-1">
                              <div className="font-semibold text-slate-900 dark:text-slate-100">
                                Concept Guide ({skillLevel})
                              </div>
                              <div className="whitespace-pre-wrap text-slate-700 dark:text-slate-300 leading-relaxed">
                                {assistResult.explanation}
                              </div>
                            </div>
                          )}

                          {assistResult.lineWalkthrough && assistResult.lineWalkthrough.length > 0 && (
                            <div className="space-y-1.5">
                              <div className="font-semibold text-slate-900 dark:text-slate-100">
                                Line-by-Line Walkthrough
                              </div>
                              <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-950">
                                {assistResult.lineWalkthrough.map((step, idx) => {
                                  const firstLine = Number(step.lineRange.match(/\d+/)?.[0] || 0);
                                  return (
                                    <div key={idx} className="p-2.5 space-y-1">
                                      <div className="flex items-center justify-between gap-2">
                                        <span className="font-mono text-[11px] font-semibold text-blue-600 dark:text-blue-400 tabular-nums">
                                          Lines {step.lineRange}
                                        </span>
                                        {firstLine > 0 && (
                                          <button
                                            type="button"
                                            onClick={() => jumpToLine(firstLine)}
                                            className="text-[11px] text-slate-500 hover:text-slate-900 dark:hover:text-slate-100"
                                          >
                                            Highlight in Editor
                                          </button>
                                        )}
                                      </div>
                                      <pre className="font-mono text-[11px] text-slate-600 dark:text-slate-400 bg-slate-50 dark:bg-slate-900 px-2 py-1 rounded overflow-x-auto">
                                        {step.snippet}
                                      </pre>
                                      <div className="text-slate-700 dark:text-slate-300 leading-relaxed">
                                        {step.explanation}
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>
                            </div>
                          )}

                          {assistResult.exercises && assistResult.exercises.length > 0 && (
                            <div className="space-y-2">
                              <div className="font-semibold text-slate-900 dark:text-slate-100">
                                Practice Exercises & Challenges
                              </div>
                              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                                {assistResult.exercises.map((ex, idx) => (
                                  <div
                                    key={idx}
                                    className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 space-y-2 flex flex-col justify-between"
                                  >
                                    <div className="space-y-1">
                                      <div className="flex items-center justify-between gap-2">
                                        <span className="font-semibold text-slate-900 dark:text-slate-100">
                                          {ex.title}
                                        </span>
                                        <span className="text-[11px] text-slate-500 capitalize">
                                          {ex.difficulty}
                                        </span>
                                      </div>
                                      <p className="text-slate-600 dark:text-slate-400 leading-relaxed">
                                        {ex.prompt}
                                      </p>
                                      {revealedHints[idx] && (
                                        <div className="p-2 rounded bg-slate-50 dark:bg-slate-900 text-[11px] text-slate-600 dark:text-slate-300">
                                          Hint: {ex.hint}
                                        </div>
                                      )}
                                    </div>
                                    <div className="flex items-center justify-between gap-2 pt-1">
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setRevealedHints((prev) => ({
                                            ...prev,
                                            [idx]: !prev[idx],
                                          }))
                                        }
                                        className="text-[11px] text-slate-500 hover:text-slate-900 dark:hover:text-slate-200"
                                      >
                                        {revealedHints[idx] ? 'Hide Hint' : 'Show Hint'}
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => handleLoadExercise(ex)}
                                        className="px-2.5 py-1 text-[11px] font-medium rounded bg-blue-600 text-white hover:bg-blue-700"
                                      >
                                        Open Challenge in Editor
                                      </button>
                                    </div>
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}
                        </>
                      ) : (
                        <div className="text-slate-500 dark:text-slate-400">
                          Click "Explain Code" to receive a line-by-line walkthrough tailored to your skill level plus hands-on coding challenges.
                        </div>
                      )}
                    </div>
                  )}

                  {/* Tab 5: Proposed Diffs */}
                  {drawerTab === 'diff' && activeDiffFile && (
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1">
                          {pendingChanges.map((pf) => (
                            <button
                              key={pf.path}
                              type="button"
                              onClick={() => setDiffFilePath(pf.path)}
                              className={`px-2 py-1 font-mono text-[11px] rounded border whitespace-nowrap shrink-0 ${
                                activeDiffFile.path === pf.path
                                  ? 'border-blue-500 bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
                                  : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400'
                              }`}
                            >
                              {pf.path}
                            </button>
                          ))}
                        </div>
                        <div className="flex items-center gap-2.5">
                          <span className="font-mono text-[11px] tabular-nums whitespace-nowrap shrink-0">
                            <span className="text-emerald-600 dark:text-emerald-400">+{activeDiffStats.added}</span>
                            {' / '}
                            <span className="text-red-600 dark:text-red-400">-{activeDiffStats.removed}</span>
                          </span>
                          <button
                            type="button"
                            onClick={() => handleAcceptSingleFile(activeDiffFile)}
                            className="px-2.5 py-1 text-xs font-medium rounded bg-blue-600 text-white hover:bg-blue-700 whitespace-nowrap shrink-0"
                          >
                            Accept {activeDiffFile.path}
                          </button>
                        </div>
                      </div>

                      <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 font-mono text-[11px] overflow-x-auto">
                        {activeDiffLines.map((line, i) => (
                          <div
                            key={i}
                            className={`flex px-2 py-0.5 ${
                              line.type === 'add'
                                ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-900 dark:text-emerald-200'
                                : line.type === 'remove'
                                  ? 'bg-red-50 dark:bg-red-950/40 text-red-900 dark:text-red-200'
                                  : 'text-slate-600 dark:text-slate-400'
                            }`}
                          >
                            <span className="w-8 shrink-0 text-right pr-2 opacity-60 tabular-nums select-none">
                              {line.oldLine ?? ''}
                            </span>
                            <span className="w-8 shrink-0 text-right pr-2 opacity-60 tabular-nums select-none">
                              {line.newLine ?? ''}
                            </span>
                            <span className="w-4 shrink-0 select-none font-bold">
                              {line.type === 'add' ? '+' : line.type === 'remove' ? '-' : ' '}
                            </span>
                            <span className="whitespace-pre">{line.text}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* Hidden isolated iframe for client-side JS, TS, Python (Pyodide), and SQL execution */}
                {sandboxSrcDoc && (
                  <iframe
                    key={sandboxRunId}
                    title="Isolated Code Execution Sandbox"
                    sandbox="allow-scripts"
                    srcDoc={sandboxSrcDoc}
                    className="hidden"
                  />
                )}
              </div>
            )}
          </>
        ) : (
          <div className="flex-1 flex items-center justify-center text-sm text-slate-500">
            Select, upload, or create a template file to begin coding.
          </div>
        )}
      </div>
    </div>
  );
};
