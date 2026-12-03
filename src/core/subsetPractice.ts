// Interactive subset construction: the student computes each DFA transition
// (which NFA states are reachable from a subset on a symbol, ε-moves included)
// and then picks the accepting DFA states. Every answer is checked, and a wrong
// one is explained state by state ("q2 is missing: q1 --b--> q2").

import { epsilonClosure, nfaDelta, splitMultiChar } from "./fa";
import { layeredLayout } from "./layout";
import { inputAlphabet, type Machine, type State, type Transition } from "./types";

export interface PracticeProgress {
  /** Discovered DFA states, each a sorted list of NFA state ids. Row 0 is the start state. */
  rows: string[][];
  /** "row|symbol" → target row, for cells the student has answered correctly. */
  cells: Record<string, number>;
  /** Set once the accepting states have been picked correctly. */
  finalsDone: boolean;
  mistakes: number;
}

export interface PracticeSetup {
  nfa: Machine; // multi-character transitions already split
  alphabet: string[];
  names: Map<string, string>;
  order: string[]; // NFA state ids in display order
}

export function practiceSetup(input: Machine): PracticeSetup {
  const nfa = splitMultiChar(input);
  if (!nfa.states.some((s) => s.initial)) throw new Error("The automaton needs an initial state.");
  return { nfa, alphabet: inputAlphabet(nfa), names: new Map(nfa.states.map((s) => [s.id, s.name])), order: nfa.states.map((s) => s.id) };
}

const sortBy = (order: string[], ids: Iterable<string>) => [...ids].sort((a, b) => order.indexOf(a) - order.indexOf(b));

export function startProgress(s: PracticeSetup): PracticeProgress {
  const init = s.nfa.states.find((x) => x.initial)!;
  return { rows: [sortBy(s.order, epsilonClosure(s.nfa, [init.id]))], cells: {}, finalsDone: false, mistakes: 0 };
}

export const subsetName = (s: PracticeSetup, ids: string[]) => (ids.length ? `{${ids.map((i) => s.names.get(i)).join(",")}}` : "∅");

/** The correct answer for a cell: the ε-closure of everything reachable on `a`. */
export function expectedTarget(s: PracticeSetup, set: string[], a: string): string[] {
  const d = nfaDelta(s.nfa);
  const move = new Set<string>();
  for (const q of set) for (const t of d.get(q)?.get(a) ?? []) move.add(t);
  return sortBy(s.order, epsilonClosure(s.nfa, move, d));
}

/** How state q is reached from `set` on `a`, as "p --a--> r --ε--> q". */
export function reachPath(s: PracticeSetup, set: string[], a: string, q: string): string | null {
  const d = nfaDelta(s.nfa);
  const n = (id: string) => s.names.get(id)!;
  for (const p of set)
    for (const r of d.get(p)?.get(a) ?? []) {
      if (r === q) return `${n(p)} --${a}--> ${n(q)}`;
      // BFS over ε-moves from r to q, keeping the path.
      const prev = new Map<string, string>([[r, ""]]);
      const queue = [r];
      while (queue.length) {
        const x = queue.shift()!;
        for (const y of d.get(x)?.get("") ?? [])
          if (!prev.has(y)) {
            prev.set(y, x);
            if (y === q) {
              const chain: string[] = [q];
              for (let z = x; z; z = prev.get(z)!) chain.unshift(z);
              return `${n(p)} --${a}--> ${chain.map(n).join(" --ε--> ")}`;
            }
            queue.push(y);
          }
      }
    }
  return null;
}

export type CellCheck = { ok: true; isNew: boolean; row: number } | { ok: false; missing: { state: string; how: string }[]; extra: string[] };

export function checkCell(s: PracticeSetup, p: PracticeProgress, row: number, a: string, answer: string[]): { result: CellCheck; progress: PracticeProgress } {
  const want = expectedTarget(s, p.rows[row], a);
  const got = new Set(answer);
  const missing = want.filter((q) => !got.has(q)).map((q) => ({ state: q, how: reachPath(s, p.rows[row], a, q) ?? "" }));
  const extra = sortBy(s.order, [...got].filter((q) => !want.includes(q)));
  if (missing.length || extra.length) return { result: { ok: false, missing, extra }, progress: { ...p, mistakes: p.mistakes + 1 } };
  const key = want.join("|");
  let target = p.rows.findIndex((r) => r.join("|") === key);
  const isNew = target < 0;
  const rows = isNew ? [...p.rows, want] : p.rows;
  if (isNew) target = rows.length - 1;
  return { result: { ok: true, isNew, row: target }, progress: { ...p, rows, cells: { ...p.cells, [`${row}|${a}`]: target } } };
}

export const tableComplete = (s: PracticeSetup, p: PracticeProgress) => p.rows.every((_, i) => s.alphabet.every((a) => `${i}|${a}` in p.cells));

/** Rows that should be accepting: those containing an NFA final state. */
export function expectedFinals(s: PracticeSetup, p: PracticeProgress): Set<number> {
  const finals = new Set(s.nfa.states.filter((x) => x.final).map((x) => x.id));
  return new Set(p.rows.flatMap((r, i) => (r.some((q) => finals.has(q)) ? [i] : [])));
}

export function checkFinals(s: PracticeSetup, p: PracticeProgress, picked: Set<number>): { ok: boolean; wrong: number[]; progress: PracticeProgress } {
  const want = expectedFinals(s, p);
  const wrong = p.rows.map((_, i) => i).filter((i) => want.has(i) !== picked.has(i));
  return wrong.length ? { ok: false, wrong, progress: { ...p, mistakes: p.mistakes + 1 } } : { ok: true, wrong, progress: { ...p, finalsDone: true } };
}

/** The DFA built so far (accepting states only once they've been confirmed). */
export function partialDfa(s: PracticeSetup, p: PracticeProgress): Machine {
  const finals = p.finalsDone ? expectedFinals(s, p) : new Set<number>();
  const states: State[] = p.rows.map((r, i) => ({ id: `r${i}`, name: subsetName(s, r), x: 0, y: 0, initial: i === 0 || undefined, final: finals.has(i) || undefined }));
  const transitions: Transition[] = Object.entries(p.cells).map(([k, to]) => {
    const [row, a] = [k.slice(0, k.indexOf("|")), k.slice(k.indexOf("|") + 1)];
    return { id: `c${row}_${a}`, from: `r${row}`, to: `r${to}`, read: a };
  });
  return layeredLayout({ type: "fa", states, transitions });
}
