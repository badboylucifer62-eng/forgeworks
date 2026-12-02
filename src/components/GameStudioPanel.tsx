import React, { useEffect, useMemo, useState } from 'react';
import {
  Download,
  Gamepad2,
  Loader2,
  PackageCheck,
  Plus,
  Save,
  Send,
  Sliders,
  Trash2,
  Volume2,
  Wand2,
} from 'lucide-react';
import type {
  GameLevelSpec,
  GameStudioManifest,
  ProjectFile,
  ProjectRecord,
} from '../types';

interface GameStudioPanelProps {
  project: ProjectRecord;
  isBusy: boolean;
  onSaveManifest: (files: ProjectFile[], label: string) => Promise<void> | void;
  onSendChatPrompt: (prompt: string) => void;
  onJumpToPreview: () => void;
  onJumpToDeploy: () => void;
  onExportZip: () => void;
}

function createDefaultGameManifest(project: ProjectRecord): GameStudioManifest {
  return {
    title: project.title || 'Arcade Game',
    dimension: /3d|three\.js|webgl/i.test(project.techStack) ? '3d' : '2d',
    genre: 'Puzzle / Arcade',
    engine: /three\.js/i.test(project.techStack)
      ? 'Three.js WebGL'
      : /phaser/i.test(project.techStack)
        ? 'Phaser 3'
        : 'Canvas 2D',
    themePalette: {
      background: '#0F172A',
      primary: '#2563EB',
      accent: '#10B981',
    },
    difficulty: 'medium',
    totalLevels: 50,
    controlsSummary: 'Arrow Keys / WASD or Click / Tap controls',
    hasSoundFx: true,
    hasTimer: true,
    hasHints: true,
    levels: [
      {
        levelNumber: 1,
        title: 'Warmup Stage',
        difficulty: 'easy',
        timeLimitSeconds: 90,
        targetScore: 100,
        seedOrLayout: 'seed-101',
        hintText: 'Start from the corners and build ascending patterns.',
      },
      {
        levelNumber: 10,
        title: 'Speed Trial',
        difficulty: 'medium',
        timeLimitSeconds: 75,
        targetScore: 500,
        seedOrLayout: 'seed-210',
        hintText: 'Chain consecutive matches before the bonus timer decays.',
      },
      {
        levelNumber: 25,
        title: 'Master Logic',
        difficulty: 'hard',
        timeLimitSeconds: 60,
        targetScore: 1200,
        seedOrLayout: 'seed-325',
        hintText: 'Lock high-value targets early to open remaining cells.',
      },
    ],
  };
}

export const GameStudioPanel: React.FC<GameStudioPanelProps> = ({
  project,
  isBusy,
  onSaveManifest,
  onSendChatPrompt,
  onJumpToPreview,
  onJumpToDeploy,
  onExportZip,
}) => {
  const existingManifestFile = useMemo(
    () =>
      project.files.find(
        (f) => f.path === 'game-manifest.json' || f.path.endsWith('/game-manifest.json')
      ),
    [project.files]
  );

  const parsedManifest = useMemo<GameStudioManifest>(() => {
    if (existingManifestFile) {
      try {
        const raw = JSON.parse(existingManifestFile.content) as Partial<GameStudioManifest>;
        const base = createDefaultGameManifest(project);
        return {
          ...base,
          ...raw,
          themePalette: { ...base.themePalette, ...(raw.themePalette || {}) },
          levels: Array.isArray(raw.levels) ? raw.levels : base.levels,
        };
      } catch {
        return createDefaultGameManifest(project);
      }
    }
    return createDefaultGameManifest(project);
  }, [existingManifestFile, project]);

  const [draft, setDraft] = useState<GameStudioManifest>(parsedManifest);
  const [customModPrompt, setCustomModPrompt] = useState('');
  const [savedFlag, setSavedFlag] = useState(false);

  useEffect(() => {
    setDraft(parsedManifest);
  }, [parsedManifest]);

  const playTestSfx = () => {
    try {
      const Ctx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new Ctx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(523.25, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(783.99, ctx.currentTime + 0.14);
      gain.gain.setValueAtTime(0.12, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.18);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.18);
    } catch {
      // Ignore if audio context is blocked
    }
  };

  const handleSaveManifestOnly = async () => {
    const manifestJson = JSON.stringify(draft, null, 2);
    const updated: ProjectFile = {
      path: existingManifestFile?.path || 'game-manifest.json',
      language: 'json',
      content: manifestJson,
    };
    const nextFiles = existingManifestFile
      ? project.files.map((f) => (f.path === existingManifestFile.path ? updated : f))
      : [...project.files, updated];
    await onSaveManifest(nextFiles, 'Updated game-manifest.json');
    setSavedFlag(true);
    setTimeout(() => setSavedFlag(false), 1800);
  };

  const handleApplyParametersToGameCode = () => {
    onSendChatPrompt(
      `Update the existing game ("game.js", "styles.css", "index.html", and "game-manifest.json") WITHOUT rebuilding from scratch to reflect these updated parameters:
- Title: ${draft.title}
- Dimension / Engine: ${draft.dimension.toUpperCase()} (${draft.engine})
- Default Difficulty: ${draft.difficulty}
- Total Levels: ${draft.totalLevels} (ensure generateLevel supports levels 1 through ${draft.totalLevels})
- Palette: background=${draft.themePalette.background}, primary=${draft.themePalette.primary}, accent=${draft.themePalette.accent}
- Features: SoundFX=${draft.hasSoundFx}, Timer=${draft.hasTimer}, Hints=${draft.hasHints}
- Custom Level Overrides: ${JSON.stringify(draft.levels.slice(0, 12))}`
    );
  };

  const handleAddLevel = () => {
    const nextNum =
      draft.levels.reduce((max, l) => Math.max(max, l.levelNumber), 0) + 1;
    const newLevel: GameLevelSpec = {
      levelNumber: nextNum,
      title: `Stage ${nextNum}`,
      difficulty: nextNum > 40 ? 'expert' : nextNum > 20 ? 'hard' : 'medium',
      timeLimitSeconds: Math.max(30, 95 - nextNum),
      targetScore: nextNum * 100,
      seedOrLayout: `seed-${100 + nextNum}`,
      hintText: 'Focus on high-combo moves to beat the target score quickly.',
    };
    setDraft((prev) => ({
      ...prev,
      totalLevels: Math.max(prev.totalLevels, nextNum),
      levels: [...prev.levels, newLevel],
    }));
  };

  const handleUpdateLevel = (idx: number, patch: Partial<GameLevelSpec>) => {
    setDraft((prev) => ({
      ...prev,
      levels: prev.levels.map((lvl, i) => (i === idx ? { ...lvl, ...patch } : lvl)),
    }));
  };

  const handleDeleteLevel = (idx: number) => {
    setDraft((prev) => ({
      ...prev,
      levels: prev.levels.filter((_, i) => i !== idx),
    }));
  };

  return (
    <div className="h-full overflow-y-auto p-6 max-w-6xl mx-auto space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <Gamepad2 className="w-5 h-5 text-blue-600 dark:text-blue-400" />
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Game & Puzzle Design Studio
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Edit levels, difficulty curves, theme palette, audio/timer rules, or trigger targeted AI game upgrades.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={playTestSfx}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <Volume2 className="w-3.5 h-3.5" />
            Test Web Audio SFX
          </button>
          <button
            type="button"
            onClick={onJumpToPreview}
            className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            Play Live Preview
          </button>
          <button
            type="button"
            onClick={onJumpToDeploy}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <PackageCheck className="w-3.5 h-3.5" />
            HTML5 / Android Packaging
          </button>
          <button
            type="button"
            onClick={onExportZip}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:opacity-90"
          >
            <Download className="w-3.5 h-3.5" />
            Export Game ZIP
          </button>
        </div>
      </div>

      {/* Natural-Language Quick Game Modifiers */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
        <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
          <Wand2 className="w-4 h-4 text-blue-600" />
          Targeted AI Game Modifications (Updates Existing Game Without Rebuilding From Scratch)
        </div>
        <div className="flex flex-wrap gap-1.5">
          {[
            'Add 25 harder puzzle levels with higher target scores',
            'Change background theme to a sleek neon arcade palette',
            'Add countdown timer warning and combo multiplier bonus',
            'Add Web Audio API sound effects for moves, wins, and game over',
            'Add a new unlockable player character / skin selector',
            'Improve mobile touch controls and collision responsiveness',
          ].map((mod) => (
            <button
              key={mod}
              type="button"
              disabled={isBusy}
              onClick={() => onSendChatPrompt(mod)}
              className="px-2.5 py-1 text-xs rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-blue-500 hover:text-blue-600 dark:hover:text-blue-400 disabled:opacity-50"
            >
              {mod}
            </button>
          ))}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!customModPrompt.trim() || isBusy) return;
            onSendChatPrompt(customModPrompt.trim());
            setCustomModPrompt('');
          }}
          className="flex items-center gap-2 pt-1"
        >
          <input
            type="text"
            value={customModPrompt}
            onChange={(e) => setCustomModPrompt(e.target.value)}
            placeholder='Describe any targeted change (e.g. "Add boss enemy on every 10th level" or "Add undo move button")...'
            className="flex-1 px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
          />
          <button
            type="submit"
            disabled={isBusy || !customModPrompt.trim()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50"
          >
            {isBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
            Modify Game
          </button>
        </form>
      </div>

      {/* Game Parameters & Palette */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
            <Sliders className="w-4 h-4 text-slate-500" />
            Core Mechanics, Theme & Difficulty
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void handleSaveManifestOnly()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              <Save className="w-3.5 h-3.5" />
              {savedFlag ? 'Saved Manifest' : 'Save Manifest JSON'}
            </button>
            <button
              type="button"
              disabled={isBusy}
              onClick={handleApplyParametersToGameCode}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50"
            >
              {isBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Wand2 className="w-3.5 h-3.5" />}
              Sync Changes to Game Code
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <label className="space-y-1">
            <span className="text-slate-600 dark:text-slate-400 font-medium">Game Title</span>
            <input
              type="text"
              value={draft.title}
              onChange={(e) => setDraft((p) => ({ ...p, title: e.target.value }))}
              className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
            />
          </label>
          <label className="space-y-1">
            <span className="text-slate-600 dark:text-slate-400 font-medium">Genre</span>
            <input
              type="text"
              value={draft.genre}
              onChange={(e) => setDraft((p) => ({ ...p, genre: e.target.value }))}
              className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
            />
          </label>
          <label className="space-y-1">
            <span className="text-slate-600 dark:text-slate-400 font-medium">Default Difficulty</span>
            <select
              value={draft.difficulty}
              onChange={(e) =>
                setDraft((p) => ({
                  ...p,
                  difficulty: e.target.value as GameStudioManifest['difficulty'],
                }))
              }
              className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
            >
              <option value="easy">Easy</option>
              <option value="medium">Medium</option>
              <option value="hard">Hard</option>
              <option value="expert">Expert</option>
            </select>
          </label>
          <label className="space-y-1">
            <span className="text-slate-600 dark:text-slate-400 font-medium">Total Procedural Levels</span>
            <input
              type="number"
              min={1}
              max={500}
              value={draft.totalLevels}
              onChange={(e) =>
                setDraft((p) => ({
                  ...p,
                  totalLevels: Math.max(1, Math.min(500, Number(e.target.value) || 1)),
                }))
              }
              className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 tabular-nums"
            />
          </label>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs pt-2 border-t border-slate-100 dark:border-slate-800">
          <label className="flex items-center justify-between px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800">
            <span className="text-slate-700 dark:text-slate-300 font-medium">Background Theme</span>
            <input
              type="color"
              value={draft.themePalette.background}
              onChange={(e) =>
                setDraft((p) => ({
                  ...p,
                  themePalette: { ...p.themePalette, background: e.target.value },
                }))
              }
              className="w-8 h-6 rounded border border-slate-300 cursor-pointer"
            />
          </label>
          <label className="flex items-center justify-between px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800">
            <span className="text-slate-700 dark:text-slate-300 font-medium">Primary Color</span>
            <input
              type="color"
              value={draft.themePalette.primary}
              onChange={(e) =>
                setDraft((p) => ({
                  ...p,
                  themePalette: { ...p.themePalette, primary: e.target.value },
                }))
              }
              className="w-8 h-6 rounded border border-slate-300 cursor-pointer"
            />
          </label>
          <label className="flex items-center justify-between px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800">
            <span className="text-slate-700 dark:text-slate-300 font-medium">Accent Color</span>
            <input
              type="color"
              value={draft.themePalette.accent}
              onChange={(e) =>
                setDraft((p) => ({
                  ...p,
                  themePalette: { ...p.themePalette, accent: e.target.value },
                }))
              }
              className="w-8 h-6 rounded border border-slate-300 cursor-pointer"
            />
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-5 text-xs pt-1">
          <label className="inline-flex items-center gap-2 cursor-pointer text-slate-700 dark:text-slate-300">
            <input
              type="checkbox"
              checked={draft.hasSoundFx}
              onChange={(e) => setDraft((p) => ({ ...p, hasSoundFx: e.target.checked }))}
              className="rounded border-slate-300 text-blue-600"
            />
            Synthesized Web Audio SFX
          </label>
          <label className="inline-flex items-center gap-2 cursor-pointer text-slate-700 dark:text-slate-300">
            <input
              type="checkbox"
              checked={draft.hasTimer}
              onChange={(e) => setDraft((p) => ({ ...p, hasTimer: e.target.checked }))}
              className="rounded border-slate-300 text-blue-600"
            />
            Countdown Level Timer
          </label>
          <label className="inline-flex items-center gap-2 cursor-pointer text-slate-700 dark:text-slate-300">
            <input
              type="checkbox"
              checked={draft.hasHints}
              onChange={(e) => setDraft((p) => ({ ...p, hasHints: e.target.checked }))}
              className="rounded border-slate-300 text-blue-600"
            />
            In-Game Hint System
          </label>
        </div>
      </div>

      {/* Level & Puzzle Blueprint Editor */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Level & Puzzle Stage Inspector ({draft.levels.length} configured keyframes / {draft.totalLevels} total levels)
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Add or customize level rules, target scores, timers, and player hints.
            </p>
          </div>
          <button
            type="button"
            onClick={handleAddLevel}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Level Spec
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                <th className="py-2 pr-3 font-medium">Lvl #</th>
                <th className="py-2 pr-3 font-medium">Title</th>
                <th className="py-2 pr-3 font-medium">Difficulty</th>
                <th className="py-2 pr-3 font-medium">Time (s)</th>
                <th className="py-2 pr-3 font-medium">Target Score</th>
                <th className="py-2 pr-3 font-medium">Hint Text</th>
                <th className="py-2 font-medium text-right">Remove</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {draft.levels.map((lvl, idx) => (
                <tr key={idx}>
                  <td className="py-2 pr-3 w-16">
                    <input
                      type="number"
                      min={1}
                      value={lvl.levelNumber}
                      onChange={(e) =>
                        handleUpdateLevel(idx, { levelNumber: Number(e.target.value) || 1 })
                      }
                      className="w-16 px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 tabular-nums"
                    />
                  </td>
                  <td className="py-2 pr-3">
                    <input
                      type="text"
                      value={lvl.title}
                      onChange={(e) => handleUpdateLevel(idx, { title: e.target.value })}
                      className="w-36 px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                    />
                  </td>
                  <td className="py-2 pr-3">
                    <select
                      value={lvl.difficulty}
                      onChange={(e) =>
                        handleUpdateLevel(idx, {
                          difficulty: e.target.value as GameLevelSpec['difficulty'],
                        })
                      }
                      className="px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                    >
                      <option value="easy">Easy</option>
                      <option value="medium">Medium</option>
                      <option value="hard">Hard</option>
                      <option value="expert">Expert</option>
                    </select>
                  </td>
                  <td className="py-2 pr-3 w-20">
                    <input
                      type="number"
                      min={10}
                      value={lvl.timeLimitSeconds}
                      onChange={(e) =>
                        handleUpdateLevel(idx, { timeLimitSeconds: Number(e.target.value) || 60 })
                      }
                      className="w-20 px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 tabular-nums"
                    />
                  </td>
                  <td className="py-2 pr-3 w-24">
                    <input
                      type="number"
                      min={10}
                      value={lvl.targetScore}
                      onChange={(e) =>
                        handleUpdateLevel(idx, { targetScore: Number(e.target.value) || 100 })
                      }
                      className="w-24 px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 tabular-nums"
                    />
                  </td>
                  <td className="py-2 pr-3">
                    <input
                      type="text"
                      value={lvl.hintText}
                      onChange={(e) => handleUpdateLevel(idx, { hintText: e.target.value })}
                      className="w-full min-w-[200px] px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                    />
                  </td>
                  <td className="py-2 text-right">
                    <button
                      type="button"
                      onClick={() => handleDeleteLevel(idx)}
                      className="p-1 text-slate-400 hover:text-red-600"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
