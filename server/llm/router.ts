import { createHash } from 'crypto';
import type { ZodType } from 'zod';
import type {
  LLMMeta,
  LLMTask,
  ProviderAdapter,
  ProviderId,
  RouterDeps,
  StructuredRequest,
  StructuredResult,
} from './types.js';
import { createAdapters, ProviderError, toProviderError } from './providers.js';

/**
 * Multi-provider LLM router:
 *  - ordered fallback chain: gemini -> groq -> nvidia -> grok (only enabled ones)
 *  - retries on 429/5xx/timeout with exponential backoff + jitter (max 2 retries)
 *  - in-memory cooldown for 401/403 (bad key) for 10 minutes
 *  - one schema-repair retry on bad JSON / Zod failure, then next provider
 *  - strict Zod gate on every provider output
 *  - selective draft -> verify pass for high-stakes tasks (doubt_answer, exam_sprint)
 */

const DEFAULT_COOLDOWN_MS = 10 * 60 * 1000;
const MAX_TRANSIENT_RETRIES = 2;
const MAX_REPAIR_RETRIES = 1;
const VERIFY_TASKS: ReadonlySet<LLMTask> = new Set<LLMTask>(['doubt_answer', 'exam_sprint']);

const cooldownUntil = new Map<ProviderId, number>();
const resultCache = new Map<string, { expiresAt: number; value: StructuredResult<unknown> }>();

/** Test helper: clear provider cooldowns and the result cache. */
export function resetRouterState(): void {
  cooldownUntil.clear();
  resultCache.clear();
}

export function getProviderCooldownUntil(id: ProviderId): number | undefined {
  return cooldownUntil.get(id);
}

/** Test helper: clear only cached results. */
export function clearRouterCache(): void {
  resultCache.clear();
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function envInt(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

/** Exponential backoff with jitter, capped at 8s (15s when Retry-After is given). */
export function backoffDelayMs(retryNumber: number, retryAfterMs: number | undefined, random: () => number): number {
  const jitter = Math.floor(random() * 250);
  if (typeof retryAfterMs === 'number' && Number.isFinite(retryAfterMs) && retryAfterMs > 0) {
    return Math.min(15000, retryAfterMs + jitter);
  }
  const base = Math.min(8000, 500 * Math.pow(2, Math.max(0, retryNumber - 1)));
  return Math.min(8000, base + jitter);
}

/** Extract a JSON value from raw model text (tolerates one markdown fence). */
export function extractJson(raw: string): unknown {
  const trimmed = raw.trim();
  if (!trimmed) throw new Error('Empty response.');
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  try {
    return JSON.parse(candidate);
  } catch {
    const first = candidate.indexOf('{');
    const last = candidate.lastIndexOf('}');
    if (first !== -1 && last > first) {
      return JSON.parse(candidate.slice(first, last + 1));
    }
    throw new Error('Malformed JSON.');
  }
}

type ParseResult<T> = { ok: true; data: T } | { ok: false; error: string };

function parseAndValidate<T>(raw: string, zodSchema: ZodType<T>): ParseResult<T> {
  let parsed: unknown;
  try {
    parsed = extractJson(raw);
  } catch (err) {
    return { ok: false, error: `Invalid JSON: ${(err as Error).message}` };
  }
  const validated = zodSchema.safeParse(parsed);
  if (!validated.success) {
    return { ok: false, error: validated.error.issues[0]?.message || 'Schema validation failed.' };
  }
  return { ok: true, data: validated.data };
}

function isAuthFailure(err: ProviderError): boolean {
  if (err.status === 401 || err.status === 403) return true;
  return err.status === 400 && /API_KEY_INVALID|API key|invalid api key/i.test(err.message);
}

function isTransientFailure(err: ProviderError): boolean {
  if (err.status === 429 || err.status === 408) return true;
  if (typeof err.status === 'number' && err.status >= 500) return true;
  // Network failures (fetch rejects with no HTTP status) are transient too.
  return typeof err.status !== 'number';
}

function buildRepairPrompt(originalPrompt: string, error: string): string {
  return [
    originalPrompt,
    '',
    `IMPORTANT: Your previous response did not satisfy the required JSON structure (${error}).`,
    'Return strictly valid JSON that matches the schema, with all required fields populated. Do not add extra text.',
  ].join('\n');
}

const VERIFIER_SYSTEM_INSTRUCTION = [
  'You are Studyverse, a strict verifier for student-facing answers.',
  'Check the draft JSON for: factual accuracy, edge cases and failure modes, MCQ and answer-key correctness, and code or math correctness.',
  'Fix any error you find. Keep the same JSON structure and the same language.',
  'Return ONLY the corrected complete JSON value matching the schema, with no markdown fences or extra text.',
].join(' ');

function buildVerifyPrompt(request: StructuredRequest, draftJson: unknown): string {
  return [
    `Task: ${request.task ?? 'answer'}.`,
    'Original request:',
    request.prompt,
    '',
    'Draft JSON to verify and correct:',
    JSON.stringify(draftJson),
    '',
    'Return the corrected, complete JSON matching the schema.',
  ].join('\n');
}

function buildCacheKey(request: StructuredRequest): string {
  const normalizedPrompt = `${request.systemInstruction.trim()}\n${request.prompt.trim()}`.replace(/\s+/g, ' ').toLowerCase();
  const promptHash = createHash('sha256').update(normalizedPrompt).digest('hex').slice(0, 24);
  const schemaVersion = createHash('sha256').update(JSON.stringify(request.schema)).digest('hex').slice(0, 12);
  return `${request.task ?? 'generic'}:${promptHash}:${schemaVersion}`;
}

function noProviderError(): Error & { statusCode: number } {
  return Object.assign(
    new Error('No AI provider is configured on the server. Add GEMINI_API_KEY (or an optional fallback key) to your .env file.'),
    { statusCode: 503 }
  );
}

function finalError(lastError: unknown): Error & { statusCode: number } {
  const status = lastError instanceof ProviderError ? lastError.status : (lastError as { status?: number })?.status;
  if (status === 429) {
    return Object.assign(new Error('AI provider quota limit reached. Please wait a moment and try again.'), { statusCode: 429 });
  }
  if (status === 401 || status === 403) {
    return Object.assign(new Error('AI provider authentication failed. Check the server API keys.'), { statusCode: 503 });
  }
  return Object.assign(new Error('All configured AI providers failed. Please try again shortly.'), { statusCode: 503 });
}

interface ChainOptions<T> {
  request: StructuredRequest;
  zodSchema: ZodType<T>;
  adapters: ProviderAdapter[];
  sleep: (ms: number) => Promise<void>;
  random: () => number;
  now: () => number;
  cooldownMs: number;
}

interface ChainOutcome<T> {
  data: T;
  providerId: ProviderId;
  model: string;
}

async function callChain<T>(opts: ChainOptions<T>): Promise<ChainOutcome<T>> {
  const { request, zodSchema, adapters, sleep, random, now, cooldownMs } = opts;
  let lastError: unknown;

  for (const adapter of adapters) {
    const nowMs = now();
    const until = cooldownUntil.get(adapter.id);
    if (until && until > nowMs) continue;
    if (until) cooldownUntil.delete(adapter.id);

    let transientRetries = 0;
    let repairRetries = 0;
    let prompt = request.prompt;

    for (;;) {
      let raw: string;
      try {
        raw = await adapter.generate({
          systemInstruction: request.systemInstruction,
          prompt,
          schema: request.schema,
          temperature: request.temperature,
          maxTokens: request.maxTokens,
        });
      } catch (err) {
        const pe = toProviderError(err);
        lastError = pe;
        if (isAuthFailure(pe)) {
          cooldownUntil.set(adapter.id, now() + cooldownMs);
          console.warn('[Studyverse LLM] provider auth failed; cooling down and skipping', {
            provider: adapter.id,
            task: request.task ?? 'generic',
            status: pe.status ?? 'auth',
          });
          break;
        }
        if (isTransientFailure(pe)) {
          if (transientRetries >= MAX_TRANSIENT_RETRIES) break;
          transientRetries += 1;
          await sleep(backoffDelayMs(transientRetries, pe.retryAfterMs, random));
          continue;
        }
        break;
      }

      const parsed = parseAndValidate(raw, zodSchema);
      if (parsed.ok) {
        return { data: parsed.data, providerId: adapter.id, model: adapter.model };
      }
      lastError = new Error(parsed.error);
      if (repairRetries >= MAX_REPAIR_RETRIES) break;
      repairRetries += 1;
      prompt = buildRepairPrompt(request.prompt, parsed.error);
    }

    console.warn('[Studyverse LLM] provider failed; trying next provider', {
      provider: adapter.id,
      task: request.task ?? 'generic',
    });
  }

  if (!lastError) {
    // Every enabled provider was in cooldown.
    throw Object.assign(new Error('All AI providers are cooling down after an authentication error. Try again later.'), {
      statusCode: 503,
    });
  }
  throw lastError;
}

/**
 * Run a structured LLM request through the fallback chain and strict Zod gate.
 * High-stakes tasks (doubt_answer, exam_sprint) get one selective verification
 * pass on a different enabled provider when two or more providers are enabled.
 */
export async function runWithFallback<T>(
  request: StructuredRequest,
  zodSchema: ZodType<T>,
  deps: RouterDeps = {}
): Promise<StructuredResult<T>> {
  const env = deps.env ?? process.env;
  const now = deps.now ?? Date.now;
  const sleep = deps.sleep ?? defaultSleep;
  const random = deps.random ?? Math.random;
  const start = now();

  const adapters = createAdapters(env, deps.fetchImpl ?? globalThis.fetch, deps.adapters);
  if (adapters.length === 0) throw noProviderError();

  const cacheTtlMs = request.cacheTtlMs && request.cacheTtlMs > 0 ? request.cacheTtlMs : 0;
  const cacheKey = cacheTtlMs > 0 ? buildCacheKey(request) : null;
  if (cacheKey) {
    const hit = resultCache.get(cacheKey);
    if (hit && hit.expiresAt > now()) {
      const cached = hit.value as StructuredResult<T>;
      return { data: cached.data, meta: { ...cached.meta, latencyMs: 0 } };
    }
    if (hit) resultCache.delete(cacheKey);
  }

  const cooldownMs = envInt(env.LLM_COOLDOWN_MS, DEFAULT_COOLDOWN_MS);
  const draft = await callChain({
    request,
    zodSchema,
    adapters,
    sleep,
    random,
    now,
    cooldownMs,
  });

  let data = draft.data;
  let verified = false;

  const shouldVerify =
    Boolean(request.task && VERIFY_TASKS.has(request.task)) && !request.skipVerification;
  if (shouldVerify && adapters.length >= 2) {
    const verifiers = adapters.filter((adapter) => adapter.id !== draft.providerId);
    if (verifiers.length > 0) {
      try {
        const check = await callChain({
          request: {
            task: 'verify',
            systemInstruction: VERIFIER_SYSTEM_INSTRUCTION,
            prompt: buildVerifyPrompt(request, draft.data),
            schema: request.schema,
            temperature: 0,
            maxTokens: request.maxTokens,
          },
          zodSchema,
          adapters: verifiers,
          sleep,
          random,
          now,
          cooldownMs,
        });
        data = check.data;
        verified = true;
      } catch {
        // Keep the draft answer when verification fails. Never fail the request here.
        verified = false;
      }
    }
  }

  const meta: LLMMeta = {
    providerUsed: draft.providerId,
    modelUsed: draft.model,
    fallbackUsed: adapters[0]?.id !== draft.providerId,
    verified,
    latencyMs: Math.max(0, now() - start),
  };
  const result: StructuredResult<T> = { data, meta };
  if (cacheKey) {
    resultCache.set(cacheKey, { expiresAt: now() + cacheTtlMs, value: result });
  }
  return result;
}
