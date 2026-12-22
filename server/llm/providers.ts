import { GoogleGenAI } from '@google/genai';
import type { ProviderAdapter, ProviderGenerateInput, ProviderId } from './types.js';
import { GEMINI_MODEL } from '../model.js';

/**
 * Provider API keys are read only from server-side environment variables.
 * This module is imported by server code only and is never part of the Vite
 * client bundle. Missing keys simply remove that provider from the chain.
 */

export const DEFAULT_PROVIDER_ORDER: ProviderId[] = ['gemini', 'groq', 'nvidia', 'grok'];

const KEY_ENV: Record<ProviderId, string> = {
  gemini: 'GEMINI_API_KEY',
  groq: 'GROQ_API_KEY',
  nvidia: 'NVIDIA_API_KEY',
  grok: 'XAI_API_KEY',
};

const MODEL_ENV: Record<ProviderId, string> = {
  gemini: 'GEMINI_MODEL',
  groq: 'GROQ_MODEL',
  nvidia: 'NVIDIA_MODEL',
  grok: 'XAI_MODEL',
};

const DEFAULT_MODEL: Record<ProviderId, string> = {
  gemini: 'gemini-helium',
  groq: 'openai/gpt-oss-120b',
  nvidia: 'nvidia/nemotron-3.5-lightning-30b-a3b',
  grok: 'grok-3-mini',
};

const OPENAI_COMPATIBLE_BASE_URL: Record<'groq' | 'nvidia' | 'grok', string> = {
  groq: 'https://api.groq.com/openai/v1',
  nvidia: 'https://integrate.api.nvidia.com/v1',
  grok: 'https://api.x.ai/v1',
};

const BASE_URL_ENV: Record<'groq' | 'nvidia' | 'grok', string> = {
  groq: 'GROQ_BASE_URL',
  nvidia: 'NVIDIA_BASE_URL',
  grok: 'XAI_BASE_URL',
};

export class ProviderError extends Error {
  status?: number;
  retryAfterMs?: number;

  constructor(message: string, status?: number, retryAfterMs?: number) {
    super(message);
    this.name = 'ProviderError';
    this.status = status;
    this.retryAfterMs = retryAfterMs;
  }
}

/** Read one or more keys for a provider. Groq supports a key pool. */
export function readKeys(id: ProviderId, env: Record<string, string | undefined>): string[] {
  const primary = KEY_ENV[id];
  const raw: string[] = [];
  if (id === 'groq') {
    const list = env.GROQ_API_KEYS?.trim();
    if (list) {
      for (const part of list.split(/[\s,]+/)) {
        if (part.trim()) raw.push(part.trim());
      }
    }
    for (const name of Object.keys(env)) {
      if (/^GROQ_API_KEY_\d+$/.test(name) && env[name]?.trim()) raw.push(env[name]!.trim());
    }
  }
  if (env[primary]?.trim()) raw.push(env[primary]!.trim());
  const keys: string[] = [];
  for (const key of raw) {
    if (!key) continue;
    if (id === 'gemini' && key === 'MY_GEMINI_API_KEY') continue;
    if (!keys.includes(key)) keys.push(key);
  }
  return keys;
}

export function isProviderEnabled(id: ProviderId, env: Record<string, string | undefined>): boolean {
  return readKeys(id, env).length > 0;
}

function parseCustomOrder(env: Record<string, string | undefined>): ProviderId[] {
  const raw = env.LLM_PROVIDER_ORDER?.trim();
  if (!raw) return [];
  const valid = new Set<ProviderId>(DEFAULT_PROVIDER_ORDER);
  const seen = new Set<ProviderId>();
  const order: ProviderId[] = [];
  for (const part of raw.split(',')) {
    const id = part.trim().toLowerCase() as ProviderId;
    if (valid.has(id) && !seen.has(id)) {
      seen.add(id);
      order.push(id);
    }
  }
  return order;
}

/** Ordered list of provider IDs that have a key configured. */
export function getEnabledProviders(env: Record<string, string | undefined> = process.env): ProviderId[] {
  const custom = parseCustomOrder(env);
  const base = custom.length > 0 ? [...custom, ...DEFAULT_PROVIDER_ORDER.filter((id) => !custom.includes(id))] : DEFAULT_PROVIDER_ORDER;
  return base.filter((id) => isProviderEnabled(id, env));
}

export function hasAnyProvider(env: Record<string, string | undefined> = process.env): boolean {
  return getEnabledProviders(env).length > 0;
}

export function getProviderModel(id: ProviderId, env: Record<string, string | undefined> = process.env): string {
  const override = env[MODEL_ENV[id]]?.trim();
  if (id === 'gemini') return override || GEMINI_MODEL || DEFAULT_MODEL.gemini;
  return override || DEFAULT_MODEL[id];
}

function parseRetryAfterMs(value: string | null | undefined): number | undefined {
  if (!value) return undefined;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds > 0) return seconds * 1000;
  return undefined;
}

/** Convert an SDK or fetch error into a ProviderError with a numeric status when possible. */
export function toProviderError(err: unknown): ProviderError {
  if (err instanceof ProviderError) return err;
  const e = err as {
    name?: string;
    code?: string;
    message?: string;
    status?: number;
    statusCode?: number;
    retryAfter?: number;
    retry_after?: number;
    headers?: Record<string, string | undefined>;
    response?: { headers?: { get?: (name: string) => string | null } };
  };
  const name = e?.name || '';
  const code = e?.code || '';
  if (name === 'AbortError' || name === 'TimeoutError' || code === 'ETIMEDOUT' || code === 'ABORT_ERR') {
    return new ProviderError('Provider request timed out.', 408);
  }
  const status =
    typeof e?.status === 'number'
      ? e.status
      : typeof e?.statusCode === 'number'
        ? e.statusCode
        : undefined;
  let retryAfterMs: number | undefined;
  if (typeof e?.retryAfter === 'number' && Number.isFinite(e.retryAfter)) retryAfterMs = e.retryAfter * 1000;
  else if (typeof e?.retry_after === 'number' && Number.isFinite(e.retry_after)) retryAfterMs = e.retry_after * 1000;
  else {
    const header = e?.headers?.['retry-after'] ?? e?.headers?.['Retry-After'] ?? e?.response?.headers?.get?.('retry-after');
    retryAfterMs = parseRetryAfterMs(header ?? undefined);
  }
  return new ProviderError(e?.message || 'Provider request failed.', status, retryAfterMs);
}

function jsonInstruction(schema: Record<string, unknown>): string {
  return [
    'Return ONLY one JSON value that matches this JSON schema.',
    'Do not add markdown fences or text outside the JSON.',
    `JSON schema: ${JSON.stringify(schema)}`,
  ].join('\n');
}

function createGeminiAdapter(apiKey: string, model: string): ProviderAdapter {
  return {
    id: 'gemini',
    model,
    async generate(input: ProviderGenerateInput): Promise<string> {
      try {
        const ai = new GoogleGenAI({
          apiKey,
          httpOptions: { headers: { 'User-Agent': 'studyverse' } },
        });
        const interaction = await ai.interactions.create({
          model,
          system_instruction: input.systemInstruction,
          input: input.prompt,
          store: false,
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: input.schema,
          },
          generation_config: {
            thinking_level: 'low',
          },
        });
        return interaction.output_text ?? '';
      } catch (err) {
        throw toProviderError(err);
      }
    },
  };
}

function createOpenAICompatibleAdapter(
  id: 'groq' | 'nvidia' | 'grok',
  apiKeys: string[],
  model: string,
  baseUrl: string,
  fetchImpl: typeof fetch,
  timeoutMs: number
): ProviderAdapter {
  let nextKey = 0;
  return {
    id,
    model,
    async generate(input: ProviderGenerateInput): Promise<string> {
      let lastError: ProviderError | null = null;
      const keys = apiKeys.length > 0 ? apiKeys : [''];
      for (let tries = 0; tries < keys.length; tries += 1) {
        const index = (nextKey + tries) % keys.length;
        const apiKey = keys[index];
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeoutMs);
        try {
          let res: Response;
          try {
            res = await fetchImpl(`${baseUrl.replace(/\/+$/, '')}/chat/completions`, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${apiKey}`,
              },
              body: JSON.stringify({
                model,
                messages: [
                  {
                    role: 'system',
                    content: `${input.systemInstruction}\n\n${jsonInstruction(input.schema)}`,
                  },
                  { role: 'user', content: input.prompt },
                ],
                temperature: input.temperature ?? 0.2,
                max_tokens: input.maxTokens ?? 8192,
                response_format: { type: 'json_object' },
              }),
              signal: controller.signal,
            });
          } catch (err) {
            throw toProviderError(err);
          }
          if (!res.ok) {
            const retryAfter = parseRetryAfterMs(res.headers?.get?.('retry-after') ?? undefined);
            const err = new ProviderError(`Provider ${id} returned HTTP ${res.status}.`, res.status, retryAfter);
            // Try the next key in the pool for auth or quota errors on this key.
            if ((res.status === 401 || res.status === 403 || res.status === 429) && tries < keys.length - 1) {
              lastError = err;
              continue;
            }
            throw err;
          }
          let data: unknown;
          try {
            data = await res.json();
          } catch {
            throw new ProviderError(`Provider ${id} returned a non-JSON HTTP body.`, 502);
          }
          const content = (data as { choices?: Array<{ message?: { content?: unknown } }> })?.choices?.[0]?.message?.content;
          nextKey = (index + 1) % keys.length;
          if (typeof content === 'string') return content;
          if (Array.isArray(content)) {
            return content
              .map((part) => (typeof part === 'string' ? part : ((part as { text?: string })?.text ?? '')))
              .join('');
          }
          return '';
        } finally {
          clearTimeout(timer);
        }
      }
      throw lastError ?? new ProviderError(`Provider ${id} has no usable API key.`, 401);
    },
  };
}

function envInt(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

/**
 * Build thin adapters for every enabled provider, in chain order.
 * `overrides` lets tests replace a provider adapter without real network calls.
 */
export function createAdapters(
  env: Record<string, string | undefined> = process.env,
  fetchImpl: typeof fetch = globalThis.fetch,
  overrides?: Partial<Record<ProviderId, ProviderAdapter>>
): ProviderAdapter[] {
  const timeoutMs = envInt(env.LLM_TIMEOUT_MS, 30_000);
  const adapters: ProviderAdapter[] = [];
  for (const id of getEnabledProviders(env)) {
    const override = overrides?.[id];
    if (override) {
      adapters.push(override);
      continue;
    }
    const apiKeys = readKeys(id, env);
    const model = getProviderModel(id, env);
    if (apiKeys.length === 0) continue;
    if (id === 'gemini') {
      adapters.push(createGeminiAdapter(apiKeys[0], model));
      continue;
    }
    const baseUrl = env[BASE_URL_ENV[id]]?.trim() || OPENAI_COMPATIBLE_BASE_URL[id];
    adapters.push(createOpenAICompatibleAdapter(id, apiKeys, model, baseUrl, fetchImpl, timeoutMs));
  }
  return adapters;
}
