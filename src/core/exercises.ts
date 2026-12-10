// Practice exercises with automatic checking.
//
// Regular-language exercises are checked *exactly*: the student's automaton or
// regex is compared with a reference regex by the product-construction
// equivalence check, which also gives the shortest string they disagree on.
// PDA, TM and grammar exercises cannot be checked exactly (equivalence is
// undecidable there), so they are tested on every string up to a length bound,
// shortest first.

import { analyzeFA, compareFA, type Equivalence } from "./fa";
import { cyk, parseGrammar, toCNF } from "./grammar";
import { parseRegex, regexToNFA } from "./regex";
import { quickRun } from "./sim";
import { analyzeTwoWay, twoWayToDfa } from "./twoway";
import { inputAlphabet, type Machine, type MachineType, type Transition } from "./types";

export type ExerciseKind = "dfa" | "fa" | "regex" | "pda" | "tm" | "grammar" | "2dfa";

export interface Exercise {
  id: string;
  kind: ExerciseKind;
  topic: string;
  title: string;
  /** The task, in plain words. */
  prompt: string;
  alphabet: string[];
  difficulty: 1 | 2 | 3;
  hint?: string;
  /** Regular exercises: a reference regex (checked exactly). */
  answer?: string;
  /** Non-regular exercises: membership test (checked on all strings up to maxLen). */
  member?: (w: string) => boolean;
  maxLen?: number;
  /**
   * Two-way exercises: a one-way automaton for the language. The student's 2DFA is converted
   * to a DFA (Shepherdson's construction), so these are checked exactly too.
   */
  reference?: () => Machine;
  /** Two-way exercises: the most states allowed, to make two-way motion pay off. */
  maxStates?: number;
}

const count = (w: string, c: string) => w.split(c).length - 1;
const fromRegex = (r: string) => () => regexToNFA(parseRegex(r));

/** DFA for "#a ≡ 0 (mod p) and #b ≡ 0 (mod q)": the product construction, p·q states. */
function modProduct(p: number, q: number): Machine {
  const id = (i: number, j: number) => `m${i}_${j}`;
  const states = [];
  const transitions: Transition[] = [];
  for (let i = 0; i < p; i++)
    for (let j = 0; j < q; j++) {
      states.push({ id: id(i, j), name: `${i},${j}`, x: 0, y: 0, initial: i + j === 0 || undefined, final: i + j === 0 || undefined });
      transitions.push({ id: `a${i}_${j}`, from: id(i, j), to: id((i + 1) % p, j), read: "a" });
      transitions.push({ id: `b${i}_${j}`, from: id(i, j), to: id(i, (j + 1) % q), read: "b" });
    }
  return { type: "fa", states, transitions };
}
const isPal = (w: string) => w === [...w].reverse().join("");

export const EXERCISES: Exercise[] = [
  // ------------------------------------------------------------- finite automata
  {
    id: "dfa-even-a",
    kind: "dfa",
    topic: "DFA",
    title: "Even number of a's",
    prompt: "Build a DFA that accepts the strings over {a, b} with an even number of a's (zero counts as even).",
    alphabet: ["a", "b"],
    difficulty: 1,
    hint: "Two states are enough: one for \"even so far\" and one for \"odd so far\".",
    answer: "(b*ab*a)*b*",
  },
  {
    id: "dfa-no-bb",
    kind: "dfa",
    topic: "DFA",
    title: "No two b's in a row",
    prompt: "Build a DFA that accepts the strings over {a, b} that never contain bb.",
    alphabet: ["a", "b"],
    difficulty: 1,
    hint: "Remember whether the last symbol was a b. Once you see bb, go to a trap state.",
    answer: "(a+ba)*(ε+b)",
  },
  {
    id: "dfa-div3",
    kind: "dfa",
    topic: "DFA",
    title: "Binary multiples of 3",
    prompt: "Build a DFA that accepts binary numbers divisible by 3 (the empty string counts as 0, leading zeros are allowed).",
    alphabet: ["0", "1"],
    difficulty: 2,
    hint: "Keep track of the remainder mod 3. Reading bit b turns remainder r into (2r + b) mod 3.",
    answer: "(0+1(01*0)*1)*",
  },
  {
    id: "fa-ends-ab",
    kind: "fa",
    topic: "NFA",
    title: "Ends in ab",
    prompt: "Build a finite automaton (an NFA is fine) that accepts the strings over {a, b} that end in ab.",
    alphabet: ["a", "b"],
    difficulty: 1,
    hint: "With an NFA, loop on everything in the start state and guess when the final ab begins.",
    answer: "(a+b)*ab",
  },
  {
    id: "fa-contains-aba",
    kind: "fa",
    topic: "NFA",
    title: "Contains aba",
    prompt: "Build a finite automaton that accepts the strings over {a, b} that contain aba somewhere.",
    alphabet: ["a", "b"],
    difficulty: 1,
    answer: "(a+b)*aba(a+b)*",
  },
  {
    id: "fa-third-last",
    kind: "fa",
    topic: "NFA",
    title: "Third symbol from the end is a",
    prompt: "Build a finite automaton that accepts the strings over {a, b} whose third symbol from the end is a.",
    alphabet: ["a", "b"],
    difficulty: 2,
    hint: "An NFA needs 4 states. Then convert it to a DFA and see how many states that takes.",
    answer: "(a+b)*a(a+b)(a+b)",
  },
  // ------------------------------------------------------------- regular expressions
  {
    id: "re-one-b",
    kind: "regex",
    topic: "Regular expression",
    title: "At most one b",
    prompt: "Write a regular expression for the strings over {a, b} that contain at most one b.",
    alphabet: ["a", "b"],
    difficulty: 1,
    answer: "a*(ε+b)a*",
  },
  {
    id: "re-even-length",
    kind: "regex",
    topic: "Regular expression",
    title: "Even length",
    prompt: "Write a regular expression for the strings over {a, b} of even length.",
    alphabet: ["a", "b"],
    difficulty: 1,
    answer: "((a+b)(a+b))*",
  },
  {
    id: "re-not-ending-ab",
    kind: "regex",
    topic: "Regular expression",
    title: "Does not end in ab",
    prompt: "Write a regular expression for the strings over {a, b} that do NOT end in ab.",
    alphabet: ["a", "b"],
    difficulty: 2,
    hint: "List the possible last two symbols, and don't forget the strings shorter than 2.",
    answer: "ε+a+b+(a+b)*(aa+ba+bb)",
  },
  // ------------------------------------------------------------- pushdown automata
  {
    id: "pda-anb2n",
    kind: "pda",
    topic: "PDA",
    title: "aⁿb²ⁿ",
    prompt: "Build a PDA (accepting by final state) for { aⁿb²ⁿ : n ≥ 0 }.",
    alphabet: ["a", "b"],
    difficulty: 2,
    hint: "Push two symbols for every a, then pop one for every b.",
    member: (w) => /^a*b*$/.test(w) && 2 * count(w, "a") === count(w, "b"),
    maxLen: 12,
  },
  {
    id: "pda-equal",
    kind: "pda",
    topic: "PDA",
    title: "Same number of a's and b's",
    prompt: "Build a PDA (accepting by final state) for the strings over {a, b} with as many a's as b's, in any order.",
    alphabet: ["a", "b"],
    difficulty: 3,
    hint: "Let the stack hold whichever letter is ahead. Reading the other letter cancels one.",
    member: (w) => count(w, "a") === count(w, "b"),
    maxLen: 10,
  },
  {
    id: "pda-parens",
    kind: "pda",
    topic: "PDA",
    title: "Balanced parentheses",
    prompt: "Build a PDA (accepting by final state) for the balanced strings of parentheses over { (, ) }.",
    alphabet: ["(", ")"],
    difficulty: 2,
    member: (w) => {
      let d = 0;
      for (const c of w) if ((d += c === "(" ? 1 : -1) < 0) return false;
      return d === 0;
    },
    maxLen: 12,
  },
  // ------------------------------------------------------------- Turing machines
  {
    id: "tm-anbn",
    kind: "tm",
    topic: "Turing machine",
    title: "aⁿbⁿ with a Turing machine",
    prompt: "Build a Turing machine that accepts { aⁿbⁿ : n ≥ 0 } and halts without accepting on every other string over {a, b}.",
    alphabet: ["a", "b"],
    difficulty: 2,
    hint: "Cross off the leftmost a and the rightmost b (write X / Y), then go back for the next pair.",
    member: (w) => /^a*b*$/.test(w) && count(w, "a") === count(w, "b"),
    maxLen: 10,
  },
  {
    id: "tm-palindrome",
    kind: "tm",
    topic: "Turing machine",
    title: "Palindromes",
    prompt: "Build a Turing machine (any number of tapes) that accepts the palindromes over {a, b}.",
    alphabet: ["a", "b"],
    difficulty: 3,
    hint: "One tape: erase the first symbol, run to the end, and check that the last symbol matches. Two tapes: copy, then compare in opposite directions.",
    member: isPal,
    maxLen: 9,
  },
  // ------------------------------------------------------------- grammars
  {
    id: "cfg-anbm",
    kind: "grammar",
    topic: "Context-free grammar",
    title: "aⁿbᵐ with n ≤ m",
    prompt: "Write a context-free grammar for { aⁿbᵐ : 0 ≤ n ≤ m }.",
    alphabet: ["a", "b"],
    difficulty: 2,
    hint: "Generate matching a…b pairs from the outside in, and allow extra b's.",
    member: (w) => /^a*b*$/.test(w) && count(w, "a") <= count(w, "b"),
    maxLen: 10,
  },
  {
    id: "cfg-pal",
    kind: "grammar",
    topic: "Context-free grammar",
    title: "All palindromes",
    prompt: "Write a context-free grammar for all palindromes over {a, b}, of both even and odd length.",
    alphabet: ["a", "b"],
    difficulty: 1,
    member: isPal,
    maxLen: 9,
  },
  {
    id: "cfg-equal",
    kind: "grammar",
    topic: "Context-free grammar",
    title: "Same number of a's and b's",
    prompt: "Write a context-free grammar for the strings over {a, b} with as many a's as b's.",
    alphabet: ["a", "b"],
    difficulty: 3,
    hint: "Think of the first symbol: an a must be matched by some b later, with balanced strings in between and after.",
    member: (w) => count(w, "a") === count(w, "b"),
    maxLen: 10,
  },
];

// ------------------------------------------------------------- two-way automata
EXERCISES.push(
  {
    id: "2dfa-4th-last",
    kind: "2dfa",
    topic: "Two-way DFA",
    title: "4th symbol from the end, small",
    prompt: "Build a two-way DFA with at most 6 states that accepts the strings over {a, b} whose 4th symbol from the end is a. (A one-way DFA needs 16 states.)",
    alphabet: ["a", "b"],
    difficulty: 1,
    hint: "Move right until ⊣, then step back. Use < and > to type the endmarkers ⊢ and ⊣.",
    reference: fromRegex("(a+b)*a(a+b)(a+b)(a+b)"),
    maxStates: 6,
  },
  {
    id: "2dfa-two-passes",
    kind: "2dfa",
    topic: "Two-way DFA",
    title: "Two counters, two passes",
    prompt: "Build a two-way DFA with at most 12 states for the strings whose number of a's is divisible by 4 and whose number of b's is divisible by 5. (The product DFA needs 20 states.)",
    alphabet: ["a", "b"],
    difficulty: 2,
    hint: "Count a's on the way right. At ⊣, if the count is right, walk back to ⊢ and count b's on a second pass.",
    reference: () => modProduct(4, 5),
    maxStates: 12,
  },
  {
    id: "2dfa-second-eq",
    kind: "2dfa",
    topic: "Two-way DFA",
    title: "2nd symbol = 2nd-to-last symbol",
    prompt: "Build a two-way DFA for the strings of length at least 2 whose 2nd symbol equals their 2nd-to-last symbol.",
    alphabet: ["a", "b"],
    difficulty: 2,
    hint: "Remember the 2nd symbol in your state, run to ⊣, then step back twice and compare.",
    reference: fromRegex("aa+bb+(a+b)(a+b)(a+b)+(a+b)a(a+b)*a(a+b)+(a+b)b(a+b)*b(a+b)"),
  },
);

export const exerciseById = (id: string | undefined) => EXERCISES.find((e) => e.id === id);

/** Which document an exercise is solved in. */
export function exerciseDocType(ex: Exercise): { kind: "machine"; type: MachineType } | { kind: "grammar" | "regex" } {
  if (ex.kind === "grammar") return { kind: "grammar" };
  if (ex.kind === "regex") return { kind: "regex" };
  return { kind: "machine", type: ex.kind === "dfa" ? "fa" : ex.kind === "2dfa" ? "2fa" : ex.kind };
}

export type CheckResult =
  | { ok: true; message: string }
  | { ok: false; message: string; /** The shortest string that shows the mistake. */ witness?: string };

const show = (w: string) => (w === "" ? "ε (the empty string)" : `"${w}"`);

function wrongOn(w: string, acceptsIt: boolean, what: string, extra = ""): CheckResult {
  return {
    ok: false,
    witness: w,
    message: acceptsIt ? `Your ${what} accepts ${show(w)}, but that string is not in the language.${extra}` : `Your ${what} rejects ${show(w)}, but that string is in the language.${extra}`,
  };
}

function* stringsUpTo(alphabet: string[], maxLen: number): Generator<string> {
  let layer = [""];
  yield "";
  for (let n = 1; n <= maxLen; n++) {
    layer = layer.flatMap((w) => alphabet.map((c) => w + c));
    yield* layer;
  }
}

/** Check a machine, grammar text or regex text against an exercise. */
export function checkExercise(ex: Exercise, work: Machine | string): CheckResult {
  if (ex.kind === "2dfa") return checkTwoWay(ex, work);
  // ---------------------------------------------------- exact (regular)
  if (ex.answer) {
    let m: Machine;
    const what = ex.kind === "regex" ? "expression" : ex.kind === "dfa" ? "DFA" : "automaton";
    if (typeof work === "string") {
      if (!work.trim()) return { ok: false, message: "Write an expression first." };
      try {
        m = regexToNFA(parseRegex(work));
      } catch (e) {
        return { ok: false, message: `The expression doesn't parse: ${(e as Error).message}` };
      }
    } else {
      m = work;
      if (!m.states.length) return { ok: false, message: "Add some states first." };
      if (!m.states.some((s) => s.initial)) return { ok: false, message: "Your automaton needs an initial state." };
      if (ex.kind === "dfa") {
        const a = analyzeFA(m);
        if (!a.deterministic)
          return { ok: false, message: "This has to be a DFA, but your machine is nondeterministic (ε-transitions, or two transitions on the same symbol). The Inspect panel shows where." };
      }
      const foreign = m.transitions.flatMap((t) => [...t.read]).find((c) => !ex.alphabet.includes(c));
      if (foreign) return { ok: false, message: `Your automaton reads "${foreign}", which is not in the alphabet {${ex.alphabet.join(", ")}}.` };
    }
    const r = compareFA(m, regexToNFA(parseRegex(ex.answer)));
    if (r.equal) {
      return { ok: true, message: `Correct! Your ${what} accepts exactly the right language. This was checked exactly, for strings of every length.` };
    }
    return wrongOn(r.witness, r.acceptedBy === "first", what);
  }

  // ---------------------------------------------------- bounded (PDA, TM, grammar)
  const maxLen = ex.maxLen ?? 8;
  const member = ex.member!;
  if (typeof work === "string") {
    let g;
    try {
      g = parseGrammar(work);
    } catch (e) {
      return { ok: false, message: `The grammar doesn't parse: ${(e as Error).message}` };
    }
    if (!g.productions.length) return { ok: false, message: "Write some rules first." };
    const cnf = toCNF(g).grammar;
    for (const w of stringsUpTo(ex.alphabet, maxLen)) {
      const derives = cnf.productions.length ? cyk(cnf, w).accepted : false;
      if (derives !== member(w))
        return {
          ok: false,
          witness: w,
          message: derives ? `Your grammar generates ${show(w)}, but that string is not in the language.` : `Your grammar can't generate ${show(w)}, but that string is in the language.`,
        };
    }
    return { ok: true, message: `Correct on every string up to length ${maxLen}. (Grammars can't be compared exactly, so this is a thorough test rather than a proof.)` };
  }

  const m = work;
  if (!m.states.length) return { ok: false, message: "Add some states first." };
  if (!m.states.some((s) => s.initial)) return { ok: false, message: "Your machine needs an initial state." };
  const what = m.type === "pda" ? "PDA" : "Turing machine";
  for (const w of stringsUpTo(ex.alphabet, maxLen)) {
    const r = quickRun(m, w, { pdaAcceptance: "final" });
    if (r.verdict === "limit") {
      if (member(w)) return wrongOn(w, false, what, m.type === "tm" ? " (it runs forever on it)" : " (the search gave up)");
      if (m.type === "tm") return { ok: false, witness: w, message: `Your Turing machine runs forever on ${show(w)}. It should halt and reject it.` };
      continue;
    }
    const acc = r.verdict === "accept";
    if (acc !== member(w)) return wrongOn(w, acc, what);
  }
  return { ok: true, message: `Correct on every string up to length ${maxLen}. (This is a thorough test, not a proof: equivalence of ${m.type === "pda" ? "PDAs" : "Turing machines"} can't be decided.)` };
}

/** Two-way exercises: convert the student's 2DFA to a DFA and compare exactly. */
function checkTwoWay(ex: Exercise, work: Machine | string): CheckResult {
  if (typeof work === "string" || work.type !== "2fa") return { ok: false, message: "Build a two-way automaton for this exercise." };
  const m = work;
  if (!m.states.length) return { ok: false, message: "Add some states first." };
  if (!m.states.some((s) => s.initial)) return { ok: false, message: "Your automaton needs an initial state." };
  if (!analyzeTwoWay(m).deterministic)
    return { ok: false, message: "This has to be a two-way DFA, but your machine is nondeterministic (two moves for the same state and symbol). The Inspect panel shows where." };
  const foreign = inputAlphabet(m).find((c) => !ex.alphabet.includes(c));
  if (foreign) return { ok: false, message: `Your automaton reads "${foreign}", which is not in the alphabet {${ex.alphabet.join(", ")}}. Type < and > for the endmarkers ⊢ and ⊣.` };
  let r: Equivalence;
  try {
    r = compareFA(twoWayToDfa(m).dfa, ex.reference!());
  } catch (e) {
    return { ok: false, message: (e as Error).message };
  }
  if (!r.equal) return wrongOn(r.witness, r.acceptedBy === "first", "two-way DFA");
  if (ex.maxStates && m.states.length > ex.maxStates)
    return {
      ok: false,
      message: `Right language, but you used ${m.states.length} states and the limit is ${ex.maxStates}. Let the head move back instead of remembering everything.`,
    };
  return {
    ok: true,
    message: `Correct! Your two-way DFA was converted to an equivalent one-way DFA (${twoWayToDfa(m).dfa.states.length} states) and compared exactly, for strings of every length.`,
  };
}
