import { useEffect, useState } from "react";
import { checkExercise, EXERCISES, exerciseById, exerciseDocType, type CheckResult, type Exercise } from "../core/exercises";
import { emptyMachine } from "../core/types";
import { machineDoc, textDoc, type Doc } from "../store";

const SOLVED_KEY = "automata-studio:solved";

function loadSolved(): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem(SOLVED_KEY) ?? "[]") as string[]);
  } catch {
    return new Set();
  }
}
function markSolved(id: string) {
  try {
    const s = loadSolved();
    s.add(id);
    localStorage.setItem(SOLVED_KEY, JSON.stringify([...s]));
  } catch {
    /* storage blocked: progress just isn't remembered */
  }
}

export function newExerciseDoc(ex: Exercise): Doc {
  const t = exerciseDocType(ex);
  const d = t.kind === "machine" ? machineDoc(emptyMachine(t.type), ex.title) : textDoc(t.kind, "", ex.title);
  return { ...d, exercise: ex.id };
}

const KIND_LABEL: Record<Exercise["kind"], string> = { dfa: "DFA", fa: "FA", regex: "RE", pda: "PDA", tm: "TM", grammar: "CFG", "2dfa": "2DFA" };
const stars = (n: number) => "●".repeat(n) + "○".repeat(3 - n);

export function ExercisesDialog({ onPick }: { onPick(ex: Exercise): void }) {
  const solved = loadSolved();
  const topics = [...new Set(EXERCISES.map((e) => e.topic))];
  return (
    <>
      <h2>Exercises</h2>
      <p className="muted small">
        Build the machine, grammar or expression, then press <strong>Check my answer</strong>. If it's wrong, you get the shortest string where it goes wrong.{" "}
        {solved.size > 0 && (
          <>
            You've solved {solved.size} of {EXERCISES.length}.
          </>
        )}
      </p>
      {topics.map((topic) => (
        <section key={topic} className="ex-group">
          <h3>{topic}</h3>
          <div className="card-grid">
            {EXERCISES.filter((e) => e.topic === topic).map((ex) => (
              <button key={ex.id} className={`card ex-card${solved.has(ex.id) ? " solved" : ""}`} onClick={() => onPick(ex)}>
                <span className="card-topic">
                  {KIND_LABEL[ex.kind]} · <span title={`difficulty ${ex.difficulty} of 3`}>{stars(ex.difficulty)}</span>
                  {solved.has(ex.id) && <span className="ex-done"> ✓ solved</span>}
                </span>
                <strong>{ex.title}</strong>
                <span>{ex.prompt}</span>
              </button>
            ))}
          </div>
        </section>
      ))}
    </>
  );
}

/** Banner over an exercise tab: the task, a hint, and the checker. */
export function ExerciseBar({ doc }: { doc: Doc }) {
  const ex = exerciseById(doc.exercise);
  const [result, setResult] = useState<CheckResult | null>(null);
  const [hint, setHint] = useState(false);
  const [open, setOpen] = useState(true);
  const work = doc.kind === "machine" ? doc.machine : doc.kind === "grammar" || doc.kind === "regex" ? doc.text : null;
  // A stale verdict is misleading: clear it as soon as the work changes.
  useEffect(() => setResult(null), [work]);
  if (!ex || work === null) return null;

  const check = () => {
    const r = checkExercise(ex, work);
    if (r.ok) markSolved(ex.id);
    setResult(r);
  };

  return (
    <div className={`exercise-bar${result ? (result.ok ? " ok" : " bad") : ""}`}>
      <div className="exercise-main">
        <span className="exercise-tag">Exercise</span>
        <button className="exercise-toggle" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
          {open ? "▾" : "▸"}
        </button>
        <div className="exercise-text">
          {open ? ex.prompt : <strong>{ex.title}</strong>}
          {open && <span className="muted small"> Alphabet: {`{${ex.alphabet.join(", ")}}`}.</span>}
        </div>
        <div className="exercise-actions">
          {ex.hint && open && (
            <button className="ghost" onClick={() => setHint((h) => !h)}>
              {hint ? "Hide hint" : "Hint"}
            </button>
          )}
          <button className="primary" onClick={check}>
            Check my answer
          </button>
        </div>
      </div>
      {open && hint && ex.hint && <p className="exercise-hint small">💡 {ex.hint}</p>}
      {result && (
        <p className={`exercise-result ${result.ok ? "ok" : "bad"}`}>
          <strong>{result.ok ? "✓ " : "✗ "}</strong>
          {result.message}
          {!result.ok && result.witness !== undefined && doc.kind === "machine" && <span className="muted"> Try it in Test → Step through to see where it goes wrong.</span>}
        </p>
      )}
    </div>
  );
}
