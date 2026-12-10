import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import { LEFT_END, nextStateName, RIGHT_END, tapeCount, tapeOps, transitionLabel, uid, type Machine, type Move, type State, type TapeOp, type Transition } from "../core/types";
import { edgeBetween, nameFontSize, RING_COLORS, selfLoop, stateRadius, type EdgeShape } from "./geometry";

export type Tool = "select" | "state" | "transition" | "delete";

export interface Highlight {
  /** state id → number of live configurations in it */
  active?: Map<string, number>;
  accepted?: Set<string>;
  rejected?: Set<string>;
  /** transitions taken in the last step */
  edges?: Set<string>;
  /** state id → group index (minimization partitions etc.) */
  groups?: Map<string, number>;
  /** problem states / transitions (red dashed) */
  flagged?: Set<string>;
}

export interface CanvasHandle {
  fit(): void;
  svg(): SVGSVGElement | null;
}

interface Props {
  machine: Machine;
  onEdit(m: Machine, commit?: boolean): void;
  onCheckpoint(m: Machine): void;
  tool: Tool;
  highlight?: Highlight;
  /** Walkthrough: only these items are drawn. */
  visible?: { states: Set<string>; transitions: Set<string> } | null;
  readOnly?: boolean;
  /** Extra content under the empty-canvas hint (e.g. a link to a lesson). */
  emptyExtra?: React.ReactNode;
}

type Sel = { kind: "state" | "transition"; id: string } | null;

type Drag =
  | { kind: "pan"; sx: number; sy: number; tx: number; ty: number; moved: boolean }
  | { kind: "move"; id: string; sx: number; sy: number; ox: number; oy: number; moved: boolean; base: Machine }
  | { kind: "edge"; from: string; x: number; y: number };

type Editor =
  | { kind: "transition"; from: string; to: string; id?: string; x: number; y: number }
  | { kind: "state"; id: string; x: number; y: number };

interface Menu {
  x: number;
  y: number;
  target: Sel;
}

const ZOOM_MIN = 0.25;
const ZOOM_MAX = 3;

export const Canvas = forwardRef<CanvasHandle, Props>(function Canvas(
  { machine, onEdit, onCheckpoint, tool, highlight, visible, readOnly, emptyExtra },
  ref,
) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const [view, setView] = useState({ x: 0, y: 0, k: 1 });
  const [sel, setSel] = useState<Sel>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [editor, setEditor] = useState<Editor | null>(null);
  const [menu, setMenu] = useState<Menu | null>(null);
  const [hover, setHover] = useState<string | null>(null);

  const byId = useMemo(() => new Map(machine.states.map((s) => [s.id, s])), [machine.states]);
  const states = visible ? machine.states.filter((s) => visible.states.has(s.id)) : machine.states;
  const transitions = visible ? machine.transitions.filter((t) => visible.transitions.has(t.id)) : machine.transitions;

  // ------------------------------------------------------------ view helpers
  const toWorld = useCallback(
    (clientX: number, clientY: number) => {
      const r = svgRef.current!.getBoundingClientRect();
      return { x: (clientX - r.left - view.x) / view.k, y: (clientY - r.top - view.y) / view.k };
    },
    [view],
  );
  const toScreen = (x: number, y: number) => ({ x: x * view.k + view.x, y: y * view.k + view.y });

  const fit = useCallback(() => {
    const el = wrapRef.current;
    if (!el) return;
    const W = el.clientWidth;
    const H = el.clientHeight;
    if (!machine.states.length) {
      setView({ x: 0, y: 0, k: 1 });
      return;
    }
    const pad = 80;
    const xs = machine.states.flatMap((s) => [s.x - stateRadius(s), s.x + stateRadius(s)]);
    const ys = machine.states.flatMap((s) => [s.y - stateRadius(s) - 60, s.y + stateRadius(s) + 20]);
    const minX = Math.min(...xs) - pad;
    const maxX = Math.max(...xs) + pad;
    const minY = Math.min(...ys) - pad / 2;
    const maxY = Math.max(...ys) + pad / 2;
    const k = Math.min(1.4, Math.max(ZOOM_MIN, Math.min(W / (maxX - minX), H / (maxY - minY))));
    setView({ k, x: (W - (maxX + minX) * k) / 2, y: (H - (maxY + minY) * k) / 2 });
  }, [machine.states]);

  useImperativeHandle(ref, () => ({ fit, svg: () => svgRef.current }), [fit]);

  // Fit once on mount (documents opened from files/conversions).
  const didFit = useRef(false);
  useEffect(() => {
    if (!didFit.current) {
      didFit.current = true;
      fit();
    }
  }, [fit]);

  // ------------------------------------------------------------ mutations
  const commit = (m: Machine) => !readOnly && onEdit(m, true);

  const addState = (x: number, y: number): State => {
    const s: State = { id: uid("s"), name: nextStateName(machine), x, y, initial: machine.states.length === 0 || undefined };
    commit({ ...machine, states: [...machine.states, s] });
    return s;
  };

  const deleteSel = (target: Sel) => {
    if (!target) return;
    if (target.kind === "state") {
      commit({
        ...machine,
        states: machine.states.filter((s) => s.id !== target.id),
        transitions: machine.transitions.filter((t) => t.from !== target.id && t.to !== target.id),
      });
    } else commit({ ...machine, transitions: machine.transitions.filter((t) => t.id !== target.id) });
    setSel(null);
  };

  const patchState = (id: string, patch: Partial<State>) => {
    let states = machine.states.map((s) => (s.id === id ? { ...s, ...patch } : s));
    if (patch.initial) states = states.map((s) => (s.id === id ? s : { ...s, initial: undefined }));
    commit({ ...machine, states });
  };

  // ------------------------------------------------------------ pointer handling
  const stateAt = (x: number, y: number) =>
    [...states].reverse().find((s) => Math.hypot(s.x - x, s.y - y) <= stateRadius(s) + 2);

  const onBgPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    setMenu(null);
    setEditor(null);
    setSel(null);
    (e.target as Element).setPointerCapture?.(e.pointerId);
    setDrag({ kind: "pan", sx: e.clientX, sy: e.clientY, tx: view.x, ty: view.y, moved: false });
  };

  const onStatePointerDown = (e: React.PointerEvent, s: State, onRing: boolean) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    setMenu(null);
    setEditor(null);
    if (readOnly) {
      setSel({ kind: "state", id: s.id });
      return;
    }
    if (tool === "delete") {
      deleteSel({ kind: "state", id: s.id });
      return;
    }
    svgRef.current?.setPointerCapture(e.pointerId);
    setSel({ kind: "state", id: s.id });
    const p = toWorld(e.clientX, e.clientY);
    if (onRing || e.shiftKey || tool === "transition") setDrag({ kind: "edge", from: s.id, x: p.x, y: p.y });
    else setDrag({ kind: "move", id: s.id, sx: p.x, sy: p.y, ox: s.x, oy: s.y, moved: false, base: machine });
  };

  const onPointerMove = (e: React.PointerEvent) => {
    if (!drag) {
      return;
    }
    if (drag.kind === "pan") {
      const dx = e.clientX - drag.sx;
      const dy = e.clientY - drag.sy;
      if (Math.abs(dx) + Math.abs(dy) > 3) setDrag({ ...drag, moved: true });
      setView((v) => ({ ...v, x: drag.tx + dx, y: drag.ty + dy }));
      return;
    }
    const p = toWorld(e.clientX, e.clientY);
    if (drag.kind === "edge") {
      setDrag({ ...drag, x: p.x, y: p.y });
      setHover(stateAt(p.x, p.y)?.id ?? null);
      return;
    }
    const dx = p.x - drag.sx;
    const dy = p.y - drag.sy;
    if (!drag.moved && Math.hypot(dx, dy) < 3) return;
    if (!drag.moved) {
      onCheckpoint(drag.base);
      setDrag({ ...drag, moved: true });
    }
    let nx = drag.ox + dx;
    let ny = drag.oy + dy;
    if (e.altKey) {
      nx = Math.round(nx / 20) * 20;
      ny = Math.round(ny / 20) * 20;
    }
    onEdit({ ...machine, states: machine.states.map((s) => (s.id === drag.id ? { ...s, x: nx, y: ny } : s)) }, false);
  };

  const onPointerUp = (e: React.PointerEvent) => {
    if (!drag) return;
    if (drag.kind === "pan" && !drag.moved && tool === "state" && !readOnly) {
      const p = toWorld(e.clientX, e.clientY);
      addState(p.x, p.y);
    }
    if (drag.kind === "edge") {
      const p = toWorld(e.clientX, e.clientY);
      let target = stateAt(p.x, p.y);
      if (!target) {
        // Dropping on empty canvas creates a new state there and connects to it.
        const fromState = byId.get(drag.from)!;
        if (Math.hypot(p.x - fromState.x, p.y - fromState.y) > stateRadius(fromState) + 30) {
          const s: State = { id: uid("s"), name: nextStateName(machine), x: p.x, y: p.y };
          onEdit({ ...machine, states: [...machine.states, s] }, true);
          target = s;
        }
      }
      if (target && byId.has(target.id)) openTransitionEditor(drag.from, target.id);
      else if (target) {
        // Freshly created state: not in `byId` until the next render.
        const a = byId.get(drag.from)!;
        setEditor({ kind: "transition", from: drag.from, to: target.id, x: (a.x + target.x) / 2, y: (a.y + target.y) / 2 - 12 });
      }
      setHover(null);
    }
    setDrag(null);
  };

  const onWheel = (e: React.WheelEvent) => {
    const r = svgRef.current!.getBoundingClientRect();
    const mx = e.clientX - r.left;
    const my = e.clientY - r.top;
    const k = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, view.k * Math.exp(-e.deltaY * 0.0015)));
    setView({ k, x: mx - ((mx - view.x) * k) / view.k, y: my - ((my - view.y) * k) / view.k });
  };

  const onDoubleClickBg = (e: React.MouseEvent) => {
    if (readOnly) return;
    const p = toWorld(e.clientX, e.clientY);
    if (!stateAt(p.x, p.y)) addState(p.x, p.y);
  };

  // ------------------------------------------------------------ editors
  const groupAnchor = (from: string, to: string): { x: number; y: number } => {
    const a = byId.get(from)!;
    const b = byId.get(to)!;
    if (from === to) {
      const s = selfLoop(a);
      return { x: s.lx, y: s.ly };
    }
    const reverse = machine.transitions.some((t) => t.from === to && t.to === from);
    const s = edgeBetween(a, b, reverse);
    return { x: s.lx, y: s.ly };
  };

  const openTransitionEditor = (from: string, to: string, id?: string) => {
    const a = groupAnchor(from, to);
    setEditor({ kind: "transition", from, to, id, x: a.x, y: a.y });
  };

  const saveTransition = (ed: Extract<Editor, { kind: "transition" }>, values: Partial<Transition>[]) => {
    let ts = machine.transitions;
    if (ed.id) {
      ts = ts.map((t) => (t.id === ed.id ? { ...t, ...values[0] } : t));
    } else {
      const fresh = values.map((v) => ({ id: uid("t"), from: ed.from, to: ed.to, read: "", ...v }));
      // Ignore exact duplicates.
      const dup = (a: Transition) => ts.some((t) => t.from === a.from && t.to === a.to && transitionLabel(t, machine.type) === transitionLabel(a, machine.type));
      ts = [...ts, ...fresh.filter((t) => !dup(t))];
    }
    commit({ ...machine, transitions: ts });
    setEditor(null);
  };

  // ------------------------------------------------------------ keyboard
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (editor || readOnly) return;
    if ((e.key === "Delete" || e.key === "Backspace") && sel) {
      e.preventDefault();
      deleteSel(sel);
    }
    if (e.key === "Escape") {
      setSel(null);
      setMenu(null);
    }
    if (sel?.kind === "state") {
      if (e.key === "i") patchState(sel.id, { initial: !byId.get(sel.id)?.initial || undefined });
      if (e.key === "f") patchState(sel.id, { final: !byId.get(sel.id)?.final || undefined });
      if (e.key === "Enter" || e.key === "F2") {
        const s = byId.get(sel.id)!;
        setEditor({ kind: "state", id: s.id, x: s.x, y: s.y });
      }
    }
  };

  // ------------------------------------------------------------ render pieces
  const groups = useMemo(() => {
    const g = new Map<string, { from: string; to: string; ts: Transition[] }>();
    for (const t of transitions) {
      if (!byId.has(t.from) || !byId.has(t.to)) continue;
      const k = `${t.from}>${t.to}`;
      if (!g.has(k)) g.set(k, { from: t.from, to: t.to, ts: [] });
      g.get(k)!.ts.push(t);
    }
    return [...g.values()];
  }, [transitions, byId]);

  const groupKeys = new Set(groups.map((g) => `${g.from}>${g.to}`));
  const hl = highlight ?? {};

  const renderEdge = ({ from, to, ts }: { from: string; to: string; ts: Transition[] }) => {
    const a = byId.get(from)!;
    const b = byId.get(to)!;
    const shape: EdgeShape = from === to ? selfLoop(a) : edgeBetween(a, b, groupKeys.has(`${to}>${from}`));
    const active = ts.some((t) => hl.edges?.has(t.id));
    const flagged = ts.some((t) => hl.flagged?.has(t.id));
    const selected = ts.some((t) => sel?.kind === "transition" && sel.id === t.id);
    const cls = ["edge", active && "active", flagged && "flagged", selected && "selected"].filter(Boolean).join(" ");
    return (
      <g key={`${from}>${to}`} className={cls}>
        <path d={shape.d} className="edge-hit" onDoubleClick={(e) => (e.stopPropagation(), !readOnly && openTransitionEditor(from, to, ts[0].id))} />
        <path d={shape.d} className="edge-line" markerEnd={`url(#${active ? "arrow-active" : flagged ? "arrow-flagged" : "arrow"})`} />
        {ts.map((t, i) => {
          // Multi-tape TM labels take one line per tape; blocks stack away from the edge.
          const lines = machine.type === "tm" && tapeCount(machine) > 1 ? transitionLabel(t, "tm").split(" | ") : [transitionLabel(t, machine.type)];
          const block = lines.length * 17 + (lines.length > 1 ? 5 : 0);
          const y = shape.ly + shape.stackDir * i * block - (shape.stackDir < 0 ? (lines.length - 1) * 17 : 0);
          const tsel = sel?.kind === "transition" && sel.id === t.id;
          return (
            <text
              key={t.id}
              x={shape.lx}
              y={y}
              className={`elabel${tsel ? " selected" : ""}${hl.edges?.has(t.id) ? " active" : ""}${hl.flagged?.has(t.id) ? " flagged" : ""}`}
              textAnchor="middle"
              onPointerDown={(e) => {
                e.stopPropagation();
                setMenu(null);
                if (tool === "delete" && !readOnly) return deleteSel({ kind: "transition", id: t.id });
                setSel({ kind: "transition", id: t.id });
              }}
              onDoubleClick={(e) => {
                e.stopPropagation();
                if (!readOnly) setEditor({ kind: "transition", from, to, id: t.id, x: shape.lx, y });
              }}
              onContextMenu={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setSel({ kind: "transition", id: t.id });
                openMenu(e, { kind: "transition", id: t.id });
              }}
            >
              {lines.length === 1
                ? lines[0]
                : lines.map((l, j) => (
                    <tspan key={j} x={shape.lx} dy={j === 0 ? 0 : 17}>
                      {l}
                    </tspan>
                  ))}
            </text>
          );
        })}
      </g>
    );
  };

  const openMenu = (e: React.MouseEvent, target: Sel) => {
    if (readOnly) return;
    const r = wrapRef.current!.getBoundingClientRect();
    setMenu({ x: e.clientX - r.left, y: e.clientY - r.top, target });
  };

  const renderState = (s: State) => {
    const r = stateRadius(s);
    const count = hl.active?.get(s.id) ?? 0;
    const cls = [
      "state",
      count > 0 && "active",
      hl.accepted?.has(s.id) && "accepted",
      hl.rejected?.has(s.id) && !count && "rejected",
      hl.flagged?.has(s.id) && "flagged",
      sel?.kind === "state" && sel.id === s.id && "selected",
      hover === s.id && "drop",
    ]
      .filter(Boolean)
      .join(" ");
    const group = hl.groups?.get(s.id);
    return (
      <g
        key={s.id}
        className={cls}
        onPointerDown={(e) => onStatePointerDown(e, s, false)}
        onDoubleClick={(e) => {
          e.stopPropagation();
          if (!readOnly) setEditor({ kind: "state", id: s.id, x: s.x, y: s.y });
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setSel({ kind: "state", id: s.id });
          openMenu(e, { kind: "state", id: s.id });
        }}
      >
        {!readOnly && (
          <circle cx={s.x} cy={s.y} r={r + 7} className="state-ring" onPointerDown={(e) => onStatePointerDown(e, s, true)}>
            <title>Drag from the ring to add a transition</title>
          </circle>
        )}
        {group !== undefined && <circle cx={s.x} cy={s.y} r={r + 5} className="group-ring" stroke={RING_COLORS[group % RING_COLORS.length]} />}
        {s.initial && <path className="initial-arrow" d={`M ${s.x - r - 22} ${s.y - 13} L ${s.x - r - 1} ${s.y} L ${s.x - r - 22} ${s.y + 13} Z`} />}
        <circle cx={s.x} cy={s.y} r={r} className="state-body" />
        {s.final && <circle cx={s.x} cy={s.y} r={r - 4.5} className="state-final" />}
        <text x={s.x} y={s.y} className="state-name" textAnchor="middle" dominantBaseline="central" style={{ fontSize: nameFontSize(s) }}>
          <title>{s.name}</title>
          {s.name}
        </text>
        {machine.type === "moore" && (
          <text x={s.x} y={s.y + r + 15} className="state-output" textAnchor="middle">
            out: {s.output || "ε"}
          </text>
        )}
        {count > 1 && (
          <g className="badge">
            <circle cx={s.x + r * 0.75} cy={s.y - r * 0.75} r={9} />
            <text x={s.x + r * 0.75} y={s.y - r * 0.75} textAnchor="middle" dominantBaseline="central">
              {count}
            </text>
          </g>
        )}
      </g>
    );
  };

  // Preview of the transition being dragged.
  let preview: React.ReactNode = null;
  if (drag?.kind === "edge") {
    const a = byId.get(drag.from)!;
    const target = hover ? byId.get(hover) : undefined;
    if (target && target.id === a.id) preview = <path d={selfLoop(a).d} className="edge-preview" markerEnd="url(#arrow-active)" />;
    else if (target) preview = <path d={edgeBetween(a, target, false).d} className="edge-preview" markerEnd="url(#arrow-active)" />;
    else {
      const ang = Math.atan2(drag.y - a.y, drag.x - a.x);
      const r = stateRadius(a);
      preview = <path d={`M ${a.x + r * Math.cos(ang)} ${a.y + r * Math.sin(ang)} L ${drag.x} ${drag.y}`} className="edge-preview" markerEnd="url(#arrow-active)" />;
    }
  }

  const empty = machine.states.length === 0;

  return (
    <div className={`canvas-wrap tool-${tool}`} ref={wrapRef} tabIndex={0} onKeyDown={onKeyDown}>
      <svg
        ref={svgRef}
        className="canvas"
        onPointerDown={onBgPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onWheel={onWheel}
        onDoubleClick={onDoubleClickBg}
        onContextMenu={(e) => e.preventDefault()}
      >
        <defs>
          <pattern id="grid" width={20 * view.k} height={20 * view.k} patternUnits="userSpaceOnUse" x={view.x} y={view.y}>
            <circle cx={1} cy={1} r={1} className="grid-dot" />
          </pattern>
          {["arrow", "arrow-active", "arrow-flagged"].map((id) => (
            <marker key={id} id={id} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse" markerUnits="userSpaceOnUse">
              <path d="M0,0 L10,5 L0,10 z" className={`marker-${id}`} />
            </marker>
          ))}
        </defs>
        <rect className="grid-bg" width="100%" height="100%" fill="url(#grid)" />
        <g transform={`translate(${view.x} ${view.y}) scale(${view.k})`}>
          {groups.map(renderEdge)}
          {preview}
          {states.map(renderState)}
        </g>
      </svg>

      {empty && !readOnly && (
        <div className="canvas-hint">
          <strong>Double-click</strong> anywhere to add a state.
          <br />
          Drag from a state's outer ring (or <kbd>Shift</kbd>+drag) to add a transition.
          <br />
          Right-click for more options.
          {emptyExtra && <div className="canvas-hint-extra">{emptyExtra}</div>}
        </div>
      )}

      {editor?.kind === "transition" && (
        <TransitionEditor
          key={`${editor.from}>${editor.to}>${editor.id ?? "new"}`}
          type={machine.type}
          tapes={tapeCount(machine)}
          at={toScreen(editor.x, editor.y)}
          initial={editor.id ? machine.transitions.find((t) => t.id === editor.id) : undefined}
          onSave={(vals) => saveTransition(editor, vals)}
          onCancel={() => setEditor(null)}
          onDelete={editor.id ? () => (deleteSel({ kind: "transition", id: editor.id! }), setEditor(null)) : undefined}
        />
      )}
      {editor?.kind === "state" && byId.get(editor.id) && (
        <StateEditor
          state={byId.get(editor.id)!}
          moore={machine.type === "moore"}
          at={toScreen(editor.x, editor.y)}
          onSave={(patch) => {
            patchState(editor.id, patch);
            setEditor(null);
          }}
          onCancel={() => setEditor(null)}
        />
      )}
      {menu && (
        <div className="context-menu" style={{ left: menu.x, top: menu.y }} onPointerDown={(e) => e.stopPropagation()}>
          {menu.target?.kind === "state" &&
            (() => {
              const s = byId.get(menu.target.id)!;
              const close = () => setMenu(null);
              return (
                <>
                  <button onClick={() => (patchState(s.id, { initial: !s.initial || undefined }), close())}>
                    {s.initial ? "✓ " : ""}Initial state <kbd>I</kbd>
                  </button>
                  <button onClick={() => (patchState(s.id, { final: !s.final || undefined }), close())}>
                    {s.final ? "✓ " : ""}{machine.type === "tm" ? "Accepting (halt) state" : machine.type === "2fa" ? "Accepting state" : "Final state"} <kbd>F</kbd>
                  </button>
                  <button onClick={() => (setEditor({ kind: "state", id: s.id, x: s.x, y: s.y }), close())}>
                    Rename{machine.type === "moore" ? " / output" : ""} <kbd>Enter</kbd>
                  </button>
                  <button onClick={() => (openTransitionEditor(s.id, s.id), close())}>Add self-loop</button>
                  <hr />
                  <button className="danger" onClick={() => (deleteSel({ kind: "state", id: s.id }), close())}>
                    Delete state <kbd>Del</kbd>
                  </button>
                </>
              );
            })()}
          {menu.target?.kind === "transition" &&
            (() => {
              const t = machine.transitions.find((x) => x.id === menu.target!.id)!;
              const close = () => setMenu(null);
              return (
                <>
                  <button onClick={() => (setEditor({ kind: "transition", from: t.from, to: t.to, id: t.id, ...groupAnchor(t.from, t.to) }), close())}>Edit transition</button>
                  <button className="danger" onClick={() => (deleteSel({ kind: "transition", id: t.id }), close())}>
                    Delete transition <kbd>Del</kbd>
                  </button>
                </>
              );
            })()}
        </div>
      )}
    </div>
  );
});

// ---------------------------------------------------------------- inline editors

function TransitionEditor({
  type,
  tapes = 1,
  at,
  initial,
  onSave,
  onCancel,
  onDelete,
}: {
  type: Machine["type"];
  tapes?: number;
  at: { x: number; y: number };
  initial?: Transition;
  onSave(v: Partial<Transition>[]): void;
  onCancel(): void;
  onDelete?: () => void;
}) {
  const [read, setRead] = useState(initial?.read ?? "");
  const [pop, setPop] = useState(initial?.pop ?? "");
  const [push, setPush] = useState(initial?.push ?? "");
  const [write, setWrite] = useState(initial?.write ?? "");
  const [move, setMove] = useState<Move>(initial?.move ?? "R");
  const [output, setOutput] = useState(initial?.output ?? "");
  const [ops, setOps] = useState<TapeOp[]>(() => (initial ? tapeOps(initial, tapes) : Array.from({ length: tapes }, (_, j) => ({ read: "", write: "", move: j === 0 ? "R" : "S" }))));
  const setOp = (j: number, patch: Partial<TapeOp>) => setOps((o) => o.map((x, k) => (k === j ? { ...x, ...patch } : x)));
  const first = useRef<HTMLInputElement>(null);
  useEffect(() => {
    first.current?.focus();
    first.current?.select();
  }, []);

  const clean = (s: string) => s.replace(/[ελ]/g, "").trim();
  const submit = () => {
    if (type === "fa") {
      // "a, b" creates one transition per symbol; empty = ε.
      const parts = read.includes(",") ? read.split(",").map(clean) : [clean(read)];
      onSave([...new Set(parts)].map((r) => ({ read: r })));
    } else if (type === "2fa") {
      // One symbol per transition; "a, b" adds both. Type < and > for the endmarkers.
      const ends = (x: string) => x.replace(/</g, LEFT_END).replace(/>/g, RIGHT_END);
      const parts = [...new Set(read.split(",").map((x) => ends(clean(x))).filter(Boolean))];
      if (parts.length) onSave(parts.map((r) => ({ read: r, move: move === "L" ? "L" : "R" })));
    } else if (type === "pda") onSave([{ read: clean(read), pop: clean(pop), push: clean(push) }]);
    else if (type === "tm" && tapes > 1) {
      const c = ops.map((o) => ({ read: clean(o.read).replace("□", ""), write: clean(o.write).replace("□", ""), move: o.move }));
      onSave([{ read: c[0].read, write: c[0].write, move: c[0].move, more: c.slice(1) }]);
    } else if (type === "tm") onSave([{ read: clean(read).replace("□", ""), write: clean(write).replace("□", ""), move }]);
    else onSave([{ read: clean(read), output: clean(output) }]);
  };
  const key = (e: React.KeyboardEvent) => {
    e.stopPropagation();
    if (e.key === "Enter") submit();
    if (e.key === "Escape") onCancel();
  };
  const field = (label: string, value: string, set: (s: string) => void, placeholder: string, isFirst = false, width = 64) => (
    <label>
      <span>{label}</span>
      <input ref={isFirst ? first : undefined} value={value} onChange={(e) => set(e.target.value)} onKeyDown={key} placeholder={placeholder} style={{ width }} />
    </label>
  );

  return (
    <div className="popover" style={{ left: at.x, top: at.y }} onPointerDown={(e) => e.stopPropagation()}>
      <div className="popover-fields">
        {type === "fa" && field("Read", read, setRead, "ε", true, 110)}
        {type === "2fa" && (
          <>
            {field("Read", read, setRead, "a", true, 90)}
            <label>
              <span>Move</span>
              <select value={move === "L" ? "L" : "R"} onChange={(e) => setMove(e.target.value as Move)} onKeyDown={key}>
                <option value="R">R</option>
                <option value="L">L</option>
              </select>
            </label>
          </>
        )}
        {type === "pda" && (
          <>
            {field("Read", read, setRead, "ε", true, 48)}
            {field("Pop", pop, setPop, "ε", false, 48)}
            {field("Push", push, setPush, "ε", false, 60)}
          </>
        )}
        {type === "tm" && tapes > 1 && (
          <div className="tape-rows">
            {ops.map((o, j) => (
              <div key={j} className="tape-row">
                <span className="tape-row-n">Tape {j + 1}</span>
                <label>
                  {j === 0 && <span>Read</span>}
                  <input ref={j === 0 ? first : undefined} value={o.read} onChange={(e) => setOp(j, { read: e.target.value })} onKeyDown={key} placeholder="□" style={{ width: 40 }} />
                </label>
                <label>
                  {j === 0 && <span>Write</span>}
                  <input value={o.write} onChange={(e) => setOp(j, { write: e.target.value })} onKeyDown={key} placeholder="□" style={{ width: 40 }} />
                </label>
                <label>
                  {j === 0 && <span>Move</span>}
                  <select value={o.move} onChange={(e) => setOp(j, { move: e.target.value as Move })} onKeyDown={key}>
                    <option value="R">R</option>
                    <option value="L">L</option>
                    <option value="S">S</option>
                  </select>
                </label>
              </div>
            ))}
          </div>
        )}
        {type === "tm" && tapes === 1 && (
          <>
            {field("Read", read, setRead, "□", true, 44)}
            {field("Write", write, setWrite, "□", false, 44)}
            <label>
              <span>Move</span>
              <select value={move} onChange={(e) => setMove(e.target.value as Move)} onKeyDown={key}>
                <option value="R">R</option>
                <option value="L">L</option>
                <option value="S">S</option>
              </select>
            </label>
          </>
        )}
        {(type === "mealy" || type === "moore") && (
          <>
            {field("Read", read, setRead, "a", true, 48)}
            {type === "mealy" && field("Output", output, setOutput, "ε", false, 60)}
          </>
        )}
      </div>
      <div className="popover-hint">
        {type === "fa" && "Leave empty for ε · use commas for several symbols"}
        {type === "pda" && "Empty = ε · push \"AB\" leaves A on top"}
        {type === "tm" && "Empty = blank (□)"}
        {type === "2fa" && "Type < for ⊢ and > for ⊣ · commas for several symbols"}
        {(type === "mealy" || type === "moore") && "One input symbol per transition"}
      </div>
      <div className="popover-actions">
        {onDelete && (
          <button className="danger ghost" onClick={onDelete}>
            Delete
          </button>
        )}
        <span style={{ flex: 1 }} />
        <button className="ghost" onClick={onCancel}>
          Cancel
        </button>
        <button className="primary" onClick={submit}>
          {initial ? "Save" : "Add"} <kbd>↵</kbd>
        </button>
      </div>
    </div>
  );
}

function StateEditor({
  state,
  moore,
  at,
  onSave,
  onCancel,
}: {
  state: State;
  moore: boolean;
  at: { x: number; y: number };
  onSave(p: Partial<State>): void;
  onCancel(): void;
}) {
  const [name, setName] = useState(state.name);
  const [output, setOutput] = useState(state.output ?? "");
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    ref.current?.focus();
    ref.current?.select();
  }, []);
  const submit = () => onSave({ name: name.trim() || state.name, ...(moore ? { output: output.trim() } : {}) });
  const key = (e: React.KeyboardEvent) => {
    e.stopPropagation();
    if (e.key === "Enter") submit();
    if (e.key === "Escape") onCancel();
  };
  return (
    <div className="popover" style={{ left: at.x, top: at.y + 30 }} onPointerDown={(e) => e.stopPropagation()}>
      <div className="popover-fields">
        <label>
          <span>Name</span>
          <input ref={ref} value={name} onChange={(e) => setName(e.target.value)} onKeyDown={key} style={{ width: 100 }} />
        </label>
        {moore && (
          <label>
            <span>Output</span>
            <input value={output} onChange={(e) => setOutput(e.target.value)} onKeyDown={key} style={{ width: 60 }} />
          </label>
        )}
      </div>
      <div className="popover-actions">
        <span style={{ flex: 1 }} />
        <button className="ghost" onClick={onCancel}>
          Cancel
        </button>
        <button className="primary" onClick={submit}>
          Save <kbd>↵</kbd>
        </button>
      </div>
    </div>
  );
}
