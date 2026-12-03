import { describe, expect, it } from "vitest";
import { cyk, parseGrammar } from "./grammar";
import { slr, slrParse } from "./lr";
import { pdaToGrammar } from "./pdaToCfg";
import { machineToJff } from "./jff";
import { checkExercise, EXERCISES, exerciseById } from "./exercises";
import { compareFA, nfaToDfa } from "./fa";
import { checkCell, checkFinals, expectedFinals, expectedTarget, partialDfa, practiceSetup, startProgress, tableComplete } from "./subsetPractice";
import { parseRegex, regexToNFA } from "./regex";
import { setTapeCount, transitionLabel } from "./types";
import { allSplits, breakingI, defenderSplit, pump, PUMP_LANGUAGES, splitError, survivingSplits } from "./pumping";
import { quickRun, type PdaAcceptance } from "./sim";
import type { Machine } from "./types";
import { EXAMPLES } from "../examples";

function strings(alphabet: string[], maxLen: number): string[] {
  const out = [""];
  let layer = [""];
  for (let n = 1; n <= maxLen; n++) {
    layer = layer.flatMap((w) => alphabet.map((c) => w + c));
    out.push(...layer);
  }
  return out;
}

function pda(states: string, edges: [string, string, string, string, string][]): Machine {
  return {
    type: "pda",
    states: states.split(" ").map((t) => ({ id: t.replace(/[*!]/g, ""), name: t.replace(/[*!]/g, ""), x: 0, y: 0, initial: t.includes("*"), final: t.includes("!") })),
    transitions: edges.map(([from, read, pop, push, to], i) => ({ id: `t${i}`, from, to, read, pop, push })),
  };
}

function sameLanguage(m: Machine, acceptance: PdaAcceptance, alphabet: string[], maxLen: number) {
  const { grammar } = pdaToGrammar(m, acceptance);
  for (const w of strings(alphabet, maxLen)) {
    const viaPda = quickRun(m, w, { pdaAcceptance: acceptance }).verdict === "accept";
    const viaCfg = grammar.productions.length ? cyk(grammar, w).accepted : false;
    expect([w, viaCfg]).toEqual([w, viaPda]);
  }
}

describe("PDA → CFG", () => {
  it("converts every PDA example (final-state acceptance) to an equivalent grammar", () => {
    const pdas = EXAMPLES.flatMap((e) => (e.machine?.type === "pda" ? [e.machine] : []));
    expect(pdas.length).toBeGreaterThan(0);
    for (const m of pdas) sameLanguage(m, "final", ["a", "b"], 6);
  });

  it("handles pop-nothing, multi-symbol pops and empty-stack acceptance", () => {
    // aⁿbⁿ with a transition that pops nothing and one that pops two symbols.
    const m = pda("p* q f!", [
      ["p", "a", "", "A", "p"],
      ["p", "", "", "", "q"],
      ["q", "b", "A", "", "q"],
      ["q", "", "Z", "", "f"],
    ]);
    sameLanguage(m, "final", ["a", "b"], 6);
    sameLanguage(m, "empty", ["a", "b"], 6);
    sameLanguage(m, "both", ["a", "b"], 6);
    const two = pda("p* f!", [
      ["p", "ab", "Z", "XZ", "p"],
      ["p", "c", "XZ", "", "f"],
    ]);
    sameLanguage(two, "final", ["a", "b", "c"], 5);
  });

  it("names variables S, A, B, … and keeps a legend", () => {
    const m = pda("p* f!", [["p", "a", "Z", "", "f"]]);
    const r = pdaToGrammar(m);
    expect(r.grammar.start).toBe("S");
    expect(r.text).toBe("S -> a");
    expect(cyk(parseGrammar(r.text), "a").accepted).toBe(true);
    const pal = pdaToGrammar(EXAMPLES.find((e) => e.title.startsWith("Even palindromes"))!.machine!);
    expect(pal.grammar.productions.length).toBe(9);
    expect(pal.legend.map((l) => l.name)).toEqual(["A", "B"]);
  });
});

describe("pumping lemma", () => {
  it("checks the split constraints", () => {
    expect(splitError("regular", "aaabbb", 3, [1, 3])).toMatch(/at most m/);
    expect(splitError("regular", "aaabbb", 3, [1, 0])).toMatch(/not be empty/);
    expect(splitError("regular", "aaabbb", 3, [0, 2])).toBeNull();
    expect(splitError("cf", "aaabbb", 3, [1, 0, 2, 0])).toMatch(/both be empty/);
    expect(pump("cf", "aaabbb", [2, 1, 0, 1], 2)).toBe("aaaabbbb");
    expect(allSplits("regular", "aaaa", 2)).toEqual([[0, 1], [0, 2], [1, 1]]);
  });

  for (const lang of PUMP_LANGUAGES) {
    it(`${lang.kind} ${lang.name}`, () => {
      for (let m = 2; m <= 7; m++) {
        if (lang.holds && m < (lang.minM ?? 2)) continue;
        const w = lang.witness(m);
        expect(lang.member(w), `witness(${m}) = ${w} is in L`).toBe(true);
        expect(w.length).toBeGreaterThanOrEqual(m);
        const d = defenderSplit(lang, w, m);
        if (lang.holds) expect(d.wins, `defender survives on ${w}`).toBe(true);
        else expect(survivingSplits(lang, w, m), `no split of ${w} survives (m=${m})`).toEqual([]);
        if (!lang.holds) expect(breakingI(lang, w, d.split)).not.toBeNull();
      }
      if (lang.holds) {
        // The lemma must hold for every member of length ≥ m, not just the witness.
        const m = Math.max(lang.minM ?? 2, 3);
        const maxLen = lang.alphabet.length > 2 ? 7 : 10;
        for (const w of strings(lang.alphabet, maxLen)) if (w.length >= m && lang.member(w)) expect(defenderSplit(lang, w, m).wins, w).toBe(true);
      }
    });
  }
});

describe("SLR(1)", () => {
  const expr = parseGrammar(["E -> E + T | T", "T -> T * F | F", "F -> ( E ) | a"].join("\n"));
  it("builds the textbook table for the expression grammar", () => {
    const t = slr(expr);
    expect(t.states.length).toBe(12);
    expect(t.conflicts).toBe(0);
    const r = slrParse(expr, "a+a*a", t);
    expect(r.accepted).toBe(true);
    expect(r.tree?.sym).toBe("E");
    expect(slrParse(expr, "a+*a", t).accepted).toBe(false);
    expect(slrParse(expr, "(a+a)*a", t).accepted).toBe(true);
  });
  it("agrees with CYK on a grammar with ε-rules", () => {
    const g = parseGrammar("S -> a S b | ε");
    const t = slr(g);
    expect(t.conflicts).toBe(0);
    for (const w of strings(["a", "b"], 8)) expect([w, slrParse(g, w, t).accepted]).toEqual([w, cyk(g, w).accepted]);
  });
  it("reports conflicts for an ambiguous grammar", () => {
    expect(slr(parseGrammar("E -> E + E | a")).conflicts).toBeGreaterThan(0);
  });
});

describe("multi-tape Turing machines", () => {
  const m = EXAMPLES.find((e) => e.title.startsWith("aⁿbⁿcⁿ on two tapes"))!.machine!;
  const inL = (w: string) => /^a*b*c*$/.test(w) && w.split("a").length === w.split("b").length && w.split("b").length === w.split("c").length;
  it("decides aⁿbⁿcⁿ with two tapes", () => {
    for (const w of strings(["a", "b", "c"], 7)) expect([w, quickRun(m, w).verdict]).toEqual([w, inL(w) ? "accept" : "reject"]);
  });
  it("labels each tape", () => {
    expect(transitionLabel(m.transitions[0], "tm")).toBe("a → a, R | □ → a, R");
  });
  it("exports JFLAP's multi-tape .jff format", () => {
    // Parsing needs DOMParser, so the import side is covered by the browser smoke test.
    const xml = machineToJff(m);
    expect(xml).toContain("<tapes>2</tapes>");
    expect(xml).toContain('<read tape="2"/>');
    expect(xml).toContain('<write tape="2">a</write>');
  });
  it("changes the tape count without breaking the machine", () => {
    const three = setTapeCount(m, 3);
    expect(three.transitions[0].more).toHaveLength(2);
    expect(quickRun(three, "aabbcc").verdict).toBe("accept");
    const one = setTapeCount(three, 1);
    expect(one.transitions[0].more).toBeUndefined();
  });
});

describe("exercises", () => {
  it("every regular exercise accepts its own reference answer and rejects an empty attempt", () => {
    for (const ex of EXERCISES.filter((e) => e.answer)) {
      const ref = ex.kind === "regex" ? ex.answer! : nfaToDfa(regexToNFA(parseRegex(ex.answer!))).dfa;
      expect([ex.id, checkExercise(ex, ref).ok]).toEqual([ex.id, true]);
      expect(checkExercise(ex, ex.kind === "regex" ? "∅" : { type: "fa", states: [], transitions: [] }).ok).toBe(false);
    }
  });

  it("gives the shortest counterexample", () => {
    const ex = exerciseById("re-one-b")!;
    const r = checkExercise(ex, "a*ba*");
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.witness).toBe("");
      expect(r.message).toMatch(/rejects ε/);
    }
    const r2 = checkExercise(ex, "(a+b)*");
    if (!r2.ok) expect(r2.witness).toBe("bb");
  });

  it("insists on determinism for DFA exercises", () => {
    const nfa = regexToNFA(parseRegex("(b*ab*a)*b*"));
    const r = checkExercise(exerciseById("dfa-even-a")!, nfa);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.message).toMatch(/nondeterministic/);
  });

  it("tests grammars on every short string", () => {
    expect(checkExercise(exerciseById("cfg-pal")!, "S -> aSa | bSb | a | b | ε").ok).toBe(true);
    const r = checkExercise(exerciseById("cfg-pal")!, "S -> aSa | bSb | ε");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.witness).toBe("a");
    expect(checkExercise(exerciseById("cfg-anbm")!, "S -> aSb | Sb | ε").ok).toBe(true);
    expect(checkExercise(exerciseById("cfg-equal")!, "S -> aSbS | bSaS | ε").ok).toBe(true);
  });

  it("tests PDAs and TMs on every short string", () => {
    const anbn = EXAMPLES.find((e) => e.title.startsWith("aⁿbⁿ") && e.machine?.type === "pda")!.machine!;
    const r = checkExercise(exerciseById("pda-anb2n")!, anbn);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.witness).toBe("ab");
    const tm = EXAMPLES.find((e) => e.machine?.type === "tm" && e.title.startsWith("aⁿbⁿ") && !e.machine.tapes)!.machine!;
    expect(checkExercise(exerciseById("tm-anbn")!, tm).ok).toBe(true);
  });
});

describe("interactive subset construction", () => {
  const solve = (m: Machine) => {
    const s = practiceSetup(m);
    let p = startProgress(s);
    for (let i = 0; i < p.rows.length; i++)
      for (const a of s.alphabet) {
        const r = checkCell(s, p, i, a, expectedTarget(s, p.rows[i], a));
        expect(r.result.ok).toBe(true);
        p = r.progress;
      }
    expect(tableComplete(s, p)).toBe(true);
    const f = checkFinals(s, p, expectedFinals(s, p));
    expect(f.ok).toBe(true);
    return { s, p: f.progress };
  };

  it("a fully solved table is the same DFA as the automatic conversion", () => {
    for (const ex of EXAMPLES.filter((e) => e.machine?.type === "fa")) {
      const { s, p } = solve(ex.machine!);
      const dfa = partialDfa(s, p);
      expect(dfa.states.length).toBe(nfaToDfa(ex.machine!).dfa.states.length);
      expect(compareFA(dfa, ex.machine!).equal).toBe(true);
    }
  });

  it("explains a wrong answer state by state, following ε-moves", () => {
    const eps = EXAMPLES.find((e) => e.machine?.type === "fa" && e.machine.transitions.some((t) => t.read === ""))!.machine!;
    const s = practiceSetup(eps);
    const p = startProgress(s);
    const a = s.alphabet[0];
    const want = expectedTarget(s, p.rows[0], a);
    const r = checkCell(s, p, 0, a, want.slice(1));
    expect(r.result.ok).toBe(false);
    if (!r.result.ok) {
      expect(r.result.missing.map((x) => x.state)).toEqual([want[0]]);
      expect(r.result.missing[0].how).toMatch(/-->/);
    }
    expect(r.progress.mistakes).toBe(1);
    const extra = checkCell(s, p, 0, a, [...want, ...s.order.filter((q) => !want.includes(q)).slice(0, 1)]);
    if (!extra.result.ok) expect(extra.result.extra).toHaveLength(1);
  });

  it("rejects wrong accepting states", () => {
    const { s } = solve(EXAMPLES.find((e) => e.title === "Ends in abb")!.machine!);
    let p = startProgress(s);
    for (let i = 0; i < p.rows.length; i++) for (const a of s.alphabet) p = checkCell(s, p, i, a, expectedTarget(s, p.rows[i], a)).progress;
    const r = checkFinals(s, p, new Set([0]));
    expect(r.ok).toBe(false);
    expect(r.wrong).toContain(0);
  });
});
