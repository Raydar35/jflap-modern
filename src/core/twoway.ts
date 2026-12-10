// Two-way finite automata: analysis, behaviour tables, and the conversion to a
// one-way DFA (Shepherdson's construction, 1959).
//
// A two-way FA reads ⊢ w ⊣ and may move its head left or right, but never
// writes. It accepts by entering a final state. Its configurations are just
// (state, head position), so a run either halts or repeats a configuration;
// that is why it can't recognize more than a DFA can.
//
// The proof idea used here: everything the prefix ⊢u can do to the rest of
// the run is summarised by a finite *behaviour table* T_u:
//   - start:   starting in q0 on ⊢, the state in which the head first leaves ⊢u
//              to the right (or that it accepts / rejects / loops inside it);
//   - back(q): coming back into ⊢u from the right in state q, the state in
//              which it leaves again (or accept / reject / loop).
// T_uc depends only on T_u and c, and whether u is accepted depends only on
// T_u, so a DFA whose states are the tables recognizes the same language.

import { layeredLayout } from "./layout";
import { inputAlphabet, LEFT_END, RIGHT_END, type Machine, type Transition } from "./types";

// ---------------------------------------------------------------- analysis

export type TwoWayIssue =
  | { kind: "no-initial" }
  | { kind: "no-final" }
  | { kind: "multi"; transition: string }
  | { kind: "conflict"; state: string; symbol: string; transitions: string[] }
  | { kind: "off-tape"; transition: string; side: "left" | "right" }
  | { kind: "after-final"; transition: string }
  | { kind: "missing"; state: string; symbol: string }
  | { kind: "unreachable"; state: string };

export interface TwoWayAnalysis {
  deterministic: boolean;
  issues: TwoWayIssue[];
}

export function analyzeTwoWay(m: Machine): TwoWayAnalysis {
  const issues: TwoWayIssue[] = [];
  const start = m.states.find((s) => s.initial);
  if (!start) issues.push({ kind: "no-initial" });
  if (!m.states.some((s) => s.final)) issues.push({ kind: "no-final" });
  const final = new Set(m.states.filter((s) => s.final).map((s) => s.id));

  const bySlot = new Map<string, string[]>();
  for (const t of m.transitions) {
    if ([...t.read].length !== 1) {
      issues.push({ kind: "multi", transition: t.id });
      continue;
    }
    if (t.read === LEFT_END && t.move === "L") issues.push({ kind: "off-tape", transition: t.id, side: "left" });
    if (t.read === RIGHT_END && t.move !== "L") issues.push({ kind: "off-tape", transition: t.id, side: "right" });
    if (final.has(t.from)) issues.push({ kind: "after-final", transition: t.id });
    const k = `${t.from}|${t.read}`;
    bySlot.set(k, [...(bySlot.get(k) ?? []), t.id]);
  }
  let deterministic = !issues.some((i) => i.kind === "multi");
  for (const [k, ids] of bySlot) {
    if (ids.length < 2) continue;
    deterministic = false;
    const bar = k.indexOf("|");
    issues.push({ kind: "conflict", state: k.slice(0, bar), symbol: k.slice(bar + 1), transitions: ids });
  }

  const symbols = [LEFT_END, ...inputAlphabet(m), RIGHT_END];
  for (const s of m.states) {
    if (s.final) continue; // final states halt: they need no moves
    for (const c of symbols) if (!bySlot.has(`${s.id}|${c}`)) issues.push({ kind: "missing", state: s.id, symbol: c });
  }

  if (start) {
    const seen = new Set([start.id]);
    const queue = [start.id];
    while (queue.length) {
      const q = queue.shift()!;
      if (final.has(q)) continue;
      for (const t of m.transitions)
        if (t.from === q && !seen.has(t.to)) {
          seen.add(t.to);
          queue.push(t.to);
        }
    }
    for (const s of m.states) if (!seen.has(s.id)) issues.push({ kind: "unreachable", state: s.id });
  }
  return { deterministic, issues };
}

// ---------------------------------------------------------------- behaviour tables

/** Where a run comes out of a prefix: a state id (it left to the right in that state), or a halt inside it. */
export type Exit = string | "accept" | "reject" | "loop";
const HALTS = new Set(["accept", "reject", "loop"]);
export const isHalt = (e: Exit) => HALTS.has(e);

interface Det {
  delta: Map<string, Transition>;
  final: Set<string>;
  start: string;
  /** Non-final states in diagram order: the rows of a behaviour table. */
  rows: string[];
}

function deterministicView(m: Machine): Det {
  const a = analyzeTwoWay(m);
  const start = m.states.find((s) => s.initial);
  if (!start) throw new Error("Mark a state as initial first.");
  if (!a.deterministic) throw new Error("This needs a deterministic two-way automaton (2DFA): the Inspect panel shows where it is nondeterministic.");
  const delta = new Map(m.transitions.map((t) => [`${t.from}|${t.read}`, t]));
  const final = new Set(m.states.filter((s) => s.final).map((s) => s.id));
  return { delta, final, start: start.id, rows: m.states.filter((s) => !s.final).map((s) => s.id) };
}

/**
 * Run a 2DFA on `cells` from state q at position p until it halts or steps off the right end.
 * Stepping off the right end returns the state it leaves in (unless `closed`: then the tape
 * really ends there and the move is illegal).
 */
function runFrom(d: Det, cells: string[], q: string, p: number, closed: boolean): Exit {
  const seen = new Set<string>();
  for (;;) {
    if (d.final.has(q)) return "accept";
    if (p >= cells.length) return closed ? "reject" : q;
    if (p < 0) return "reject";
    const k = `${q}|${p}`;
    if (seen.has(k)) return "loop";
    seen.add(k);
    const t = d.delta.get(`${q}|${cells[p]}`);
    if (!t) return "reject";
    q = t.to;
    p += t.move === "L" ? -1 : 1;
  }
}

export interface BehaviourTable {
  /** Starting in the initial state on ⊢. */
  start: Exit;
  /** Re-entering the prefix from the right in each non-final state (same order as `rows`). */
  back: Exit[];
}

function tableOf(d: Det, u: string[]): BehaviourTable {
  const cells = [LEFT_END, ...u];
  return { start: runFrom(d, cells, d.start, 0, false), back: d.rows.map((q) => runFrom(d, cells, q, cells.length - 1, false)) };
}
const tableKey = (t: BehaviourTable) => [t.start, ...t.back].join("\u0000");

/** The behaviour table of the prefix ⊢u, with state ids resolved to names. */
export function behaviourTable(m: Machine, u: string): { rows: { from: string; exit: Exit }[]; key: string } {
  const d = deterministicView(m);
  const names = new Map(m.states.map((s) => [s.id, s.name]));
  const t = tableOf(d, [...u]);
  const show = (e: Exit) => (isHalt(e) ? e : names.get(e) ?? e);
  return {
    rows: [{ from: `start in ${names.get(d.start)} on ${LEFT_END}`, exit: show(t.start) }, ...d.rows.map((q, i) => ({ from: `come back in ${names.get(q)}`, exit: show(t.back[i]) }))],
    key: tableKey(t),
  };
}

// ---------------------------------------------------------------- Shepherdson: 2DFA → DFA

export interface TableState {
  /** DFA state name (T0, T1, …). */
  name: string;
  /** Shortest prefix u with this table. */
  prefix: string;
  final: boolean;
  /** Readable rows: "start in q0 on ⊢" → "q1", "come back in p1" → "p2", … */
  rows: { from: string; exit: string }[];
}

export interface TwoWayToDfaResult {
  dfa: Machine;
  tables: TableState[];
  /** Construction order, for the walkthrough: table `from` on `symbol` gives table `to`. */
  steps: { from: string; symbol: string; to: string; isNew: boolean }[];
}

/** Convert a 2DFA to an equivalent one-way DFA whose states are behaviour tables. */
export function twoWayToDfa(m: Machine, maxStates = 2000): TwoWayToDfaResult {
  const d = deterministicView(m);
  const names = new Map(m.states.map((s) => [s.id, s.name]));
  const show = (e: Exit) => (e === "loop" ? "loops" : isHalt(e) ? e : names.get(e) ?? e);
  const alphabet = inputAlphabet(m);

  const index = new Map<string, number>();
  const reps: string[][] = [];
  const tables: TableState[] = [];
  const steps: TwoWayToDfaResult["steps"] = [];
  const transitions: Transition[] = [];

  const visit = (u: string[]): { i: number; isNew: boolean } => {
    const t = tableOf(d, u);
    const key = tableKey(t);
    const known = index.get(key);
    if (known !== undefined) return { i: known, isNew: false };
    if (reps.length >= maxStates)
      throw new Error(`The equivalent DFA has more than ${maxStates} states, which is too many to draw. (The blow-up can be exponential: that is the price of two-way motion.)`);
    const i = reps.length;
    index.set(key, i);
    reps.push(u);
    const accepted = runFrom(d, [LEFT_END, ...u, RIGHT_END], d.start, 0, true) === "accept";
    tables.push({
      name: `T${i}`,
      prefix: u.join(""),
      final: accepted,
      rows: [{ from: `start in ${names.get(d.start)} on ${LEFT_END}`, exit: show(t.start) }, ...d.rows.map((q, j) => ({ from: `come back in ${names.get(q)}`, exit: show(t.back[j]) }))],
    });
    return { i, isNew: true };
  };

  visit([]);
  for (let i = 0; i < reps.length; i++) {
    for (const c of alphabet) {
      const { i: j, isNew } = visit([...reps[i], c]);
      transitions.push({ id: `tt${transitions.length}`, from: `t${i}`, to: `t${j}`, read: c });
      steps.push({ from: `T${i}`, symbol: c, to: `T${j}`, isNew });
    }
  }

  const dfa: Machine = layeredLayout({
    type: "fa",
    states: tables.map((t, i) => ({ id: `t${i}`, name: t.name, x: 0, y: 0, initial: i === 0 || undefined, final: t.final || undefined })),
    transitions,
  });
  return { dfa, tables, steps };
}

// ---------------------------------------------------------------- crossing sequences

export interface Crossing {
  /** Step at which the crossing happened (the move from step-1 to step). */
  step: number;
  dir: "R" | "L";
  /** State the head is in as it crosses. */
  state: string;
}

/**
 * The crossing sequence at boundary b (between tape cells b-1 and b) of a run,
 * given as the list of (state, head position) at each step.
 */
export function crossingSequence(run: { state: string; pos: number }[], b: number): Crossing[] {
  const out: Crossing[] = [];
  for (let k = 1; k < run.length; k++) {
    const a = run[k - 1].pos;
    const c = run[k].pos;
    if (a === b - 1 && c === b) out.push({ step: k, dir: "R", state: run[k].state });
    if (a === b && c === b - 1) out.push({ step: k, dir: "L", state: run[k].state });
  }
  return out;
}
