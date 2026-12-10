# Design notes

The assignment was to build a modern JFLAP that works as a smooth learning tool, without copying the old interface. This document explains the main decisions: what changed from JFLAP, what was left out, and how the project is tested.

## Guiding idea

JFLAP is very good at *doing* automata theory: it builds, runs and converts machines. Students, though, mostly get stuck on *why*. Why was this string rejected? Why is my DFA wrong? Why is this language not regular? So almost every feature here tries to answer a "why" question, not only to compute a result.

## What changed from JFLAP, and why

**No installation.** JFLAP needs Java, which many students no longer have set up. This is a static web page: open a link and start. Work is saved automatically in the browser, and any machine can be shared as a link.

**One editor and one simulator for every machine type.** In JFLAP each machine type has its own windows and menus. Here FAs, two-way FAs, PDAs, Turing machines (1 to 5 tapes), Mealy and Moore machines share one canvas and one test panel. Internally a single nondeterministic simulator searches over configurations for all of them (`src/core/sim.ts`). Each configuration remembers its parent, so the interface can always show the exact path that led to a verdict.

**Explanations instead of bare verdicts.**
- When a run is rejected, the test panel says why in plain language ("got stuck in q1: no transition on 'b'"), based on the deepest dead end. A Turing machine that revisits a configuration is reported as looping, not left running.
- The Inspect panel lists exactly which states and transitions make a machine nondeterministic, and which transitions are missing. Hovering an item highlights it on the canvas.
- The equivalence check returns the **shortest string** on which two machines disagree, not just "not equivalent". A shortest counterexample is the most useful hint a student can get.

**Conversions are shown, not just performed.** NFA → DFA has a step-by-step walkthrough. Minimization lets you hover each refinement round to color states by block. FA → regex shows each state being eliminated, and CNF conversion lists every step. Results open in new tabs, so the original stays next to the result for comparison.

**Practice with immediate feedback** (the biggest addition; JFLAP has nothing like it for most topics):
- *Exercises:* 17 tasks covering DFAs, NFAs, regular expressions, PDAs, Turing machines and grammars. The student builds an answer and presses *Check my answer*. Regular-language answers are checked **exactly**, by product-construction equivalence against a reference regex. PDA, TM and grammar answers are tested on every string up to a length bound, because equivalence is undecidable for them, and the message says so honestly. A wrong answer always comes with the shortest failing string.
- *Interactive subset construction:* the student fills in the NFA → DFA table. Every cell is checked, and a wrong cell is explained one state at a time, including ε-paths ("q3 is missing: q1 --b--> q2 --ε--> q3").
- *Pumping lemma games:* JFLAP has these too. Here, after each round the tool checks **every** legal split of the string and says whether the student's choice of w really beats all of them (which is the actual proof) or the student just got lucky against one split.

**More general algorithms where JFLAP has restrictions.**
- PDA → CFG works on any PDA. JFLAP requires a special form (one final state, every transition pops exactly one symbol). Here the PDA is normalized first, then the triple construction runs, and single-rule variables are inlined so the result reads like a textbook grammar.
- The FA simulator, the conversions and the `.jff` importer all accept multi-character transition labels, the way JFLAP does.

**Compatibility.** JFLAP `.jff` files open and save (FA, PDA, single- and multi-tape TM, Mealy, Moore, grammar, regex), so students and instructors can move between both tools.

## Two-way finite automata

Two-way automata were added later as a new machine type. JFLAP doesn't have them, and they are a good example of the "why" questions above: why does letting the head move left add no power, when it clearly makes some machines much smaller?

- **The model** follows the usual textbook (Hopcroft–Ullman) definition. The input is wrapped in endmarkers, ⊢ w ⊣. Every move is L or R, and the machine accepts by *entering* a final state, the same way the Turing machines here do. "Accept when the input ends" makes no sense for a head that can reach ⊣ several times. Getting stuck, or trying to move off either end, rejects.
- **No new simulator.** A two-way FA is one more case in `sim.ts`: a configuration is (state, head position). For Turing machines, a repeated configuration means "gave up". Here the simulator checks whether the repeat is on the same path, and if so reports a loop and a definite *reject*. There are only |Q|·(n+2) configurations, so this always shows up quickly. The rejection message prints that bound with the real numbers, because it's the thing students should take away.
- **The head trace** draws the run as space against time. A one-way DFA would draw a straight diagonal, while a two-way machine zigzags. Clicking between two cells lists the crossing sequence there. Crossing sequences are the classic way to prove two-way automata are regular, so the picture doubles as the first step of that proof.
- **2DFA → DFA uses Shepherdson's behaviour tables, not crossing sequences.** Both prove the same theorem, but a table has a short, checkable meaning ("coming back into this prefix in state q, the head leaves in state p"). The result isn't always minimal (the two-pass example gives 9 tables for a 4-state language), so it opens as a normal FA that you can minimize next. The construction runs a BFS over prefixes and keeps the shortest prefix for each new table, so every DFA state in the walkthrough comes with an example string. It only accepts deterministic machines: for a 2NFA the tables become relations and much harder to read.
- **Exercises with a state limit.** "4th symbol from the end is a with at most 6 states" can't be solved by a one-way DFA (it needs 16 states), so the student has to use the head's movement. The answers are converted to a DFA and compared exactly with a reference, like the other regular exercises.
- **A guided lesson** for students who never saw two-way automata in class. It is a banner over a real 2FA tab (like the exercise banner), not a separate page, so every step is done in the actual editor: the lesson swaps in the machine it talks about, pre-fills the input and opens the right panel.
- **No .jff support**, because JFLAP has no file format for these machines. Saving one explains this and points to share links.

## What was left out, on purpose

- **L-systems, Turing machine building blocks, unrestricted grammars.** They are rarely covered in an introductory course. The time went into feedback features instead.
- **LR(1)/LALR parsing.** SLR(1) shows the same ideas (items, closure, goto, shift/reduce conflicts) with much less to read.
- **A server or accounts.** Everything runs in the browser, so there is nothing to host or maintain, and no student data leaves the student's machine.

## Architecture

- `src/core/`: pure TypeScript with no UI. Contains the machine model, simulator, FA algorithms, regex, grammars (CNF, CYK, LL(1), SLR(1)), PDA → CFG, pumping lemma, exercises and the practice checker, and `.jff` I/O. Everything here is unit-tested.
- `src/components/`: React UI. It includes an SVG canvas editor with pan and zoom, a per-tab undo history, and an error boundary, so a crash in one tab shows a recovery screen instead of a blank page.
- Graph layout and edge geometry are adapted from Mans Hulden's `draw.js`, as the assignment allowed (credited in the README and in the source).

## Testing

- **Unit tests** (`npm test`, 83 tests). Many of them check algorithms against each other instead of against hand-written answers:
  - every PDA example is converted to a grammar, and CYK on that grammar must agree with the simulator on every string up to length 6;
  - a fully solved practice table must equal the automatic subset construction;
  - every exercise must accept its own reference solution;
  - every two-way example is converted to a DFA, and the DFA must agree with the simulator on every string up to length 8. For "k-th symbol from the end", a 2DFA with k+2 states must become a DFA that minimizes to the expected 2^k states;
  - for every pumping-lemma language that really is regular or context-free, the computer must find a winning split for every member string.
- **Browser smoke test** (`scripts/smoke.mjs`, 26 steps). It drives the real app in headless Chrome: building a machine by hand, stepping through runs, conversions, grammars, opening JFLAP files, exercises, the practice mode, two-way automata (trace, loop, conversion, lesson, exercise), and a deliberately corrupted tab.
- **CI.** GitHub Actions runs both suites on every push and pull request, and deploys to GitHub Pages only when everything passes.
