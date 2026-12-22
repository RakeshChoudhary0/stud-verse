import type {
  FurtherReading,
  GroundingStatus,
  LessonSource,
  NodeLesson,
} from '../src/schemas/learning.js';

/**
 * Server-side grounding for node lessons.
 *
 * Retrieval uses free, no-key endpoints (Wikipedia + DuckDuckGo Instant Answer).
 * Every URL kept in a lesson must be https and must come from retrieval.
 * Model output can cite `[S#]` markers, but unknown markers are removed.
 */

const RETRIEVAL_TIMEOUT_MS = 2500;

export interface RetrievedSource {
  id: string;
  title: string;
  url: string;
  domain: string;
  snippetOrClaim: string;
  coveredSections: string[];
  retrievedAt: string;
}

/** Accept only clean public https URLs. Reject http, credentials and local hosts. */
export function sanitizeHttpsUrl(raw: string): string | null {
  const value = String(raw || '').trim();
  if (!value || value.length > 400) return null;
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:') return null;
  if (parsed.username || parsed.password) return null;
  const host = parsed.hostname.toLowerCase();
  if (!host || host === 'localhost' || host.endsWith('.local')) return null;
  if (!host.includes('.')) return null;
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) return null;
  if (host.startsWith('[') || host.includes(':')) return null;
  return parsed.toString();
}

export function extractDomain(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./i, '').toLowerCase();
  } catch {
    return '';
  }
}

function stripHtml(input: string): string {
  return String(input || '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

async function fetchJson(url: string): Promise<unknown | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), RETRIEVAL_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { Accept: 'application/json', 'User-Agent': 'Studyverse/1.0 (study grounding)' },
    });
    if (!res.ok) return null;
    return (await res.json()) as unknown;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function toRetrieved(
  raw: { title: string; url: string; snippet: string },
  index: number,
  now: string
): RetrievedSource | null {
  const url = sanitizeHttpsUrl(raw.url);
  if (!url) return null;
  const title = stripHtml(raw.title).slice(0, 240);
  if (!title) return null;
  return {
    id: `S${index}`,
    title,
    url,
    domain: extractDomain(url),
    snippetOrClaim: stripHtml(raw.snippet).slice(0, 600),
    coveredSections: [],
    retrievedAt: now,
  };
}

async function searchWikipedia(query: string, now: string): Promise<RetrievedSource[]> {
  const api = `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(
    query
  )}&srlimit=4&format=json&origin=*`;
  const data = (await fetchJson(api)) as
    | { query?: { search?: Array<{ title?: string; snippet?: string }> } }
    | null;
  const hits = data?.query?.search ?? [];
  const out: RetrievedSource[] = [];
  for (const hit of hits) {
    const title = stripHtml(hit.title || '');
    if (!title) continue;
    const url = `https://en.wikipedia.org/wiki/${encodeURIComponent(title.replace(/\s+/g, '_'))}`;
    const source = toRetrieved(
      { title, url, snippet: hit.snippet || '' },
      out.length + 1,
      now
    );
    if (source) out.push(source);
  }
  return out;
}

async function searchDuckDuckGo(query: string, now: string): Promise<RetrievedSource[]> {
  const api = `https://api.duckduckgo.com/?q=${encodeURIComponent(
    query
  )}&format=json&no_html=1&skip_disambig=1`;
  const data = (await fetchJson(api)) as
    | {
        AbstractText?: string;
        AbstractURL?: string;
        Heading?: string;
        RelatedTopics?: Array<{ Text?: string; FirstURL?: string }>;
      }
    | null;
  if (!data) return [];
  const out: RetrievedSource[] = [];
  if (data.AbstractURL && data.AbstractText) {
    const source = toRetrieved(
      {
        title: data.Heading || data.AbstractURL,
        url: data.AbstractURL,
        snippet: data.AbstractText,
      },
      out.length + 1,
      now
    );
    if (source) out.push(source);
  }
  for (const topic of data.RelatedTopics ?? []) {
    if (out.length >= 2) break;
    if (!topic.FirstURL || !topic.Text) continue;
    const source = toRetrieved(
      { title: topic.Text.slice(0, 80), url: topic.FirstURL, snippet: topic.Text },
      out.length + 1,
      now
    );
    if (source) out.push(source);
  }
  return out;
}

/** Retrieve up to 6 verified https sources for a query. Never throws. */
export async function retrieveSources(query: string): Promise<RetrievedSource[]> {
  if (process.env.GROUNDING_DISABLED === '1') return [];
  const clean = String(query || '').trim().slice(0, 200);
  if (!clean) return [];
  const now = new Date().toISOString();
  const [wiki, ddg] = await Promise.all([
    searchWikipedia(clean, now).catch(() => []),
    searchDuckDuckGo(clean, now).catch(() => []),
  ]);
  const merged: RetrievedSource[] = [];
  const seen = new Set<string>();
  for (const src of [...wiki, ...ddg]) {
    if (seen.has(src.url)) continue;
    seen.add(src.url);
    merged.push({ ...src, id: `S${merged.length + 1}` });
    if (merged.length >= 6) break;
  }
  return merged;
}

/** Re-number and validate stored sources so ids stay sequential. */
export function normalizeSources(raw: unknown): LessonSource[] {
  const list = Array.isArray(raw) ? raw : [];
  const out: LessonSource[] = [];
  const seen = new Set<string>();
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const o = item as Record<string, unknown>;
    const url = sanitizeHttpsUrl(typeof o.url === 'string' ? o.url : '');
    if (!url || seen.has(url)) continue;
    seen.add(url);
    const id = `S${out.length + 1}`;
    out.push({
      id,
      title: (typeof o.title === 'string' ? o.title : '').trim().slice(0, 240) || extractDomain(url),
      url,
      domain: extractDomain(url),
      snippetOrClaim: (typeof o.snippetOrClaim === 'string' ? o.snippetOrClaim : '').trim().slice(0, 1200),
      coveredSections: Array.isArray(o.coveredSections)
        ? o.coveredSections.filter((s): s is string => typeof s === 'string').slice(0, 12)
        : [],
      retrievedAt:
        typeof o.retrievedAt === 'string' && o.retrievedAt
          ? o.retrievedAt
          : new Date().toISOString(),
    });
    if (out.length >= 8) break;
  }
  return out;
}

/** Remove `[S#]` markers that do not match a real source. */
export function stripUnknownCitations(text: string, validIds: Set<string>): string {
  return String(text || '').replace(/\[S(\d+)\]/g, (match, n: string) => {
    return validIds.has(`S${n}`) ? match : '';
  });
}

/** Remove bare URLs that are not in the verified set. */
export function stripUnverifiedUrls(text: string, allowed: Set<string>): string {
  return String(text || '').replace(/https?:\/\/[^\s)\]}>,"']+/gi, (url) => {
    const clean = sanitizeHttpsUrl(url);
    return clean && allowed.has(clean) ? url : '';
  });
}

export function citedSourceIds(text: string): string[] {
  const ids = new Set<string>();
  for (const match of String(text || '').matchAll(/\[S(\d+)\]/g)) ids.add(`S${match[1]}`);
  return Array.from(ids).sort((a, b) => Number(a.slice(1)) - Number(b.slice(1)));
}

function lessonText(lesson: NodeLesson): string {
  return [
    lesson.mentalModel,
    lesson.partTitle,
    ...lesson.sections.map((s) => `${s.heading} ${s.body}`),
    ...lesson.architectureNotes,
    ...lesson.failureModes.map((f) => `${f.name} ${f.description} ${f.example} ${f.mitigation || ''}`),
    ...lesson.codeExamples.map((c) => `${c.explanation} ${c.code}`),
    ...lesson.rawSources.map((s) => `${s.title} ${s.quote}`),
    `${lesson.selfCheck.question} ${lesson.selfCheck.answer} ${lesson.selfCheck.explanation}`,
  ].join('\n');
}

export interface GroundingResult {
  lesson: NodeLesson;
  groundingStatus: GroundingStatus;
  citedIds: string[];
}

/**
 * Enforce source grounding on a generated lesson:
 * - Keep only verified https sources.
 * - Strip unknown citation markers and unverified URLs from all text.
 * - Build furtherReading from verified sources plus non-URL study suggestions.
 */
export function enforceGrounding(args: {
  lesson: NodeLesson;
  retrieved: RetrievedSource[];
}): GroundingResult {
  const sources = normalizeSources(args.retrieved);
  const validIds = new Set(sources.map((s) => s.id));
  const allowedUrls = new Set(sources.map((s) => s.url));
  const since = sources[0]?.retrievedAt ?? new Date().toISOString();

  const clean = (text: string): string =>
    stripUnverifiedUrls(stripUnknownCitations(text, validIds), allowedUrls).replace(/\s{2,}/g, ' ').trim();

  const part = args.lesson.part;
  const sectionName = args.lesson.partTitle || `Part ${part}`;

  const failureModes = args.lesson.failureModes.map((fm) => ({
    ...fm,
    name: clean(fm.name),
    description: clean(fm.description),
    example: clean(fm.example),
    mitigation: fm.mitigation ? clean(fm.mitigation) : undefined,
  }));

  const lesson: NodeLesson = {
    ...args.lesson,
    partTitle: clean(args.lesson.partTitle),
    mentalModel: clean(args.lesson.mentalModel),
    sections: args.lesson.sections.map((s) => ({ heading: clean(s.heading), body: clean(s.body) })),
    architectureNotes: args.lesson.architectureNotes.map(clean).filter(Boolean),
    codeExamples: args.lesson.codeExamples.map((c) => ({
      ...c,
      explanation: clean(c.explanation),
    })),
    failureModes,
    rawSources: args.lesson.rawSources.map((s) => ({
      title: clean(s.title),
      quote: clean(s.quote),
      url: sanitizeHttpsUrl(s.url) && allowedUrls.has(sanitizeHttpsUrl(s.url) as string) ? s.url : '',
    })),
    selfCheck: {
      question: clean(args.lesson.selfCheck.question),
      options: args.lesson.selfCheck.options.map(clean).filter(Boolean),
      answer: clean(args.lesson.selfCheck.answer),
      explanation: clean(args.lesson.selfCheck.explanation),
    },
    sources,
    furtherReading: [],
  };

  const text = lessonText(lesson);
  const cited = citedSourceIds(text).filter((id) => validIds.has(id));

  // Mark which sections each source supports.
  const sourcesWithSections = sources.map((src) => ({
    ...src,
    coveredSections: cited.includes(src.id) ? [sectionName] : [],
  }));

  // Build furtherReading: verified sources first, then model suggestions with
  // no URL or with a verified URL only.
  const reading: FurtherReading[] = [];
  for (const src of sourcesWithSections) {
    reading.push({
      title: src.title,
      type: 'docs',
      url: src.url,
      note: src.snippetOrClaim.slice(0, 240),
    });
  }
  const seenReading = new Set(reading.map((r) => r.title.toLowerCase()));
  for (const item of args.lesson.furtherReading ?? []) {
    const title = clean(item.title);
    if (!title || seenReading.has(title.toLowerCase())) continue;
    const url = item.url ? sanitizeHttpsUrl(item.url) : null;
    const safeUrl = url && allowedUrls.has(url) ? url : undefined;
    seenReading.add(title.toLowerCase());
    reading.push({
      title,
      type: item.type,
      url: safeUrl,
      note: clean(item.note),
    });
  }
  if (reading.length === 0) {
    reading.push({
      title: `Official documentation and reference guide for ${lesson.title}`,
      type: 'guide',
      note: 'No live sources were retrieved. Check the official docs for current limits and defaults.',
    });
  }
  lesson.sources = sourcesWithSections;
  lesson.furtherReading = reading.slice(0, 10);

  const groundingStatus: GroundingStatus =
    sources.length === 0 ? 'model_only' : cited.length > 0 ? 'grounded' : 'partial';
  lesson.groundingStatus = groundingStatus;

  return { lesson, groundingStatus, citedIds: cited };
}
