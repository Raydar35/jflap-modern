import { describe, expect, it } from "vitest";
import { analyzeFA, compareFA, completeDFA, complementFA, faToGrammar, faToRegex, minimizeDFA, nfaToDfa, productFA, removeEpsilon } from "./fa";
import { classify, cyk, derive, grammarToFA, grammarToPDA, ll1, ll1Parse, parseGrammar, toCNF } from "./grammar";
import { parseRegex, printRegex, regexToNFA } from "./regex";
import { quickRun, Run } from "./sim";
import type { Machine, Transition } from "./types";

// Tiny builder: fa("q0* q1 q2!", "q0 a q1, q1 b q2")  (* initial, ! final)
function machine(type: Machine["type"], states: string, edges: Partial<Transition>[][] | string): Machine {
  const ss = states.split(/\s+/).map((tok) => {
    const name = tok.replace(/[*!]/g, "");
    return { id: name, name, x: 0, y: 0, initial: tok.includes("*"), final: tok.includes("!") };
  });
  const ts: Transition[] =
    typeof edges === "string"
      ? edges
          .split(",")
          .map((e) => e.trim())
          .filter(Boolean)
          .map((e, i) => {
            const [from, read, to] = e.split(/\s+/);
            return { id: `t${i}`, from, to, read: read === "ε" ? "" : read };
          })
      : edges.flat().map((e, i) => ({ id: `t${i}`, from: "", to: "", read: "", ...e }));
  return { type, states: ss, transitions: ts };
}
const fa = (s: string, e: string) => machine("fa", s, e);
const accepts = (m: Machine, w: string) => quickRun(m, w).verdict === "accept";

// (a+b)*abb as an NFA
const nfa = fa("q0* q1 q2 q3!", "q0 a q0, q0 b q0, q0 a q1, q1 b q2, q2 b q3");

describe("FA simulation", () => {
  it("accepts and rejects", () => {
    expect(accepts(nfa, "abb")).toBe(true);
    expect(accepts(nfa, "babb")).toBe(true);
    expect(accepts(nfa, "ab")).toBe(false);
    expect(accepts(nfa, "")).toBe(false);
  });
  it("handles ε-cycles without hanging", () => {
    const m = fa("a* b c!", "a ε b, b ε a, b x c");
    expect(accepts(m, "x")).toBe(true);
    expect(accepts(m, "xx")).toBe(false);
  });
  it("supports multi-character transitions", () => {
    const m = fa("a* b!", "a ab b");
    expect(accepts(m, "ab")).toBe(true);
    expect(accepts(m, "a")).toBe(false);
  });
  it("explains a rejection with the deepest path", () => {
    const r = new Run(nfa, "abx");
    r.runToEnd();
    expect(r.verdict).toBe("reject");
    expect(r.explanation()!.pos).toBe(2);
  });
});

describe("FA algorithms", () => {
  it("analyzes determinism and completeness", () => {
    const a = analyzeFA(nfa);
    expect(a.deterministic).toBe(false);
    expect(a.issues.some((i) => i.kind === "conflict")).toBe(true);
  });
  it("NFA → DFA preserves the language", () => {
    const { dfa } = nfaToDfa(nfa);
    expect(analyzeFA(dfa).deterministic).toBe(true);
    expect(dfa.states.length).toBe(4);
    expect(compareFA(nfa, dfa)).toEqual({ equal: true });
  });
  it("minimizes a DFA", () => {
    // DFA for "ends in a" with a redundant state
    const d = fa("p* q! r!", "p a q, p b p, q a r, q b p, r a r, r b p");
    const { dfa, rounds } = minimizeDFA(d);
    expect(dfa.states.length).toBe(2);
    expect(rounds.length).toBeGreaterThan(0);
    expect(compareFA(d, dfa).equal).toBe(true);
  });
  it("completes a DFA with a trap state", () => {
    const d = fa("p* q!", "p a q");
    const c = completeDFA(d, ["a", "b"]);
    expect(analyzeFA(c, ["a", "b"]).complete).toBe(true);
    expect(compareFA(d, c).equal).toBe(true);
  });
  it("finds counterexamples", () => {
    const ab = fa("p* q r!", "p a q, q b r");
    const abOrB = fa("p* q r!", "p a q, q b r, p b r");
    const res = compareFA(ab, abOrB);
    expect(res).toEqual({ equal: false, witness: "b", acceptedBy: "second" });
  });
  it("removes ε-transitions", () => {
    const m = fa("a* b c!", "a ε b, b x c, c ε a");
    const n = removeEpsilon(m);
    expect(n.transitions.every((t) => t.read !== "")).toBe(true);
    expect(compareFA(m, n).equal).toBe(true);
  });
  it("complement and product", () => {
    const endsA = fa("p* q!", "p a q, p b p, q a q, q b p");
    const comp = complementFA(endsA);
    expect(accepts(comp, "ab")).toBe(true);
    expect(accepts(comp, "ba")).toBe(false);
    const evenLen = fa("e*! o", "e a o, e b o, o a e, o b e");
    const both = productFA(endsA, evenLen, "and");
    expect(accepts(both, "ba")).toBe(true);
    expect(accepts(both, "a")).toBe(false);
  });
});

describe("regular expressions", () => {
  it("parses and prints with minimal parentheses", () => {
    expect(printRegex(parseRegex("(a+b)*abb"))).toBe("(a+b)*abb");
    expect(printRegex(parseRegex("a|b c"))).toBe("a+bc");
    expect(printRegex(parseRegex("(ab)*"))).toBe("(ab)*");
  });
  it("rejects malformed input", () => {
    expect(() => parseRegex("(ab")).toThrow();
    expect(() => parseRegex("*a")).toThrow();
  });
  it("regex → NFA → regex round trip preserves the language", () => {
    for (const src of ["(a+b)*abb", "a*b*", "(ab+ba)*", "ε+a(ba)*", "a*(ba*ba*)*"]) {
      const m = regexToNFA(parseRegex(src));
      const back = faToRegex(m);
      const m2 = regexToNFA(back.regex);
      expect(compareFA(m, m2).equal, `${src} vs ${back.text}`).toBe(true);
    }
  });
  it("FA → regex produces readable output for small machines", () => {
    const m = fa("p* q!", "p a q, q b q");
    expect(faToRegex(m).text).toBe("ab*");
  });
});

describe("PDA", () => {
  // a^n b^n, n >= 0, accept by final state
  const pda: Machine = {
    type: "pda",
    states: [
      { id: "q0", name: "q0", x: 0, y: 0, initial: true },
      { id: "q1", name: "q1", x: 0, y: 0 },
      { id: "q2", name: "q2", x: 0, y: 0, final: true },
    ],
    transitions: [
      { id: "1", from: "q0", to: "q0", read: "a", pop: "", push: "A" },
      { id: "2", from: "q0", to: "q1", read: "", pop: "", push: "" },
      { id: "3", from: "q1", to: "q1", read: "b", pop: "A", push: "" },
      { id: "4", from: "q1", to: "q2", read: "", pop: "Z", push: "Z" },
    ],
  };
  it("accepts a^n b^n", () => {
    for (const w of ["", "ab", "aabb", "aaabbb"]) expect(accepts(pda, w), w).toBe(true);
    for (const w of ["a", "abb", "ba", "aab"]) expect(accepts(pda, w), w).toBe(false);
  });
  it("supports empty-stack acceptance", () => {
    const p: Machine = { ...pda, transitions: [...pda.transitions, { id: "5", from: "q2", to: "q2", read: "", pop: "Z", push: "" }] };
    expect(quickRun(p, "ab", { pdaAcceptance: "empty" }).verdict).toBe("accept");
  });
  it("stops on runaway ε-pushes", () => {
    const p: Machine = { ...pda, transitions: [{ id: "x", from: "q0", to: "q0", read: "", pop: "", push: "A" }] };
    expect(quickRun(p, "b").verdict).toBe("limit");
  });
});

describe("Turing machines", () => {
  // Accept strings of the form a^n b^n by crossing off pairs.
  const tm = machine("tm", "q0* q1 q2 q3 q4!", [
    [{ from: "q0", to: "q1", read: "a", write: "X", move: "R" }],
    [{ from: "q0", to: "q3", read: "Y", write: "Y", move: "R" }],
    [{ from: "q0", to: "q4", read: "", write: "", move: "S" }],
    [{ from: "q1", to: "q1", read: "a", write: "a", move: "R" }],
    [{ from: "q1", to: "q1", read: "Y", write: "Y", move: "R" }],
    [{ from: "q1", to: "q2", read: "b", write: "Y", move: "L" }],
    [{ from: "q2", to: "q2", read: "a", write: "a", move: "L" }],
    [{ from: "q2", to: "q2", read: "Y", write: "Y", move: "L" }],
    [{ from: "q2", to: "q0", read: "X", write: "X", move: "R" }],
    [{ from: "q3", to: "q3", read: "Y", write: "Y", move: "R" }],
    [{ from: "q3", to: "q4", read: "", write: "", move: "S" }],
  ]);
  it("decides a^n b^n", () => {
    for (const w of ["", "ab", "aabb"]) expect(accepts(tm, w), w).toBe(true);
    for (const w of ["a", "abb", "ba"]) expect(accepts(tm, w), w).toBe(false);
  });
  it("detects a simple infinite loop", () => {
    const loop = machine("tm", "q0* q1!", [[{ from: "q0", to: "q0", read: "", write: "", move: "S" }]]);
    expect(quickRun(loop, "").verdict).toBe("limit");
  });
});

describe("grammars", () => {
  const g = parseGrammar("S -> aSb | ε");
  it("parses and classifies", () => {
    expect(g.productions.length).toBe(2);
    expect(classify(g)).toBe("context-free");
    expect(classify(parseGrammar("S -> aS | bA\nA -> b | ε"))).toBe("right-linear");
  });
  it("CYK", () => {
    expect(cyk(g, "aabb").accepted).toBe(true);
    expect(cyk(g, "").accepted).toBe(true);
    expect(cyk(g, "aab").accepted).toBe(false);
    const balanced = parseGrammar("S -> SS | (S) | ε");
    expect(cyk(balanced, "(()())").accepted).toBe(true);
    expect(cyk(balanced, "(()").accepted).toBe(false);
  });
  it("CNF has only A→BC and A→a rules", () => {
    const { grammar } = toCNF(parseGrammar("S -> ASA | aB\nA -> B | S\nB -> b | ε"));
    for (const p of grammar.productions) {
      const ok = (p.rhs.length === 2 && p.rhs.every((s) => /^[A-Z]/.test(s))) || (p.rhs.length === 1 && !/^[A-Z]/.test(p.rhs[0])) || (p.rhs.length === 0 && p.lhs === grammar.start);
      expect(ok, `${p.lhs} -> ${p.rhs.join(" ")}`).toBe(true);
    }
  });
  it("derives with the original rules", () => {
    const d = derive(g, "aabb");
    expect(d).not.toBeNull();
    expect(d!.steps.at(-1)!.join("")).toBe("aabb");
  });
  it("LL(1) table and parse", () => {
    const e = parseGrammar("E -> T R\nR -> + T R | ε\nT -> ( E ) | a");
    const t = ll1(e);
    expect(t.conflicts).toBe(0);
    expect(ll1Parse(e, "a+(a+a)", t).accepted).toBe(true);
    expect(ll1Parse(e, "a+", t).accepted).toBe(false);
    expect(ll1(parseGrammar("S -> aS | a")).conflicts).toBeGreaterThan(0);
  });
  it("CFG → PDA accepts the same strings", () => {
    const p = grammarToPDA(g);
    expect(accepts(p, "aabb")).toBe(true);
    expect(accepts(p, "aab")).toBe(false);
  });
  it("right-linear grammar → FA and back", () => {
    const rl = parseGrammar("S -> aS | bA\nA -> b | ε");
    const m = grammarToFA(rl);
    expect(accepts(m, "aab")).toBe(true);
    expect(accepts(m, "abb")).toBe(true);
    expect(accepts(m, "ba")).toBe(false);
    const back = grammarToFA(parseGrammar(faToGrammar(m)));
    expect(compareFA(m, back).equal).toBe(true);
  });
});

describe("transducers", () => {
  it("Mealy output", () => {
    const m: Machine = {
      type: "mealy",
      states: [{ id: "q", name: "q", x: 0, y: 0, initial: true }],
      transitions: [
        { id: "1", from: "q", to: "q", read: "0", output: "1" },
        { id: "2", from: "q", to: "q", read: "1", output: "0" },
      ],
    };
    expect(quickRun(m, "0110").output).toBe("1001");
  });
});
