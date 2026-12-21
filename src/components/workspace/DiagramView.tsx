import { useId } from 'react';
import type { DiagramSpec } from '../../types/workspace';

const FONT_FAMILY = 'Plus Jakarta Sans, system-ui, sans-serif';
const LINE_H = 15;

/** Splits a label into lines. Text is wrapped, never cut off. */
function wrapLabel(label: string, maxChars: number): string[] {
  const clean = label.replace(/\s+/g, ' ').trim();
  if (!clean) return [''];
  const lines: string[] = [];
  let cur = '';
  for (const word of clean.split(' ')) {
    if (word.length > maxChars) {
      if (cur) {
        lines.push(cur);
        cur = '';
      }
      for (let i = 0; i < word.length; i += maxChars) lines.push(word.slice(i, i + maxChars));
      continue;
    }
    if (!cur) cur = word;
    else if ((cur + ' ' + word).length <= maxChars) cur += ' ' + word;
    else {
      lines.push(cur);
      cur = word;
    }
  }
  if (cur) lines.push(cur);
  return lines.length > 0 ? lines : [''];
}

function ArrowDefs({ id }: { id: string }) {
  return (
    <defs>
      <marker id={id} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
        <path d="M 0 0 L 10 5 L 0 10 z" fill="#40E0D0" />
      </marker>
    </defs>
  );
}

function Box({
  x,
  y,
  w,
  h,
  lines,
  group,
}: {
  x: number;
  y: number;
  w: number;
  h: number;
  lines: string[];
  group?: string;
}) {
  const cx = x + w / 2;
  const total = (lines.length - 1) * LINE_H;
  const startY = y + h / 2 - total / 2;
  return (
    <g>
      <rect x={x} y={y} width={w} height={h} rx={12} fill="#FFFFFF" stroke="#E2E8F0" strokeWidth={1} />
      <rect x={x} y={y} width={3.5} height={h} rx={2} fill="#00BFFF" />
      <text
        x={cx + 2}
        y={startY}
        textAnchor="middle"
        dominantBaseline="central"
        fontSize={12}
        fontWeight={600}
        fill="#0F172A"
        fontFamily={FONT_FAMILY}
      >
        {lines.map((line, i) => (
          <tspan key={i} x={cx + 2} y={startY + i * LINE_H}>
            {line}
          </tspan>
        ))}
      </text>
      {group ? (
        <text
          x={x + w - 10}
          y={y + 11}
          textAnchor="end"
          fontSize={8.5}
          fontWeight={600}
          fill="#64748B"
          letterSpacing="0.08em"
          fontFamily={FONT_FAMILY}
        >
          {group.toUpperCase()}
        </text>
      ) : null}
    </g>
  );
}

export function DiagramView({ diagram }: { diagram: DiagramSpec }) {
  const rawId = useId();
  const markerId = `lc-arrow-${rawId.replace(/[^a-zA-Z0-9]/g, '')}`;
  const nodes = (diagram.nodes || []).slice(0, 12);
  if (nodes.length === 0) return null;

  if (diagram.type === 'layers') {
    const width = 720;
    const labelMax = 58;
    const boxW = 640;
    const x = 40;
    const wrapped = nodes.map((n) => wrapLabel(n.label, labelMax));
    const heights = wrapped.map((lines) => Math.max(44, lines.length * LINE_H + 18));
    let cursor = 16;
    const boxes = nodes.map((node, i) => {
      const h = heights[i];
      const box = { node, lines: wrapped[i], x, y: cursor, w: boxW, h };
      cursor += h + 14;
      return box;
    });
    const height = cursor + 4;
    return (
      <svg viewBox={`0 0 ${width} ${height}`} className="h-auto w-full" role="img" aria-label={diagram.title}>
        <ArrowDefs id={markerId} />
        {boxes.map((b) => (
          <Box key={b.node.id} x={b.x} y={b.y} w={b.w} h={b.h} lines={b.lines} group={b.node.group} />
        ))}
      </svg>
    );
  }

  if (diagram.type === 'cycle') {
    const width = 520;
    const height = 420;
    const cx = 260;
    const cy = 210;
    const rx = 148;
    const ry = 142;
    const boxW = 136;
    const wrapped = nodes.map((n) => wrapLabel(n.label, 16));
    const heights = wrapped.map((lines) => Math.max(42, lines.length * LINE_H + 18));
    const positions = nodes.map((_, i) => {
      const angle = (-90 + (360 / nodes.length) * i) * (Math.PI / 180);
      return { x: cx + rx * Math.cos(angle), y: cy + ry * Math.sin(angle) };
    });
    return (
      <svg viewBox={`0 0 ${width} ${height}`} className="h-auto w-full" role="img" aria-label={diagram.title}>
        <ArrowDefs id={markerId} />
        {positions.map((p, i) => {
          const next = positions[(i + 1) % positions.length];
          if (i === positions.length - 1 && nodes.length < 3) return null;
          return (
            <line
              key={`edge-${nodes[i].id}`}
              x1={p.x}
              y1={p.y}
              x2={next.x}
              y2={next.y}
              stroke="#40E0D0"
              strokeWidth={1.6}
              markerEnd={`url(#${markerId})`}
              opacity={0.85}
            />
          );
        })}
        {nodes.map((node, i) => (
          <Box
            key={node.id}
            x={positions[i].x - boxW / 2}
            y={positions[i].y - heights[i] / 2}
            w={boxW}
            h={heights[i]}
            lines={wrapped[i]}
            group={node.group}
          />
        ))}
      </svg>
    );
  }

  // flow
  const cols = nodes.length <= 4 ? nodes.length : Math.ceil(nodes.length / 2);
  const rows = Math.ceil(nodes.length / cols);
  const boxW = 136;
  const gapX = 26;
  const gapY = 52;
  const wrapped = nodes.map((n) => wrapLabel(n.label, 17));
  const maxLines = Math.max(...wrapped.map((l) => l.length));
  const boxH = Math.max(44, maxLines * LINE_H + 18);
  const width = cols * boxW + (cols - 1) * gapX + 36;
  const height = rows * boxH + (rows - 1) * gapY + 40;
  const pos = nodes.map((_, i) => {
    const col = i % cols;
    const row = Math.floor(i / cols);
    return { x: 18 + col * (boxW + gapX), y: 20 + row * (boxH + gapY) };
  });
  const edges: Array<{ from: string; to: string; label?: string }> =
    diagram.edges && diagram.edges.length > 0
      ? diagram.edges
      : nodes.slice(0, -1).map((n, i) => ({ from: n.id, to: nodes[i + 1].id }));

  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="h-auto w-full" role="img" aria-label={diagram.title}>
      <ArrowDefs id={markerId} />
      {edges.map((edge, i) => {
        const fromIdx = nodes.findIndex((n) => n.id === edge.from);
        const toIdx = nodes.findIndex((n) => n.id === edge.to);
        if (fromIdx < 0 || toIdx < 0) return null;
        const a = pos[fromIdx];
        const b = pos[toIdx];
        const ax = a.x + boxW / 2;
        const ay = a.y + boxH / 2;
        const bx = b.x + boxW / 2;
        const by = b.y + boxH / 2;
        const edgeLines = edge.label ? wrapLabel(edge.label, 18) : [];
        const mx = (ax + bx) / 2;
        const my = (ay + by) / 2 - 6;
        return (
          <g key={`edge-${i}`}>
            <line
              x1={ax}
              y1={ay}
              x2={bx}
              y2={by}
              stroke="#40E0D0"
              strokeWidth={1.6}
              markerEnd={`url(#${markerId})`}
              opacity={0.85}
            />
            {edgeLines.length > 0 ? (
              <text
                x={mx}
                y={my - ((edgeLines.length - 1) * 11) / 2}
                textAnchor="middle"
                dominantBaseline="central"
                fontSize={9.5}
                fill="#64748B"
                fontFamily={FONT_FAMILY}
              >
                {edgeLines.map((line, li) => (
                  <tspan key={li} x={mx} y={my - ((edgeLines.length - 1) * 11) / 2 + li * 11}>
                    {line}
                  </tspan>
                ))}
              </text>
            ) : null}
          </g>
        );
      })}
      {nodes.map((node, i) => (
        <Box
          key={node.id}
          x={pos[i].x}
          y={pos[i].y}
          w={boxW}
          h={boxH}
          lines={wrapped[i]}
          group={node.group}
        />
      ))}
    </svg>
  );
}
