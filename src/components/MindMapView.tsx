import React, { useMemo, useState } from 'react';
import {
  Network,
  RefreshCw,
  Loader2,
  AlertCircle,
  ListTree,
} from 'lucide-react';
import type { LanguageCode, MindMapData, MindMapNode } from '../types/study';
import type { TranslationDict } from '../i18n/translations';
import { LANGUAGE_OPTIONS } from '../i18n/translations';
import { EmptyMaterialPrompt } from './EmptyMaterialPrompt';

interface MindMapViewProps {
  t: TranslationDict;
  hasMaterial: boolean;
  isDark: boolean;
  mindMap: MindMapData | null;
  loading: boolean;
  error: string | null;
  explanationLanguage: LanguageCode;
  onChangeLanguage: (lang: LanguageCode) => void;
  onGenerate: (lang: LanguageCode) => void;
  onGoToStudySpace: () => void;
  onLoadDemo: () => void;
}

interface PositionedNode {
  node: MindMapNode;
  x: number;
  y: number;
}

const SVG_WIDTH = 960;
const SVG_HEIGHT = 600;
const CENTER_X = SVG_WIDTH / 2;
const CENTER_Y = SVG_HEIGHT / 2;

export const MindMapView: React.FC<MindMapViewProps> = ({
  t,
  hasMaterial,
  isDark,
  mindMap,
  loading,
  error,
  explanationLanguage,
  onChangeLanguage,
  onGenerate,
  onGoToStudySpace,
  onLoadDemo,
}) => {
  const [viewMode, setViewMode] = useState<'visual' | 'hierarchy'>('visual');
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const layout = useMemo(() => {
    if (!mindMap || mindMap.nodes.length === 0) {
      return { positions: new Map<string, PositionedNode>(), edges: [] as Array<{ from: PositionedNode; to: PositionedNode }> };
    }
    const root = mindMap.nodes.find((n) => n.level === 0 || !n.parentId) || mindMap.nodes[0];
    const level1 = mindMap.nodes.filter((n) => n.parentId === root.id && n.id !== root.id);
    const positions = new Map<string, PositionedNode>();

    positions.set(root.id, { node: root, x: CENTER_X, y: CENTER_Y });

    const r1 = 190;
    const r2 = 278;

    level1.forEach((n1, idx) => {
      const angle = (idx / Math.max(1, level1.length)) * Math.PI * 2 - Math.PI / 2;
      const x1 = CENTER_X + Math.cos(angle) * r1;
      const y1 = CENTER_Y + Math.sin(angle) * (r1 * 0.78);
      positions.set(n1.id, { node: n1, x: x1, y: y1 });

      const children = mindMap.nodes.filter((n) => n.parentId === n1.id && n.id !== n1.id && n.id !== root.id);
      children.forEach((n2, cIdx) => {
        const spread = 0.42;
        const offset =
          children.length === 1
            ? 0
            : (cIdx - (children.length - 1) / 2) * spread;
        const a2 = angle + offset;
        const x2 = Math.max(85, Math.min(SVG_WIDTH - 85, CENTER_X + Math.cos(a2) * (r2 + 55)));
        const y2 = Math.max(55, Math.min(SVG_HEIGHT - 55, CENTER_Y + Math.sin(a2) * (r2 * 0.85)));
        positions.set(n2.id, { node: n2, x: x2, y: y2 });
      });
    });

    const edges: Array<{ from: PositionedNode; to: PositionedNode }> = [];
    mindMap.nodes.forEach((n) => {
      if (n.parentId && positions.has(n.parentId) && positions.has(n.id)) {
        edges.push({ from: positions.get(n.parentId)!, to: positions.get(n.id)! });
      }
    });

    return { positions, edges };
  }, [mindMap]);

  if (!hasMaterial) {
    return (
      <EmptyMaterialPrompt
        title={t.common.noMaterialTitle}
        description={t.common.noMaterialDesc}
        actionLabel={t.common.goToStudySpace}
        demoLabel={t.common.loadDemo}
        onGoToStudySpace={onGoToStudySpace}
        onLoadDemo={onLoadDemo}
      />
    );
  }

  const activeNode =
    (selectedId && mindMap?.nodes.find((n) => n.id === selectedId)) ||
    mindMap?.nodes.find((n) => n.level === 0) ||
    mindMap?.nodes[0] ||
    null;

  const rootNode = mindMap?.nodes.find((n) => n.level === 0 || !n.parentId) || mindMap?.nodes[0];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900 dark:text-slate-50">
            {t.mindmap.title}
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            {t.mindmap.subtitle}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {mindMap && (
            <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 p-0.5 bg-slate-100 dark:bg-slate-900">
              <button
                type="button"
                onClick={() => setViewMode('visual')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  viewMode === 'visual'
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                <Network className="h-3.5 w-3.5" />
                {t.mindmap.visualTab}
              </button>
              <button
                type="button"
                onClick={() => setViewMode('hierarchy')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  viewMode === 'hierarchy'
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                <ListTree className="h-3.5 w-3.5" />
                {t.mindmap.hierarchyTab}
              </button>
            </div>
          )}

          <select
            aria-label={t.common.explanationLang}
            value={explanationLanguage}
            onChange={(e) => onChangeLanguage(e.target.value as LanguageCode)}
            className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium text-slate-800 dark:text-slate-100 cursor-pointer"
          >
            {LANGUAGE_OPTIONS.map((opt) => (
              <option key={opt.code} value={opt.code}>
                {opt.native}
              </option>
            ))}
          </select>

          <button
            type="button"
            disabled={loading}
            onClick={() => onGenerate(explanationLanguage)}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-60 transition-colors cursor-pointer whitespace-nowrap"
          >
            {loading ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <RefreshCw className="h-3.5 w-3.5" />
            )}
            {mindMap ? t.common.regenerate : t.mindmap.generateBtn}
          </button>
        </div>
      </div>

      {error && (
        <div className="flex items-start gap-2 rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 p-4 text-sm text-red-700 dark:text-red-300">
          <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {loading && !mindMap && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-12 text-center">
          <Loader2 className="h-6 w-6 animate-spin mx-auto text-blue-600 dark:text-blue-400" />
          <p className="mt-3 text-sm text-slate-600 dark:text-slate-300">{t.common.loading}</p>
        </div>
      )}

      {!loading && !mindMap && !error && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center">
          <Network className="h-7 w-7 mx-auto text-slate-400" />
          <p className="mt-3 text-sm text-slate-600 dark:text-slate-400">{t.mindmap.empty}</p>
          <button
            type="button"
            onClick={() => onGenerate(explanationLanguage)}
            className="mt-5 px-5 py-2.5 text-sm font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 transition-colors cursor-pointer"
          >
            {t.mindmap.generateBtn}
          </button>
        </div>
      )}

      {mindMap && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          {/* Interactive Stage */}
          <div className="xl:col-span-8 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
            {viewMode === 'visual' ? (
              <div className="w-full overflow-x-auto bg-slate-50/60 dark:bg-slate-950/60 p-2">
                <svg
                  viewBox={`0 0 ${SVG_WIDTH} ${SVG_HEIGHT}`}
                  className="w-full min-w-[680px] h-auto select-none"
                  role="img"
                  aria-label={mindMap.title}
                >
                  {/* Connecting Curved Lines */}
                  {layout.edges.map((edge, idx) => {
                    const mx = (edge.from.x + edge.to.x) / 2;
                    const my = (edge.from.y + edge.to.y) / 2;
                    const isHighlighted =
                      activeNode &&
                      (edge.from.node.id === activeNode.id || edge.to.node.id === activeNode.id);
                    return (
                      <path
                        key={idx}
                        d={`M ${edge.from.x} ${edge.from.y} Q ${mx} ${edge.from.y} ${mx} ${my} T ${edge.to.x} ${edge.to.y}`}
                        fill="none"
                        stroke={
                          isHighlighted
                            ? isDark
                              ? '#3B82F6'
                              : '#2563EB'
                            : isDark
                            ? '#334155'
                            : '#CBD5E1'
                        }
                        strokeWidth={isHighlighted ? 2.2 : 1.4}
                        strokeOpacity={isHighlighted ? 0.95 : 0.75}
                      />
                    );
                  })}

                  {/* Concept Nodes */}
                  {Array.from(layout.positions.values()).map(({ node, x, y }) => {
                    const isSelected = activeNode?.id === node.id;
                    const isRoot = node.level === 0;
                    const isL1 = node.level === 1;
                    const label =
                      node.label.length > 22 ? node.label.slice(0, 20) + '…' : node.label;
                    const boxW = isRoot ? 176 : isL1 ? 152 : 136;
                    const boxH = isRoot ? 46 : isL1 ? 38 : 32;

                    const fill = isRoot
                      ? isDark
                        ? '#2563EB'
                        : '#2563EB'
                      : isSelected
                      ? isDark
                        ? '#1E3A8A'
                        : '#EFF6FF'
                      : isDark
                      ? '#0F172A'
                      : '#FFFFFF';

                    const stroke = isRoot
                      ? '#3B82F6'
                      : isSelected
                      ? isDark
                        ? '#60A5FA'
                        : '#2563EB'
                      : isDark
                      ? '#334155'
                      : '#CBD5E1';

                    const textFill = isRoot
                      ? '#FFFFFF'
                      : isDark
                      ? '#F1F5F9'
                      : '#0F172A';

                    return (
                      <g
                        key={node.id}
                        transform={`translate(${x}, ${y})`}
                        onClick={() => setSelectedId(node.id)}
                        className="cursor-pointer"
                      >
                        <rect
                          x={-boxW / 2}
                          y={-boxH / 2}
                          width={boxW}
                          height={boxH}
                          rx={isRoot ? 10 : 8}
                          fill={fill}
                          stroke={stroke}
                          strokeWidth={isSelected ? 2 : 1.2}
                        />
                        <text
                          textAnchor="middle"
                          dominantBaseline="central"
                          fill={textFill}
                          fontSize={isRoot ? 13 : isL1 ? 11.5 : 10.5}
                          fontWeight={isRoot || isL1 ? 600 : 500}
                        >
                          {label}
                        </text>
                      </g>
                    );
                  })}
                </svg>
              </div>
            ) : (
              <div className="p-6 space-y-4">
                {rootNode && (
                  <div>
                    <button
                      type="button"
                      onClick={() => setSelectedId(rootNode.id)}
                      className={`text-left text-base font-semibold px-3 py-1.5 rounded-lg cursor-pointer ${
                        activeNode?.id === rootNode.id
                          ? 'bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300'
                          : 'text-slate-900 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                    >
                      {rootNode.label}
                    </button>
                    <ul className="mt-3 ml-4 pl-4 border-l border-slate-200 dark:border-slate-800 space-y-3">
                      {mindMap.nodes
                        .filter((n) => n.parentId === rootNode.id && n.id !== rootNode.id)
                        .map((l1) => (
                          <li key={l1.id}>
                            <button
                              type="button"
                              onClick={() => setSelectedId(l1.id)}
                              className={`text-left text-sm font-medium px-2.5 py-1 rounded-md cursor-pointer ${
                                activeNode?.id === l1.id
                                  ? 'bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300'
                                  : 'text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                              }`}
                            >
                              {l1.label}
                            </button>
                            <ul className="mt-1.5 ml-4 pl-3 border-l border-slate-200 dark:border-slate-800 space-y-1">
                              {mindMap.nodes
                                .filter((n) => n.parentId === l1.id)
                                .map((l2) => (
                                  <li key={l2.id}>
                                    <button
                                      type="button"
                                      onClick={() => setSelectedId(l2.id)}
                                      className={`text-left text-xs px-2 py-1 rounded cursor-pointer ${
                                        activeNode?.id === l2.id
                                          ? 'bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300'
                                          : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                                      }`}
                                    >
                                      {l2.label}
                                    </button>
                                  </li>
                                ))}
                            </ul>
                          </li>
                        ))}
                    </ul>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Selected Concept Detail Inspector */}
          <aside className="xl:col-span-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
            {activeNode ? (
              <>
                <div>
                  <p className="text-xs font-medium text-blue-600 dark:text-blue-400">
                    {activeNode.relation || mindMap.title}
                  </p>
                  <h2 className="mt-1 text-lg font-semibold text-slate-900 dark:text-slate-100">
                    {activeNode.label}
                  </h2>
                </div>
                <p className="text-sm leading-relaxed text-slate-700 dark:text-slate-300">
                  {activeNode.description}
                </p>
                {activeNode.sourceExcerpt && (
                  <div className="rounded-lg border border-slate-100 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 p-3.5">
                    <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                      {t.mindmap.sourceLabel}
                    </p>
                    <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-300 italic">
                      “{activeNode.sourceExcerpt}”
                    </p>
                  </div>
                )}
                <p className="pt-2 text-[11px] text-slate-400 dark:text-slate-500">
                  {t.aiDisclaimer}
                </p>
              </>
            ) : (
              <p className="text-sm text-slate-500 dark:text-slate-400">
                {t.mindmap.selectNode}
              </p>
            )}
          </aside>
        </div>
      )}
    </div>
  );
};
