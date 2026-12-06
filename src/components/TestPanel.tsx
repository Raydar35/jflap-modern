import { useEffect, useMemo, useState } from "react";
import { pathTo, quickRun, Run, twoWaySymbol, type Config, type PdaAcceptance, type SimOptions } from "../core/sim";
import { BLANK, LEFT_END, RIGHT_END, showEps, transitionLabel, type Machine } from "../core/types";
import type { Highlight } from "./Canvas";
import { HeadTrace } from "./HeadTrace";

interface Props {
  machine: Machine;
  setHighlight(h: Highlight | undefined): void;
  /** An input to put in the step-through box (a lesson does this); `n` changes on every request. */
  suggest?: { input: string; n: number };
  /** Two-way FA: open the guided lesson (shown as a "Want to learn?" link). */
  onLearn?: () => void;
}

const VERDICT_TEXT = { accept: "Accepted", reject: "Rejected", running: "Running…", limit: "Gave up (possible infinite loop)" };

export function TestPanel({ machine, setHighlight, suggest, onLearn }: Props) {
  const [mode, setMode] = useState<"step" | "batch">("step");
  useEffect(() => {
    if (suggest) setMode("step");
  }, [suggest?.n]); // eslint-disable-line react-hooks/exhaustive-deps
  const [acceptance, setAcceptance] = useState<PdaAcceptance>("final");
  const opts: SimOptions = { pdaAcceptance: acceptance };
  const isTransducer = machine.type === "mealy" || machine.type === "moore";
  return (
    <div className="panel-body">
      {onLearn && (
        <div className="learn-strip">
          <span>New to two-way automata?</span>
          <button onClick={onLearn}>Want to learn? Start the lesson</button>
        </div>
      )}
      <div className="segmented">
        <button className={mode === "step" ? "on" : ""} onClick={() => setMode("step")}>
          Step through
        </button>
        <button className={mode === "batch" ? "on" : ""} onClick={() => setMode("batch")}>
          Multiple inputs
        </button>
      </div>
      {machine.type === "pda" && (
        <label className="inline-field">
          <span>Accept by</span>
          <select value={acceptance} onChange={(e) => setAcceptance(e.target.value as PdaAcceptance)}>
            <option value="final">final state</option>
            <option value="empty">empty stack</option>
            <option value="both">either</option>
          </select>
        </label>
      )}
      {!machine.states.length ? (
        <p className="muted small">Add some states on the canvas first. The first state you add is the initial state.</p>
      ) : !machine.states.some((s) => s.initial) ? (
        <p className="callout warn">Mark a state as initial first (right-click a state → Initial state).</p>
      ) : mode === "step" ? (
        <Stepper machine={machine} opts={opts} setHighlight={setHighlight} isTransducer={isTransducer} suggest={suggest} />
      ) : (
        <Batch machine={machine} opts={opts} isTransducer={isTransducer} />
      )}
    </div>
  );
}

// ---------------------------------------------------------------- stepper

function Stepper({
  machine,
  opts,
  setHighlight,
  isTransducer,
  suggest,
}: {
  machine: Machine;
  opts: SimOptions;
  setHighlight: Props["setHighlight"];
  isTransducer: boolean;
  suggest?: Props["suggest"];
}) {
  const [input, setInput] = useState(suggest?.input ?? "");
  useEffect(() => {
    if (suggest) setInput(suggest.input);
  }, [suggest?.n]); // eslint-disable-line react-hooks/exhaustive-deps
  const [steps, setSteps] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [started, setStarted] = useState(false);

  // Rebuild deterministically from scratch; makes "step back" trivial.
  const run = useMemo(() => {
    if (!started) return null;
    const r = new Run(machine, input, opts);
    for (let i = 0; i < steps && !r.done; i++) r.step();
    return r;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [machine, input, steps, started, opts.pdaAcceptance]);

  useEffect(() => {
    setStarted(false);
    setSteps(0);
    setPlaying(false);
  }, [input]);

  useEffect(() => {
    if (!playing || !run) return;
    if (run.done) {
      setPlaying(false);
      return;
    }
    const t = setTimeout(() => setSteps((s) => s + 1), 650);
    return () => clearTimeout(t);
  }, [playing, run]);

  const explanation = run?.done ? run.explanation() : null;
  const path = run?.verdict === "accept" ? pathTo(explanation) : [];
  const twoWay = machine.type === "2fa";
  const loopEnd = twoWay && run?.loop && explanation === run.loop.config ? run.loop : null;
  // Two-way FA: the run whose head movement is drawn (deterministic machines have only one).
  const traced = twoWay && run ? pathTo(explanation ?? run.live[0] ?? null) : [];

  useEffect(() => {
    if (!run) {
      setHighlight(undefined);
      return;
    }
    const active = new Map<string, number>();
    for (const c of run.frontier) active.set(c.state, (active.get(c.state) ?? 0) + 1);
    const accepted = new Set(run.accepted.map((c) => c.state));
    const rejected = new Set(run.rejected.filter((c) => c.depth >= run.steps - 1).map((c) => c.state));
    const edges = new Set<string>();
    if (path.length) for (const c of path) c.via && edges.add(c.via.id);
    else for (const c of run.live) if (c.via && c.depth === run.steps) edges.add(c.via.id);
    setHighlight({ active, accepted, rejected, edges });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [run]);
  useEffect(() => () => setHighlight(undefined), [setHighlight]);

  const start = () => {
    setStarted(true);
    setSteps(0);
  };
  const names = new Map(machine.states.map((s) => [s.id, s.name]));
  const verdict = run?.verdict;

  return (
    <div className="stack">
      <div className="input-row">
        <input
          className="mono"
          value={input}
          placeholder="input string (empty = ε)"
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") started ? setSteps((s) => s + 1) : start();
          }}
        />
      </div>
      <div className="button-row">
        {!started ? (
          <>
            <button className="primary" onClick={start}>
              Start
            </button>
            <button
              onClick={() => {
                start();
                setSteps(10000);
              }}
            >
              Run to end
            </button>
          </>
        ) : (
          <>
            <button onClick={() => setSteps((s) => Math.max(0, s - 1))} disabled={steps === 0} title="Step back">
              ◀
            </button>
            <button className="primary" onClick={() => setSteps((s) => s + 1)} disabled={run?.done} title="Step (Enter)">
              Step ▶
            </button>
            <button onClick={() => setPlaying((p) => !p)} disabled={run?.done}>
              {playing ? "Pause" : "Play"}
            </button>
            <button onClick={() => setSteps(10000)} disabled={run?.done}>
              End ⏭
            </button>
            <button className="ghost" onClick={() => setStarted(false)}>
              Reset
            </button>
          </>
        )}
      </div>

      {run && (
        <>
          <div className={`verdict ${verdict}`}>
            <strong>{loopEnd ? "Rejected: loops forever" : VERDICT_TEXT[verdict!]}</strong>
            <span>
              step {run.steps} · {run.frontier.length} live path{run.frontier.length === 1 ? "" : "s"}
            </span>
          </div>

          {twoWay ? (
            <HeadTrace input={input} path={traced.map((c) => ({ state: c.state, pos: c.pos }))} names={names} loopFrom={loopEnd?.first.depth} />
          ) : (
            machine.type !== "tm" && <InputTape input={input} configs={run.live} />
          )}

          <div className="config-list">
            <div className="subhead">Current configurations</div>
            {run.live.length === 0 && <div className="muted small">No live configurations.</div>}
            {run.live.slice(0, 30).map((c) => (
              <ConfigView key={c.id} c={c} machine={machine} names={names} input={input} />
            ))}
            {run.live.length > 30 && <div className="muted small">…and {run.live.length - 30} more</div>}
          </div>

          {run.done && explanation && (
            <div className="explain">
              <div className="subhead">{verdict === "accept" ? "Accepting path" : "Why it was rejected"}</div>
              {verdict === "accept" ? (
                <PathView path={path} machine={machine} names={names} />
              ) : (
                <p>{whyRejected(explanation, machine, input, names, run)}</p>
              )}
              {isTransducer && explanation && (
                <p>
                  Output: <code>{explanation.output || "ε"}</code>
                </p>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}

function InputTape({ input, configs }: { input: string; configs: Config[] }) {
  const positions = new Set(configs.map((c) => c.pos));
  const chars = [...input];
  return (
    <div className="tape">
      {chars.map((ch, i) => (
        <span key={i} className={`cell${configs.length && Math.min(...positions) > i ? " read" : ""}${positions.has(i) ? " head" : ""}`}>
          {ch}
        </span>
      ))}
      <span className={`cell end${positions.has(chars.length) ? " head" : ""}`}>⊣</span>
    </div>
  );
}

function ConfigView({ c, machine, names, input }: { c: Config; machine: Machine; names: Map<string, string>; input: string }) {
  return (
    <div className={`config ${c.status}`}>
      <span className="pill">{names.get(c.state)}</span>
      {machine.type === "tm" ? (
        <div className="tapes">
          {[{ tape: c.tape, head: c.head }, ...(c.more ?? [])].map((t, j) => (
            <div key={j} className="tape small">
              {c.more && <span className="tape-n">{j + 1}</span>}
              {t.tape.map((ch, i) => (
                <span key={i} className={`cell${i === t.head ? " head" : ""}`}>
                  {ch}
                </span>
              ))}
            </div>
          ))}
        </div>
      ) : machine.type === "2fa" ? (
        <span className="mono remaining" title="symbol under the head and its position on ⊢ w ⊣">
          reading {twoWaySymbol(input, c.pos)} at {c.pos}
        </span>
      ) : (
        <span className="mono remaining" title="remaining input">
          {input.slice(c.pos) || "ε"}
        </span>
      )}
      {machine.type === "pda" && (
        <span className="stack-view" title="stack (top on the left)">
          {[...c.stack].map((s, i) => (
            <span key={i} className={i === 0 ? "top" : ""}>
              {s}
            </span>
          ))}
          {!c.stack.length && <em>empty</em>}
        </span>
      )}
      {(machine.type === "mealy" || machine.type === "moore") && <span className="mono">out: {c.output || "ε"}</span>}
      {c.status === "accepted" && <span className="ok">✓</span>}
    </div>
  );
}

function PathView({ path, machine, names }: { path: Config[]; machine: Machine; names: Map<string, string> }) {
  return (
    <div className="path">
      {path.map((c, i) => (
        <span key={c.id}>
          {i > 0 && <span className="arrow"> —{machine.type === "2fa" ? `${c.via!.read},${c.via!.move === "L" ? "L" : "R"}` : transitionLabel(c.via!, machine.type)}→ </span>}
          <span className="pill">{names.get(c.state)}</span>
        </span>
      ))}
    </div>
  );
}

function whyRejected(c: Config, m: Machine, input: string, names: Map<string, string>, run: Run): string {
  const q = names.get(c.state);
  if (m.type === "2fa") return whyTwoWayRejected(c, m, input, q ?? c.state, run);
  if (run.verdict === "limit") {
    return m.type === "tm"
      ? `The machine reached the same configuration twice (state ${q}), so it would loop forever. A TM that never halts does not accept.`
      : "The search was stopped because it grew too large (e.g. ε-transitions that keep pushing onto the stack).";
  }
  if (m.type === "tm") {
    const unders = [{ tape: c.tape, head: c.head }, ...(c.more ?? [])].map((t) => `'${t.tape[t.head] ?? BLANK}'`);
    const reading = unders.length > 1 ? `reading ${unders.join(", ")} on tapes 1–${unders.length}` : `reading ${unders[0]}`;
    return `Halted in ${q}, ${reading}: there is no transition for that, and ${q} is not an accepting state.`;
  }
  const read = input.slice(0, c.pos) || "ε";
  if (c.pos < input.length) {
    const next = input[c.pos];
    const tail = m.type === "pda" ? ` with '${showEps(c.stack[0])}' on top of the stack` : "";
    return `Best attempt read "${read}" and got stuck in ${q}: no transition on '${next}'${tail}. Every other path died earlier.`;
  }
  if (m.type === "pda") {
    return `All of the input was read, ending in ${q} with stack "${c.stack || "empty"}", which does not satisfy the acceptance condition.`;
  }
  return `All of the input was read, but every path ends in a non-final state (best: ${q}).`;
}

function whyTwoWayRejected(c: Config, m: Machine, input: string, q: string, run: Run): string {
  const sym = twoWaySymbol(input, c.pos);
  if (run.loop && run.loop.config === c) {
    const total = m.states.length * (input.length + 2);
    return `The configuration (${q}, position ${c.pos}, reading '${sym}') came back: first at step ${run.loop.first.depth}, again at step ${c.depth}. The machine is deterministic, so from here it repeats the same moves forever and never accepts. There are only |Q|·(n+2) = ${m.states.length}·${input.length + 2} = ${total} configurations, so every loop shows up within ${total} steps.`;
  }
  const moves = m.transitions.filter((t) => t.from === c.state && t.read === sym);
  if (moves.length && moves.every((t) => (sym === LEFT_END && t.move === "L") || (sym === RIGHT_END && t.move !== "L")))
    return `In ${q} reading '${sym}', the only move goes ${sym === LEFT_END ? "left, off the left end" : "right, off the right end"} of the tape. That is not allowed, so the run stops and rejects.`;
  const dead = !m.transitions.some((t) => t.from === c.state);
  const hint = dead ? ` ${q} has no moves at all. If it's meant to accept, right-click it → Accepting state.` : "";
  return `Halted in ${q}, reading '${sym}' at position ${c.pos}: there is no transition for that, and ${q} is not an accepting state.${hint}`;
}

// ---------------------------------------------------------------- batch

function Batch({ machine, opts, isTransducer }: { machine: Machine; opts: SimOptions; isTransducer: boolean }) {
  const [text, setText] = useState("");
  const rows = useMemo(() => {
    return text
      .split(/\r?\n/)
      .filter((l) => l.trim() !== "")
      .map((line) => {
        // Optional expectation after whitespace: "abb yes", "ab ✗", "aab 1"
        const m = line.match(/^(\S*)\s+(yes|no|y|n|accept|reject|✓|✗|1|0|true|false)\s*$/i);
        const input = (m ? m[1] : line.trim()).replace(/^[ελ]$/, "");
        const expect = m ? /^(yes|y|accept|✓|1|true)$/i.test(m[2]) : undefined;
        return { line, input, expect, res: quickRun(machine, input, opts) };
      });
  }, [text, machine, opts.pdaAcceptance]); // eslint-disable-line react-hooks/exhaustive-deps

  const nonEmpty = text.trim() ? rows : [];
  const checked = nonEmpty.filter((r) => r.expect !== undefined);
  const passed = checked.filter((r) => (r.res.verdict === "accept") === r.expect);

  return (
    <div className="stack">
      <textarea
        className="mono"
        rows={6}
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder={"One input per line. Optionally add the expected answer:\nabb yes\nab no\nε yes"}
      />
      {checked.length > 0 && (
        <div className={`verdict ${passed.length === checked.length ? "accept" : "reject"}`}>
          <strong>
            {passed.length}/{checked.length} expectations met
          </strong>
        </div>
      )}
      {nonEmpty.length > 0 && (
        <table className="results">
          <thead>
            <tr>
              <th>Input</th>
              <th>Result</th>
              {isTransducer && <th>Output</th>}
              {machine.type === "tm" && <th>Tape</th>}
              {checked.length > 0 && <th></th>}
            </tr>
          </thead>
          <tbody>
            {nonEmpty.map((r, i) => (
              <tr key={i}>
                <td className="mono">{r.input || "ε"}</td>
                <td className={r.res.verdict}>{r.res.verdict === "accept" ? "accept" : r.res.verdict === "limit" ? "loops?" : r.res.looped ? "reject (loops)" : "reject"}</td>
                {isTransducer && <td className="mono">{r.res.output || "ε"}</td>}
                {machine.type === "tm" && <td className="mono">{r.res.tape || BLANK}</td>}
                {checked.length > 0 && <td>{r.expect === undefined ? "" : (r.res.verdict === "accept") === r.expect ? "✓" : "✗ expected " + (r.expect ? "accept" : "reject")}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
