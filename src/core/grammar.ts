// Context-free grammars: parsing, classification, CNF conversion, CYK parsing
// with parse trees, FIRST/FOLLOW and LL(1) tables, and CFG → PDA.
//
// Text format, one rule per line:   S -> a S b | ε
// Variables are uppercase letters (optionally followed by digits or '), terminals
// are everything else. Spaces between symbols are optional. "ε", "λ" or "!" = empty.

import { layeredLayout } from "./layout";
import type { Machine, Transition } from "./types";

export type Sym = string;
export interface Production {
  lhs: Sym;
  rhs: Sym[];
}
export interface Grammar {
  start: Sym;
  productions: Production[];
}

export class GrammarError extends Error {
  constructor(msg: string, public line: number) {
    super(msg);
  }
}

export const isVar = (s: Sym) => /^[A-Z]/.test(s);
const EPS_TOKENS = new Set(["ε", "λ", "!"]);

function tokenize(rhs: string): Sym[] {
  const out: Sym[] = [];
  const s = rhs.trim();
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (/\s/.test(c)) {
      i++;
      continue;
    }
    if (/[A-Z]/.test(c)) {
      let j = i + 1;
      while (j < s.length && /[0-9']/.test(s[j])) j++;
      out.push(s.slice(i, j));
      i = j;
      continue;
    }
    if (EPS_TOKENS.has(c)) {
      i++;
      continue;
    }
    out.push(c);
    i++;
  }
  return out;
}

export function parseGrammar(text: string): Grammar {
  const productions: Production[] = [];
  let start: Sym | null = null;
  text.split(/\r?\n/).forEach((raw, idx) => {
    const line = raw.replace(/#.*$/, "").trim();
    if (!line) return;
    const m = line.match(/^([A-Z][0-9']*)\s*(->|→|::=|=)\s*(.*)$/);
    if (!m) throw new GrammarError(`Line ${idx + 1}: expected "A -> ..."`, idx + 1);
    const lhs = m[1];
    if (!start) start = lhs;
    for (const alt of m[3].split("|")) productions.push({ lhs, rhs: tokenize(alt) });
  });
  if (!start) throw new GrammarError("The grammar is empty", 0);
  return { start, productions };
}

export const showRhs = (rhs: Sym[]) => (rhs.length ? rhs.join("") : "ε");

export function printGrammar(g: Grammar): string {
  const byLhs = new Map<Sym, Sym[][]>();
  const order = [g.start, ...new Set(g.productions.map((p) => p.lhs).filter((x) => x !== g.start))];
  for (const p of g.productions) {
    if (!byLhs.has(p.lhs)) byLhs.set(p.lhs, []);
    byLhs.get(p.lhs)!.push(p.rhs);
  }
  return order
    .filter((v) => byLhs.has(v))
    .map((v) => `${v} -> ${byLhs.get(v)!.map((r) => (r.length ? r.join(" ") : "ε")).join(" | ")}`)
    .join("\n");
}

export const variables = (g: Grammar) => [...new Set([g.start, ...g.productions.flatMap((p) => [p.lhs, ...p.rhs.filter(isVar)])])];
export const terminals = (g: Grammar) => [...new Set(g.productions.flatMap((p) => p.rhs.filter((s) => !isVar(s))))].sort();

export type GrammarClass = "right-linear" | "left-linear" | "context-free";
export function classify(g: Grammar): GrammarClass {
  const right = g.productions.every((p) => p.rhs.filter(isVar).length === 0 || (p.rhs.filter(isVar).length === 1 && isVar(p.rhs[p.rhs.length - 1])));
  if (right) return "right-linear";
  const left = g.productions.every((p) => p.rhs.filter(isVar).length === 0 || (p.rhs.filter(isVar).length === 1 && isVar(p.rhs[0])));
  return left ? "left-linear" : "context-free";
}

// ---------------------------------------------------------------- CNF

export interface CnfResult {
  grammar: Grammar;
  log: { title: string; grammar: string }[];
}

function freshVar(used: Set<Sym>, base = "X"): Sym {
  for (let i = 0; ; i++) {
    const v = i === 0 && base !== "X" ? base : `${base}${i}`;
    if (!used.has(v)) {
      used.add(v);
      return v;
    }
  }
}

const dedupe = (ps: Production[]) => {
  const seen = new Set<string>();
  return ps.filter((p) => {
    const k = `${p.lhs}->${p.rhs.join(" ")}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
};

export function nullableVars(g: Grammar): Set<Sym> {
  const n = new Set<Sym>();
  let changed = true;
  while (changed) {
    changed = false;
    for (const p of g.productions) if (!n.has(p.lhs) && p.rhs.every((s) => n.has(s))) (n.add(p.lhs), (changed = true));
  }
  return n;
}

/** Remove useless symbols: non-generating, then unreachable. */
export function removeUseless(g: Grammar): Grammar {
  const gen = new Set<Sym>();
  let changed = true;
  while (changed) {
    changed = false;
    for (const p of g.productions) if (!gen.has(p.lhs) && p.rhs.every((s) => !isVar(s) || gen.has(s))) (gen.add(p.lhs), (changed = true));
  }
  let ps = g.productions.filter((p) => gen.has(p.lhs) && p.rhs.every((s) => !isVar(s) || gen.has(s)));
  const reach = new Set([g.start]);
  changed = true;
  while (changed) {
    changed = false;
    for (const p of ps) if (reach.has(p.lhs)) for (const s of p.rhs) if (isVar(s) && !reach.has(s)) (reach.add(s), (changed = true));
  }
  ps = ps.filter((p) => reach.has(p.lhs));
  return { start: g.start, productions: ps };
}

export function toCNF(g0: Grammar): CnfResult {
  const log: CnfResult["log"] = [];
  const used = new Set(variables(g0));
  let g: Grammar = { start: g0.start, productions: dedupe(g0.productions) };

  // 1. New start symbol if the start appears on a right-hand side.
  if (g.productions.some((p) => p.rhs.includes(g.start))) {
    const s0 = freshVar(used, "S0");
    g = { start: s0, productions: [{ lhs: s0, rhs: [g.start] }, ...g.productions] };
    log.push({ title: "Add a new start variable", grammar: printGrammar(g) });
  }

  // 2. Remove ε-productions.
  const nullable = nullableVars(g);
  if (g.productions.some((p) => p.rhs.length === 0)) {
    const ps: Production[] = [];
    for (const p of g.productions) {
      const idx = p.rhs.map((s, i) => (nullable.has(s) ? i : -1)).filter((i) => i >= 0);
      for (let mask = 0; mask < 1 << idx.length; mask++) {
        const drop = new Set(idx.filter((_, b) => mask & (1 << b)));
        const rhs = p.rhs.filter((_, i) => !drop.has(i));
        if (rhs.length || p.lhs === g.start) ps.push({ lhs: p.lhs, rhs });
      }
    }
    g = { start: g.start, productions: dedupe(ps.filter((p) => p.rhs.length || p.lhs === g.start)) };
    if (!nullable.has(g.start)) g.productions = g.productions.filter((p) => p.rhs.length);
    log.push({ title: "Remove ε-productions", grammar: printGrammar(g) });
  }

  // 3. Remove unit productions A -> B.
  if (g.productions.some((p) => p.rhs.length === 1 && isVar(p.rhs[0]))) {
    const vars = variables(g);
    const unit = new Map(vars.map((v) => [v, new Set([v])]));
    let changed = true;
    while (changed) {
      changed = false;
      for (const p of g.productions) {
        if (p.rhs.length === 1 && isVar(p.rhs[0])) {
          for (const v of vars) {
            const set = unit.get(v)!;
            if (set.has(p.lhs) && !set.has(p.rhs[0])) (set.add(p.rhs[0]), (changed = true));
          }
        }
      }
    }
    const ps: Production[] = [];
    for (const v of vars) for (const b of unit.get(v)!) for (const p of g.productions) if (p.lhs === b && !(p.rhs.length === 1 && isVar(p.rhs[0]))) ps.push({ lhs: v, rhs: p.rhs });
    g = { start: g.start, productions: dedupe(ps) };
    log.push({ title: "Remove unit productions", grammar: printGrammar(g) });
  }

  // 4. Remove useless symbols.
  const before = g.productions.length;
  g = removeUseless(g);
  if (g.productions.length !== before) log.push({ title: "Remove useless symbols", grammar: printGrammar(g) });

  // 5. Replace terminals in long rules, then break long rules into pairs.
  const termVar = new Map<Sym, Sym>();
  let ps: Production[] = [];
  for (const p of g.productions) {
    if (p.rhs.length >= 2) {
      const rhs = p.rhs.map((s) => {
        if (isVar(s)) return s;
        if (!termVar.has(s)) termVar.set(s, freshVar(used, "T"));
        return termVar.get(s)!;
      });
      ps.push({ lhs: p.lhs, rhs });
    } else ps.push(p);
  }
  for (const [t, v] of termVar) ps.push({ lhs: v, rhs: [t] });
  if (termVar.size) log.push({ title: "Replace terminals in long rules", grammar: printGrammar({ start: g.start, productions: ps }) });
  const out: Production[] = [];
  let broke = false;
  for (const p of ps) {
    if (p.rhs.length <= 2) {
      out.push(p);
      continue;
    }
    broke = true;
    let lhs = p.lhs;
    for (let i = 0; i < p.rhs.length - 2; i++) {
      const v = freshVar(used, "X");
      out.push({ lhs, rhs: [p.rhs[i], v] });
      lhs = v;
    }
    out.push({ lhs, rhs: p.rhs.slice(-2) });
  }
  ps = out;
  g = { start: g.start, productions: dedupe(ps) };
  if (broke) log.push({ title: "Break long rules into pairs", grammar: printGrammar(g) });
  return { grammar: g, log };
}

// ---------------------------------------------------------------- CYK

export interface ParseTree {
  sym: Sym;
  children: ParseTree[];
}

export interface CykResult {
  accepted: boolean;
  /** table[i][j] = variables deriving w[i..i+j] (length j+1). */
  table: Sym[][][];
  tree: ParseTree | null;
  cnf: Grammar;
}

export function cyk(g: Grammar, w: string): CykResult {
  const cnf = toCNF(g).grammar;
  const n = w.length;
  if (n === 0) {
    const ok = cnf.productions.some((p) => p.lhs === cnf.start && p.rhs.length === 0);
    return { accepted: ok, table: [], tree: ok ? { sym: cnf.start, children: [{ sym: "ε", children: [] }] } : null, cnf };
  }
  const table: Sym[][][] = Array.from({ length: n }, () => Array.from({ length: n }, () => []));
  type Back = { split: number; b: Sym; c: Sym } | { term: Sym };
  const back = new Map<string, Back>();
  for (let i = 0; i < n; i++) {
    for (const p of cnf.productions) {
      if (p.rhs.length === 1 && p.rhs[0] === w[i] && !table[i][0].includes(p.lhs)) {
        table[i][0].push(p.lhs);
        back.set(`${i},0,${p.lhs}`, { term: w[i] });
      }
    }
  }
  for (let len = 2; len <= n; len++) {
    for (let i = 0; i + len <= n; i++) {
      const cell = table[i][len - 1];
      for (let k = 1; k < len; k++) {
        const L = table[i][k - 1];
        const R = table[i + k][len - k - 1];
        for (const p of cnf.productions) {
          if (p.rhs.length === 2 && L.includes(p.rhs[0]) && R.includes(p.rhs[1]) && !cell.includes(p.lhs)) {
            cell.push(p.lhs);
            back.set(`${i},${len - 1},${p.lhs}`, { split: k, b: p.rhs[0], c: p.rhs[1] });
          }
        }
      }
    }
  }
  const build = (i: number, j: number, v: Sym): ParseTree => {
    const b = back.get(`${i},${j},${v}`)!;
    if ("term" in b) return { sym: v, children: [{ sym: b.term, children: [] }] };
    return { sym: v, children: [build(i, b.split - 1, b.b), build(i + b.split, j - b.split, b.c)] };
  };
  const accepted = table[0][n - 1].includes(cnf.start);
  return { accepted, table, tree: accepted ? build(0, n - 1, cnf.start) : null, cnf };
}

// ---------------------------------------------------------------- Brute-force derivation (original grammar)

/**
 * Leftmost derivation search on the original grammar (BFS with pruning), so
 * students see the tree in terms of *their* rules rather than CNF helpers.
 */
export function derive(g: Grammar, w: string, limit = 60000): { steps: Sym[][]; tree: ParseTree } | null {
  const nullable = nullableVars(g);
  const minLen = (form: Sym[]) => form.filter((s) => !isVar(s) || !nullable.has(s)).length;
  type Node = { form: Sym[]; prev: Node | null; rule: Production | null; at: number };
  const start: Node = { form: [g.start], prev: null, rule: null, at: -1 };
  const queue: Node[] = [start];
  const seen = new Set([g.start]);
  let explored = 0;
  while (queue.length && explored < limit) {
    const node = queue.shift()!;
    explored++;
    const i = node.form.findIndex(isVar);
    if (i < 0) {
      if (node.form.join("") === w) return reconstruct(node);
      continue;
    }
    // Terminal prefix must match.
    const prefix = node.form.slice(0, i).join("");
    if (!w.startsWith(prefix)) continue;
    for (const p of g.productions) {
      if (p.lhs !== node.form[i]) continue;
      const form = [...node.form.slice(0, i), ...p.rhs, ...node.form.slice(i + 1)];
      if (minLen(form) > w.length) continue;
      const termCount = form.filter((s) => !isVar(s)).length;
      if (termCount > w.length) continue;
      const k = form.join(" ");
      if (seen.has(k)) continue;
      seen.add(k);
      queue.push({ form, prev: node, rule: p, at: i });
    }
  }
  return null;

  function reconstruct(end: Node) {
    const chain: Node[] = [];
    for (let x: Node | null = end; x; x = x.prev) chain.unshift(x);
    // Rebuild the tree by replaying leftmost expansions.
    const root: ParseTree = { sym: g.start, children: [] };
    let frontier: ParseTree[] = [root];
    for (const node of chain.slice(1)) {
      const idx = frontier.findIndex((t) => isVar(t.sym) && t.children.length === 0 && !(t as { done?: boolean }).done);
      const target = frontier[idx];
      target.children = node.rule!.rhs.length ? node.rule!.rhs.map((s) => ({ sym: s, children: [] })) : [{ sym: "ε", children: [] }];
      (target as { done?: boolean }).done = true;
      frontier = [...frontier.slice(0, idx), ...target.children.filter((c) => c.sym !== "ε"), ...frontier.slice(idx + 1)];
    }
    return { steps: chain.map((n) => n.form), tree: root };
  }
}

// ---------------------------------------------------------------- FIRST / FOLLOW / LL(1)

export interface LL1 {
  first: Map<Sym, Set<Sym>>;
  follow: Map<Sym, Set<Sym>>;
  /** table[A][a] = productions (more than one = conflict). */
  table: Map<Sym, Map<Sym, Production[]>>;
  conflicts: number;
}

const EPS = "ε";

export function firstOfSeq(seq: Sym[], first: Map<Sym, Set<Sym>>): Set<Sym> {
  const out = new Set<Sym>();
  for (const s of seq) {
    if (!isVar(s)) {
      out.add(s);
      return out;
    }
    const f = first.get(s) ?? new Set();
    for (const x of f) if (x !== EPS) out.add(x);
    if (!f.has(EPS)) return out;
  }
  out.add(EPS);
  return out;
}

export function ll1(g: Grammar): LL1 {
  const vars = variables(g);
  const first = new Map(vars.map((v) => [v, new Set<Sym>()]));
  let changed = true;
  while (changed) {
    changed = false;
    for (const p of g.productions) {
      const f = firstOfSeq(p.rhs, first);
      const set = first.get(p.lhs)!;
      for (const x of f) if (!set.has(x)) (set.add(x), (changed = true));
    }
  }
  const follow = new Map(vars.map((v) => [v, new Set<Sym>()]));
  follow.get(g.start)!.add("$");
  changed = true;
  while (changed) {
    changed = false;
    for (const p of g.productions) {
      p.rhs.forEach((s, i) => {
        if (!isVar(s)) return;
        const f = firstOfSeq(p.rhs.slice(i + 1), first);
        const set = follow.get(s)!;
        for (const x of f) if (x !== EPS && !set.has(x)) (set.add(x), (changed = true));
        if (f.has(EPS)) for (const x of follow.get(p.lhs)!) if (!set.has(x)) (set.add(x), (changed = true));
      });
    }
  }
  const table = new Map(vars.map((v) => [v, new Map<Sym, Production[]>()]));
  let conflicts = 0;
  for (const p of g.productions) {
    const f = firstOfSeq(p.rhs, first);
    const cols = [...f].filter((x) => x !== EPS);
    if (f.has(EPS)) cols.push(...follow.get(p.lhs)!);
    for (const a of cols) {
      const row = table.get(p.lhs)!;
      if (!row.has(a)) row.set(a, []);
      row.get(a)!.push(p);
      if (row.get(a)!.length === 2) conflicts++;
    }
  }
  return { first, follow, table, conflicts };
}

export interface LL1Step {
  stack: Sym[];
  input: string;
  action: string;
}

export function ll1Parse(g: Grammar, w: string, t = ll1(g)): { accepted: boolean; steps: LL1Step[] } {
  const stack: Sym[] = ["$", g.start];
  const input = [...w, "$"];
  let i = 0;
  const steps: LL1Step[] = [];
  for (let guard = 0; guard < 2000; guard++) {
    const top = stack[stack.length - 1];
    const a = input[i];
    const snap = (action: string) => steps.push({ stack: [...stack].reverse(), input: input.slice(i).join(""), action });
    if (top === "$" && a === "$") {
      snap("accept");
      return { accepted: true, steps };
    }
    if (!isVar(top)) {
      if (top === a) {
        snap(`match ${a}`);
        stack.pop();
        i++;
        continue;
      }
      snap(`error: expected ${top}, saw ${a}`);
      return { accepted: false, steps };
    }
    const prods = t.table.get(top)?.get(a);
    if (!prods?.length) {
      snap(`error: no rule for ${top} on ${a}`);
      return { accepted: false, steps };
    }
    const p = prods[0];
    snap(`${p.lhs} → ${showRhs(p.rhs)}`);
    stack.pop();
    for (let k = p.rhs.length - 1; k >= 0; k--) stack.push(p.rhs[k]);
  }
  return { accepted: false, steps };
}

// ---------------------------------------------------------------- CFG → PDA

/** The standard 3-state construction (LL-style): expand variables, match terminals. */
export function grammarToPDA(g: Grammar): Machine {
  const transitions: Transition[] = [];
  const t = (from: string, to: string, read: string, pop: string, push: string) =>
    transitions.push({ id: `g${transitions.length}`, from, to, read, pop, push });
  t("q0", "q1", "", "Z", g.start + "Z");
  for (const p of g.productions) t("q1", "q1", "", p.lhs, p.rhs.join(""));
  for (const a of terminals(g)) t("q1", "q1", a, a, "");
  t("q1", "q2", "", "Z", "");
  // Multi-character variables (S0, X1) would break stack matching; this export
  // is only meaningful for single-character variables, which is what JFLAP uses too.
  return layeredLayout(
    {
      type: "pda",
      states: [
        { id: "q0", name: "q0", x: 0, y: 0, initial: true },
        { id: "q1", name: "q1", x: 0, y: 0 },
        { id: "q2", name: "q2", x: 0, y: 0, final: true },
      ],
      transitions,
    },
    { dx: 220 },
  );
}

/** Right-linear grammar → NFA. */
export function grammarToFA(g: Grammar): Machine {
  if (classify(g) !== "right-linear") throw new Error("Only right-linear grammars (A → aB, A → a, A → ε) convert directly to an FA.");
  const vars = variables(g);
  const states = vars.map((v) => ({ id: v, name: v, x: 0, y: 0, initial: v === g.start }));
  const FINAL = "__F";
  const all = [...states, { id: FINAL, name: "F", x: 0, y: 0, final: true }];
  const transitions: Transition[] = [];
  for (const p of g.productions) {
    const last = p.rhs[p.rhs.length - 1];
    if (last && isVar(last)) transitions.push({ id: `r${transitions.length}`, from: p.lhs, to: last, read: p.rhs.slice(0, -1).join("") });
    else transitions.push({ id: `r${transitions.length}`, from: p.lhs, to: FINAL, read: p.rhs.join("") });
  }
  return layeredLayout({ type: "fa", states: all, transitions });
}
