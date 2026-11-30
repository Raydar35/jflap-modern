import type { ParseTree as Tree } from "../core/grammar";
import { isVar } from "../core/grammar";

interface Placed {
  sym: string;
  x: number;
  y: number;
  children: Placed[];
}

/** Simple tidy layout: leaves are spaced evenly, parents centred over children. */
function place(t: Tree, depth: number, next: { x: number }): Placed {
  if (!t.children.length) {
    const p = { sym: t.sym, x: next.x, y: depth, children: [] };
    next.x += 1;
    return p;
  }
  const children = t.children.map((c) => place(c, depth + 1, next));
  return { sym: t.sym, x: (children[0].x + children[children.length - 1].x) / 2, y: depth, children };
}

export function ParseTreeView({ tree }: { tree: Tree }) {
  const root = place(tree, 0, { x: 0 });
  const all: Placed[] = [];
  const walk = (p: Placed) => (all.push(p), p.children.forEach(walk));
  walk(root);
  const DX = 38;
  const DY = 52;
  const W = (Math.max(...all.map((p) => p.x)) + 1) * DX + 20;
  const H = (Math.max(...all.map((p) => p.y)) + 1) * DY;
  const X = (p: Placed) => 10 + p.x * DX + DX / 2;
  const Y = (p: Placed) => 22 + p.y * DY;
  return (
    <div className="tree-scroll">
      <svg width={W} height={H} className="parse-tree">
        {all.flatMap((p) => p.children.map((c, i) => <line key={`${X(p)},${Y(p)}-${i}`} x1={X(p)} y1={Y(p) + 10} x2={X(c)} y2={Y(c) - 11} />))}
        {all.map((p, i) => (
          <g key={i} className={isVar(p.sym) ? "var" : "term"}>
            <circle cx={X(p)} cy={Y(p)} r={13} />
            <text x={X(p)} y={Y(p)} textAnchor="middle" dominantBaseline="central">
              {p.sym}
            </text>
          </g>
        ))}
      </svg>
    </div>
  );
}
