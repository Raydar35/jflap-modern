// SLR(1) parsing: LR(0) item sets (the canonical collection), the ACTION/GOTO
// table built with FOLLOW sets, and a shift-reduce parse trace with a parse tree.

import { isVar, ll1, showRhs, terminals, variables, type Grammar, type ParseTree, type Production, type Sym } from "./grammar";

export interface Item {
  prod: number; // index into the augmented production list
  dot: number;
}

export type LRAction = { kind: "shift"; to: number } | { kind: "reduce"; prod: number } | { kind: "accept" };

export interface SLR {
  /** Augmented grammar: production 0 is S' → S. */
  prods: Production[];
  states: Item[][];
  /** Transitions between item sets, on terminals and variables. */
  goto: Map<number, Map<Sym, number>>;
  /** action[state][terminal] = every applicable action (more than one = conflict). */
  action: Map<number, Map<Sym, LRAction[]>>;
  terminals: Sym[];
  variables: Sym[];
  conflicts: number;
  follow: Map<Sym, Set<Sym>>;
}

const key = (items: Item[]) =>
  items
    .map((i) => `${i.prod}.${i.dot}`)
    .sort()
    .join(",");

export function itemText(prods: Production[], it: Item): string {
  const p = prods[it.prod];
  const rhs = [...p.rhs];
  rhs.splice(it.dot, 0, "•");
  return `${p.lhs} → ${rhs.join("")}`;
}

export function actionText(a: LRAction): string {
  if (a.kind === "shift") return `s${a.to}`;
  if (a.kind === "accept") return "acc";
  return `r${a.prod}`;
}

export function slr(g: Grammar): SLR {
  const startPrime = `${g.start}'`;
  const prods: Production[] = [{ lhs: startPrime, rhs: [g.start] }, ...g.productions];
  const byLhs = new Map<Sym, number[]>();
  prods.forEach((p, i) => byLhs.set(p.lhs, [...(byLhs.get(p.lhs) ?? []), i]));

  const closure = (items: Item[]): Item[] => {
    const out = [...items];
    const seen = new Set(out.map((i) => `${i.prod}.${i.dot}`));
    for (let k = 0; k < out.length; k++) {
      const next = prods[out[k].prod].rhs[out[k].dot];
      if (next && isVar(next))
        for (const pi of byLhs.get(next) ?? []) {
          const id = `${pi}.0`;
          if (!seen.has(id)) (seen.add(id), out.push({ prod: pi, dot: 0 }));
        }
    }
    return out;
  };

  const states: Item[][] = [closure([{ prod: 0, dot: 0 }])];
  const index = new Map([[key(states[0]), 0]]);
  const goto = new Map<number, Map<Sym, number>>();
  for (let s = 0; s < states.length; s++) {
    const symbols: Sym[] = [];
    for (const it of states[s]) {
      const x = prods[it.prod].rhs[it.dot];
      if (x !== undefined && !symbols.includes(x)) symbols.push(x);
    }
    for (const x of symbols) {
      const moved = states[s].filter((it) => prods[it.prod].rhs[it.dot] === x).map((it) => ({ prod: it.prod, dot: it.dot + 1 }));
      const target = closure(moved);
      const k = key(target);
      let t = index.get(k);
      if (t === undefined) {
        t = states.length;
        states.push(target);
        index.set(k, t);
      }
      if (!goto.has(s)) goto.set(s, new Map());
      goto.get(s)!.set(x, t);
    }
  }

  const { follow } = ll1(g);
  const terms = [...terminals(g), "$"];
  const action = new Map<number, Map<Sym, LRAction[]>>();
  let conflicts = 0;
  const add = (s: number, a: Sym, act: LRAction) => {
    if (!action.has(s)) action.set(s, new Map());
    const row = action.get(s)!;
    const cell = row.get(a) ?? [];
    if (cell.some((c) => actionText(c) === actionText(act))) return;
    cell.push(act);
    row.set(a, cell);
    if (cell.length === 2) conflicts++;
  };
  states.forEach((items, s) => {
    for (const it of items) {
      const p = prods[it.prod];
      const next = p.rhs[it.dot];
      if (next !== undefined) {
        if (!isVar(next)) add(s, next, { kind: "shift", to: goto.get(s)!.get(next)! });
      } else if (it.prod === 0) add(s, "$", { kind: "accept" });
      else for (const a of follow.get(p.lhs) ?? []) add(s, a, { kind: "reduce", prod: it.prod });
    }
  });

  return { prods, states, goto, action, terminals: terms, variables: variables(g), conflicts, follow };
}

export interface LRStep {
  stack: string; // states and symbols, bottom first
  input: string;
  action: string;
}

export function slrParse(g: Grammar, w: string, t = slr(g)): { accepted: boolean; steps: LRStep[]; tree: ParseTree | null } {
  const states: number[] = [0];
  const syms: Sym[] = [];
  const trees: ParseTree[] = [];
  const input = [...w, "$"];
  let i = 0;
  const steps: LRStep[] = [];
  const snap = (action: string) =>
    steps.push({
      stack: states.map((s, k) => (k === 0 ? `${s}` : `${syms[k - 1]}${s}`)).join(" "),
      input: input.slice(i).join(""),
      action,
    });
  for (let guard = 0; guard < 5000; guard++) {
    const s = states[states.length - 1];
    const a = input[i];
    const acts = t.action.get(s)?.get(a) ?? [];
    if (!acts.length) {
      snap(`error: no action in state ${s} on ${a}`);
      return { accepted: false, steps, tree: null };
    }
    const act = acts.find((x) => x.kind === "shift") ?? acts[0]; // on a conflict, prefer shifting (like yacc)
    if (act.kind === "accept") {
      snap("accept");
      return { accepted: true, steps, tree: trees[0] ?? null };
    }
    if (act.kind === "shift") {
      snap(`shift ${a}, go to ${act.to}`);
      states.push(act.to);
      syms.push(a);
      trees.push({ sym: a, children: [] });
      i++;
      continue;
    }
    const p = t.prods[act.prod];
    const n = p.rhs.length;
    const kids = n ? trees.splice(-n) : [{ sym: "ε", children: [] }];
    states.splice(states.length - n);
    syms.splice(syms.length - n);
    const top = states[states.length - 1];
    const to = t.goto.get(top)?.get(p.lhs);
    snap(`reduce ${p.lhs} → ${showRhs(p.rhs)}${to === undefined ? "" : `, go to ${to}`}`);
    if (to === undefined) return { accepted: false, steps, tree: null };
    states.push(to);
    syms.push(p.lhs);
    trees.push({ sym: p.lhs, children: kids });
  }
  return { accepted: false, steps, tree: null };
}
