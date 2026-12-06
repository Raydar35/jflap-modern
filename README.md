# Automata Studio

A modern, browser-based take on [JFLAP](https://www.jflap.org/) for learning automata theory. You build machines by drawing them, step through inputs, and watch conversions happen one step at a time. There's nothing to install: it's a static web app.

**Try it in your browser: https://sebaasr.github.io/jflap-modern/**

![Stepping through an NFA](docs/simulate.png)

## What it does

**Machines:** finite automata (DFA / NFA / ε-NFA), two-way finite automata (2DFA / 2NFA), pushdown automata, Turing machines with 1 to 5 tapes, Mealy and Moore machines.

**Editing**
- Double-click to add a state. Drag from a state's outer ring (or Shift-drag) to add a transition. Drop on empty space to create and connect a new state in one move.
- Right-click menus, inline label editors, undo/redo, pan and zoom, and auto-layout.
- In an FA, type `a, b` to add several transitions at once. An empty field means ε (or the blank □ on a TM).

**Simulation**
- **Step through:** an input tape with a read head, every live configuration (with the stack for PDAs and the tape for TMs), and a count on each state when a nondeterministic machine is in several places at once. You can step backwards.
- When the run finishes you get the **accepting path**, or a plain-language reason it was rejected ("got stuck in q1: no transition on 'b'"). Turing machines that revisit a configuration are reported as looping.
- **Multiple inputs:** paste a list of strings and optionally write `yes`/`no` after each one. It checks your expectations, which makes it quick to grade your own homework.
- PDA acceptance by final state, empty stack, or either.
- **Multi-tape Turing machines:** choose 1 to 5 tapes from the canvas header. Each transition has one read / write / move row per tape. Every tape is shown while stepping, and the input starts on tape 1.

**Two-way finite automata** (New → Two-Way Finite Automaton). The head reads ⊢ w ⊣ and can move left or right, but it never writes. Type `<` and `>` for the endmarkers. New to them? Press **Want to learn?** on any empty two-way FA (or New → Learn: two-way automata) for a six-step guided lesson that runs in the real editor: each step loads a machine, fills in an input and opens the panel to look at.
- The Test panel draws a **head trace**: one row per step, so you can watch the head go back and forth. Click between two cells to see the **crossing sequence** at that boundary.
- If a run repeats a configuration it is reported as a **loop**, with the two steps where it happened. A configuration is just (state, head position), so this always shows up within |Q|·(n+2) steps and the answer is never "gave up".
- **2DFA → DFA** with Shepherdson's construction, shown step by step. Each DFA state is a *behaviour table*: where the head comes back out of the prefix read so far. The "3rd symbol from the end" example has 5 states and turns into the 8-state minimal DFA. That gap is the interesting part: two-way machines can be exponentially smaller.
- Inspect flags moves off the tape (L on ⊢, R on ⊣), nondeterminism and missing moves. You can also check equivalence against a regular expression and get the shortest counterexample.

![Two-way DFA with its head trace](docs/two-way.png)

**Exercises with automatic checking** (Exercises in the top bar). 20 exercises cover DFAs, NFAs, two-way DFAs, regular expressions, PDAs, Turing machines and grammars. Build your answer and press *Check my answer*. If it's wrong, you get the **shortest string** where your answer and the language disagree.
- Regular-language exercises are checked *exactly*, by an equivalence check against a reference answer. Two-way DFA answers are converted to a DFA first, so they are exact too. Two of them have a state limit that no one-way DFA can meet.
- PDA, TM and grammar exercises are tested on every string up to a length bound, since equivalence is undecidable there.

Solved exercises are remembered in the browser.

![Exercise feedback](docs/exercise.png)

**Inspect:** shows whether the machine is a DFA, and if not, exactly which states or transitions make it nondeterministic. It also lists missing transitions and unreachable states, and hovering an item highlights it on the canvas.

**Conversions** (results open in new tabs so you can compare)
- NFA → DFA with a **step-by-step walkthrough** of the subset construction
- **Practice the subset construction yourself:** fill in the table one cell at a time. Each answer is checked, and a mistake is explained state by state, following ε-paths ("q3 is missing: q1 --b--> q2 --ε--> q3").
- DFA minimization; hover each refinement round to color the original states by block
- Add a trap state, remove ε-transitions, complement, and intersection / union / difference of two FAs
- FA → regular expression (state elimination, shown state by state)
- FA → right-linear grammar
- **Equivalence check** against a regex or another machine. When they differ, you get the **shortest counterexample string**.

![Subset construction walkthrough](docs/subset-construction.png)

**Grammars**
- Brute-force leftmost derivation with a parse tree, using *your* rules
- CYK with the full table and the parse tree
- FIRST / FOLLOW, the LL(1) parse table (conflicts highlighted), and a parse trace
- SLR(1): the LR(0) item sets, the ACTION / GOTO table (conflicts highlighted), a shift-reduce trace and the parse tree
- Conversion to Chomsky normal form with each step shown; CFG → PDA; right-linear grammar → FA
- **PDA → CFG** using the [p X q] triple construction, with a legend for each variable. It works on any PDA (JFLAP only accepts PDAs in a special form): the machine is normalized first, and the result is cleaned up so it reads like a textbook grammar.

![CYK](docs/cyk.png)

**Pumping lemma games** for regular and context-free languages (16 languages). Play either side:
- *You try to break it:* the computer picks m and the split, you pick w and i.
- *You try to pump it:* you pick m and the split, the computer picks w and i.

After each round it checks *every* legal split of the string, so it can tell you whether your w really works against all of them, which is the actual proof, or whether you just got lucky.

![Pumping lemma game](docs/pumping.png)

**Regular expressions:** Thompson's construction to an ε-NFA, or straight to a (minimal) DFA. You can test strings and compare two expressions, with a counterexample when they differ.

**Files**
- Opens and saves **JFLAP `.jff` files** (FA, PDA, TM including multi-tape, Mealy, Moore, grammar, regex), so work moves between the two tools. You can also drag a file onto the page. JFLAP has no two-way automata, so those are kept with autosave and share links instead.
- Export to PNG or SVG, or copy a **share link** that has the whole machine encoded in the URL.
- Everything autosaves in the browser.

The reasoning behind these choices, including what was left out on purpose, is in [docs/DESIGN.md](docs/DESIGN.md).

## Coming from JFLAP

| JFLAP | Automata Studio |
| --- | --- |
| Input → Step with Closure | Test → Step through |
| Input → Multiple Run | Test → Multiple inputs |
| Test → Highlight Nondeterminism | Inspect |
| Test → Compare Equivalence | Convert → Check equivalence (with a counterexample) |
| Convert → Convert to DFA / Minimize DFA | Convert (with a walkthrough / hoverable rounds) |
| Convert → Convert FA to RE / to Grammar | Convert → Other representations |
| Grammar → CYK Parse / Brute Force / LL(1) / SLR(1) | Grammar tab → CYK / Derivation / LL(1) / SLR(1) |
| Convert → Convert PDA to Grammar | PDA → Convert → PDA → context-free grammar |
| Regular / Context-Free Pumping Lemma | New → Pumping Lemma |
| `λ` | `ε` (`λ` and `!` are also accepted when typing) |
| (not in JFLAP) | New → Two-Way Finite Automaton |

## Running it

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # unit tests for all the algorithms
npm run build      # static site in dist/
```

`npm run smoke` drives the running dev server in a headless Chromium-based browser (it uses an installed Edge or Chrome) and clicks through the main features, including a deliberately corrupted tab to check that a crash stays inside that tab.

Every push and pull request runs the unit tests and the browser smoke test (headless Chrome against the production build) in GitHub Actions. Pushes to `main` then deploy to GitHub Pages through `.github/workflows/deploy.yml`. To turn that on, set Settings → Pages → Source to **GitHub Actions**.

## How it's organized

```
src/core/        pure TypeScript, no UI. Everything here is unit-tested.
  types.ts       the machine model (shared by all machine types)
  sim.ts         one nondeterministic simulator for FA / PDA / TM / Mealy / Moore
  twoway.ts      two-way FA analysis, behaviour tables, 2DFA → DFA (Shepherdson)
  fa.ts          analysis, subset construction, minimization, ε-removal,
                 equivalence, products, state elimination, FA → grammar
  regex.ts       parser, printer, simplifier, Thompson's construction
  grammar.ts     parsing, CNF, CYK, derivations, FIRST/FOLLOW, LL(1), CFG → PDA
  lr.ts          LR(0) item sets, SLR(1) table and shift-reduce parser
  pdaToCfg.ts    PDA → CFG (normalization + triple construction)
  pumping.ts     pumping lemma languages, splits and both computer strategies
  exercises.ts   practice exercises and the answer checker
  jff.ts         JFLAP .jff import/export
  layout.ts      automatic layout for generated machines
src/components/  React UI: SVG canvas editor, test / inspect / convert panels,
                 grammar and regex views
src/examples/    the built-in example gallery
```

The simulator treats every machine as a search over configurations, which is how JFLAP's stepping works. Each configuration keeps a link to its parent, so the UI can always show the path that led to a verdict.

## Credits

- The original [JFLAP](https://www.jflap.org/) by Susan Rodger and her students at Duke, which this project reimagines.
- The automatic layout (BFS layers from the start state) and the self-loop / opposite-edge curve geometry are adapted from Mans Hulden's [bimachine-learning-jsdemo](https://mhulden.github.io/bimachine-learning-jsdemo/) (`draw.js`). See `src/core/layout.ts` and `src/components/geometry.ts`.

## License

MIT. See [LICENSE](LICENSE).
