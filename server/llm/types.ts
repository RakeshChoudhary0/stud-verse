/** Shared types for the server-side multi-provider LLM layer. */

export type ProviderId = 'gemini' | 'groq' | 'nvidia' | 'grok';

/** Task kinds used for routing, selective verification and cache keys. */
export type LLMTask = 'roadmap' | 'node_lesson' | 'doubt_answer' | 'exam_sprint' | 'verify';

/** Metadata returned with every structured result. Never contains secrets. */
export interface LLMMeta {
  providerUsed: ProviderId | null;
  modelUsed: string | null;
  fallbackUsed: boolean;
  verified: boolean;
  latencyMs: number;
}

export interface ProviderGenerateInput {
  systemInstruction: string;
  prompt: string;
  /** JSON schema the returned JSON text must satisfy. */
  schema: Record<string, unknown>;
  temperature?: number;
  maxTokens?: number;
}

/** Thin adapter that returns raw text from one provider. */
export interface ProviderAdapter {
  id: ProviderId;
  model: string;
  generate(input: ProviderGenerateInput): Promise<string>;
}

export interface StructuredRequest {
  task?: LLMTask;
  systemInstruction: string;
  prompt: string;
  schema: Record<string, unknown>;
  temperature?: number;
  maxTokens?: number;
  /** Skip selective draft -> verify for this request (used by fast chat). */
  skipVerification?: boolean;
  /** Opt-in in-memory cache TTL in ms. Unset or 0 disables caching. */
  cacheTtlMs?: number;
}

export interface StructuredResult<T> {
  data: T;
  meta: LLMMeta;
}

/** Optional hooks for tests (fetch/provider mocks, clock, sleep). */
export interface RouterDeps {
  env?: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
  adapters?: Partial<Record<ProviderId, ProviderAdapter>>;
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
  now?: () => number;
}
