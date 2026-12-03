import { useEffect, useMemo, useRef, useState } from "react";
import { nfaDelta } from "../core/fa";
import {
  checkCell,
  checkFinals,
  partialDfa,
  practiceSetup,
  startProgress,
  subsetName,
  tableComplete,
  type CellCheck,
  type PracticeProgress,
} from "../core/subsetPractice";
import { machineDoc, type Doc, type SubsetDoc } from "../store";
import { Canvas, type CanvasHandle, type Highlight } from "./Canvas";

interface Props {
  doc: SubsetDoc;
  setProgress(p: PracticeProgress): void;
  openDoc(d: Doc): void;
}

type Feedback = { kind: "cell"; row: number; symbol: string; result: CellCheck } | { kind: "finals"; ok: boolean; wrong: number[] } | { kind: "hint"; text: string } | null;

const noop = () => {};

export function SubsetPracticeView({ doc, setProgress, openDoc }: Props) {
  const setup = useMemo(() => practiceSetup(doc.nfa), [doc.nfa]);
  const p = doc.progress;
  const dfa = useMemo(() => partialDfa(setup, p), [setup, p]);
  const complete = tableComplete(setup, p);
  const [cell, setCell] = useState<{ row: number; symbol: string } | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [finals, setFinals] = useState<Set<number>>(new Set());
  const [feedback, setFeedback] = useState<Feedback>(null);
  const dfaRef = useRef<CanvasHandle>(null);
  const n = (id: string) => setup.names.get(id)!;

  // Keep a cell selected: the first one still to do, in table order.
  useEffect(() => {
    if (cell && !(`${cell.row}|${cell.symbol}` in p.cells)) return;
    for (let i = 0; i < p.rows.length; i++)
      for (const a of setup.alphabet)
        if (!(`${i}|${a}` in p.cells)) {
          setCell({ row: i, symbol: a });
          setPicked(new Set());
          return;
        }
    setCell(null);
  }, [p, setup, cell]);

  // Refit the DFA canvas as it grows.
  useEffect(() => {
    const t = setTimeout(() => dfaRef.current?.fit(), 30);
    return () => clearTimeout(t);
  }, [p.rows.length]);

  const totalCells = p.rows.length * setup.alphabet.length;
  const doneCells = Object.keys(p.cells).length;

  const check = () => {
    if (!cell) return;
    const r = checkCell(setup, p, cell.row, cell.symbol, [...picked]);
    setFeedback({ kind: "cell", row: cell.row, symbol: cell.symbol, result: r.result });
    setProgress(r.progress);
    if (r.result.ok) setPicked(new Set());
  };

  const hint = () => {
    if (!cell) return;
    const d = nfaDelta(setup.nfa);
    const moves = p.rows[cell.row].flatMap((q) => [...(d.get(q)?.get(cell.symbol) ?? [])].map((r) => `${n(q)} --${cell.symbol}--> ${n(r)}`));
    setFeedback({
      kind: "hint",
      text: moves.length
        ? `On '${cell.symbol}': ${moves.join(", ")}. Now add every state you can reach from those by ε-moves.`
        : `No state in ${subsetName(setup, p.rows[cell.row])} has a transition on '${cell.symbol}', so the answer is ∅ (select nothing).`,
    });
  };

  const checkF = () => {
    const r = checkFinals(setup, p, finals);
    setFeedback({ kind: "finals", ok: r.ok, wrong: r.wrong });
    setProgress(r.progress);
  };

  const restart = () => {
    setProgress(startProgress(setup));
    setFeedback(null);
    setFinals(new Set());
    setCell(null);
  };

  // Canvas highlights: the source subset in the NFA, the answer being built in green.
  const nfaHl: Highlight = useMemo(() => {
    if (!cell) return {};
    const showEdges = feedback?.kind === "hint";
    const edges = new Set<string>();
    if (showEdges) for (const t of setup.nfa.transitions) if (p.rows[cell.row].includes(t.from) && t.read === cell.symbol) edges.add(t.id);
    return { active: new Map(p.rows[cell.row].map((q) => [q, 1])), accepted: picked, edges };
  }, [cell, p, setup, picked, feedback]);
  const dfaHl: Highlight = useMemo(() => (cell ? { active: new Map([[`r${cell.row}`, 1]]) } : {}), [cell]);
  const nfaFinals = setup.nfa.states.filter((s) => s.final).map((s) => s.name);

  return (
    <div className="subset-practice">
      <div className="sp-panel">
        <h2>Subset construction</h2>
        <p className="muted small">
          Each DFA state is a <b>set</b> of NFA states. For a state and a symbol, select every NFA state you can reach on that symbol, then also every state reachable from those by ε-moves.
          Selecting nothing means ∅, which becomes a trap state.
        </p>
        <div className="sp-progress small">
          <span>
            {doneCells} of {totalCells} cells
          </span>
          <span>
            {p.mistakes} mistake{p.mistakes === 1 ? "" : "s"}
          </span>
        </div>

        <div className="cyk-scroll">
          <table className="results sp-table">
            <thead>
              <tr>
                <th>DFA state</th>
                {setup.alphabet.map((a) => (
                  <th key={a} className="mono">
                    {a}
                  </th>
                ))}
                {complete && <th>accepting?</th>}
              </tr>
            </thead>
            <tbody>
              {p.rows.map((r, i) => (
                <tr key={i}>
                  <td className="mono">
                    {i === 0 && <span title="start state">→ </span>}
                    {subsetName(setup, r)}
                  </td>
                  {setup.alphabet.map((a) => {
                    const k = `${i}|${a}`;
                    const sel = cell?.row === i && cell.symbol === a;
                    return (
                      <td key={a} className={`mono${sel ? " sp-sel" : ""}`}>
                        {k in p.cells ? (
                          <span className="sp-done">{subsetName(setup, p.rows[p.cells[k]])}</span>
                        ) : (
                          <button
                            className={`sp-cell${sel ? " on" : ""}`}
                            onClick={() => {
                              setCell({ row: i, symbol: a });
                              setPicked(new Set());
                              setFeedback(null);
                            }}
                          >
                            ?
                          </button>
                        )}
                      </td>
                    );
                  })}
                  {complete && (
                    <td>
                      <input
                        type="checkbox"
                        aria-label={`${subsetName(setup, r)} is accepting`}
                        checked={p.finalsDone ? dfa.states[i]?.final === true : finals.has(i)}
                        disabled={p.finalsDone}
                        onChange={(e) =>
                          setFinals((f) => {
                            const next = new Set(f);
                            if (e.target.checked) next.add(i);
                            else next.delete(i);
                            return next;
                          })
                        }
                      />
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {cell && (
          <div className="sp-editor">
            <div>
              From <b className="mono">{subsetName(setup, p.rows[cell.row])}</b> on <b className="mono">'{cell.symbol}'</b>, which NFA states can be reached?
            </div>
            <div className="sp-chips">
              {setup.order.map((q) => (
                <button
                  key={q}
                  className={`sp-chip${picked.has(q) ? " on" : ""}`}
                  aria-pressed={picked.has(q)}
                  onClick={() =>
                    setPicked((s) => {
                      const next = new Set(s);
                      if (next.has(q)) next.delete(q);
                      else next.add(q);
                      return next;
                    })
                  }
                >
                  {n(q)}
                </button>
              ))}
            </div>
            <div className="button-row">
              <button className="primary" onClick={check}>
                Check {picked.size ? subsetName(setup, setup.order.filter((q) => picked.has(q))) : "∅"}
              </button>
              <button className="ghost" onClick={hint}>
                Hint
              </button>
            </div>
          </div>
        )}

        {feedback?.kind === "hint" && <p className="callout">💡 {feedback.text}</p>}
        {feedback?.kind === "cell" &&
          (feedback.result.ok ? (
            <p className="callout ok">
              ✓ Correct: {subsetName(setup, p.rows[feedback.row])} on '{feedback.symbol}' goes to {subsetName(setup, p.rows[feedback.result.row])}.{" "}
              {feedback.result.isNew ? "That's a new DFA state, so it gets its own row." : "That state is already in the table."}
            </p>
          ) : (
            <div className="callout warn">
              <strong>Not quite.</strong>
              <ul className="sp-why">
                {feedback.result.missing.map((m) => (
                  <li key={m.state}>
                    <span className="mono">{n(m.state)}</span> is missing: <span className="mono">{m.how}</span>
                  </li>
                ))}
                {feedback.result.extra.map((q) => (
                  <li key={q}>
                    <span className="mono">{n(q)}</span> shouldn't be there: nothing in {subsetName(setup, p.rows[feedback.row])} reaches it on '{feedback.symbol}', even with ε-moves.
                  </li>
                ))}
              </ul>
            </div>
          ))}

        {complete && !p.finalsDone && (
          <div className="sp-editor">
            <div>
              <b>Last step:</b> tick the accepting DFA states in the table, then check.
            </div>
            <button className="primary" onClick={checkF}>
              Check accepting states
            </button>
          </div>
        )}
        {feedback?.kind === "finals" && !feedback.ok && (
          <p className="callout warn">
            Not quite: look again at {feedback.wrong.map((i) => subsetName(setup, p.rows[i])).join(", ")}. A DFA state accepts exactly when it contains an accepting NFA state (
            {nfaFinals.join(", ") || "this NFA has none"}).
          </p>
        )}

        {p.finalsDone && (
          <div className="callout ok">
            <strong>Done!</strong> You built the DFA with {p.rows.length} states and {p.mistakes} mistake{p.mistakes === 1 ? "" : "s"}. It's the same machine the automatic conversion produces.
            <div className="button-row">
              <button className="primary" onClick={() => openDoc(machineDoc(structuredClone(dfa), doc.title.replace(" (practice)", "")))}>
                Open the DFA in a tab
              </button>
              <button onClick={restart}>Start over</button>
            </div>
          </div>
        )}
        {!p.finalsDone && doneCells > 0 && (
          <button className="link" onClick={restart}>
            Start over
          </button>
        )}
      </div>

      <div className="sp-canvases">
        <div className="sp-canvas">
          <div className="canvas-title">NFA</div>
          <Canvas machine={setup.nfa} onEdit={noop} onCheckpoint={noop} tool="select" highlight={nfaHl} readOnly />
        </div>
        <div className="sp-canvas">
          <div className="canvas-title">DFA so far</div>
          <Canvas ref={dfaRef} machine={dfa} onEdit={noop} onCheckpoint={noop} tool="select" highlight={dfaHl} readOnly />
        </div>
      </div>
    </div>
  );
}
