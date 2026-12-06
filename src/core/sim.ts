// A single nondeterministic simulation engine for every machine type.
// A run keeps a frontier of configurations and expands all of them at once per
// step, the way JFLAP's "step" button works, but also remembers parent links so
// the UI can show the exact path that led to acceptance (or the deepest dead end).

import { BLANK, LEFT_END, RIGHT_END, tapeCount, tapeOps, type Machine, type State, type Transition } from "./types";

export type PdaAcceptance = "final" | "empty" | "both";

export interface SimOptions {
  pdaAcceptance?: PdaAcceptance;
  initialStack?: string;
  /** Upper bound on configurations created before we give up (infinite loops). */
  maxConfigs?: number;
  maxStack?: number;
}

export interface Config {
  id: number;
  state: string;
  /** Input position (FA / PDA / Mealy / Moore). Two-way FA: head position on ⊢ w ⊣ (0 is ⊢, n+1 is ⊣). */
  pos: number;
  /** PDA stack, top = index 0. */
  stack: string;
  /** TM tape and head (tape 1 for a multi-tape machine). */
  tape: string[];
  head: number;
  /** Multi-tape TM: tapes 2, 3, … */
  more?: { tape: string[]; head: number }[];
  /** Transducer output so far. */
  output: string;
  parent: Config | null;
  via: Transition | null;
  depth: number;
  status: "active" | "accepted" | "rejected";
}

export type Verdict = "accept" | "reject" | "running" | "limit";

let nextId = 1;

export class Run {
  readonly m: Machine;
  readonly input: string;
  readonly opts: Required<SimOptions>;
  private byId: Map<string, State>;
  private out: Map<string, Transition[]>;
  frontier: Config[] = [];
  accepted: Config[] = [];
  rejected: Config[] = [];
  steps = 0;
  created = 0;
  hitLimit = false;
  /** A Turing machine revisited an identical configuration: it would run forever. */
  looped = false;
  /**
   * Two-way FA: a configuration repeated on its own path, so that path cycles forever.
   * `config` is the repeat (its parent chain is the whole run) and `first` the earlier copy.
   * A 2FA has only |Q|·(n+2) configurations, so this is always detected and the verdict stays definite.
   */
  loop: { config: Config; first: Config } | null = null;
  private seen = new Set<string>();

  constructor(m: Machine, input: string, opts: SimOptions = {}) {
    this.m = m;
    this.input = input;
    this.opts = {
      pdaAcceptance: opts.pdaAcceptance ?? "final",
      initialStack: opts.initialStack ?? "Z",
      maxConfigs: opts.maxConfigs ?? 20000,
      maxStack: opts.maxStack ?? 200,
    };
    this.byId = new Map(m.states.map((s) => [s.id, s]));
    this.out = new Map();
    for (const t of m.transitions) {
      if (!this.out.has(t.from)) this.out.set(t.from, []);
      this.out.get(t.from)!.push(t);
    }
    const start = m.states.find((s) => s.initial);
    if (!start) return;
    const tape = m.type === "tm" ? (input.length ? [...input] : [BLANK]) : [];
    const startOutput = m.type === "moore" ? start.output ?? "" : "";
    this.add({
      id: nextId++,
      state: start.id,
      pos: 0,
      stack: m.type === "pda" ? this.opts.initialStack : "",
      tape,
      head: 0,
      more: tapeCount(m) > 1 ? Array.from({ length: tapeCount(m) - 1 }, () => ({ tape: [BLANK], head: 0 })) : undefined,
      output: startOutput,
      parent: null,
      via: null,
      depth: 0,
      status: "active",
    });
  }

  get verdict(): Verdict {
    if (this.accepted.length) return "accept";
    if (this.frontier.length === 0) return this.hitLimit || (this.looped && this.m.type === "tm") ? "limit" : "reject";
    return "running";
  }

  get done() {
    return this.verdict !== "running";
  }

  /** All configurations currently worth showing on the canvas. */
  get live(): Config[] {
    return [...this.frontier, ...this.accepted];
  }

  private key(c: Config): string {
    switch (this.m.type) {
      case "pda":
        return `${c.state}|${c.pos}|${c.stack}`;
      case "tm":
        return `${c.state}|${c.head}|${c.tape.join("")}${(c.more ?? []).map((t) => `|${t.head}|${t.tape.join("")}`).join("")}`;
      default:
        return `${c.state}|${c.pos}`;
    }
  }

  private isAccepting(c: Config): boolean {
    const s = this.byId.get(c.state);
    const atEnd = c.pos === this.input.length;
    switch (this.m.type) {
      case "fa":
        return atEnd && !!s?.final;
      case "pda": {
        const f = atEnd && !!s?.final;
        const e = atEnd && c.stack.length === 0;
        return this.opts.pdaAcceptance === "final" ? f : this.opts.pdaAcceptance === "empty" ? e : f || e;
      }
      case "tm":
      case "2fa":
        return !!s?.final;
      case "mealy":
      case "moore":
        return atEnd;
    }
  }

  private add(c: Config) {
    const k = this.key(c);
    if (this.seen.has(k)) {
      if (this.m.type === "tm") this.looped = true;
      if (this.m.type === "2fa" && !this.loop) {
        // Only a repeat on the same path is a loop; in a 2NFA two branches may simply meet.
        for (let a = c.parent; a; a = a.parent)
          if (this.key(a) === k) {
            this.loop = { config: c, first: a };
            break;
          }
      }
      return;
    }
    this.seen.add(k);
    this.created++;
    if (this.isAccepting(c)) {
      c.status = "accepted";
      this.accepted.push(c);
    } else this.frontier.push(c);
  }

  successors(c: Config): Config[] {
    const res: Config[] = [];
    const mk = (t: Transition, patch: Partial<Config>): Config => ({
      ...c,
      ...patch,
      id: nextId++,
      parent: c,
      via: t,
      depth: c.depth + 1,
      status: "active",
    });
    for (const t of this.out.get(c.state) ?? []) {
      switch (this.m.type) {
        case "fa":
        case "mealy":
        case "moore": {
          if (!this.input.startsWith(t.read, c.pos)) break;
          if ((this.m.type !== "fa") && t.read === "") break; // transducers are ε-free
          let output = c.output;
          if (this.m.type === "mealy") output += t.output ?? "";
          if (this.m.type === "moore") output += this.byId.get(t.to)?.output ?? "";
          res.push(mk(t, { state: t.to, pos: c.pos + t.read.length, output }));
          break;
        }
        case "pda": {
          if (!this.input.startsWith(t.read, c.pos)) break;
          const pop = t.pop ?? "";
          if (!c.stack.startsWith(pop)) break;
          const stack = (t.push ?? "") + c.stack.slice(pop.length);
          if (stack.length > this.opts.maxStack) {
            this.hitLimit = true;
            break;
          }
          res.push(mk(t, { state: t.to, pos: c.pos + t.read.length, stack }));
          break;
        }
        case "2fa": {
          if (t.read !== twoWaySymbol(this.input, c.pos)) break;
          const pos = c.pos + (t.move === "L" ? -1 : 1);
          if (pos < 0 || pos > this.input.length + 1) break; // would fall off the tape: no move
          res.push(mk(t, { state: t.to, pos }));
          break;
        }
        case "tm": {
          const k = tapeCount(this.m);
          const ops = tapeOps(t, k);
          const tapes = [{ tape: c.tape, head: c.head }, ...(c.more ?? [])];
          if (!ops.every((o, j) => (tapes[j].tape[tapes[j].head] ?? BLANK) === (o.read === "" ? BLANK : o.read))) break;
          const next = ops.map((o, j) => {
            const tape = [...tapes[j].tape];
            tape[tapes[j].head] = o.write === "" ? BLANK : o.write;
            let head = tapes[j].head + (o.move === "L" ? -1 : o.move === "S" ? 0 : 1);
            if (head < 0) {
              tape.unshift(BLANK);
              head = 0;
            }
            if (head >= tape.length) tape.push(BLANK);
            return normalizeTape(tape, head);
          });
          res.push(mk(t, { state: t.to, tape: next[0].tape, head: next[0].head, more: k > 1 ? next.slice(1) : undefined }));
          break;
        }
      }
    }
    return res;
  }

  /** Expand every active configuration by one transition. */
  step(): void {
    if (this.done) return;
    const old = this.frontier;
    this.frontier = [];
    this.steps++;
    for (const c of old) {
      const succ = this.successors(c);
      if (succ.length === 0) {
        c.status = "rejected";
        this.rejected.push(c);
        continue;
      }
      for (const s of succ) {
        if (this.created >= this.opts.maxConfigs) {
          this.hitLimit = true;
          break;
        }
        this.add(s);
      }
    }
    if (this.hitLimit && this.frontier.length && this.created >= this.opts.maxConfigs) {
      // Give up: report "limit" instead of hanging the browser.
      this.frontier = [];
    }
  }

  runToEnd(maxSteps = 5000): Verdict {
    while (!this.done && this.steps < maxSteps) this.step();
    if (!this.done) {
      this.hitLimit = true;
      this.frontier = [];
    }
    return this.verdict;
  }

  /** The configuration whose path best explains the verdict. */
  explanation(): Config | null {
    if (this.accepted.length) return this.accepted[0];
    if (this.m.type === "2fa") {
      // The head moves both ways, so "furthest position" means nothing: show the longest run.
      const all = [...this.rejected, ...this.frontier, ...(this.loop ? [this.loop.config] : [])];
      return all.length ? all.reduce((best, c) => (c.depth > best.depth ? c : best)) : null;
    }
    // Deepest dead end: furthest input position, then longest path.
    const all = [...this.rejected, ...this.frontier];
    if (!all.length) return null;
    return all.reduce((best, c) =>
      c.pos > best.pos || (c.pos === best.pos && c.depth > best.depth) ? c : best,
    );
  }
}

/** Two-way FA: the symbol under the head at position `pos` of ⊢ input ⊣. */
export function twoWaySymbol(input: string, pos: number): string {
  if (pos <= 0) return LEFT_END;
  if (pos > input.length) return RIGHT_END;
  return input[pos - 1];
}

/** Drop blank cells at both ends of the tape, never the one under the head. */
function normalizeTape(tape: string[], head: number): { tape: string[]; head: number } {
  let lo = 0;
  while (lo < head && tape[lo] === BLANK) lo++;
  let hi = tape.length - 1;
  while (hi > head && tape[hi] === BLANK) hi--;
  return { tape: tape.slice(lo, hi + 1), head: head - lo };
}

export function pathTo(c: Config | null): Config[] {
  const path: Config[] = [];
  for (let x = c; x; x = x.parent) path.unshift(x);
  return path;
}

export interface QuickResult {
  verdict: Verdict;
  output?: string;
  tape?: string;
  steps: number;
  /** Two-way FA: rejected because the run loops forever. */
  looped?: boolean;
}

export function quickRun(m: Machine, input: string, opts?: SimOptions): QuickResult {
  const r = new Run(m, input, opts);
  const verdict = r.runToEnd();
  const best = r.explanation();
  return {
    verdict,
    steps: best?.depth ?? 0,
    output: m.type === "mealy" || m.type === "moore" ? best?.output : undefined,
    tape: m.type === "tm" && best ? best.tape.join("").replace(new RegExp(`^${BLANK}+|${BLANK}+$`, "g"), "") : undefined,
    looped: m.type === "2fa" && verdict === "reject" && !!r.loop && best === r.loop.config ? true : undefined,
  };
}
