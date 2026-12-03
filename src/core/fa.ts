// Finite-automaton algorithms: analysis, NFA→DFA, minimization, ε-removal,
// equivalence checking (with counterexamples), FA→regex, FA→grammar, products.

import { layeredLayout } from "./layout";
import { alt, cat, EMPTY, EPSR, printRegex, star, sym, type Regex } from "./regex";
import { inputAlphabet, type Machine, type State, type Transition } from "./types";

// ---------------------------------------------------------------- helpers

/** Replace transitions that read several symbols by chains of single-symbol ones. */
export function splitMultiChar(m: Machine): Machine {
  const states = [...m.states];
  const transitions: Transition[] = [];
  let k = 0;
  for (const t of m.transitions) {
    if (t.read.length <= 1) {
      transitions.push(t);
      continue;
    }
    let prev = t.from;
    const chars = [...t.read];
    chars.forEach((c, i) => {
      let next = t.to;
      if (i < chars.length - 1) {
        next = `${t.id}_s${k++}`;
        const a = states.find((s) => s.id === t.from)!;
        const b = states.find((s) => s.id === t.to)!;
        const f = (i + 1) / chars.length;
        states.push({ id: next, name: `${a.name}·${i + 1}`, x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f + 30 });
      }
      transitions.push({ id: `${t.id}_${i}`, from: prev, to: next, read: c });
      prev = next;
    });
  }
  return { ...m, states, transitions };
}

export type NDelta = Map<string, Map<string, Set<string>>>;

export function nfaDelta(m: Machine): NDelta {
  const d: NDelta = new Map(m.states.map((s) => [s.id, new Map()]));
  for (const t of m.transitions) {
    const row = d.get(t.from)!;
    if (!row.has(t.read)) row.set(t.read, new Set());
    row.get(t.read)!.add(t.to);
  }
  return d;
}

export function epsilonClosure(m: Machine, ids: Iterable<string>, d = nfaDelta(m)): Set<string> {
  const res = new Set(ids);
  const stack = [...res];
  while (stack.length) {
    const s = stack.pop()!;
    for (const t of d.get(s)?.get("") ?? []) {
      if (!res.has(t)) {
        res.add(t);
        stack.push(t);
      }
    }
  }
  return res;
}

// ---------------------------------------------------------------- analysis

export type Issue =
  | { kind: "no-initial" }
  | { kind: "epsilon"; transition: string }
  | { kind: "multi"; transition: string }
  | { kind: "conflict"; state: string; symbol: string; transitions: string[] }
  | { kind: "missing"; state: string; symbol: string }
  | { kind: "unreachable"; state: string }
  | { kind: "no-final" };

export interface Analysis {
  deterministic: boolean;
  complete: boolean;
  alphabet: string[];
  issues: Issue[];
}

export function analyzeFA(m: Machine, alphabet = inputAlphabet(m)): Analysis {
  const issues: Issue[] = [];
  const init = m.states.find((s) => s.initial);
  if (!init) issues.push({ kind: "no-initial" });
  if (m.states.length && !m.states.some((s) => s.final)) issues.push({ kind: "no-final" });
  let deterministic = true;
  let complete = true;
  for (const t of m.transitions) {
    if (t.read === "") {
      issues.push({ kind: "epsilon", transition: t.id });
      deterministic = false;
    } else if (t.read.length > 1) {
      issues.push({ kind: "multi", transition: t.id });
      deterministic = false;
    }
  }
  for (const s of m.states) {
    for (const a of alphabet) {
      const ts = m.transitions.filter((t) => t.from === s.id && t.read === a);
      if (ts.length > 1) {
        deterministic = false;
        issues.push({ kind: "conflict", state: s.id, symbol: a, transitions: ts.map((t) => t.id) });
      }
      if (ts.length === 0) {
        complete = false;
        issues.push({ kind: "missing", state: s.id, symbol: a });
      }
    }
  }
  if (init) {
    const reach = reachable(m, init.id);
    for (const s of m.states) if (!reach.has(s.id)) issues.push({ kind: "unreachable", state: s.id });
  }
  return { deterministic, complete, alphabet, issues };
}

export function reachable(m: Machine, from: string): Set<string> {
  const seen = new Set([from]);
  const stack = [from];
  while (stack.length) {
    const s = stack.pop()!;
    for (const t of m.transitions) {
      if (t.from === s && !seen.has(t.to)) {
        seen.add(t.to);
        stack.push(t.to);
      }
    }
  }
  return seen;
}

// ---------------------------------------------------------------- NFA → DFA

export interface SubsetStep {
  from: string[]; // state names
  symbol: string;
  to: string[];
  isNew: boolean;
}

export interface SubsetResult {
  dfa: Machine;
  steps: SubsetStep[];
  /** DFA state id → names of NFA states it stands for. */
  subsets: Map<string, string[]>;
}

const setName = (names: string[]) => (names.length ? `{${names.join(",")}}` : "∅");

/** Name for a merged block: keep it readable, fall back to a fresh name when long. */
function blockName(names: string[], index: number): string {
  if (names.length === 1) return names[0];
  const joined = setName(names);
  return joined.length <= 14 ? joined : `m${index}`;
}

export function nfaToDfa(input: Machine): SubsetResult {
  const m = splitMultiChar(input);
  const d = nfaDelta(m);
  const names = new Map(m.states.map((s) => [s.id, s.name]));
  const order = new Map(m.states.map((s, i) => [s.id, i]));
  const sortIds = (ids: Iterable<string>) => [...ids].sort((a, b) => order.get(a)! - order.get(b)!);
  const alphabet = inputAlphabet(m);
  const init = m.states.find((s) => s.initial);
  const finals = new Set(m.states.filter((s) => s.final).map((s) => s.id));
  if (!init) throw new Error("The automaton needs an initial state.");

  const key = (ids: string[]) => ids.join("|");
  const startSet = sortIds(epsilonClosure(m, [init.id], d));
  const ids = new Map<string, string>(); // key → dfa id
  const subsets = new Map<string, string[]>();
  const states: State[] = [];
  const transitions: Transition[] = [];
  const steps: SubsetStep[] = [];
  const queue: string[][] = [];

  const intern = (set: string[]): [string, boolean] => {
    const k = key(set);
    if (ids.has(k)) return [ids.get(k)!, false];
    const id = `d${ids.size}`;
    ids.set(k, id);
    subsets.set(id, set.map((s) => names.get(s)!));
    states.push({
      id,
      name: setName(set.map((s) => names.get(s)!)),
      x: 0,
      y: 0,
      initial: ids.size === 1,
      final: set.some((s) => finals.has(s)),
    });
    queue.push(set);
    return [id, true];
  };

  intern(startSet);
  while (queue.length) {
    const set = queue.shift()!;
    const from = ids.get(key(set))!;
    for (const a of alphabet) {
      const move = new Set<string>();
      for (const s of set) for (const t of d.get(s)?.get(a) ?? []) move.add(t);
      const target = sortIds(epsilonClosure(m, move, d));
      const [to, isNew] = intern(target);
      steps.push({ from: set.map((s) => names.get(s)!), symbol: a, to: target.map((s) => names.get(s)!), isNew });
      transitions.push({ id: `dt${transitions.length}`, from, to, read: a });
    }
  }
  return { dfa: layeredLayout({ type: "fa", states, transitions }), steps, subsets };
}

// ---------------------------------------------------------------- DFA utilities

interface DFA {
  states: string[];
  start: string;
  finals: Set<string>;
  delta: Map<string, Map<string, string>>;
  alphabet: string[];
  names: Map<string, string>;
}

/** Interpret a machine as a DFA (determinizing first if needed) and complete it. */
function toDFA(m: Machine, alphabet?: string[]): DFA {
  const a = analyzeFA(m);
  const det = a.deterministic && !a.issues.some((i) => i.kind === "no-initial") ? m : nfaToDfa(m).dfa;
  const sigma = alphabet ?? inputAlphabet(det);
  const init = det.states.find((s) => s.initial);
  if (!init) throw new Error("The automaton needs an initial state.");
  const delta = new Map(det.states.map((s) => [s.id, new Map<string, string>()]));
  for (const t of det.transitions) delta.get(t.from)!.set(t.read, t.to);
  const states = det.states.map((s) => s.id);
  const names = new Map(det.states.map((s) => [s.id, s.name]));
  let trap: string | null = null;
  for (const s of [...states]) {
    for (const c of sigma) {
      if (!delta.get(s)!.has(c)) {
        if (!trap) {
          trap = "__trap";
          states.push(trap);
          names.set(trap, "trap");
          delta.set(trap, new Map(sigma.map((x) => [x, "__trap"])));
        }
        delta.get(s)!.set(c, trap);
      }
    }
  }
  return { states, start: init.id, finals: new Set(det.states.filter((s) => s.final).map((s) => s.id)), delta, alphabet: sigma, names };
}

/** Add an explicit trap state so every state has a move on every symbol. */
export function completeDFA(m: Machine, alphabet = inputAlphabet(m)): Machine {
  const a = analyzeFA(m, alphabet);
  if (!a.deterministic) throw new Error("Make the automaton deterministic first (NFA → DFA).");
  if (a.complete) return m;
  const trap: State = { id: "trap", name: "trap", x: 0, y: 0 };
  const xs = m.states.map((s) => s.x);
  const ys = m.states.map((s) => s.y);
  trap.x = Math.max(...xs) + 140;
  trap.y = (Math.min(...ys) + Math.max(...ys)) / 2 + 120;
  const transitions = [...m.transitions];
  for (const i of a.issues) if (i.kind === "missing") transitions.push({ id: `tr_${i.state}_${i.symbol}`, from: i.state, to: trap.id, read: i.symbol });
  for (const c of alphabet) transitions.push({ id: `tr_trap_${c}`, from: trap.id, to: trap.id, read: c });
  return { ...m, states: [...m.states, trap], transitions };
}

// ---------------------------------------------------------------- minimization

export interface MinimizeResult {
  dfa: Machine;
  /** Partition after each refinement round, as lists of state names. */
  rounds: string[][][];
  removedUnreachable: string[];
}

export function minimizeDFA(m: Machine): MinimizeResult {
  const a = analyzeFA(m);
  if (!a.deterministic) throw new Error("Minimization needs a DFA. Convert NFA → DFA first.");
  const D = toDFA(m);
  // Drop unreachable states.
  const reach = new Set([D.start]);
  const st = [D.start];
  while (st.length) {
    const s = st.pop()!;
    for (const t of D.delta.get(s)!.values()) if (!reach.has(t)) (reach.add(t), st.push(t));
  }
  const removedUnreachable = D.states.filter((s) => !reach.has(s)).map((s) => D.names.get(s)!);
  const Q = D.states.filter((s) => reach.has(s));

  // Moore's partition refinement — easy to show round by round.
  let block = new Map(Q.map((s) => [s, D.finals.has(s) ? 1 : 0]));
  const rounds: string[][][] = [];
  const snapshot = () => {
    const groups = new Map<number, string[]>();
    for (const s of Q) {
      const b = block.get(s)!;
      if (!groups.has(b)) groups.set(b, []);
      groups.get(b)!.push(D.names.get(s)!);
    }
    return [...groups.values()];
  };
  rounds.push(snapshot());
  for (;;) {
    const sig = new Map<string, string>();
    for (const s of Q) sig.set(s, [block.get(s), ...D.alphabet.map((c) => block.get(D.delta.get(s)!.get(c)!))].join(","));
    const ids = new Map<string, number>();
    const next = new Map<string, number>();
    for (const s of Q) {
      const k = sig.get(s)!;
      if (!ids.has(k)) ids.set(k, ids.size);
      next.set(s, ids.get(k)!);
    }
    const changed = new Set(next.values()).size !== new Set(block.values()).size;
    block = next;
    if (!changed) break;
    rounds.push(snapshot());
  }

  const groups = new Map<number, string[]>();
  for (const s of Q) {
    const b = block.get(s)!;
    if (!groups.has(b)) groups.set(b, []);
    groups.get(b)!.push(s);
  }
  const blockId = (b: number) => `m${b}`;
  const orig = new Map(m.states.map((s) => [s.id, s]));
  const states: State[] = [...groups.entries()].map(([b, members]) => {
    const pos = members.map((s) => orig.get(s)).filter(Boolean) as State[];
    return {
      id: blockId(b),
      name: blockName(members.map((s) => D.names.get(s)!), b),
      x: pos.length ? pos.reduce((acc, s) => acc + s.x, 0) / pos.length : 0,
      y: pos.length ? pos.reduce((acc, s) => acc + s.y, 0) / pos.length : 0,
      initial: members.includes(D.start),
      final: members.some((s) => D.finals.has(s)),
    };
  });
  const transitions: Transition[] = [];
  for (const [b, members] of groups) {
    const rep = members[0];
    for (const c of D.alphabet) {
      transitions.push({ id: `mt${transitions.length}`, from: blockId(b), to: blockId(block.get(D.delta.get(rep)!.get(c)!)!), read: c });
    }
  }
  return { dfa: layeredLayout({ type: "fa", states, transitions }), rounds, removedUnreachable };
}

// ---------------------------------------------------------------- ε-removal

export function removeEpsilon(input: Machine): Machine {
  const m = splitMultiChar(input);
  const d = nfaDelta(m);
  const alphabet = inputAlphabet(m);
  const transitions: Transition[] = [];
  const finals = new Set(m.states.filter((s) => s.final).map((s) => s.id));
  const states = m.states.map((s) => {
    const cl = epsilonClosure(m, [s.id], d);
    return { ...s, final: [...cl].some((x) => finals.has(x)) };
  });
  for (const s of m.states) {
    const cl = epsilonClosure(m, [s.id], d);
    for (const a of alphabet) {
      const targets = new Set<string>();
      for (const p of cl) for (const q of d.get(p)?.get(a) ?? []) for (const r of epsilonClosure(m, [q], d)) targets.add(r);
      for (const t of targets) transitions.push({ id: `ne${transitions.length}`, from: s.id, to: t, read: a });
    }
  }
  return { ...m, states, transitions };
}

// ---------------------------------------------------------------- equivalence

export type Equivalence =
  | { equal: true }
  | { equal: false; witness: string; acceptedBy: "first" | "second" };

/** Product-construction BFS; returns the shortest string the two machines disagree on. */
export function compareFA(m1: Machine, m2: Machine): Equivalence {
  const sigma = [...new Set([...inputAlphabet(splitMultiChar(m1)), ...inputAlphabet(splitMultiChar(m2))])].sort();
  const A = toDFA(m1, sigma);
  const B = toDFA(m2, sigma);
  const start = `${A.start}#${B.start}`;
  const prev = new Map<string, [string, string] | null>([[start, null]]);
  const queue = [[A.start, B.start]];
  while (queue.length) {
    const [p, q] = queue.shift()!;
    const k = `${p}#${q}`;
    if (A.finals.has(p) !== B.finals.has(q)) {
      let w = "";
      for (let x: string = k; prev.get(x); x = prev.get(x)![0]) w = prev.get(x)![1] + w;
      return { equal: false, witness: w, acceptedBy: A.finals.has(p) ? "first" : "second" };
    }
    for (const c of sigma) {
      const np = A.delta.get(p)!.get(c)!;
      const nq = B.delta.get(q)!.get(c)!;
      const nk = `${np}#${nq}`;
      if (!prev.has(nk)) {
        prev.set(nk, [k, c]);
        queue.push([np, nq]);
      }
    }
  }
  return { equal: true };
}

// ---------------------------------------------------------------- products & complement

export function complementFA(m: Machine, alphabet?: string[]): Machine {
  const D = toDFA(m, alphabet);
  return fromDFA(D, (s) => !D.finals.has(s));
}

export function productFA(m1: Machine, m2: Machine, op: "and" | "or" | "diff"): Machine {
  const sigma = [...new Set([...inputAlphabet(splitMultiChar(m1)), ...inputAlphabet(splitMultiChar(m2))])].sort();
  const A = toDFA(m1, sigma);
  const B = toDFA(m2, sigma);
  const states: State[] = [];
  const transitions: Transition[] = [];
  const idOf = new Map<string, string>();
  const queue: [string, string][] = [];
  const intern = (p: string, q: string) => {
    const k = `${p}#${q}`;
    if (idOf.has(k)) return idOf.get(k)!;
    const id = `p${idOf.size}`;
    idOf.set(k, id);
    const fa = A.finals.has(p);
    const fb = B.finals.has(q);
    states.push({
      id,
      name: `(${A.names.get(p)},${B.names.get(q)})`,
      x: 0,
      y: 0,
      initial: idOf.size === 1,
      final: op === "and" ? fa && fb : op === "or" ? fa || fb : fa && !fb,
    });
    queue.push([p, q]);
    return id;
  };
  intern(A.start, B.start);
  while (queue.length) {
    const [p, q] = queue.shift()!;
    const from = idOf.get(`${p}#${q}`)!;
    for (const c of sigma) {
      const to = intern(A.delta.get(p)!.get(c)!, B.delta.get(q)!.get(c)!);
      transitions.push({ id: `pt${transitions.length}`, from, to, read: c });
    }
  }
  return layeredLayout({ type: "fa", states, transitions });
}

function fromDFA(D: DFA, isFinal: (s: string) => boolean): Machine {
  const states: State[] = D.states.map((s) => ({ id: s, name: D.names.get(s)!, x: 0, y: 0, initial: s === D.start, final: isFinal(s) }));
  const transitions: Transition[] = [];
  for (const s of D.states) for (const c of D.alphabet) transitions.push({ id: `ct${transitions.length}`, from: s, to: D.delta.get(s)!.get(c)!, read: c });
  return layeredLayout({ type: "fa", states, transitions });
}

// ---------------------------------------------------------------- FA → regex

export interface EliminationStep {
  eliminated: string;
  /** Snapshot of the generalized transition graph after this step (from→to: regex). */
  edges: { from: string; to: string; regex: string }[];
}

export interface FaToRegexResult {
  regex: Regex;
  text: string;
  steps: EliminationStep[];
}

/** State elimination on a generalized NFA with fresh start/accept states. */
export function faToRegex(m: Machine): FaToRegexResult {
  const init = m.states.find((s) => s.initial);
  if (!init) throw new Error("The automaton needs an initial state.");
  const S = "__S";
  const F = "__F";
  const names = new Map(m.states.map((s) => [s.id, s.name]));
  names.set(S, "start");
  names.set(F, "accept");
  const R = new Map<string, Regex>(); // "p>q" → regex
  const get = (p: string, q: string) => R.get(`${p}>${q}`) ?? EMPTY;
  const put = (p: string, q: string, r: Regex) => R.set(`${p}>${q}`, r);
  const strToRegex = (s: string): Regex => (s === "" ? EPSR : [...s].map(sym).reduce(cat));
  for (const t of m.transitions) put(t.from, t.to, alt(get(t.from, t.to), strToRegex(t.read)));
  put(S, init.id, EPSR);
  for (const s of m.states) if (s.final) put(s.id, F, alt(get(s.id, F), EPSR));

  // Eliminate states with the fewest in×out edges first: keeps the result short.
  let remaining = m.states.map((s) => s.id);
  const all = () => [S, ...remaining, F];
  const steps: EliminationStep[] = [];
  while (remaining.length) {
    const cost = (k: string) => {
      const ins = all().filter((p) => p !== k && get(p, k).k !== "empty").length;
      const outs = all().filter((q) => q !== k && get(k, q).k !== "empty").length;
      return ins * outs;
    };
    const k = remaining.reduce((best, s) => (cost(s) < cost(best) ? s : best));
    remaining = remaining.filter((s) => s !== k);
    const loop = star(get(k, k));
    for (const p of all()) {
      if (get(p, k).k === "empty") continue;
      for (const q of all()) {
        if (get(k, q).k === "empty") continue;
        put(p, q, alt(get(p, q), cat(cat(get(p, k), loop), get(k, q))));
      }
    }
    for (const key of [...R.keys()]) {
      const [p, q] = key.split(">");
      if (p === k || q === k) R.delete(key);
    }
    steps.push({
      eliminated: names.get(k)!,
      edges: [...R.entries()]
        .filter(([, r]) => r.k !== "empty")
        .map(([key, r]) => {
          const [p, q] = key.split(">");
          return { from: names.get(p)!, to: names.get(q)!, regex: printRegex(r) };
        }),
    });
  }
  const regex = get(S, F);
  return { regex, text: printRegex(regex), steps };
}

// ---------------------------------------------------------------- FA → grammar

/** Right-linear grammar: one variable per state, S for the initial state. */
export function faToGrammar(m: Machine): string {
  const init = m.states.find((s) => s.initial);
  if (!init) throw new Error("The automaton needs an initial state.");
  const letters = "SABCDEFGHIJKLMNOPQRTUVWXYZ";
  const others = m.states.filter((s) => s !== init);
  const v = new Map<string, string>([[init.id, "S"]]);
  others.forEach((s, i) => v.set(s.id, i + 1 < letters.length ? letters[i + 1] : `X${i}`));
  const lines: string[] = [];
  for (const s of [init, ...others]) {
    const rhs = m.transitions.filter((t) => t.from === s.id).map((t) => `${t.read}${v.get(t.to)}`);
    if (s.final) rhs.push("ε");
    if (rhs.length) lines.push(`${v.get(s.id)} -> ${rhs.join(" | ")}`);
  }
  return lines.join("\n");
}
