import { useEffect, useMemo, useState } from "react";
import {
  allSplits,
  breakingI,
  defenderM,
  defenderSplit,
  MAX_I,
  parts,
  pump,
  PUMP_LANGUAGES,
  pumpLanguage,
  splitError,
  survivingSplits,
  wordError,
  type PumpLanguage,
  type Split,
} from "../core/pumping";
import type { TextDoc } from "../store";

interface Props {
  doc: TextDoc;
  setText(t: string): void;
}

type Role = "prover" | "defender";

const REG_NAMES = ["x", "y", "z"];
const CF_NAMES = ["u", "v", "x", "y", "z"];
/** Which parts get pumped: y for regular, v and y for context-free. */
const pumped = (kind: PumpLanguage["kind"], idx: number) => (kind === "regular" ? idx === 1 : idx === 1 || idx === 3);

export function PumpingView({ doc, setText }: Props) {
  const lang = pumpLanguage(doc.text) ?? PUMP_LANGUAGES[0];
  const [role, setRole] = useState<Role>("prover");
  const [round, setRound] = useState(0); // bump to restart

  const kindName = lang.kind === "regular" ? "regular" : "context-free";

  return (
    <div className="pumping">
      <div className="pumping-inner">
        <div className="pumping-head">
          <label className="small muted">
            Language
            <select value={lang.id} onChange={(e) => setText(e.target.value)}>
              <optgroup label="Regular pumping lemma">
                {PUMP_LANGUAGES.filter((l) => l.kind === "regular").map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </optgroup>
              <optgroup label="Context-free pumping lemma">
                {PUMP_LANGUAGES.filter((l) => l.kind === "cf").map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </optgroup>
            </select>
          </label>
          <div className="segmented">
            <button className={role === "prover" ? "on" : ""} onClick={() => setRole("prover")}>
              You try to break it
            </button>
            <button className={role === "defender" ? "on" : ""} onClick={() => setRole("defender")}>
              You try to pump it
            </button>
          </div>
        </div>

        <h2 className="pumping-lang">L = {`{ ${lang.name} }`}</h2>
        <Lemma lang={lang} />
        <p className="muted small">
          {role === "prover"
            ? `You play against the lemma. If you can always win, L is not ${kindName}. The computer picks m and the split; you pick w and i.`
            : `You play for the lemma. If you can always win, the lemma holds for L (which every ${kindName} language must satisfy). You pick m and the split; the computer picks w and i.`}
        </p>

        {role === "prover" ? <ProverGame key={`${lang.id}-${round}`} lang={lang} /> : <DefenderGame key={`${lang.id}-${round}`} lang={lang} />}

        <div className="button-row">
          <button onClick={() => setRound((r) => r + 1)}>↺ Start over</button>
        </div>
      </div>
    </div>
  );
}

function Lemma({ lang }: { lang: PumpLanguage }) {
  return lang.kind === "regular" ? (
    <p className="lemma">
      If L is regular, there is an <b>m</b> such that every w ∈ L with |w| ≥ m can be split as <Part i={0} names={REG_NAMES} />
      <Part i={1} names={REG_NAMES} kind="regular" />
      <Part i={2} names={REG_NAMES} /> with |xy| ≤ m and |y| ≥ 1, so that x y<sup>i</sup> z ∈ L for every i ≥ 0.
    </p>
  ) : (
    <p className="lemma">
      If L is context-free, there is an <b>m</b> such that every w ∈ L with |w| ≥ m can be split as <Part i={0} names={CF_NAMES} />
      <Part i={1} names={CF_NAMES} kind="cf" />
      <Part i={2} names={CF_NAMES} />
      <Part i={3} names={CF_NAMES} kind="cf" />
      <Part i={4} names={CF_NAMES} /> with |vxy| ≤ m and |vy| ≥ 1, so that u v<sup>i</sup> x y<sup>i</sup> z ∈ L for every i ≥ 0.
    </p>
  );
}

function Part({ i, names, kind }: { i: number; names: string[]; kind?: PumpLanguage["kind"] }) {
  return <span className={`pp pp-${kind && pumped(kind, i) ? (i === 3 ? "b" : "a") : "n"}`}>{names[i]}</span>;
}

/** The string, colored by part. With `i`, the pumped parts are repeated i times. */
function Tiles({ lang, w, split, i }: { lang: PumpLanguage; w: string; split?: Split; i?: number }) {
  const names = lang.kind === "regular" ? REG_NAMES : CF_NAMES;
  if (!split)
    return (
      <div className="tiles">
        {[...w].map((c, k) => (
          <span key={k} className="tile">
            {c}
          </span>
        ))}
        {!w && <span className="muted small">ε (empty string)</span>}
      </div>
    );
  const ps = parts(w, split);
  return (
    <div className="tiles">
      {ps.map((p, idx) => {
        const isPumped = pumped(lang.kind, idx);
        const copies = i === undefined || !isPumped ? 1 : i;
        const cls = isPumped ? (idx === 3 ? "b" : "a") : "n";
        return (
          <span key={idx} className={`tile-group pp-${cls}`} title={names[idx]}>
            <span className="tile-label">
              {names[idx]}
              {i !== undefined && isPumped ? <sup>{i}</sup> : null}
            </span>
            <span className="tile-row">
              {copies === 0 || !p ? (
                <span className="tile empty">ε</span>
              ) : (
                Array.from({ length: copies }, (_, r) =>
                  [...p].map((c, k) => (
                    <span key={`${r}-${k}`} className={`tile${k === 0 && r > 0 ? " copy" : ""}`}>
                      {c}
                    </span>
                  )),
                )
              )}
            </span>
          </span>
        );
      })}
    </div>
  );
}

function Step({ n, title, done, children }: { n: number; title: React.ReactNode; done?: boolean; children?: React.ReactNode }) {
  return (
    <section className={`pstep${done ? " done" : ""}`}>
      <div className="pstep-n">{n}</div>
      <div className="pstep-body">
        <div className="pstep-title">{title}</div>
        {children}
      </div>
    </section>
  );
}

function IPicker({ value, onPick }: { value: number | null; onPick(i: number): void }) {
  return (
    <div className="ipicker">
      {Array.from({ length: MAX_I + 1 }, (_, i) => (
        <button key={i} className={value === i ? "on" : ""} onClick={() => onPick(i)}>
          i = {i}
        </button>
      ))}
    </div>
  );
}

function Verdict({ lang, w, split, i }: { lang: PumpLanguage; w: string; split: Split; i: number }) {
  const s = pump(lang.kind, w, split, i);
  const inL = lang.member(s);
  return (
    <>
      <Tiles lang={lang} w={w} split={split} i={i} />
      <p className={`callout ${inL ? "" : "warn"}`}>
        {lang.kind === "regular" ? "x y" : "u v"}
        <sup>{i}</sup> {lang.kind === "regular" ? "z" : <>x y<sup>{i}</sup> z</>} = <span className="mono">{s || "ε"}</span> is <b>{inL ? "in L" : "not in L"}</b>
        {s.length > 0 && <span className="muted"> (length {s.length})</span>}.
      </p>
    </>
  );
}

// ---------------------------------------------------------------- you are the prover

function ProverGame({ lang }: { lang: PumpLanguage }) {
  const [m] = useState(() => defenderM(lang));
  const [draft, setDraft] = useState("");
  const [w, setW] = useState<string | null>(null);
  const [i, setI] = useState<number | null>(null);
  const err = draft ? wordError(lang, draft, m) : null;
  const defence = useMemo(() => (w === null ? null : defenderSplit(lang, w, m)), [lang, w, m]);
  const won = defence && i !== null && !lang.member(pump(lang.kind, w!, defence.split, i));
  const [showWhy, setShowWhy] = useState(false);

  return (
    <div className="psteps">
      <Step n={1} title={<>The computer picks <b>m = {m}</b>.</>} done />
      <Step n={2} title={<>Pick a string w ∈ L with |w| ≥ {m}.</>} done={w !== null}>
        {w === null ? (
          <>
            <div className="input-row">
              <input
                className="mono"
                value={draft}
                onChange={(e) => setDraft(e.target.value.trim())}
                placeholder={`a string over {${lang.alphabet.join(", ")}}`}
                spellCheck={false}
                onKeyDown={(e) => e.key === "Enter" && draft && !err && setW(draft)}
              />
              <button className="primary" disabled={!draft || !!err} onClick={() => setW(draft)}>
                Use this w
              </button>
            </div>
            {draft && <Tiles lang={lang} w={draft} />}
            {err && <p className="callout warn">{err}</p>}
          </>
        ) : (
          <Tiles lang={lang} w={w} />
        )}
      </Step>
      {w !== null && defence && (
        <Step n={3} title={<>The computer splits w.</>} done>
          <Tiles lang={lang} w={w} split={defence.split} />
          <p className="muted small">{splitSummary(lang, w, defence.split)}</p>
        </Step>
      )}
      {w !== null && defence && (
        <Step n={4} title={<>Pick i to pump with. You win if the result leaves L.</>} done={!!won}>
          <IPicker value={i} onPick={setI} />
          {i !== null && <Verdict lang={lang} w={w} split={defence.split} i={i} />}
          {won && <p className="callout ok">You win this round: this split can't be pumped with i = {i}.</p>}
        </Step>
      )}
      {w !== null && defence && i !== null && (
        <section className="pumping-analysis">
          <h3>Did your w work against every split?</h3>
          {defence.wins ? (
            <p>
              No. {defence.surviving} of the {defence.total} legal splits of this w survive every i from 0 to {MAX_I}, so the computer could have defended. One of
              them is shown above{won ? "; you only won because it picked a different one" : ""}.{" "}
              {lang.holds ? `That is expected: L is ${lang.kind === "regular" ? "regular" : "context-free"}, so no w can beat the lemma.` : "Try a w that leaves the computer no good split."}
            </p>
          ) : (
            <p>
              Yes. None of the {defence.total} legal splits survives pumping, so this w beats any split the computer could choose. Since that works for every m,{" "}
              <b>L is not {lang.kind === "regular" ? "regular" : "context-free"}</b>.
            </p>
          )}
          <button className="link" onClick={() => setShowWhy((s) => !s)}>
            {showWhy ? "Hide" : "Show"} the explanation
          </button>
          {showWhy && <p className="callout">{lang.explanation}</p>}
        </section>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- you are the defender

function DefenderGame({ lang }: { lang: PumpLanguage }) {
  const [mDraft, setMDraft] = useState(String(Math.max(lang.minM ?? 3, 3)));
  const [m, setM] = useState<number | null>(null);
  const w = m === null ? null : lang.witness(m);
  const n = lang.kind === "regular" ? 2 : 4;
  const [split, setSplit] = useState<Split>([]);
  const [locked, setLocked] = useState(false);
  const [showWhy, setShowWhy] = useState(false);
  useEffect(() => {
    if (w !== null) setSplit(lang.kind === "regular" ? [0, 1] : [0, 1, 0, 0]);
  }, [w, lang.kind]);

  const mNum = Number(mDraft);
  const mErr = !Number.isInteger(mNum) || mNum < 1 ? "m must be a whole number ≥ 1." : mNum > 12 ? "Keep m at most 12 so the strings stay readable." : null;
  const err = w !== null && split.length === n ? splitError(lang.kind, w, m!, split) : null;
  const brk = locked && w !== null ? breakingI(lang, w, split) : null;
  const names = lang.kind === "regular" ? REG_NAMES : CF_NAMES;
  const anyGood = useMemo(() => (w !== null && m !== null ? survivingSplits(lang, w, m).length : 0), [lang, w, m]);
  const total = useMemo(() => (w !== null && m !== null ? allSplits(lang.kind, w, m).length : 0), [lang, w, m]);

  const setLen = (k: number, v: number) => {
    setLocked(false);
    setSplit((s) => s.map((x, j) => (j === k ? Math.max(0, v) : x)));
  };

  return (
    <div className="psteps">
      <Step n={1} title={<>Pick m, the pumping length.</>} done={m !== null}>
        {m === null ? (
          <>
            <div className="input-row">
              <input className="mono m-input" type="number" min={1} max={12} value={mDraft} onChange={(e) => setMDraft(e.target.value)} />
              <button className="primary" disabled={!!mErr} onClick={() => setM(mNum)}>
                Use m = {mDraft}
              </button>
            </div>
            {mErr && <p className="callout warn">{mErr}</p>}
          </>
        ) : (
          <p>
            m = <b>{m}</b>
          </p>
        )}
      </Step>
      {w !== null && m !== null && (
        <Step n={2} title={<>The computer picks w = {w.length > 30 ? `a string of length ${w.length}` : w}.</>} done>
          <Tiles lang={lang} w={w} />
        </Step>
      )}
      {w !== null && m !== null && split.length === n && (
        <Step n={3} title={<>Split w. Set the length of each part ({names[n]} gets the rest).</>} done={locked && !err}>
          <div className="split-inputs">
            {split.map((len, k) => (
              <label key={k} className={`split-input pp-${pumped(lang.kind, k) ? (k === 3 ? "b" : "a") : "n"}`}>
                <span>|{names[k]}|</span>
                <button onClick={() => setLen(k, len - 1)} disabled={len <= 0}>
                  −
                </button>
                <span className="mono">{len}</span>
                <button onClick={() => setLen(k, len + 1)} disabled={split.reduce((a, b) => a + b, 0) >= w.length}>
                  +
                </button>
              </label>
            ))}
          </div>
          <Tiles lang={lang} w={w} split={split} />
          {err ? (
            <p className="callout warn">{err}</p>
          ) : (
            !locked && (
              <button className="primary" onClick={() => setLocked(true)}>
                Lock in this split
              </button>
            )
          )}
        </Step>
      )}
      {locked && !err && w !== null && m !== null && (
        <Step n={4} title={brk === null ? <>The computer can't find an i that breaks your split.</> : <>The computer picks i = {brk}.</>} done>
          {brk !== null ? (
            <>
              <Verdict lang={lang} w={w} split={split} i={brk} />
              <p className="callout warn">The computer wins this round.</p>
            </>
          ) : (
            <>
              <Verdict lang={lang} w={w} split={split} i={0} />
              <Verdict lang={lang} w={w} split={split} i={2} />
              <p className="callout ok">You win: the pumped string stays in L for every i from 0 to {MAX_I}.</p>
            </>
          )}
        </Step>
      )}
      {locked && !err && w !== null && (
        <section className="pumping-analysis">
          <h3>Was there a winning split?</h3>
          <p>
            {anyGood
              ? `Yes: ${anyGood} of the ${total} legal splits of this w survive every i from 0 to ${MAX_I}.`
              : `No: none of the ${total} legal splits of this w survives. The computer's w beats every split, for this m and (as the explanation shows) for every m.`}{" "}
            {!lang.holds && <b>L is not {lang.kind === "regular" ? "regular" : "context-free"}.</b>}
          </p>
          <button className="link" onClick={() => setShowWhy((s) => !s)}>
            {showWhy ? "Hide" : "Show"} the explanation
          </button>
          {showWhy && <p className="callout">{lang.explanation}</p>}
        </section>
      )}
    </div>
  );
}

function splitSummary(lang: PumpLanguage, w: string, split: Split): string {
  const ps = parts(w, split).map((p) => p || "ε");
  if (lang.kind === "regular") return `x = ${ps[0]}, y = ${ps[1]}, z = ${ps[2]}   (|xy| = ${split[0] + split[1]}, |y| = ${split[1]})`;
  return `u = ${ps[0]}, v = ${ps[1]}, x = ${ps[2]}, y = ${ps[3]}, z = ${ps[4]}   (|vxy| = ${split[1] + split[2] + split[3]}, |vy| = ${split[1] + split[3]})`;
}
