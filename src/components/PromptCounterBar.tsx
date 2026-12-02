import React from 'react';
import { AlertTriangle, XCircle } from 'lucide-react';
import {
  formatPromptCounter,
  getPromptValidationState,
  MAX_PROMPT_CHARS,
} from '../utils/promptLimits';

interface PromptCounterBarProps {
  value: string;
  max?: number;
  compact?: boolean;
  showIdleCounter?: boolean;
}

export const PromptCounterBar: React.FC<PromptCounterBarProps> = ({
  value,
  max = MAX_PROMPT_CHARS,
  compact = false,
  showIdleCounter = true,
}) => {
  const state = getPromptValidationState(value, max);

  if (!showIdleCounter && state.length === 0) {
    return null;
  }

  return (
    <div
      className={`flex flex-wrap items-center justify-between gap-2 ${
        compact ? 'text-[11px]' : 'text-xs'
      }`}
    >
      <div className="flex items-center gap-1.5 min-w-0">
        {state.isOverLimit ? (
          <span className="inline-flex items-center gap-1 text-red-600 dark:text-red-400 font-medium">
            <XCircle className="w-3.5 h-3.5 shrink-0" />
            Exceeds {max.toLocaleString('en-US')}-character limit by{' '}
            {state.overBy.toLocaleString('en-US')} characters. Shorten your prompt to submit.
          </span>
        ) : state.isCritical ? (
          <span className="inline-flex items-center gap-1 text-red-600 dark:text-red-400 font-medium">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            Near maximum limit ({state.remaining.toLocaleString('en-US')} characters remaining).
          </span>
        ) : state.isWarning ? (
          <span className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-400 font-medium">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            Approaching 100,000-character limit ({state.remaining.toLocaleString('en-US')} left).
          </span>
        ) : state.isLargeChunked ? (
          <span className="text-slate-500 dark:text-slate-400">
            Large prompt (~{state.estimatedTokens.toLocaleString('en-US')} est. tokens) — multi-stage context synthesis will be used if needed.
          </span>
        ) : null}
      </div>

      <span
        className={`tabular-nums font-mono ml-auto shrink-0 ${
          state.isOverLimit
            ? 'text-red-600 dark:text-red-400 font-semibold'
            : state.isCritical
              ? 'text-red-600 dark:text-red-400 font-medium'
              : state.isWarning
                ? 'text-amber-600 dark:text-amber-400 font-medium'
                : 'text-slate-400 dark:text-slate-500'
        }`}
      >
        {formatPromptCounter(state.length, max)}
      </span>
    </div>
  );
};
