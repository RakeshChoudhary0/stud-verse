import type {
  DoubtAnswer,
  ExamSprint,
  Module,
  NodeLesson,
  Roadmap,
  RoadmapDay,
  RoadmapWeek,
  TopicNode,
  TopicStatus,
} from '../schemas/learning';
import type { DocVersion, LessonProgress, SessionSummary, WorkspaceSession } from '../types/workspace';

/**
 * One client adapter for every workspace API response.
 * Bad or missing AI fields become safe empty arrays and strings here, so the
 * React tree never reads undefined from roadmap, lesson, or doubt data.
 */

type Obj = Record<string, unknown>;

function isObj(value: unknown): value is Obj {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function text(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

function num(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function arr(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function strArr(value: unknown): string[] {
  return arr(value).filter((v): v is string => typeof v === 'string');
}

const STATUSES: TopicStatus[] = ['locked', 'available', 'in_progress', 'completed'];

function status(value: unknown): TopicStatus {
  return STATUSES.includes(value as TopicStatus) ? (value as TopicStatus) : 'available';
}

function normalizeNode(raw: unknown, fallbackId: string): TopicNode {
  const o = isObj(raw) ? raw : {};
  const timed = o.timedDrillMinutes;
  const patterns = strArr(o.questionPatterns);
  return {
    id: text(o.id, fallbackId).trim() || fallbackId,
    title: text(o.title, 'Untitled topic').trim() || 'Untitled topic',
    prerequisites: strArr(o.prerequisites),
    estimatedHours: Math.max(0, num(o.estimatedHours, 1)),
    examWeight: Math.max(0, num(o.examWeight, 10)),
    status: status(o.status),
    summary: typeof o.summary === 'string' ? o.summary : undefined,
    questionPatterns: patterns.length > 0 ? patterns : undefined,
    timedDrillMinutes:
      typeof timed === 'number' && Number.isFinite(timed) && timed > 0 ? Math.round(timed) : undefined,
  };
}

function normalizeDay(raw: unknown, weekNo: number, dayNo: number): RoadmapDay {
  const o = isObj(raw) ? raw : {};
  const day = Math.max(1, Math.round(num(o.day, (weekNo - 1) * 7 + dayNo)));
  return {
    id: text(o.id, `day-w${weekNo}-d${dayNo}`).trim() || `day-w${weekNo}-d${dayNo}`,
    day,
    title: text(o.title, `Day ${day}`).trim() || `Day ${day}`,
    nodes: arr(o.nodes).map((n, i) => normalizeNode(n, `node-w${weekNo}-d${dayNo}-${i + 1}`)),
  };
}

function normalizeWeek(raw: unknown, weekNo: number): RoadmapWeek {
  const o = isObj(raw) ? raw : {};
  return {
    id: text(o.id, `week-${weekNo}`).trim() || `week-${weekNo}`,
    week: Math.max(1, Math.round(num(o.week, weekNo))),
    title: text(o.title, `Week ${weekNo}`).trim() || `Week ${weekNo}`,
    focus: text(o.focus, ''),
    days: arr(o.days).map((d, i) => normalizeDay(d, weekNo, i + 1)),
  };
}

export function normalizeRoadmap(raw: unknown): Roadmap | null {
  if (!isObj(raw)) return null;
  const weeks = arr(raw.weeks).map((w, i) => normalizeWeek(w, i + 1));

  // Make node IDs unique, then keep only real prerequisites.
  const seen = new Set<string>();
  const allIds = new Set<string>();
  for (let wi = 0; wi < weeks.length; wi += 1) {
    for (let di = 0; di < weeks[wi].days.length; di += 1) {
      const day = weeks[wi].days[di];
      for (let ni = 0; ni < day.nodes.length; ni += 1) {
        const node = day.nodes[ni];
        let id = node.id;
        if (seen.has(id)) {
          let suffix = 2;
          while (seen.has(`${id}-${suffix}`)) suffix += 1;
          id = `${id}-${suffix}`;
        }
        node.id = id;
        seen.add(id);
        allIds.add(id);
      }
    }
  }
  for (const week of weeks) {
    for (const day of week.days) {
      for (const node of day.nodes) {
        node.prerequisites = Array.from(
          new Set(node.prerequisites.filter((p) => p !== node.id && allIds.has(p)))
        );
      }
    }
  }

  return {
    id: text(raw.id, 'roadmap').trim() || 'roadmap',
    title: text(raw.title, 'Learning roadmap').trim() || 'Learning roadmap',
    timeframe: text(raw.timeframe, '3 months').trim() || '3 months',
    mode: raw.mode === 'exam' ? 'exam' : 'learning',
    weeks,
    createdAt: text(raw.createdAt, new Date().toISOString()) || new Date().toISOString(),
  };
}

export function normalizeLesson(raw: unknown, fallbackNodeId = '', fallbackRoadmapId = ''): NodeLesson {
  const o = isObj(raw) ? raw : {};
  const self = isObj(o.selfCheck) ? o.selfCheck : {};
  return {
    nodeId: text(o.nodeId, fallbackNodeId) || fallbackNodeId,
    roadmapId: text(o.roadmapId, fallbackRoadmapId) || fallbackRoadmapId,
    title: text(o.title, 'Lesson').trim() || 'Lesson',
    part: Math.max(1, Math.round(num(o.part, 1))),
    totalParts: Math.max(1, Math.round(num(o.totalParts, 3))),
    partTitle: text(o.partTitle, ''),
    sections: arr(o.sections).map((sec) => {
      const s = isObj(sec) ? sec : {};
      return { heading: text(s.heading, ''), body: text(s.body, '') };
    }),
    sources: arr(o.sources).map((src, i) => {
      const s = isObj(src) ? src : {};
      return {
        id: text(s.id, `S${i + 1}`) || `S${i + 1}`,
        title: text(s.title, 'Source'),
        url: text(s.url, ''),
        domain: text(s.domain, ''),
        snippetOrClaim: text(s.snippetOrClaim, ''),
        coveredSections: strArr(s.coveredSections),
        retrievedAt: text(s.retrievedAt, new Date().toISOString()),
      };
    }),
    groundingStatus:
      o.groundingStatus === 'grounded' || o.groundingStatus === 'partial'
        ? o.groundingStatus
        : 'model_only',
    furtherReading: arr(o.furtherReading).map((item, i) => {
      const f = isObj(item) ? item : {};
      const type = f.type;
      return {
        title: text(f.title, `Reference ${i + 1}`),
        type: type === 'docs' || type === 'book' || type === 'paper' ? type : 'guide',
        url: typeof f.url === 'string' && f.url ? f.url : undefined,
        note: text(f.note, ''),
      };
    }),
    mentalModel: text(o.mentalModel, 'No mental model was returned.'),
    failureModes: arr(o.failureModes).map((fm) => {
      const f = isObj(fm) ? fm : {};
      return {
        name: text(f.name, 'Failure mode'),
        description: text(f.description, ''),
        example: text(f.example, ''),
        mitigation: text(f.mitigation, '') || undefined,
      };
    }),
    architectureNotes: strArr(o.architectureNotes),
    codeExamples: arr(o.codeExamples).map((ex) => {
      const e = isObj(ex) ? ex : {};
      return {
        language: text(e.language, 'text'),
        code: text(e.code, ''),
        explanation: text(e.explanation, ''),
        config: e.config === true ? true : undefined,
      };
    }),
    rawSources: arr(o.rawSources).map((s) => {
      const src = isObj(s) ? s : {};
      return {
        title: text(src.title, 'Source'),
        quote: text(src.quote, ''),
        url: text(src.url, ''),
      };
    }),
    selfCheck: {
      question: text(self.question, 'Quick self-check'),
      options: strArr(self.options),
      answer: text(self.answer, 'Review the lesson and try again.'),
      explanation: text(self.explanation, ''),
    },
    generatedAt: text(o.generatedAt, new Date().toISOString()) || new Date().toISOString(),
  };
}

export function normalizeDoubt(raw: unknown): DoubtAnswer {
  const o = isObj(raw) ? raw : {};
  const mode = o.mode;
  return {
    id: text(o.id, `doubt-${Date.now()}`) || `doubt-${Date.now()}`,
    sessionId: typeof o.sessionId === 'string' ? o.sessionId : undefined,
    nodeId: text(o.nodeId, ''),
    anchorId: text(o.anchorId, ''),
    quote: text(o.quote, ''),
    mode:
      mode === 'mcq' || mode === 'interview' || mode === 'competitive' || mode === 'explain'
        ? mode
        : 'explain',
    question: text(o.question, ''),
    answer: text(o.answer, 'No answer was returned.'),
    mcqs: arr(o.mcqs).map((m) => {
      const q = isObj(m) ? m : {};
      return {
        question: text(q.question, ''),
        options: strArr(q.options),
        correctIndex: Math.max(0, Math.round(num(q.correctIndex, 0))),
        explanation: text(q.explanation, ''),
      };
    }),
    followUps: strArr(o.followUps),
    sources: arr(o.sources).map((s) => {
      const src = isObj(s) ? s : {};
      return { quote: text(src.quote, ''), note: text(src.note, '') };
    }),
    meta: isObj(o.meta)
      ? {
          providerUsed: typeof o.meta.providerUsed === 'string' ? o.meta.providerUsed : null,
          fallbackUsed: o.meta.fallbackUsed === true,
          verified: o.meta.verified === true,
        }
      : undefined,
    createdAt: text(o.createdAt, new Date().toISOString()) || new Date().toISOString(),
  };
}

export function normalizeSprint(raw: unknown): ExamSprint | null {
  if (!isObj(raw)) return null;
  return {
    id: text(raw.id, 'sprint'),
    roadmapId: text(raw.roadmapId, ''),
    title: text(raw.title, 'Exam Sprint'),
    weightings: arr(raw.weightings).map((w) => {
      const o = isObj(w) ? w : {};
      return {
        nodeId: text(o.nodeId, ''),
        title: text(o.title, ''),
        examWeight: Math.max(0, num(o.examWeight, 0)),
        questionPatterns: strArr(o.questionPatterns),
      };
    }),
    timedDrills: arr(raw.timedDrills).map((d, i) => {
      const o = isObj(d) ? d : {};
      return {
        id: text(o.id, `drill-${i + 1}`),
        title: text(o.title, 'Timed drill'),
        minutes: Math.max(1, Math.round(num(o.minutes, 15))),
        nodeIds: strArr(o.nodeIds),
        questions: strArr(o.questions),
      };
    }),
    weakConceptSprint: arr(raw.weakConceptSprint).map((w) => {
      const o = isObj(w) ? w : {};
      return {
        nodeId: text(o.nodeId, ''),
        reason: text(o.reason, ''),
        drill: text(o.drill, ''),
      };
    }),
    meta: isObj(raw.meta)
      ? {
          providerUsed: typeof raw.meta.providerUsed === 'string' ? raw.meta.providerUsed : null,
          fallbackUsed: raw.meta.fallbackUsed === true,
          verified: raw.meta.verified === true,
        }
      : undefined,
    createdAt: text(raw.createdAt, new Date().toISOString()) || new Date().toISOString(),
  };
}

function normalizeVersion(raw: unknown, index: number): DocVersion {
  const o = isObj(raw) ? raw : {};
  const rawSummary = isObj(o.summary) ? o.summary : null;
  const summary = rawSummary
    ? {
        points: strArr(rawSummary.points),
        keyTerms: arr(rawSummary.keyTerms)
          .map((item) => {
            const q = isObj(item) ? item : {};
            return { term: text(q.term, ''), definition: text(q.definition, '') };
          })
          .filter((item) => item.term.length > 0 || item.definition.length > 0),
      }
    : undefined;
  return {
    ...(o as unknown as DocVersion),
    id: text(o.id, `v-${index + 1}`),
    version: Math.max(1, Math.round(num(o.version, index + 1))),
    kind: o.kind === 'revision' ? 'revision' : 'initial',
    createdAt: text(o.createdAt, new Date().toISOString()),
    title: text(o.title, 'Study document'),
    rawSource: text(o.rawSource, ''),
    blocks: arr(o.blocks) as DocVersion['blocks'],
    roadmap: arr(o.roadmap) as DocVersion['roadmap'],
    diagrams: arr(o.diagrams) as DocVersion['diagrams'],
    mcqs: arr(o.mcqs) as DocVersion['mcqs'],
    interview: arr(o.interview) as DocVersion['interview'],
    competitive: arr(o.competitive) as DocVersion['competitive'],
    summary,
  };
}

export function normalizeSession(raw: unknown): WorkspaceSession {
  const o = isObj(raw) ? raw : {};
  const roadmap = normalizeRoadmap(o.roadmap);
  const roadmapIds = new Set<string>();
  for (const w of roadmap?.weeks ?? []) {
    for (const d of w.days ?? []) {
      for (const n of d.nodes ?? []) roadmapIds.add(n.id);
    }
  }
  const rawActive = typeof o.activeNodeId === 'string' ? o.activeNodeId : null;
  const activeNodeId = rawActive && roadmapIds.has(rawActive) ? rawActive : null;

  const nodeLessonsRaw = isObj(o.nodeLessons) ? o.nodeLessons : {};
  const nodeLessons: Record<string, NodeLesson[]> = {};
  for (const [nodeId, list] of Object.entries(nodeLessonsRaw)) {
    nodeLessons[nodeId] = arr(list).map((lesson) =>
      normalizeLesson(lesson, nodeId, roadmap?.id ?? '')
    );
  }

  const progressRaw = isObj(o.lessonProgress) ? o.lessonProgress : {};
  const lessonProgress: Record<string, LessonProgress> = {};
  for (const [key, value] of Object.entries(progressRaw)) {
    if (!isObj(value)) continue;
    lessonProgress[key] = {
      currentPart: Math.max(1, Math.round(num(value.currentPart, 1))),
      totalPlannedParts: Math.max(1, Math.round(num(value.totalPlannedParts, 3))),
      coveredTopics: strArr(value.coveredTopics),
      citedSourceIds: strArr(value.citedSourceIds),
      lastAnchorSummary: text(value.lastAnchorSummary, ''),
      sources: arr(value.sources).map((src, i) => {
        const s = isObj(src) ? src : {};
        return {
          id: text(s.id, `S${i + 1}`) || `S${i + 1}`,
          title: text(s.title, 'Source'),
          url: text(s.url, ''),
          domain: text(s.domain, ''),
          snippetOrClaim: text(s.snippetOrClaim, ''),
          coveredSections: strArr(s.coveredSections),
          retrievedAt: text(s.retrievedAt, new Date().toISOString()),
        };
      }),
      updatedAt: text(value.updatedAt, new Date().toISOString()),
    };
  }

  const sourceType = o.sourceType;
  return {
    id: text(o.id, `ws_${Date.now()}`),
    anonymousSessionId: text(o.anonymousSessionId, ''),
    title: text(o.title, 'Study session'),
    track: text(o.track, 'Study topic'),
    sourceType:
      sourceType === 'pdf' ||
      sourceType === 'pptx' ||
      sourceType === 'txt' ||
      sourceType === 'docx' ||
      sourceType === 'paste' ||
      sourceType === 'prompt'
        ? sourceType
        : 'prompt',
    sourceName: typeof o.sourceName === 'string' ? o.sourceName : undefined,
    prompt: typeof o.prompt === 'string' ? o.prompt : undefined,
    forceLive: o.forceLive === true ? true : undefined,
    versions: arr(o.versions).map((v, i) => normalizeVersion(v, i)),
    doubts: arr(o.doubts) as WorkspaceSession['doubts'],
    attempts: arr(o.attempts) as WorkspaceSession['attempts'],
    mode: o.mode === 'exam' ? 'exam' : 'learning',
    roadmap,
    nodeLessons,
    activeNodeId,
    chatMessages: arr(o.chatMessages)
      .filter(isObj)
      .map((m, i) => ({
        id: text(m.id, `msg-${i}`),
        role: m.role === 'user' ? 'user' : 'assistant',
        text: text(m.text, ''),
        roadmapId: typeof m.roadmapId === 'string' ? m.roadmapId : undefined,
        activeNodeId: typeof m.activeNodeId === 'string' ? m.activeNodeId : undefined,
        createdAt: text(m.createdAt, new Date().toISOString()),
      })),
    doubtThreads: arr(o.doubtThreads).map((d) => normalizeDoubt(d)),
    examSprint: normalizeSprint(o.examSprint),
    createdAt: text(o.createdAt, new Date().toISOString()),
    updatedAt: text(o.updatedAt, new Date().toISOString()),
  };
}

export function normalizeSessionSummary(raw: unknown): SessionSummary | null {
  if (!isObj(raw) || typeof raw.id !== 'string') return null;
  const sourceType = raw.sourceType;
  return {
    id: raw.id,
    title: text(raw.title, 'Study session'),
    track: text(raw.track, 'Study topic'),
    sourceType:
      sourceType === 'pdf' ||
      sourceType === 'pptx' ||
      sourceType === 'txt' ||
      sourceType === 'docx' ||
      sourceType === 'paste' ||
      sourceType === 'prompt'
        ? sourceType
        : 'prompt',
    sourceName: typeof raw.sourceName === 'string' ? raw.sourceName : undefined,
    versionCount: Math.max(0, Math.round(num(raw.versionCount, 0))),
    paragraphCount: Math.max(0, Math.round(num(raw.paragraphCount, 0))),
    createdAt: text(raw.createdAt, new Date().toISOString()),
    updatedAt: text(raw.updatedAt, new Date().toISOString()),
  };
}

/** Keep modules usable even if a caller passes a partial roadmap. */
export function normalizeModules(roadmap: Roadmap | null | undefined): Module[] {
  return (roadmap?.weeks ?? []).map((week) => ({
    id: week.id,
    title: week.title,
    nodeIds: (week.days ?? []).flatMap((day) => (day.nodes ?? []).map((node) => node.id)),
  }));
}
