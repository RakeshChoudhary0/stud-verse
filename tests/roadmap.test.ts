import test from 'node:test';
import assert from 'node:assert/strict';
import {
  RoadmapSchema,
  type Roadmap,
} from '../src/schemas/learning.js';
import {
  applyNodeTransition,
  buildExamSprintFallback,
  findRoadmapNode,
  flattenRoadmap,
  nodeProgress,
  normalizeRoadmapStatuses,
} from '../src/lib/curriculum.js';

function makeRoadmap(): Roadmap {
  return RoadmapSchema.parse({
    id: 'rm-test',
    title: 'Test Roadmap',
    timeframe: '1 week',
    mode: 'learning',
    createdAt: new Date().toISOString(),
    weeks: [
      {
        id: 'week-1',
        week: 1,
        title: 'Week 1',
        focus: 'Basics',
        days: [
          {
            id: 'day-1',
            day: 1,
            title: 'Day 1',
            nodes: [
              {
                id: 'node-a',
                title: 'Caching',
                prerequisites: [],
                estimatedHours: 2,
                examWeight: 30,
                status: 'available',
              },
            ],
          },
          {
            id: 'day-2',
            day: 2,
            title: 'Day 2',
            nodes: [
              {
                id: 'node-b',
                title: 'Replication',
                prerequisites: ['node-a'],
                estimatedHours: 2,
                examWeight: 20,
                status: 'locked',
              },
              {
                id: 'node-c',
                title: 'Sharding',
                prerequisites: ['node-b'],
                estimatedHours: 2,
                examWeight: 10,
                status: 'locked',
              },
            ],
          },
        ],
      },
    ],
  });
}

test('roadmap schema rejects duplicate node IDs and unknown prerequisites', () => {
  const base = makeRoadmap();
  const dup = {
    ...base,
    weeks: [
      {
        ...base.weeks[0],
        days: [
          base.weeks[0].days[0],
          { ...base.weeks[0].days[0], id: 'day-dup' },
        ],
      },
    ],
  };
  assert.equal(RoadmapSchema.safeParse(dup).success, false);

  const badPrereq = {
    ...base,
    weeks: [
      {
        ...base.weeks[0],
        days: [
          {
            ...base.weeks[0].days[0],
            nodes: [{ ...base.weeks[0].days[0].nodes[0], prerequisites: ['missing'] }],
          },
        ],
      },
    ],
  };
  const res = RoadmapSchema.safeParse(badPrereq);
  assert.equal(res.success, false);
});

test('available -> in_progress -> completed unlocks dependents', () => {
  let roadmap = makeRoadmap();
  assert.equal(findRoadmapNode(roadmap, 'node-b')?.node.status, 'locked');

  assert.throws(() => applyNodeTransition(roadmap, 'node-b', 'start'), /locked/i);

  roadmap = applyNodeTransition(roadmap, 'node-a', 'start');
  assert.equal(findRoadmapNode(roadmap, 'node-a')?.node.status, 'in_progress');

  roadmap = applyNodeTransition(roadmap, 'node-a', 'complete');
  assert.equal(findRoadmapNode(roadmap, 'node-a')?.node.status, 'completed');
  assert.equal(findRoadmapNode(roadmap, 'node-b')?.node.status, 'available');
  assert.equal(findRoadmapNode(roadmap, 'node-c')?.node.status, 'locked');

  // Invalid transitions are rejected.
  assert.throws(() => applyNodeTransition(roadmap, 'node-a', 'start'), /completed/i);
  assert.throws(() => applyNodeTransition(roadmap, 'node-c', 'complete'), /prerequisites/i);
  assert.throws(() => applyNodeTransition(roadmap, 'node-b', 'reopen'), /completed/i);

  // Reopen locks dependents again.
  roadmap = applyNodeTransition(roadmap, 'node-a', 'reopen');
  assert.equal(findRoadmapNode(roadmap, 'node-a')?.node.status, 'in_progress');
  assert.equal(findRoadmapNode(roadmap, 'node-b')?.node.status, 'locked');
});

test('progress and exam sprint reuse the same roadmap node IDs', () => {
  let roadmap = makeRoadmap();
  roadmap = applyNodeTransition(roadmap, 'node-a', 'complete');
  const progress = nodeProgress(roadmap);
  assert.equal(progress.total, 3);
  assert.equal(progress.completed, 1);
  assert.equal(progress.percentage, 33);

  const sprint = buildExamSprintFallback(roadmap, { id: 'sprint-test', weakNodeIds: ['node-b'] });
  const ids = new Set(flattenRoadmap(roadmap).map((n) => n.node.id));
  assert.equal(sprint.roadmapId, roadmap.id);
  for (const w of sprint.weightings) assert.ok(ids.has(w.nodeId));
  for (const d of sprint.timedDrills) {
    assert.ok(d.nodeIds.length > 0);
    for (const id of d.nodeIds) assert.ok(ids.has(id));
  }
  assert.ok(sprint.weakConceptSprint.some((w) => w.nodeId === 'node-b'));
  assert.ok(sprint.timedDrills.length >= 1);
});

test('normalizeRoadmapStatuses keeps completed nodes and unlocks ready nodes', () => {
  const roadmap = makeRoadmap();
  const normalized = normalizeRoadmapStatuses({
    ...roadmap,
    weeks: roadmap.weeks.map((w) => ({
      ...w,
      days: w.days.map((d) => ({
        ...d,
        nodes: d.nodes.map((n) => ({ ...n, status: 'available' as const })),
      })),
    })),
  });
  assert.equal(findRoadmapNode(normalized, 'node-a')?.node.status, 'available');
  assert.equal(findRoadmapNode(normalized, 'node-b')?.node.status, 'locked');
  assert.equal(findRoadmapNode(normalized, 'node-c')?.node.status, 'locked');
});
