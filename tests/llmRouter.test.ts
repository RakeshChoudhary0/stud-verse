import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { z } from 'zod';
import { runWithFallback, resetRouterState, getProviderCooldownUntil } from '../server/llm/router.js';
import { getEnabledProviders, hasAnyProvider } from '../server/llm/providers.js';

const AnswerSchema = z.object({ answer: z.string().min(1) });
const AnswerJsonSchema = {
  type: 'object',
  properties: { answer: { type: 'string' } },
  required: ['answer'],
};

const TWO_PROVIDERS = { GROQ_API_KEY: 'test-groq-key', NVIDIA_API_KEY: 'test-nvidia-key' };
const ONE_PROVIDER = { GROQ_API_KEY: 'test-groq-key' };
const NO_RETRY = { LLM_COOLDOWN_MS: '600000' };

interface FetchCall {
  url: string;
  userPrompt: string;
  systemPrompt: string;
}

function oaiText(payload: unknown): Response {
  return new Response(
    JSON.stringify({ choices: [{ message: { content: JSON.stringify(payload) } }] }),
    { status: 200, headers: { 'content-type': 'application/json' } }
  );
}

function oaiError(status: number): Response {
  return new Response(JSON.stringify({ error: { message: `mock HTTP ${status}` } }), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function makeFetch(handler: (call: FetchCall) => Response | Promise<Response>) {
  const calls: FetchCall[] = [];
  const fetchImpl = (async (input: unknown, init?: { body?: unknown }) => {
    const url = String(input);
    const body = JSON.parse(String(init?.body ?? '{}')) as {
      messages?: Array<{ role?: string; content?: string }>;
    };
    const call: FetchCall = {
      url,
      systemPrompt: body.messages?.find((m) => m.role === 'system')?.content ?? '',
      userPrompt: body.messages?.find((m) => m.role === 'user')?.content ?? '',
    };
    calls.push(call);
    return handler(call);
  }) as unknown as typeof fetch;
  return { fetchImpl, calls };
}

function isGroq(url: string): boolean {
  return url.includes('api.groq.com');
}

function countCalls(calls: FetchCall[], provider: 'groq' | 'nvidia'): number {
  return calls.filter((c) => (provider === 'groq' ? isGroq(c.url) : c.url.includes('api.nvidia.com'))).length;
}

beforeEach(() => {
  resetRouterState();
});

test('provider config skips providers with missing keys', () => {
  assert.deepEqual(getEnabledProviders({}), []);
  assert.equal(hasAnyProvider({}), false);
  assert.deepEqual(getEnabledProviders({ GROQ_API_KEY: 'x' }), ['groq']);
  assert.deepEqual(getEnabledProviders({ XAI_API_KEY: 'x', GEMINI_API_KEY: 'y' }), ['gemini', 'grok']);
  assert.deepEqual(
    getEnabledProviders({ GROQ_API_KEY: 'a', NVIDIA_API_KEY: 'b', XAI_API_KEY: 'c' }),
    ['groq', 'nvidia', 'grok']
  );
});

test('primary 429 retries with backoff, then falls back cleanly to the secondary provider', async () => {
  const sleeps: number[] = [];
  const { fetchImpl, calls } = makeFetch((call) => {
    if (isGroq(call.url)) return oaiError(429);
    return oaiText({ answer: 'from secondary' });
  });

  const result = await runWithFallback(
    {
      task: 'node_lesson',
      systemInstruction: 'You are a test teacher.',
      prompt: 'Teach caching.',
      schema: AnswerJsonSchema,
    },
    AnswerSchema,
    {
      env: { ...TWO_PROVIDERS, ...NO_RETRY },
      fetchImpl,
      sleep: async (ms) => {
        sleeps.push(ms);
      },
      random: () => 0.5,
      now: () => 1_000_000,
    }
  );

  assert.equal(result.data.answer, 'from secondary');
  assert.equal(result.meta.providerUsed, 'nvidia');
  assert.equal(result.meta.fallbackUsed, true);
  assert.equal(result.meta.verified, false);
  assert.equal(countCalls(calls, 'groq'), 3, 'primary gets 1 initial call + 2 retries');
  assert.equal(countCalls(calls, 'nvidia'), 1);
  assert.deepEqual(sleeps, [625, 1125], 'exponential backoff with jitter');
});

test('primary 401 enters cooldown and is skipped on the next call', async () => {
  let clock = 2_000_000;
  const { fetchImpl, calls } = makeFetch((call) => {
    if (isGroq(call.url)) return oaiError(401);
    return oaiText({ answer: 'secondary answer' });
  });

  const first = await runWithFallback(
    {
      task: 'node_lesson',
      systemInstruction: 'You are a test teacher.',
      prompt: 'First prompt.',
      schema: AnswerJsonSchema,
    },
    AnswerSchema,
    { env: { ...TWO_PROVIDERS, ...NO_RETRY }, fetchImpl, now: () => clock }
  );

  assert.equal(first.meta.providerUsed, 'nvidia');
  assert.equal(countCalls(calls, 'groq'), 1, 'no retry on auth failure');
  assert.ok((getProviderCooldownUntil('groq') ?? 0) > clock, 'groq is in cooldown');

  clock += 10_000;
  const second = await runWithFallback(
    {
      task: 'node_lesson',
      systemInstruction: 'You are a test teacher.',
      prompt: 'Second prompt.',
      schema: AnswerJsonSchema,
    },
    AnswerSchema,
    { env: { ...TWO_PROVIDERS, ...NO_RETRY }, fetchImpl, now: () => clock }
  );

  assert.equal(second.meta.providerUsed, 'nvidia');
  assert.equal(countCalls(calls, 'groq'), 1, 'cooled-down primary is skipped');
  assert.equal(countCalls(calls, 'nvidia'), 2);
});

test('invalid JSON / Zod failure gets one repair retry, then falls back to a valid secondary', async () => {
  const { fetchImpl, calls } = makeFetch((call) => {
    if (isGroq(call.url)) {
      // Valid JSON but fails the Zod gate (empty answer).
      return oaiText({ answer: '' });
    }
    return oaiText({ answer: 'valid secondary' });
  });

  const result = await runWithFallback(
    {
      task: 'roadmap',
      systemInstruction: 'You are a test architect.',
      prompt: 'Build a roadmap.',
      schema: AnswerJsonSchema,
    },
    AnswerSchema,
    { env: { ...TWO_PROVIDERS, ...NO_RETRY }, fetchImpl, now: () => 3_000_000 }
  );

  assert.equal(result.data.answer, 'valid secondary');
  assert.equal(result.meta.providerUsed, 'nvidia');
  assert.equal(result.meta.fallbackUsed, true);
  assert.equal(countCalls(calls, 'groq'), 2, 'one repair retry on the primary');
  assert.equal(countCalls(calls, 'nvidia'), 1);
  const groqCalls = calls.filter((c) => isGroq(c.url));
  assert.match(groqCalls[1].userPrompt, /did not satisfy the required JSON structure/);
});

test('selective verify runs on a different provider for doubt_answer and exam_sprint with 2+ providers', async () => {
  for (const task of ['doubt_answer', 'exam_sprint'] as const) {
    resetRouterState();
    const { fetchImpl, calls } = makeFetch((call) => {
      if (isGroq(call.url)) return oaiText({ answer: 'draft answer' });
      return oaiText({ answer: 'verified answer' });
    });

    const result = await runWithFallback(
      {
        task,
        systemInstruction: 'You are a test solver.',
        prompt: `Solve this ${task}.`,
        schema: AnswerJsonSchema,
      },
      AnswerSchema,
      { env: { ...TWO_PROVIDERS, ...NO_RETRY }, fetchImpl, now: () => 4_000_000 }
    );

    assert.equal(result.data.answer, 'verified answer', `${task} uses verified output`);
    assert.equal(result.meta.providerUsed, 'groq');
    assert.equal(result.meta.fallbackUsed, false);
    assert.equal(result.meta.verified, true, `${task} is verified`);
    assert.equal(countCalls(calls, 'groq'), 1);
    assert.equal(countCalls(calls, 'nvidia'), 1);
    const verifyCall = calls.find((c) => !isGroq(c.url));
    assert.ok(verifyCall);
    assert.match(verifyCall!.userPrompt, /Draft JSON to verify/);
    assert.match(verifyCall!.userPrompt, /draft answer/);
    assert.match(verifyCall!.systemPrompt, /factual accuracy/i);
  }
});

test('selective verify is skipped with one provider, and roadmap stays single-call with two providers', async () => {
  const single = makeFetch(() => oaiText({ answer: 'only provider' }));
  const one = await runWithFallback(
    {
      task: 'doubt_answer',
      systemInstruction: 'You are a test solver.',
      prompt: 'Question with one provider.',
      schema: AnswerJsonSchema,
    },
    AnswerSchema,
    { env: ONE_PROVIDER, fetchImpl: single.fetchImpl, now: () => 5_000_000 }
  );
  assert.equal(one.data.answer, 'only provider');
  assert.equal(one.meta.verified, false);
  assert.equal(single.calls.length, 1, 'no verify call with one provider');

  resetRouterState();
  const two = makeFetch(() => oaiText({ answer: 'fast roadmap call' }));
  const roadmap = await runWithFallback(
    {
      task: 'roadmap',
      systemInstruction: 'You are a test architect.',
      prompt: 'Roadmap with two providers.',
      schema: AnswerJsonSchema,
    },
    AnswerSchema,
    { env: TWO_PROVIDERS, fetchImpl: two.fetchImpl, now: () => 5_000_000 }
  );
  assert.equal(roadmap.data.answer, 'fast roadmap call');
  assert.equal(roadmap.meta.verified, false);
  assert.equal(two.calls.length, 1, 'roadmap uses one fast call');
});
