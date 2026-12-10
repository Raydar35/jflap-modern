import type { Machine, MachineType, Move, Transition } from "../core/types";

type S = [name: string, x: number, y: number, flags?: string]; // flags: "i" initial, "f" final
type T = [from: string, to: string, read: string, a?: string, b?: string];

function build(type: MachineType, states: S[], ts: T[], notes?: string, outputs?: Record<string, string>): Machine {
  return {
    type,
    notes,
    states: states.map(([name, x, y, f = ""]) => ({ id: name, name, x, y, initial: f.includes("i") || undefined, final: f.includes("f") || undefined, output: outputs?.[name] })),
    transitions: ts.map(([from, to, read, a, b], i): Transition => {
      const t: Transition = { id: `ex${i}`, from, to, read };
      if (type === "pda") Object.assign(t, { pop: a ?? "", push: b ?? "" });
      if (type === "tm") Object.assign(t, { write: a ?? "", move: (b ?? "R") as Move });
      if (type === "mealy") Object.assign(t, { output: a ?? "" });
      if (type === "2fa") Object.assign(t, { move: (a ?? "R") as Move });
      return t;
    }),
  };
}

type Op = [read: string, write: string, move: Move];
function twoTape(states: S[], ts: [from: string, to: string, t1: Op, t2: Op][], notes?: string): Machine {
  const m = build("tm", states, [], notes);
  m.tapes = 2;
  m.transitions = ts.map(([from, to, [r1, w1, m1], [r2, w2, m2]], i) => ({ id: `ex${i}`, from, to, read: r1, write: w1, move: m1, more: [{ read: r2, write: w2, move: m2 }] }));
  return m;
}

export interface Example {
  title: string;
  topic: string;
  blurb: string;
  machine?: Machine;
  grammar?: string;
  regex?: string;
  /** A pumping-lemma language id (see core/pumping.ts). */
  pumping?: string;
  /** Opens a guided lesson (see components/Lesson.tsx) instead of a plain tab. */
  lesson?: string;
}

export const EXAMPLES: Example[] = [
  {
    title: "Binary multiples of 3",
    topic: "DFA",
    blurb: "Each state is the remainder so far. Try 110 (6) and 111 (7).",
    machine: build(
      "fa",
      [
        ["r0", 160, 240, "if"],
        ["r1", 360, 240],
        ["r2", 560, 240],
      ],
      [
        ["r0", "r0", "0"],
        ["r0", "r1", "1"],
        ["r1", "r0", "1"],
        ["r1", "r2", "0"],
        ["r2", "r1", "0"],
        ["r2", "r2", "1"],
      ],
    ),
  },
  {
    title: "Ends in abb",
    topic: "NFA",
    blurb: "Guess where the final abb starts. Convert to a DFA to see the subset construction.",
    machine: build(
      "fa",
      [
        ["q0", 140, 240, "i"],
        ["q1", 320, 240],
        ["q2", 500, 240],
        ["q3", 680, 240, "f"],
      ],
      [
        ["q0", "q0", "a"],
        ["q0", "q0", "b"],
        ["q0", "q1", "a"],
        ["q1", "q2", "b"],
        ["q2", "q3", "b"],
      ],
    ),
  },
  {
    title: "a*b* with ε",
    topic: "ε-NFA",
    blurb: "An ε-move lets the machine switch from reading a's to reading b's.",
    machine: build(
      "fa",
      [
        ["q0", 200, 240, "i"],
        ["q1", 420, 240, "f"],
      ],
      [
        ["q0", "q0", "a"],
        ["q0", "q1", ""],
        ["q1", "q1", "b"],
      ],
    ),
  },
  {
    title: "Not minimal",
    topic: "DFA minimization",
    blurb: "Strings with an odd number of a's, with redundant states. Minimize it to get 2 states.",
    machine: build(
      "fa",
      [
        ["A", 140, 160, "i"],
        ["B", 340, 160, "f"],
        ["C", 140, 340],
        ["D", 340, 340, "f"],
        ["E", 540, 250],
      ],
      [
        ["A", "B", "a"],
        ["A", "C", "b"],
        ["B", "E", "a"],
        ["B", "D", "b"],
        ["C", "D", "a"],
        ["C", "A", "b"],
        ["D", "C", "a"],
        ["D", "B", "b"],
        ["E", "B", "a"],
        ["E", "E", "b"],
      ],
    ),
  },
  {
    title: "aⁿbⁿ",
    topic: "PDA",
    blurb: "Push an A for each a, pop one for each b. Accepts by final state.",
    machine: build(
      "pda",
      [
        ["q0", 160, 240, "i"],
        ["q1", 400, 240],
        ["q2", 620, 240, "f"],
      ],
      [
        ["q0", "q0", "a", "", "A"],
        ["q0", "q1", "", "", ""],
        ["q1", "q1", "b", "A", ""],
        ["q1", "q2", "", "Z", "Z"],
      ],
    ),
  },
  {
    title: "Even palindromes wwᴿ",
    topic: "PDA (nondeterministic)",
    blurb: "The machine guesses the middle. Step through abba to watch the branches.",
    machine: build(
      "pda",
      [
        ["push", 160, 240, "i"],
        ["pop", 400, 240],
        ["done", 620, 240, "f"],
      ],
      [
        ["push", "push", "a", "", "a"],
        ["push", "push", "b", "", "b"],
        ["push", "pop", "", "", ""],
        ["pop", "pop", "a", "a", ""],
        ["pop", "pop", "b", "b", ""],
        ["pop", "done", "", "Z", "Z"],
      ],
    ),
  },
  {
    title: "aⁿbⁿ decider",
    topic: "Turing machine",
    blurb: "Cross off an a (X) and a matching b (Y), repeat. Watch the tape.",
    machine: build(
      "tm",
      [
        ["q0", 140, 260, "i"],
        ["q1", 340, 160],
        ["q2", 540, 260],
        ["q3", 340, 380],
        ["q4", 560, 420, "f"],
      ],
      [
        ["q0", "q1", "a", "X", "R"],
        ["q0", "q3", "Y", "Y", "R"],
        ["q0", "q4", "", "", "S"],
        ["q1", "q1", "a", "a", "R"],
        ["q1", "q1", "Y", "Y", "R"],
        ["q1", "q2", "b", "Y", "L"],
        ["q2", "q2", "a", "a", "L"],
        ["q2", "q2", "Y", "Y", "L"],
        ["q2", "q0", "X", "X", "R"],
        ["q3", "q3", "Y", "Y", "R"],
        ["q3", "q4", "", "", "S"],
      ],
    ),
  },
  {
    title: "Binary increment",
    topic: "Turing machine (transducer)",
    blurb: "Adds 1 to a binary number. Try 1011 → 1100.",
    machine: build(
      "tm",
      [
        ["right", 160, 240, "i"],
        ["carry", 400, 240],
        ["done", 640, 240, "f"],
      ],
      [
        ["right", "right", "0", "0", "R"],
        ["right", "right", "1", "1", "R"],
        ["right", "carry", "", "", "L"],
        ["carry", "carry", "1", "0", "L"],
        ["carry", "done", "0", "1", "S"],
        ["carry", "done", "", "1", "S"],
      ],
    ),
  },
  {
    title: "Unary powers of two",
    topic: "Turing machine",
    blurb: "Cross out every second 0 on each pass. Try 0000 and 000.",
    machine: build(
      "tm",
      [
        ["first", 140, 170, "i"],
        ["second", 330, 170],
        ["accept", 540, 170, "f"],
        ["keep", 540, 350],
        ["cross", 330, 350],
        ["rewind", 140, 350],
      ],
      [
        ["first", "first", "X", "X", "R"],
        ["first", "second", "0", "0", "R"],

        ["second", "second", "X", "X", "R"],
        ["second", "keep", "0", "X", "R"],
        ["second", "accept", "", "", "S"],

        ["keep", "keep", "X", "X", "R"],
        ["keep", "cross", "0", "0", "R"],
        ["keep", "rewind", "", "", "L"],

        ["cross", "cross", "X", "X", "R"],
        ["cross", "keep", "0", "X", "R"],

        ["rewind", "rewind", "0", "0", "L"],
        ["rewind", "rewind", "X", "X", "L"],
        ["rewind", "first", "", "", "R"],
      ],
    ),
  },
  {
    title: "aⁿbⁿcⁿ on two tapes",
    topic: "Multi-tape Turing machine",
    blurb: "Copies the a's to tape 2, then checks them off against the b's (going left) and the c's (going right). Try aabbcc.",
    machine: twoTape(
      [
        ["start", 100, 260, "i"],
        ["copy a", 330, 260],
        ["match b", 560, 260],
        ["match c", 790, 260],
        ["accept", 790, 450, "f"],
      ],
      [
        ["start", "copy a", ["a", "a", "R"], ["", "a", "R"]],
        ["start", "accept", ["", "", "S"], ["", "", "S"]],
        ["copy a", "copy a", ["a", "a", "R"], ["", "a", "R"]],
        ["copy a", "match b", ["b", "b", "S"], ["", "", "L"]],
        ["match b", "match b", ["b", "b", "R"], ["a", "a", "L"]],
        ["match b", "match c", ["c", "c", "S"], ["", "", "R"]],
        ["match c", "match c", ["c", "c", "R"], ["a", "a", "R"]],
        ["match c", "accept", ["", "", "S"], ["", "", "S"]],
      ],
      "In a 2-tape transition, each row is one tape: read → write, move.",
    ),
  },
  {
    title: "Guided lesson: two-way automata",
    topic: "Two-way DFA",
    blurb: "Never seen them? Start here: six short steps in the real editor, about ten minutes.",
    lesson: "two-way",
  },
  {
    title: "Last symbol is a",
    topic: "Two-way DFA",
    blurb: "The smallest useful two-way DFA: run to ⊣, step back once, look.",
    machine: build(
      "2fa",
      [
        ["q0", 160, 260, "i"],
        ["q1", 400, 260],
        ["acc", 640, 260, "f"],
      ],
      [
        ["q0", "q0", "⊢", "R"],
        ["q0", "q0", "a", "R"],
        ["q0", "q0", "b", "R"],
        ["q0", "q1", "⊣", "L"],
        ["q1", "acc", "a", "R"],
      ],
      "Right to ⊣, one step back, then check for an a.",
    ),
  },
  {
    title: "3rd symbol from the end is a",
    topic: "Two-way DFA",
    blurb: "Run to ⊣, step back three cells and look. 5 states; the smallest one-way DFA needs 8. Convert it and see.",
    machine: build(
      "2fa",
      [
        ["q0", 140, 260, "i"],
        ["p1", 340, 260],
        ["p2", 540, 260],
        ["p3", 740, 260],
        ["acc", 740, 440, "f"],
      ],
      [
        ["q0", "q0", "⊢", "R"],
        ["q0", "q0", "a", "R"],
        ["q0", "q0", "b", "R"],
        ["q0", "p1", "⊣", "L"],
        ["p1", "p2", "a", "L"],
        ["p1", "p2", "b", "L"],
        ["p2", "p3", "a", "L"],
        ["p2", "p3", "b", "L"],
        ["p3", "acc", "a", "R"],
      ],
      "Read the trace under the tape: one pass right, then three steps back.",
    ),
  },
  {
    title: "Two passes: even a's and odd b's",
    topic: "Two-way DFA",
    blurb: "Check one condition, rewind to ⊢, check the other. An intersection without the product construction.",
    machine: build(
      "2fa",
      [
        ["even a", 130, 200, "i"],
        ["odd a", 130, 420],
        ["rewind", 380, 200],
        ["even b", 630, 200],
        ["odd b", 630, 420],
        ["acc", 860, 420, "f"],
      ],
      [
        ["even a", "even a", "⊢", "R"],
        ["even a", "odd a", "a", "R"],
        ["odd a", "even a", "a", "R"],
        ["even a", "even a", "b", "R"],
        ["odd a", "odd a", "b", "R"],
        ["even a", "rewind", "⊣", "L"],
        ["rewind", "rewind", "a", "L"],
        ["rewind", "rewind", "b", "L"],
        ["rewind", "even b", "⊢", "R"],
        ["even b", "even b", "a", "R"],
        ["even b", "odd b", "b", "R"],
        ["odd b", "even b", "b", "R"],
        ["odd b", "odd b", "a", "R"],
        ["odd b", "acc", "⊣", "L"],
      ],
      "Pass 1 counts a's, pass 2 counts b's. Try aab and aabb.",
    ),
  },
  {
    title: "A two-way DFA that loops",
    topic: "Two-way DFA",
    blurb: "Accepts a*, but bounces forever on any b. The simulator still gives a definite answer.",
    machine: build(
      "2fa",
      [
        ["q0", 220, 260, "i"],
        ["q1", 520, 260],
        ["acc", 220, 440, "f"],
      ],
      [
        ["q0", "q0", "⊢", "R"],
        ["q0", "q0", "a", "R"],
        ["q0", "q1", "b", "L"],
        ["q1", "q0", "a", "R"],
        ["q1", "q1", "b", "L"],
        ["q1", "q0", "⊢", "R"],
        ["q0", "acc", "⊣", "L"],
      ],
      "Only (state, head position) matters, so a repeat means a loop. Try ab.",
    ),
  },
  {
    title: "Rising-edge detector",
    topic: "Mealy machine",
    blurb: "Outputs 1 exactly when the input goes from 0 to 1.",
    machine: build(
      "mealy",
      [
        ["low", 220, 240, "i"],
        ["high", 480, 240],
      ],
      [
        ["low", "low", "0", "0"],
        ["low", "high", "1", "1"],
        ["high", "high", "1", "0"],
        ["high", "low", "0", "0"],
      ],
    ),
  },
  {
    title: "Count a's mod 3",
    topic: "Moore machine",
    blurb: "Each state outputs the count of a's so far, mod 3.",
    machine: build(
      "moore",
      [
        ["c0", 180, 240, "i"],
        ["c1", 400, 140],
        ["c2", 400, 340],
      ],
      [
        ["c0", "c1", "a"],
        ["c1", "c2", "a"],
        ["c2", "c0", "a"],
        ["c0", "c0", "b"],
        ["c1", "c1", "b"],
        ["c2", "c2", "b"],
      ],
      undefined,
      { c0: "0", c1: "1", c2: "2" },
    ),
  },
  {
    title: "Balanced parentheses",
    topic: "Context-free grammar",
    blurb: "Try (()()) in the derivation and CYK tools.",
    grammar: "S -> (S)S | ε",
  },
  {
    title: "Arithmetic expressions",
    topic: "LL(1) grammar",
    blurb: "A classic LL(1) grammar. Look at FIRST/FOLLOW and parse a+a*(a).",
    grammar: "E -> T R\nR -> + T R | ε\nT -> F Y\nY -> * F Y | ε\nF -> ( E ) | a",
  },
  {
    title: "Even number of a's",
    topic: "Right-linear grammar",
    blurb: "A regular grammar. Convert it to an FA.",
    grammar: "S -> aA | bS | ε\nA -> aS | bA",
  },
  {
    title: "Contains aa or bb",
    topic: "Regular expression",
    blurb: "Convert to an NFA, then a minimal DFA.",
    regex: "(a+b)*(aa+bb)(a+b)*",
  },
  {
    title: "aⁿbⁿ is not regular",
    topic: "Pumping lemma",
    blurb: "Play against the regular pumping lemma: pick a w the computer can't split.",
    pumping: "reg-anbn",
  },
  {
    title: "aⁿbⁿcⁿ is not context-free",
    topic: "Pumping lemma",
    blurb: "The context-free version: w = uvxyz with two pumped parts.",
    pumping: "cf-anbncn",
  },
];

/** The machine of a built-in example, by title (a fresh copy). */
export function exampleMachine(title: string): Machine {
  const ex = EXAMPLES.find((e) => e.title === title);
  if (!ex?.machine) throw new Error(`No example machine called "${title}"`);
  return structuredClone(ex.machine);
}
