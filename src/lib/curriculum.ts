import type {
  ExamSprint,
  Module,
  NodeLesson,
  Roadmap,
  TopicNode,
  TopicStatus,
} from '../schemas/learning';

/**
 * Shared curriculum/topic graph helpers.
 *
 * The Learning Path and the Exam Path both read the same Roadmap. A node ID
 * means the same topic in both paths; only the outputs change.
 */

export type NodeTransition = 'start' | 'complete' | 'reopen';

export interface FlatNode {
  node: TopicNode;
  weekId: string;
  week: number;
  dayId: string;
  day: number;
}

export function flattenRoadmap(roadmap: Roadmap | null | undefined): FlatNode[] {
  if (!roadmap) return [];
  const out: FlatNode[] = [];
  for (const week of roadmap.weeks ?? []) {
    for (const day of week?.days ?? []) {
      for (const node of day?.nodes ?? []) {
        out.push({ node, weekId: week.id, week: week.week, dayId: day.id, day: day.day });
      }
    }
  }
  return out;
}

export function findRoadmapNode(
  roadmap: Roadmap | null | undefined,
  nodeId: string | null | undefined
): FlatNode | null {
  if (!roadmap || !nodeId) return null;
  return flattenRoadmap(roadmap).find((entry) => entry.node.id === nodeId) ?? null;
}

export function buildModules(roadmap: Roadmap): Module[] {
  return roadmap.weeks.map((week) => ({
    id: `module-${week.week}`,
    title: week.title,
    nodeIds: week.days.flatMap((day) => day.nodes.map((node) => node.id)),
  }));
}

/** Nodes whose prerequisites are all completed. */
export function isNodeUnlocked(roadmap: Roadmap, nodeId: string): boolean {
  const entry = findRoadmapNode(roadmap, nodeId);
  if (!entry) return false;
  const statusById = new Map(flattenRoadmap(roadmap).map((n) => [n.node.id, n.node.status]));
  return entry.node.prerequisites.every((pre) => statusById.get(pre) === 'completed');
}

function withNodeStatus(
  roadmap: Roadmap,
  nodeId: string,
  status: TopicStatus
): Roadmap {
  return {
    ...roadmap,
    weeks: roadmap.weeks.map((week) => ({
      ...week,
      days: week.days.map((day) => ({
        ...day,
        nodes: day.nodes.map((node) => (node.id === nodeId ? { ...node, status } : node)),
      })),
    })),
  };
}

/**
 * Normalize statuses after a roadmap is created or loaded:
 * - completed stays completed;
 * - in_progress stays in_progress when its prerequisites are completed;
 * - every other node is available when prerequisites are done, else locked.
 */
export function normalizeRoadmapStatuses(roadmap: Roadmap): Roadmap {
  const statusById = new Map(flattenRoadmap(roadmap).map((n) => [n.node.id, n.node.status]));
  const next: Roadmap = {
    ...roadmap,
    weeks: roadmap.weeks.map((week) => ({
      ...week,
      days: week.days.map((day) => ({
        ...day,
        nodes: day.nodes.map((node) => {
          if (node.status === 'completed') return node;
          const unlocked = node.prerequisites.every((pre) => statusById.get(pre) === 'completed');
          if (node.status === 'in_progress' && unlocked) return node;
          return { ...node, status: unlocked ? 'available' : 'locked' };
        }),
      })),
    })),
  };
  return next;
}

/**
 * Pure state transition for roadmap nodes.
 * - start: available/in_progress -> in_progress (needs completed prerequisites)
 * - complete: available/in_progress -> completed (needs completed prerequisites)
 * - reopen: completed -> in_progress (dependents become locked again)
 * Throws when the transition is not allowed.
 */
export function applyNodeTransition(
  roadmap: Roadmap,
  nodeId: string,
  transition: NodeTransition
): Roadmap {
  const entry = findRoadmapNode(roadmap, nodeId);
  if (!entry) throw new Error(`Unknown roadmap node: ${nodeId}`);
  const current = entry.node.status;
  const prereqsDone = entry.node.prerequisites.every((pre) => {
    const found = findRoadmapNode(roadmap, pre);
    return found?.node.status === 'completed';
  });

  let nextStatus: TopicStatus;
  if (transition === 'start') {
    if (current !== 'available' && current !== 'in_progress') {
      throw new Error(
        current === 'locked'
          ? 'This node is locked. Complete its prerequisites first.'
          : 'This node is already completed.'
      );
    }
    if (!prereqsDone) throw new Error('Complete the prerequisites before starting this node.');
    nextStatus = 'in_progress';
  } else if (transition === 'complete') {
    if (current === 'completed') return roadmap;
    if (!prereqsDone) throw new Error('Complete the prerequisites before finishing this node.');
    nextStatus = 'completed';
  } else {
    if (current !== 'completed') throw new Error('Only a completed node can be reopened.');
    nextStatus = 'in_progress';
  }

  const updated = withNodeStatus(roadmap, nodeId, nextStatus);
  return normalizeRoadmapStatuses(updated);
}

export function nodeProgress(roadmap: Roadmap | null | undefined): {
  total: number;
  completed: number;
  inProgress: number;
  locked: number;
  percentage: number;
} {
  const nodes = flattenRoadmap(roadmap).map((entry) => entry.node);
  const completed = nodes.filter((n) => n.status === 'completed').length;
  const inProgress = nodes.filter((n) => n.status === 'in_progress').length;
  const locked = nodes.filter((n) => n.status === 'locked').length;
  return {
    total: nodes.length,
    completed,
    inProgress,
    locked,
    percentage: nodes.length === 0 ? 0 : Math.round((completed / nodes.length) * 100),
  };
}

/** Add an exam weight to every node (fallback exam path data). */
export function applyExamWeights(roadmap: Roadmap): TopicNode[] {
  const nodes = flattenRoadmap(roadmap).map((entry) => entry.node);
  return nodes.map((node) => ({
    ...node,
    examWeight: node.examWeight > 0 ? node.examWeight : 10,
    questionPatterns:
      node.questionPatterns && node.questionPatterns.length > 0
        ? node.questionPatterns
        : ['Explain the core mechanism', 'Short applied problem', 'Compare and choose a trade-off'],
    timedDrillMinutes: node.timedDrillMinutes ?? 15,
  }));
}

/** Build an exam sprint that reuses the exact roadmap node IDs. */
export function buildExamSprintFallback(
  roadmap: Roadmap,
  opts: { id?: string; title?: string; weakNodeIds?: string[]; now?: string } = {}
): ExamSprint {
  const nodes = applyExamWeights(roadmap);
  const weak = new Set(opts.weakNodeIds ?? []);
  const sorted = [...nodes].sort((a, b) => b.examWeight - a.examWeight);
  const top = sorted.slice(0, Math.min(3, sorted.length));
  const weakList = nodes.filter((n) => weak.has(n.id) || n.status !== 'completed');
  return {
    id: opts.id ?? `sprint-${roadmap.id}`,
    roadmapId: roadmap.id,
    title: opts.title || `${roadmap.title} — Exam Sprint`,
    weightings: nodes.map((node) => ({
      nodeId: node.id,
      title: node.title,
      examWeight: node.examWeight,
      questionPatterns:
        node.questionPatterns && node.questionPatterns.length > 0
          ? node.questionPatterns
          : ['Explain the core mechanism', 'Short applied problem', 'Compare and choose a trade-off'],
    })),
    timedDrills: [
      {
        id: `drill-${roadmap.id}-high`,
        title: 'High-weight drill',
        minutes: 30,
        nodeIds: top.length > 0 ? top.map((n) => n.id) : [nodes[0]?.id ?? 'node-1'],
        questions: top.map((n) => `Explain ${n.title} and give one concrete failure mode.`),
      },
      ...(top[0]
        ? [
            {
              id: `drill-${roadmap.id}-rapid`,
              title: 'Rapid recall drill',
              minutes: 10,
              nodeIds: [top[0].id],
              questions: [`State ${top[0].title} in two sentences.`, `Name one trade-off of ${top[0].title}.`],
            },
          ]
        : []),
    ],
    weakConceptSprint: weakList.slice(0, 6).map((node) => ({
      nodeId: node.id,
      reason:
        node.status === 'completed'
          ? 'You asked a doubt on this node.'
          : `Status is ${node.status}; this node is not finished.`,
      drill: `Re-explain ${node.title}, then answer the self-check.`,
    })),
    createdAt: opts.now ?? new Date().toISOString(),
  };
}

/** Latest lesson for a node (non-destructive history is preserved). */
export function latestNodeLesson(
  lessonsByNode: Record<string, NodeLesson[]> | null | undefined,
  nodeId: string | null | undefined
): NodeLesson | null {
  if (!lessonsByNode || !nodeId) return null;
  const list = lessonsByNode[nodeId];
  return list && list.length > 0 ? list[list.length - 1] : null;
}
