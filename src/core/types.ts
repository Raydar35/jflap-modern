// Core data model shared by every machine type.
// The empty string "" stands for ε (lambda) everywhere in the model.

export type MachineType = "fa" | "pda" | "tm" | "mealy" | "moore" | "2fa";

export interface State {
  id: string;
  name: string;
  x: number;
  y: number;
  initial?: boolean;
  final?: boolean;
  /** Moore machines: output emitted on entering this state. */
  output?: string;
}

export type Move = "L" | "R" | "S";

export interface Transition {
  id: string;
  from: string;
  to: string;
  /** Symbol(s) consumed. FA allows multi-char strings (JFLAP style); "" = ε. */
  read: string;
  /** PDA: symbol(s) popped ("" = pop nothing). */
  pop?: string;
  /** PDA: symbol(s) pushed, leftmost ends up on top ("" = push nothing). */
  push?: string;
  /** TM: symbol written. */
  write?: string;
  /** TM and two-way FA: head movement (a two-way FA only uses L and R). */
  move?: Move;
  /** Mealy: output emitted on this transition. */
  output?: string;
  /** Multi-tape TM: read / write / move for tapes 2, 3, … (read, write and move above are tape 1). */
  more?: TapeOp[];
}

/** One tape's part of a multi-tape TM transition. "" means the blank. */
export interface TapeOp {
  read: string;
  write: string;
  move: Move;
}

export interface Machine {
  type: MachineType;
  states: State[];
  transitions: Transition[];
  /** Free-form notes shown with the machine (examples use this). */
  notes?: string;
  /** Turing machines: number of tapes (default 1). */
  tapes?: number;
}

export const EPS = "ε";
export const BLANK = "□";
/** Two-way automata: the endmarkers around the input, ⊢ w ⊣. */
export const LEFT_END = "⊢";
export const RIGHT_END = "⊣";

export function emptyMachine(type: MachineType): Machine {
  return { type, states: [], transitions: [] };
}

export const initialState = (m: Machine) => m.states.find((s) => s.initial);

export const stateById = (m: Machine) => new Map(m.states.map((s) => [s.id, s]));

let counter = 0;
export function uid(prefix = "x"): string {
  counter = (counter + 1) % 1e6;
  return `${prefix}${Date.now().toString(36)}${counter.toString(36)}${Math.random().toString(36).slice(2, 5)}`;
}

/** Next free state name q0, q1, … */
export function nextStateName(m: Machine): string {
  const used = new Set(m.states.map((s) => s.name));
  for (let i = 0; ; i++) if (!used.has(`q${i}`)) return `q${i}`;
}

export const showEps = (s: string | undefined) => (s === undefined || s === "" ? EPS : s);

/** Human-readable transition label, in JFLAP's conventions. */
export function transitionLabel(t: Transition, type: MachineType): string {
  switch (type) {
    case "pda":
      return `${showEps(t.read)}, ${showEps(t.pop)} → ${showEps(t.push)}`;
    case "tm":
      return tapeOps(t).map((o) => `${o.read || BLANK} → ${o.write || BLANK}, ${o.move}`).join(" | ");
    case "mealy":
      return `${showEps(t.read)} / ${showEps(t.output)}`;
    case "2fa":
      return `${t.read} → ${t.move === "L" ? "L" : "R"}`;
    default:
      return showEps(t.read);
  }
}

export const tapeCount = (m: Machine) => (m.type === "tm" ? Math.max(1, m.tapes ?? 1) : 1);

/** Every tape's operation for a TM transition, tape 1 first. */
export function tapeOps(t: Transition, k = 1 + (t.more?.length ?? 0)): TapeOp[] {
  const ops: TapeOp[] = [{ read: t.read, write: t.write ?? "", move: t.move ?? "R" }, ...(t.more ?? [])];
  while (ops.length < k) ops.push({ read: "", write: "", move: "S" });
  return ops.slice(0, k);
}

/** Change a TM's number of tapes, padding or trimming every transition. New tapes default to "□ → □, S". */
export function setTapeCount(m: Machine, k: number): Machine {
  const n = Math.max(1, Math.min(5, Math.round(k)));
  return {
    ...m,
    tapes: n,
    transitions: m.transitions.map((t) => {
      const more = tapeOps(t, n).slice(1);
      const { more: _old, ...rest } = t;
      return n === 1 ? rest : { ...rest, more };
    }),
  };
}

/** Alphabet of input symbols used on transitions (single chars). */
export function inputAlphabet(m: Machine): string[] {
  const set = new Set<string>();
  for (const t of m.transitions) for (const c of t.read) set.add(c); // tape 1 holds the input
  if (m.type === "tm") set.delete(BLANK);
  if (m.type === "2fa") {
    set.delete(LEFT_END);
    set.delete(RIGHT_END);
  }
  return [...set].sort();
}

export function cloneMachine(m: Machine): Machine {
  return JSON.parse(JSON.stringify(m));
}

/** Rename states q0, q1, … in their current order (initial state first). */
export function renumber(m: Machine): Machine {
  const order = [...m.states].sort((a, b) => Number(!!b.initial) - Number(!!a.initial));
  const names = new Map(order.map((s, i) => [s.id, `q${i}`]));
  return { ...m, states: m.states.map((s) => ({ ...s, name: names.get(s.id)! })) };
}
