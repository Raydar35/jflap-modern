// Space-time trace of a two-way automaton: the tape ⊢ w ⊣ on top, and below it
// one row per step with a dot where the head was. A one-way DFA would draw a
// straight diagonal; a two-way machine zigzags. Clicking the gap between two
// cells shows that boundary's crossing sequence, the idea behind the proof
// that two-way automata are no more powerful than DFAs.

import { useEffect, useRef, useState } from "react";
import { crossingSequence } from "../core/twoway";
import { LEFT_END, RIGHT_END } from "../core/types";

interface Props {
  input: string;
  /** The run so far: state id and head position (0 = ⊢, n+1 = ⊣) at each step. */
  path: { state: string; pos: number }[];
  names: Map<string, string>;
  /** Step index of the earlier copy of the last configuration, when the run loops. */
  loopFrom?: number;
}

const CW = 32; // cell width
const RH = 18; // row height
const TOP = 44; // first row's y

export function HeadTrace({ input, path, names, loopFrom }: Props) {
  const cells = [LEFT_END, ...input, RIGHT_END];
  const [boundary, setBoundary] = useState<number | null>(null);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (box.current) box.current.scrollTop = box.current.scrollHeight;
  }, [path.length]);
  useEffect(() => setBoundary(null), [input]);
  if (!path.length) return null;

  const last = path.length - 1;
  const W = cells.length * CW + 64; // room for the state label at the right
  const H = TOP + last * RH + 16;
  const x = (p: number) => p * CW + CW / 2;
  const y = (k: number) => TOP + k * RH;
  // Label a dot where the head turns around, plus the first and the current one.
  const turns = new Set([0, last]);
  for (let k = 1; k < last; k++) if (path[k].pos - path[k - 1].pos !== path[k + 1].pos - path[k].pos) turns.add(k);
  const crossings = boundary === null ? [] : crossingSequence(path, boundary);
  const name = (id: string) => names.get(id) ?? id;

  return (
    <div className="head-trace">
      <div className="subhead">Head trace (time runs down)</div>
      <div className="trace-scroll" ref={box}>
        <svg width={W} height={H} role="img" aria-label="Head position at each step">
          {cells.map((c, i) => (
            <g key={i}>
              <rect x={i * CW + 2} y={4} width={CW - 4} height={26} rx={4} className={`trace-cell${i === path[last].pos ? " head" : ""}${i === 0 || i === cells.length - 1 ? " end" : ""}`} />
              <text x={x(i)} y={22} textAnchor="middle" className="trace-sym">
                {c}
              </text>
            </g>
          ))}
          {boundary !== null && <line x1={boundary * CW} x2={boundary * CW} y1={0} y2={H} className="trace-boundary" />}
          <polyline points={path.map((c, k) => `${x(c.pos)},${y(k)}`).join(" ")} className="trace-path" />
          {path.map((c, k) => (
            <circle key={k} cx={x(c.pos)} cy={y(k)} r={k === last ? 5 : 3} className={k === last ? "trace-dot now" : "trace-dot"} />
          ))}
          {loopFrom !== undefined && (
            <>
              <circle cx={x(path[loopFrom].pos)} cy={y(loopFrom)} r={8} className="trace-loop" />
              <circle cx={x(path[last].pos)} cy={y(last)} r={8} className="trace-loop" />
            </>
          )}
          {[...turns].map((k) => (
            <text key={k} x={x(path[k].pos) + 9} y={y(k) + 4} className={`trace-label${k === last ? " now" : ""}`}>
              {name(path[k].state)}
            </text>
          ))}
          {crossings.map((c) => (
            <circle key={c.step} cx={boundary! * CW} cy={(y(c.step - 1) + y(c.step)) / 2} r={6} className="trace-cross" />
          ))}
          {cells.slice(1).map((_, i) => (
            <rect key={i} x={(i + 1) * CW - 7} y={0} width={14} height={H} className="trace-hit" onClick={() => setBoundary(boundary === i + 1 ? null : i + 1)}>
              <title>Show the crossing sequence here</title>
            </rect>
          ))}
        </svg>
      </div>
      <p className="muted small trace-note">
        {boundary === null ? (
          "Click between two cells to see the crossing sequence: the states the head is in each time it crosses there."
        ) : (
          <>
            Crossings between cells {boundary - 1} and {boundary} (<code>{cells[boundary - 1]}</code> | <code>{cells[boundary]}</code>):{" "}
            {crossings.length ? <span className="mono">{crossings.map((c) => (c.dir === "R" ? `${name(c.state)} →` : `← ${name(c.state)}`)).join(",  ")}</span> : "none so far"}
            {crossings.length > 0 && ". On a run that halts no state repeats in the same direction here, so there are only finitely many such sequences."}
          </>
        )}
      </p>
    </div>
  );
}
