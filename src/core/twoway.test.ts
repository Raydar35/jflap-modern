import { describe, expect, it } from "vitest";
import { EXAMPLES } from "../examples";
import { checkExercise, EXERCISES, exerciseById } from "./exercises";
import { compareFA, minimizeDFA, nfaToDfa } from "./fa";
import { parseRegex, regexToNFA } from "./regex";
import { pathTo, quickRun, Run } from "./sim";
import { analyzeTwoWay, behaviourTable, crossingSequence, twoWayToDfa } from "./twoway";
import { transitionLabel, type Machine, type Move } from "./types";

// ---------------------------------------------------------------- helpers

type T = [from: string, to: string, read: string, move: Move];
/** A two-way FA from a compact description. Flags: "i" initial, "f" final. */
function tw(states: [string, string?][], ts: T[]): Machine {
  return {
    type: "2fa",
    states: states.map(([n, f = ""]) => ({ id: n, name: n, x: 0, y: 0, initial: f.includes("i") || undefined, final: f.includes("f") || undefined })),
    transitions: ts.map(([from, to, read, move], i) => ({ id: `t${i}`, from, to, read, move })),
  };
}

function strings(alphabet: string[], maxLen: number): string[] {
  const out = [""];
  let layer = [""];
  for (let n = 1; n <= maxLen; n++) {
    layer = layer.flatMap((w) => alphabet.map((c) => w + c));
    out.push(...layer);
  }
  return out;
}

/** k-th symbol from the end is a: scan right, then k steps back. k+2 states. */
function kthFromEnd(k: number): Machine {
  const ts: T[] = [
    ["q0", "q0", "⊢", "R"],
    ["q0", "q0", "a", "R"],
    ["q0", "q0", "b", "R"],
    ["q0", "p1", "⊣", "L"],
  ];
  for (let i = 1; i < k; i++) ts.push([`p${i}`, `p${i + 1}`, "a", "L"], [`p${i}`, `p${i + 1}`, "b", "L"]);
  ts.push([`p${k}`, "acc", "a", "R"]);
  const states: [string, string?][] = [["q0", "i"], ...Array.from({ length: k }, (_, i): [string] => [`p${i + 1}`]), ["acc", "f"]];
  return tw(states, ts);
}

const accepts = (m: Machine, w: string) => quickRun(m, w).verdict === "accept";
const twoWayExamples = EXAMPLES.filter((e) => e.machine?.type === "2fa").map((e) => [e.title, e.machine!] as const);
const looping = EXAMPLES.find((e) => e.title.includes("loops"))!.machine!;

// ---------------------------------------------------------------- simulator

describe("two-way FA simulation", () => {
  it("accepts by entering a final state, wherever the head is", () => {
    const m = kthFromEnd(3);
    expect(accepts(m, "abaab")).toBe(true); // ...a a b: 3rd from the end is a
    expect(accepts(m, "abbab")).toBe(false);
    expect(accepts(m, "aab")).toBe(true);
    expect(accepts(m, "ab")).toBe(false); // too short: the head hits ⊢
    expect(accepts(m, "")).toBe(false);
  });

  it("moves the head both ways over ⊢ w ⊣", () => {
    const r = new Run(kthFromEnd(3), "aab");
    r.runToEnd();
    const path = pathTo(r.explanation()).map((c) => c.pos);
    // ⊢ a a b ⊣ = positions 0..4: right to ⊣, then back three cells, then accept moving right
    expect(path).toEqual([0, 1, 2, 3, 4, 3, 2, 1, 2]);
  });

  it("detects a loop and still rejects definitely", () => {
    const r = new Run(looping, "ab");
    expect(r.runToEnd()).toBe("reject");
    expect(r.loop).not.toBeNull();
    const { config, first } = r.loop!;
    expect([config.state, config.pos]).toEqual([first.state, first.pos]);
    expect(quickRun(looping, "ab").looped).toBe(true);
    expect(quickRun(looping, "aaa")).toMatchObject({ verdict: "accept" });
    expect(quickRun(looping, "aaa").looped).toBeUndefined();
  });

  it("never runs longer than |Q|·(n+2) steps", () => {
    for (const [, m] of twoWayExamples)
      for (const w of strings(["a", "b"], 6)) {
        const r = new Run(m, w);
        r.runToEnd();
        expect(r.verdict).not.toBe("limit");
        expect(r.steps).toBeLessThanOrEqual(m.states.length * (w.length + 2) + 1);
      }
  });

  it("rejects a move off the tape instead of crashing", () => {
    const m = tw([["q0", "i"], ["f", "f"]], [["q0", "f", "⊢", "L"]]);
    expect(quickRun(m, "a").verdict).toBe("reject");
  });

  it("branches when nondeterministic (2NFA), without calling a merge of branches a loop", () => {
    // Guess: either accept right away on an a, or skip it. Accepts strings containing an a.
    const m = tw(
      [["q", "i"], ["f", "f"]],
      [
        ["q", "q", "⊢", "R"],
        ["q", "q", "a", "R"],
        ["q", "q", "b", "R"],
        ["q", "f", "a", "R"],
      ],
    );
    expect(analyzeTwoWay(m).deterministic).toBe(false);
    expect(accepts(m, "bba")).toBe(true);
    expect(accepts(m, "bbb")).toBe(false);
    const r = new Run(m, "bbb");
    r.runToEnd();
    expect(r.loop).toBeNull();
  });

  it("labels transitions with the head move", () => {
    expect(transitionLabel({ id: "x", from: "a", to: "b", read: "⊣", move: "L" }, "2fa")).toBe("⊣ → L");
  });
});

// ---------------------------------------------------------------- analysis

describe("two-way FA analysis", () => {
  it("finds illegal moves, nondeterminism and missing moves", () => {
    const m = tw(
      [["q0", "i"], ["q1"], ["f", "f"]],
      [
        ["q0", "q1", "⊢", "L"],
        ["q1", "f", "⊣", "R"],
        ["q1", "q0", "a", "R"],
        ["q1", "f", "a", "L"],
      ],
    );
    const a = analyzeTwoWay(m);
    expect(a.deterministic).toBe(false);
    const kinds = a.issues.map((i) => i.kind);
    expect(kinds.filter((k) => k === "off-tape")).toHaveLength(2);
    expect(kinds).toContain("conflict");
    expect(kinds).toContain("missing");
    expect(analyzeTwoWay(kthFromEnd(2)).deterministic).toBe(true);
  });
});

// ---------------------------------------------------------------- Shepherdson

describe("2DFA → DFA (Shepherdson's construction)", () => {
  it("agrees with the simulator on every string up to length 8, for every example", () => {
    for (const [title, m] of twoWayExamples) {
      const { dfa } = twoWayToDfa(m);
      for (const w of strings(["a", "b"], 8)) expect([title, w, accepts(dfa, w)]).toEqual([title, w, accepts(m, w)]);
    }
  });

  it("recognizes the right language for k-th from the end", () => {
    for (const k of [1, 2, 3, 4]) {
      const { dfa } = twoWayToDfa(kthFromEnd(k));
      const ref = regexToNFA(parseRegex(`(a+b)*a${"(a+b)".repeat(k - 1)}`));
      expect(compareFA(dfa, ref).equal).toBe(true);
    }
  });

  it("shows the exponential blow-up: k+2 states become 2^k after minimizing", () => {
    for (const k of [1, 2, 3, 4]) {
      const m = kthFromEnd(k);
      expect(m.states).toHaveLength(k + 2);
      const min = minimizeDFA(twoWayToDfa(m).dfa).dfa;
      // The minimal DFA has 2^k states (one more if the minimizer keeps an explicit dead state).
      const live = min.states.length;
      expect(live).toBeGreaterThanOrEqual(2 ** k);
      expect(live).toBeLessThanOrEqual(2 ** k + 1);
    }
  });

  it("explains each DFA state as a behaviour table with its shortest prefix", () => {
    const { tables, steps } = twoWayToDfa(kthFromEnd(3));
    expect(tables[0].prefix).toBe("");
    expect(tables[0].rows[0].from).toMatch(/start in q0 on ⊢/);
    expect(new Set(tables.map((t) => t.prefix)).size).toBe(tables.length);
    expect(steps.filter((s) => s.isNew)).toHaveLength(tables.length - 1);
    const t = behaviourTable(kthFromEnd(3), "ab");
    expect(t.rows.find((r) => r.from === "come back in p3")!.exit).toBe("reject"); // p3 reads b
    expect(t.rows.find((r) => r.from === "come back in p2")!.exit).toBe("accept"); // p2 steps onto a, p3 accepts
  });

  it("refuses nondeterministic machines with a clear message", () => {
    const m = tw([["q", "i"], ["f", "f"]], [["q", "q", "a", "R"], ["q", "f", "a", "R"]]);
    expect(() => twoWayToDfa(m)).toThrow(/deterministic/);
  });

  it("works on the looping example (loops become reject)", () => {
    const { dfa } = twoWayToDfa(looping);
    expect(compareFA(dfa, regexToNFA(parseRegex("a*"))).equal).toBe(true);
  });
});

// ---------------------------------------------------------------- crossing sequences

describe("crossing sequences", () => {
  it("alternates right and left crossings", () => {
    const r = new Run(kthFromEnd(3), "aab");
    r.runToEnd();
    const run = pathTo(r.explanation()).map((c) => ({ state: c.state, pos: c.pos }));
    // ⊢ a a b ⊣: boundary 3 sits between the second a and the b. Crossed right in q0, then left in p2.
    const cs = crossingSequence(run, 3);
    expect(cs.map((c) => c.dir)).toEqual(["R", "L"]);
    expect(cs.map((c) => c.state)).toEqual(["q0", "p2"]);
  });
});

// ---------------------------------------------------------------- exercises

describe("two-way exercises", () => {
  const solutions: Record<string, Machine> = {
    "2dfa-4th-last": kthFromEnd(4),
    "2dfa-two-passes": (() => {
      const ts: T[] = [["a0", "a0", "⊢", "R"]];
      for (let i = 0; i < 4; i++) ts.push([`a${i}`, `a${(i + 1) % 4}`, "a", "R"], [`a${i}`, `a${i}`, "b", "R"]);
      ts.push(["a0", "back", "⊣", "L"], ["back", "back", "a", "L"], ["back", "back", "b", "L"], ["back", "b0", "⊢", "R"]);
      for (let j = 0; j < 5; j++) ts.push([`b${j}`, `b${(j + 1) % 5}`, "b", "R"], [`b${j}`, `b${j}`, "a", "R"]);
      ts.push(["b0", "acc", "⊣", "L"]);
      const states: [string, string?][] = [["a0", "i"], ["a1"], ["a2"], ["a3"], ["back"], ["b0"], ["b1"], ["b2"], ["b3"], ["b4"], ["acc", "f"]];
      return tw(states, ts);
    })(),
    "2dfa-second-eq": (() => {
      const ts: T[] = [["s0", "s1", "⊢", "R"], ["s1", "s2", "a", "R"], ["s1", "s2", "b", "R"], ["s2", "ra", "a", "R"], ["s2", "rb", "b", "R"]];
      for (const x of ["a", "b"]) {
        ts.push([`r${x}`, `r${x}`, "a", "R"], [`r${x}`, `r${x}`, "b", "R"], [`r${x}`, `r${x}1`, "⊣", "L"]);
        ts.push([`r${x}1`, `r${x}2`, "a", "L"], [`r${x}1`, `r${x}2`, "b", "L"], [`r${x}2`, "acc", x, "R"]);
      }
      const states: [string, string?][] = [["s0", "i"], ["s1"], ["s2"], ["ra"], ["ra1"], ["ra2"], ["rb"], ["rb1"], ["rb2"], ["acc", "f"]];
      return tw(states, ts);
    })(),
  };

  it("every two-way exercise accepts a correct solution and rejects an empty attempt", () => {
    const ids = EXERCISES.filter((e) => e.kind === "2dfa").map((e) => e.id);
    expect(ids.sort()).toEqual(Object.keys(solutions).sort());
    for (const id of ids) {
      const ex = exerciseById(id)!;
      expect([id, checkExercise(ex, solutions[id]).ok]).toEqual([id, true]);
      expect(checkExercise(ex, { type: "2fa", states: [], transitions: [] }).ok).toBe(false);
    }
  });

  it("reference languages match their descriptions", () => {
    const desc: Record<string, (w: string) => boolean> = {
      "2dfa-4th-last": (w) => w.length >= 4 && w[w.length - 4] === "a",
      "2dfa-two-passes": (w) => (w.split("a").length - 1) % 4 === 0 && (w.split("b").length - 1) % 5 === 0,
      "2dfa-second-eq": (w) => w.length >= 2 && w[1] === w[w.length - 2],
    };
    for (const [id, member] of Object.entries(desc)) {
      const ref = nfaToDfa(exerciseById(id)!.reference!()).dfa;
      for (const w of strings(["a", "b"], 9)) expect([id, w, accepts(ref, w)]).toEqual([id, w, member(w)]);
    }
  });

  it("gives the shortest counterexample for a wrong answer", () => {
    const r = checkExercise(exerciseById("2dfa-4th-last")!, kthFromEnd(3));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.witness).toBe("aaa"); // too short for "4th from the end", but a 3rd-from-the-end machine accepts it
  });

  it("enforces the state limit only after the language is right", () => {
    const big = kthFromEnd(4);
    big.states.push({ id: "x", name: "x", x: 0, y: 0 }, { id: "y", name: "y", x: 0, y: 0 });
    const r = checkExercise(exerciseById("2dfa-4th-last")!, big);
    expect(r.ok).toBe(false);
    expect(r.message).toMatch(/Right language, but you used 8 states/);
  });

  it("insists on determinism", () => {
    const m = kthFromEnd(4);
    m.transitions.push({ id: "dup", from: "q0", to: "p1", read: "a", move: "R" });
    const r = checkExercise(exerciseById("2dfa-4th-last")!, m);
    expect(r.ok).toBe(false);
    expect(r.message).toMatch(/nondeterministic/);
  });
});
