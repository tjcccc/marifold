import type { ReasoningConfig } from '@priest-ai/core';
import { isGitHubCopilotResponsesModelId } from './ProviderRegistry';

export interface DeepTarget {
  providerName: string;
  providerType?: string;
  model: string;
  /** The model rejected a reasoning setting earlier (see ReasoningRetry). */
  rejected?: boolean;
}

/** Providers whose Chat Completions dialect marifold translates reasoning into. */
const EFFORT_CHAT_PROVIDERS = new Set(['xai']);
const SWITCH_CHAT_PROVIDERS = new Set(['bailian', 'alibaba_cloud']);
/** Ollama models that take thinking levels; others take true/false and treat
 * a level as "use the model default" (gemma4 then stops thinking). */
const OLLAMA_LEVEL_MODELS = /^gpt-oss(?::|$)/;

/**
 * Deep on asks for medium effort and deep off for low, sent explicitly so
 * the provider default (often high) never applies. High is never sent:
 * marifold is not a coding agent. Providers without levels get an on/off
 * switch; providers marifold has not verified get nothing.
 */
export function deepReasoning(target: DeepTarget, deep: boolean): ReasoningConfig | undefined {
  if (!supportsDeep(target)) { return undefined; }
  const effort = deep ? 'medium' : 'low';
  const summary = deep ? { summary: 'auto' as const } : {};
  if (target.providerType === 'ollama') {
    return OLLAMA_LEVEL_MODELS.test(target.model)
      ? { enabled: true, effort, ...summary }
      : { enabled: deep, ...summary };
  }
  if (target.providerType === 'anthropic') {
    // Claude only thinks when asked, so off keeps the provider default.
    return deep ? { enabled: true, effort, ...summary } : undefined;
  }
  if (usesResponsesEffort(target) || EFFORT_CHAT_PROVIDERS.has(target.providerName)) {
    return { enabled: true, effort, ...summary };
  }
  if (SWITCH_CHAT_PROVIDERS.has(target.providerName)) {
    return { enabled: deep };
  }
  return undefined;
}

export function effortControl(target: DeepTarget): 'levels' | 'switch' | undefined {
  if (!supportsDeep(target)) { return undefined; }
  return usesResponsesEffort(target) || EFFORT_CHAT_PROVIDERS.has(target.providerName)
    || (target.providerType === 'ollama' && OLLAMA_LEVEL_MODELS.test(target.model)) ? 'levels' : 'switch';
}

/** Whether the Deep switch changes anything for this provider and model. */
export function supportsDeep(target: DeepTarget): boolean {
  if (target.rejected) { return false; }
  return target.providerType === 'ollama'
    || target.providerType === 'anthropic'
    || usesResponsesEffort(target)
    || EFFORT_CHAT_PROVIDERS.has(target.providerName)
    || SWITCH_CHAT_PROVIDERS.has(target.providerName);
}

/**
 * How an OpenAI-compatible provider's dialect carries reasoning on each wire
 * API. Priest's Chat Completions transport ignores `reasoning`, so xAI and
 * Bailian get their own body fields there; on Responses, xAI keeps only the
 * effort (summaries are unverified) and Bailian keeps its on/off field.
 */
export function providerReasoning(
  providerName: string | undefined,
  reasoning: ReasoningConfig,
  endpoint: 'chat-completions' | 'responses',
): { reasoning?: ReasoningConfig; fields: Record<string, string | boolean> } {
  if (providerName && SWITCH_CHAT_PROVIDERS.has(providerName)) {
    return { fields: reasoning.enabled === undefined ? {} : { enable_thinking: reasoning.enabled } };
  }
  if (providerName && EFFORT_CHAT_PROVIDERS.has(providerName) && reasoning.effort) {
    return endpoint === 'responses'
      ? { reasoning: { effort: reasoning.effort }, fields: {} }
      : { fields: { reasoning_effort: reasoning.effort } };
  }
  return endpoint === 'responses' ? { reasoning, fields: {} } : { fields: {} };
}

function usesResponsesEffort(target: DeepTarget): boolean {
  return target.providerName === 'chatgpt'
    || (target.providerName === 'github_copilot' && isGitHubCopilotResponsesModelId(target.model));
}
