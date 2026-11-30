// Regular expressions: parsing, pretty-printing, light algebraic simplification,
// and Thompson's construction (regex → ε-NFA).
//
// Syntax (JFLAP-compatible plus common extras):
//   a b c        any other character is a literal symbol
//   r+s  r|s     union
//   rs           concatenation
//   r*           Kleene star
//   ( )          grouping
//   ε λ !        the empty string (JFLAP uses "!")
//   ∅            the empty language

import { layeredLayout } from "./layout";
import type { Machine, State, Transition } from "./types";

export type Regex =
  | { k: "empty" }
  | { k: "eps" }
  | { k: "sym"; c: string }
  | { k: "cat"; a: Regex; b: Regex }
  | { k: "alt"; a: Regex; b: Regex }
  | { k: "star"; a: Regex };

export const EMPTY: Regex = { k: "empty" };
export const EPSR: Regex = { k: "eps" };
export const sym = (c: string): Regex => ({ k: "sym", c });

const EPS_CHARS = new Set(["ε", "λ", "!"]);

export class RegexError extends Error {
  constructor(msg: string, public at: number) {
    super(msg);
  }
}

export function parseRegex(src: string): Regex {
  const s = [...src].filter((c) => !/\s/.test(c));
  let i = 0;
  const peek = () => s[i];

  function alt(): Regex {
    let r = cat();
    while (peek() === "+" || peek() === "|") {
      i++;
      r = { k: "alt", a: r, b: cat() };
    }
    return r;
  }
  function cat(): Regex {
    const parts: Regex[] = [];
    while (i < s.length && peek() !== ")" && peek() !== "+" && peek() !== "|") parts.push(post());
    if (!parts.length) return EPSR;
    return parts.reduce((a, b) => ({ k: "cat", a, b }));
  }
  function post(): Regex {
    let r = atom();
    while (peek() === "*") {
      i++;
      r = { k: "star", a: r };
    }
    return r;
  }
  function atom(): Regex {
    const c = peek();
    if (c === "(") {
      i++;
      const r = alt();
      if (peek() !== ")") throw new RegexError("Missing closing parenthesis", i);
      i++;
      return r;
    }
    if (c === "*") throw new RegexError("'*' needs something before it", i);
    i++;
    if (EPS_CHARS.has(c)) return EPSR;
    if (c === "∅") return EMPTY;
    return sym(c);
  }

  const r = alt();
  if (i < s.length) throw new RegexError(`Unexpected '${s[i]}'`, i);
  return r;
}

const PREC = { alt: 1, cat: 2, star: 3, sym: 4, eps: 4, empty: 4 } as const;

export function printRegex(r: Regex, union = "+"): string {
  const go = (r: Regex, ctx: number): string => {
    let out: string;
    switch (r.k) {
      case "empty":
        return "∅";
      case "eps":
        return "ε";
      case "sym":
        return r.c;
      case "star":
        out = go(r.a, PREC.star) + "*";
        break;
      case "cat":
        out = go(r.a, PREC.cat) + go(r.b, PREC.cat);
        break;
      case "alt":
        out = go(r.a, PREC.alt) + union + go(r.b, PREC.alt);
        break;
    }
    return PREC[r.k] < ctx ? `(${out})` : out;
  };
  return go(r, 0);
}

const eq = (a: Regex, b: Regex) => printRegex(a) === printRegex(b);

/** Union with simplification. */
export function alt(a: Regex, b: Regex): Regex {
  if (a.k === "empty") return b;
  if (b.k === "empty") return a;
  if (eq(a, b)) return a;
  // ε + r* = r*, ε + rr* = r*
  if (a.k === "eps" && (b.k === "star" || nullable(b))) return b;
  if (b.k === "eps" && (a.k === "star" || nullable(a))) return a;
  // avoid duplicates inside a union chain
  if (unionTerms(a).some((t) => eq(t, b))) return a;
  if (unionTerms(b).some((t) => eq(t, a))) return b;
  return { k: "alt", a, b };
}

/** Concatenation with simplification. */
export function cat(a: Regex, b: Regex): Regex {
  if (a.k === "empty" || b.k === "empty") return EMPTY;
  if (a.k === "eps") return b;
  if (b.k === "eps") return a;
  // r* r* = r*
  if (a.k === "star" && eq(a, b)) return a;
  return { k: "cat", a, b };
}

/** Star with simplification. */
export function star(a: Regex): Regex {
  if (a.k === "empty" || a.k === "eps") return EPSR;
  if (a.k === "star") return a;
  // (ε + r)* = r*
  if (a.k === "alt") {
    const terms: Regex[] = unionTerms(a).filter((t) => t.k !== "eps");
    if (terms.length < unionTerms(a).length) return star(terms.reduce((x, y) => alt(x, y)));
  }
  return { k: "star", a };
}

function unionTerms(r: Regex): Regex[] {
  return r.k === "alt" ? [...unionTerms(r.a), ...unionTerms(r.b)] : [r];
}

export function nullable(r: Regex): boolean {
  switch (r.k) {
    case "eps":
    case "star":
      return true;
    case "empty":
    case "sym":
      return false;
    case "cat":
      return nullable(r.a) && nullable(r.b);
    case "alt":
      return nullable(r.a) || nullable(r.b);
  }
}

export function simplify(r: Regex): Regex {
  switch (r.k) {
    case "cat":
      return cat(simplify(r.a), simplify(r.b));
    case "alt":
      return alt(simplify(r.a), simplify(r.b));
    case "star":
      return star(simplify(r.a));
    default:
      return r;
  }
}

/** Thompson's construction. States are named q0… in creation order. */
export function regexToNFA(r: Regex): Machine {
  const states: State[] = [];
  const transitions: Transition[] = [];
  let n = 0;
  const newState = () => {
    const id = `t${n}`;
    states.push({ id, name: `q${n}`, x: 0, y: 0 });
    n++;
    return id;
  };
  const edge = (from: string, to: string, read: string) =>
    transitions.push({ id: `e${transitions.length}`, from, to, read });

  const build = (r: Regex): [string, string] => {
    switch (r.k) {
      case "empty": {
        return [newState(), newState()];
      }
      case "eps":
      case "sym": {
        const s = newState();
        const f = newState();
        edge(s, f, r.k === "sym" ? r.c : "");
        return [s, f];
      }
      case "cat": {
        const [s1, f1] = build(r.a);
        const [s2, f2] = build(r.b);
        edge(f1, s2, "");
        return [s1, f2];
      }
      case "alt": {
        const s = newState();
        const [s1, f1] = build(r.a);
        const [s2, f2] = build(r.b);
        const f = newState();
        edge(s, s1, "");
        edge(s, s2, "");
        edge(f1, f, "");
        edge(f2, f, "");
        return [s, f];
      }
      case "star": {
        const s = newState();
        const [s1, f1] = build(r.a);
        const f = newState();
        edge(s, s1, "");
        edge(f1, s1, "");
        edge(s, f, "");
        edge(f1, f, "");
        return [s, f];
      }
    }
  };
  const [s, f] = build(r);
  for (const st of states) {
    if (st.id === s) st.initial = true;
    if (st.id === f) st.final = true;
  }
  return layeredLayout({ type: "fa", states, transitions }, { dx: 110, dy: 90 });
}

export function regexAlphabet(r: Regex): string[] {
  const set = new Set<string>();
  const go = (r: Regex) => {
    if (r.k === "sym") set.add(r.c);
    if (r.k === "cat" || r.k === "alt") {
      go(r.a);
      go(r.b);
    }
    if (r.k === "star") go(r.a);
  };
  go(r);
  return [...set].sort();
}
