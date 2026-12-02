// PDA → CFG by the classic "triple" construction: a variable [p X q] derives
// exactly the strings that take the PDA from state p with X on top of the stack
// to state q with X popped (and nothing below it touched).
//
// JFLAP only converts PDAs that are already in a special form (one final state,
// every transition pops one symbol and pushes zero or two). Here the machine is
// normalized automatically first, so any PDA built in the editor works:
//   1. a fresh bottom marker $ is pushed under the initial stack,
//   2. transitions that pop nothing are expanded into "pop X, push X back" for every X,
//   3. multi-character reads / pops are split into chains of single steps,
//   4. acceptance (final state or empty stack) is turned into "pop everything".

import { printGrammar, removeUseless, type Grammar, type Production } from "./grammar";
import type { PdaAcceptance } from "./sim";
import type { Machine } from "./types";

interface Step {
  from: string;
  to: string;
  read: string; // "" or one character
  pop: string; // exactly one stack symbol
  push: string; // top first
}

export interface PdaToCfgResult {
  grammar: Grammar;
  text: string;
  /** Variable name → the triple it stands for, e.g. A = [q0 Z q1]. */
  legend: { name: string; triple: string }[];
  /** What the normalization added, for the explanation shown to the student. */
  notes: string[];
  rulesBefore: number;
}

const MAX_RULES = 60000;

export function pdaToGrammar(m: Machine, acceptance: PdaAcceptance = "final", initialStack = "Z"): PdaToCfgResult {
  if (m.type !== "pda") throw new Error("Only pushdown automata can be converted this way.");
  const init = m.states.find((s) => s.initial);
  if (!init) throw new Error("The PDA needs an initial state.");
  for (const t of m.transitions) if (/[A-Z]/.test(t.read)) throw new Error(`Input symbols must not be uppercase letters (they would look like grammar variables): "${t.read}".`);

  const name = new Map(m.states.map((s) => [s.id, s.name]));
  const gamma = new Set<string>(initialStack.split(""));
  for (const t of m.transitions) for (const c of (t.pop ?? "") + (t.push ?? "")) gamma.add(c);
  const BOTTOM = ["$", "#", "⊥", "%", "&"].find((c) => !gamma.has(c))!;
  const stackSyms = [...gamma, BOTTOM];

  const states = new Set<string>(m.states.map((s) => s.id));
  let fresh = 0;
  const newState = (label: string) => {
    const id = `__${label}${fresh++}`;
    states.add(id);
    name.set(id, label === "t" ? `t${fresh}` : label);
    return id;
  };

  const steps: Step[] = [];
  const START = newState("s");
  name.set(START, "s");
  steps.push({ from: START, to: init.id, read: "", pop: BOTTOM, push: initialStack + BOTTOM });

  for (const t of m.transitions) {
    const read = t.read;
    const pops = t.pop ? [t.pop] : stackSyms.map((x) => x); // pop nothing = pop any X, push it back
    for (const p of pops) {
      const push = (t.push ?? "") + (t.pop ? "" : p);
      // Chain: step k reads read[k] (if any) and pops p[k]; when the read is
      // longer than the pop, the extra steps pop any X and push it straight back.
      const n = Math.max(read.length, p.length, 1);
      const chain = (k: number, from: string): void => {
        const last = k === n - 1;
        const to = last ? t.to : newState("t");
        const r = read[k] ?? "";
        if (k < p.length) {
          steps.push({ from, to, read: r, pop: p[k], push: last ? push : "" });
          if (!last) chain(k + 1, to);
        } else {
          // Pop already done: peek by popping X and pushing it back.
          for (const x of stackSyms) steps.push({ from, to, read: r, pop: x, push: last ? push + x : x });
          if (!last) chain(k + 1, to);
        }
      };
      chain(0, t.from);
    }
  }

  const notes: string[] = [`Added a new start state s that puts the bottom marker ${BOTTOM} under ${initialStack}.`];
  const END = newState("e");
  name.set(END, "e");
  if (acceptance !== "empty") {
    for (const f of m.states.filter((s) => s.final)) for (const x of stackSyms) steps.push({ from: f.id, to: END, read: "", pop: x, push: "" });
    notes.push("From each final state, a new state e empties the stack, so acceptance by final state becomes acceptance by empty stack.");
  }
  if (acceptance !== "final") {
    for (const s of m.states) steps.push({ from: s.id, to: END, read: "", pop: BOTTOM, push: "" });
    notes.push(`The original machine's stack is empty when only ${BOTTOM} is left, so popping ${BOTTOM} moves to the end state e.`);
  }
  for (const x of stackSyms) steps.push({ from: END, to: END, read: "", pop: x, push: "" });
  if (m.transitions.some((t) => !t.pop)) notes.push("Transitions that pop nothing were replaced by one transition per stack symbol X that pops X and pushes it back.");
  if (m.transitions.some((t) => t.read.length > 1 || (t.pop ?? "").length > 1)) notes.push("Transitions that read or pop several symbols were split into chains of single steps.");

  const Q = [...states];
  const estimate = steps.reduce((acc, s) => acc + Q.length ** Math.max(s.push.length, 1), 0) + Q.length;
  if (estimate > MAX_RULES)
    throw new Error(`This PDA would produce about ${estimate.toLocaleString()} rules before simplification. Try a machine with fewer states or shorter pushes.`);

  const triple = (p: string, x: string, q: string) => `[${p}|${x}|${q}]`;
  const productions: Production[] = [];
  const START_VAR = "§S";
  for (const q of Q) productions.push({ lhs: START_VAR, rhs: [triple(START, BOTTOM, q)] });
  for (const s of steps) {
    const terminal = s.read ? [s.read] : [];
    const k = s.push.length;
    if (k === 0) {
      productions.push({ lhs: triple(s.from, s.pop, s.to), rhs: terminal });
      continue;
    }
    // Every sequence of intermediate states q1..qk.
    const seq: string[] = [];
    const rec = (i: number) => {
      if (i === k) {
        const rhs = s.push.split("").map((y, j) => triple(j === 0 ? s.to : seq[j - 1], y, seq[j]));
        productions.push({ lhs: triple(s.from, s.pop, seq[k - 1]), rhs: [...terminal, ...rhs] });
        return;
      }
      for (const q of Q) {
        seq[i] = q;
        rec(i + 1);
      }
    };
    rec(0);
  }
  const rulesBefore = productions.length;

  // removeUseless works on any symbol for which isVar() is true; the raw names
  // here start with "[" or "§", so rename to placeholders first.
  const rawVars = [...new Set(productions.flatMap((p) => [p.lhs, ...p.rhs.filter((s) => s.startsWith("[") || s === START_VAR)]))];
  const tmp = new Map(rawVars.map((v, i) => [v, v === START_VAR ? "V" : `V${i + 1}`]));
  const isRaw = (s: string) => tmp.has(s);
  const g1 = removeUseless({
    start: "V",
    productions: productions.map((p) => ({ lhs: tmp.get(p.lhs)!, rhs: p.rhs.map((s) => (isRaw(s) ? tmp.get(s)! : s)) })),
  });
  const back = new Map([...tmp].map(([k, v]) => [v, k]));
  const inlined = inlineSingleRules(g1);
  if (inlined !== g1)
    notes.push("Variables with a single rule were substituted into the rules that use them, to make the grammar shorter.");

  // Final, readable names: S for the start, then A, B, C, … (skipping S), then A1, B1, …
  const letters = "ABCDEFGHIJKLMNOPQRTUVWXYZ".split("");
  const pretty = new Map<string, string>([["V", "S"]]);
  let next = 0;
  const nameFor = (v: string) => {
    if (!pretty.has(v)) {
      const i = next++;
      pretty.set(v, letters[i % letters.length] + (i >= letters.length ? String(Math.floor(i / letters.length)) : ""));
    }
    return pretty.get(v)!;
  };
  const seen = new Set<string>();
  const finalProds: Production[] = [];
  // Name variables in order of first appearance (breadth-first from S) so the grammar reads top-down.
  const byLhs = new Map<string, Production[]>();
  for (const p of inlined.productions) byLhs.set(p.lhs, [...(byLhs.get(p.lhs) ?? []), p]);
  const queue = ["V"];
  const visited = new Set(queue);
  while (queue.length) {
    const v = queue.shift()!;
    for (const p of byLhs.get(v) ?? []) {
      const rhs = p.rhs.map((s) => {
        if (!back.has(s)) return s;
        if (!visited.has(s)) (visited.add(s), queue.push(s));
        return nameFor(s);
      });
      const lhs = nameFor(v);
      const key = lhs + "→" + rhs.join(" ");
      if (!seen.has(key)) (seen.add(key), finalProds.push({ lhs, rhs }));
    }
  }

  const grammar: Grammar = { start: "S", productions: finalProds };
  if (!finalProds.length) notes.push("The PDA accepts no strings, so the grammar has no rules.");
  const show = (raw: string) => {
    if (raw === START_VAR) return "start";
    const [p, x, q] = raw.slice(1, -1).split("|");
    return `[${name.get(p)} ${x} ${name.get(q)}]`;
  };
  const legend = [...pretty]
    .map(([v, n]) => ({ name: n, triple: show(back.get(v)!) }))
    .filter((l) => l.triple !== "start");
  return { grammar, text: printGrammar(grammar) || "S -> S", legend, notes, rulesBefore };
}

/** Repeatedly replace a (non-start) variable that has exactly one, non-recursive rule by that rule's right side. */
function inlineSingleRules(g: Grammar): Grammar {
  let ps = g.productions;
  for (;;) {
    const count = new Map<string, number>();
    for (const p of ps) count.set(p.lhs, (count.get(p.lhs) ?? 0) + 1);
    const target = ps.find((p) => p.lhs !== g.start && count.get(p.lhs) === 1 && !p.rhs.includes(p.lhs));
    if (!target) break;
    const v = target.lhs;
    ps = ps.filter((p) => p !== target).map((p) => ({ lhs: p.lhs, rhs: p.rhs.flatMap((s) => (s === v ? target.rhs : [s])) }));
  }
  // S → X as the only start rule, with X used nowhere else: let S take over X's rules.
  const startRules = ps.filter((p) => p.lhs === g.start);
  if (startRules.length === 1 && startRules[0].rhs.length === 1) {
    const x = startRules[0].rhs[0];
    const usedElsewhere = ps.some((p) => p !== startRules[0] && p.rhs.includes(x));
    if (x !== g.start && /^V\d/.test(x) && !usedElsewhere)
      ps = ps.filter((p) => p !== startRules[0]).map((p) => (p.lhs === x ? { lhs: g.start, rhs: p.rhs } : p));
  }
  // Drop duplicates that substitution may have created.
  const seen = new Set<string>();
  ps = ps.filter((p) => {
    const k = p.lhs + "→" + p.rhs.join(" ");
    return seen.has(k) ? false : (seen.add(k), true);
  });
  return ps.length === g.productions.length && ps.every((p, i) => p === g.productions[i]) ? g : { start: g.start, productions: ps };
}
