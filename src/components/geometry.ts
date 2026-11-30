// Edge geometry for the state diagram. The self-loop curve and the "bend away
// when there is an edge in the opposite direction" rule follow the approach in
// Mans Hulden's bimachine-learning-jsdemo (draw.js), scaled for an editor.

import type { State } from "../core/types";

export const BASE_R = 22;

/** Radius grows with the name so subset-construction names like {q0,q1,q2} fit. */
export function stateRadius(s: State): number {
  const w = [...s.name].length * 7.6;
  return Math.min(MAX_R, Math.max(BASE_R, w / 2 + 9));
}

export const MAX_R = 44;

/** Font size that keeps a long name inside its (capped) circle. */
export function nameFontSize(s: State): number {
  const r = stateRadius(s);
  const fit = (2 * r - 10) / ([...s.name].length * 0.6);
  return Math.max(8, Math.min(13, fit));
}

export interface EdgeShape {
  d: string;
  /** Where the label stack starts. */
  lx: number;
  ly: number;
  /** +1: stack labels downward, -1: upward. */
  stackDir: number;
}

export function selfLoop(s: State): EdgeShape {
  const r = stateRadius(s);
  const { x, y } = s;
  const top = y - r;
  return {
    d: `M ${x - 10} ${top + 3} C ${x - 34} ${top - 52}, ${x + 34} ${top - 52}, ${x + 10} ${top + 3}`,
    lx: x,
    ly: top - 46,
    stackDir: -1,
  };
}

export function edgeBetween(a: State, b: State, curved: boolean, bend = 34): EdgeShape {
  const ra = stateRadius(a);
  const rb = stateRadius(b);
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len;
  const uy = dy / len;
  if (!curved) {
    const sx = a.x + ux * ra;
    const sy = a.y + uy * ra;
    const ex = b.x - ux * (rb + 1);
    const ey = b.y - uy * (rb + 1);
    // Normal pointing "up" relative to the edge, so labels sit above lines.
    let nx = uy;
    let ny = -ux;
    if (ny > 0 || (ny === 0 && nx < 0)) {
      nx = -nx;
      ny = -ny;
    }
    const mx = (sx + ex) / 2;
    const my = (sy + ey) / 2;
    return { d: `M ${sx} ${sy} L ${ex} ${ey}`, lx: mx + nx * 10, ly: my + ny * 10 - 2, stackDir: ny <= 0 ? -1 : 1 };
  }
  // Curve to the left of the direction of travel (so a↔b pairs separate).
  const cx = (a.x + b.x) / 2 + uy * bend * 2;
  const cy = (a.y + b.y) / 2 - ux * bend * 2;
  const a1 = Math.atan2(cy - a.y, cx - a.x);
  const a2 = Math.atan2(cy - b.y, cx - b.x);
  const sx = a.x + ra * Math.cos(a1);
  const sy = a.y + ra * Math.sin(a1);
  const ex = b.x + (rb + 1) * Math.cos(a2);
  const ey = b.y + (rb + 1) * Math.sin(a2);
  // Point on the quadratic at t = 0.5
  const px = 0.25 * sx + 0.5 * cx + 0.25 * ex;
  const py = 0.25 * sy + 0.5 * cy + 0.25 * ey;
  const off = uy * 12;
  const offY = -ux * 12;
  return {
    d: `M ${sx} ${sy} Q ${cx} ${cy} ${ex} ${ey}`,
    lx: px + off,
    ly: py + offY + 4,
    stackDir: -ux >= 0 ? 1 : -1,
  };
}

export const RING_COLORS = ["#eb6834", "#1baf7a", "#4a3aa7", "#e8a800", "#e87ba4", "#008300", "#2a78d6", "#8a4b2a"];
