export const MAX_PROMPT_CHARS = 100_000;
export const WARN_PROMPT_CHARS = 85_000;
export const CRITICAL_PROMPT_CHARS = 95_000;
export const DIRECT_AI_PROMPT_CHARS = 28_000;

export interface PromptValidationState {
  length: number;
  trimmedLength: number;
  remaining: number;
  overBy: number;
  isEmpty: boolean;
  isWarning: boolean;
  isCritical: boolean;
  isOverLimit: boolean;
  isLargeChunked: boolean;
  estimatedTokens: number;
}

export function estimateTokenCount(text: string): number {
  if (!text) return 0;
  return Math.ceil(text.length / 3.5);
}

export function formatPromptCounter(length: number, max = MAX_PROMPT_CHARS): string {
  return `${length.toLocaleString('en-US')} / ${max.toLocaleString('en-US')} characters`;
}

export function getPromptValidationState(
  value: string,
  max = MAX_PROMPT_CHARS
): PromptValidationState {
  const length = value.length;
  const trimmedLength = value.trim().length;
  const remaining = Math.max(0, max - length);
  const overBy = Math.max(0, length - max);
  const isOverLimit = length > max;
  const isCritical = !isOverLimit && length >= CRITICAL_PROMPT_CHARS;
  const isWarning = !isOverLimit && length >= WARN_PROMPT_CHARS;

  return {
    length,
    trimmedLength,
    remaining,
    overBy,
    isEmpty: trimmedLength === 0,
    isWarning,
    isCritical,
    isOverLimit,
    isLargeChunked: !isOverLimit && length > DIRECT_AI_PROMPT_CHARS,
    estimatedTokens: estimateTokenCount(value),
  };
}
