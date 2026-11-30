// Automatic layout for generated machines.
// The layered BFS layout is adapted from Mans Hulden's bimachine-learning-jsdemo
// (draw.js): states are placed in columns by BFS depth from the start state,
// each column centred vertically, unreachable states in a final column.

import type { Machine } from "./types";

export interface LayoutOptions {
  dx?: number;
  dy?: number;
  originX?: number;
  originY?: number;
}

export function layeredLayout(m: Machine, opts: LayoutOptions = {}): Machine {
  const { dx = 150, dy = 110, originX = 120, originY = 260 } = opts;
  const start = m.states.find((s) => s.initial) ?? m.states[0];
  if (!start) return m;
  const out = new Map<string, string[]>();
  for (const t of m.transitions) {
    if (!out.has(t.from)) out.set(t.from, []);
    out.get(t.from)!.push(t.to);
  }
  const depth = new Map<string, number>([[start.id, 0]]);
  const order = [start.id];
  for (let i = 0; i < order.length; i++) {
    const s = order[i];
    for (const t of out.get(s) ?? []) {
      if (depth.has(t)) continue;
      depth.set(t, depth.get(s)! + 1);
      order.push(t);
    }
  }
  const maxD = Math.max(0, ...depth.values());
  for (const s of m.states) {
    if (!depth.has(s.id)) {
      depth.set(s.id, maxD + 1);
      order.push(s.id);
    }
  }
  const layers = new Map<number, string[]>();
  for (const id of order) {
    const d = depth.get(id)!;
    if (!layers.has(d)) layers.set(d, []);
    layers.get(d)!.push(id);
  }
  const pos = new Map<string, [number, number]>();
  for (const [d, ids] of layers) {
    ids.forEach((id, i) => {
      // Small vertical stagger avoids perfectly collinear 3-state chains hiding edges.
      const stagger = ids.length === 1 && d % 2 === 1 && layers.size > 2 ? 18 : 0;
      pos.set(id, [originX + d * dx, originY + (i - (ids.length - 1) / 2) * dy + stagger]);
    });
  }
  return {
    ...m,
    states: m.states.map((s) => {
      const [x, y] = pos.get(s.id)!;
      return { ...s, x, y };
    }),
  };
}

export function circleLayout(m: Machine, cx = 400, cy = 280): Machine {
  const n = m.states.length;
  const r = Math.max(120, n * 28);
  const startIdx = Math.max(0, m.states.findIndex((s) => s.initial));
  return {
    ...m,
    states: m.states.map((s, i) => {
      const a = Math.PI + ((i - startIdx) / Math.max(1, n)) * 2 * Math.PI;
      return { ...s, x: cx + r * Math.cos(a), y: cy + r * Math.sin(a) };
    }),
  };
}
