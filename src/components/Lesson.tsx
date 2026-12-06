// A guided lesson that runs inside a real machine tab. Each step explains one
// idea, loads the machine it talks about, pre-fills an input and opens the panel
// where the student should look. Written for students who never saw two-way
// automata in class.

import { useEffect, useRef, useState, type ReactNode } from "react";
import { exampleMachine } from "../examples";
import type { Machine } from "../core/types";
import { machineDoc, type Doc } from "../store";

export type LessonPanel = "test" | "inspect" | "convert";

interface LessonStep {
  title: string;
  body: ReactNode;
  /** What to do now, in the real app. */
  task: ReactNode;
  /** Example machine (by title) to show on the canvas. */
  machine: string;
  input?: string;
  panel: LessonPanel;
  /** Offer a button that opens this exercise. */
  exercise?: { id: string; label: string };
}

const k = (n: number) => <span className="mono">{n}</span>;

const TWO_WAY: LessonStep[] = [
  {
    title: "A DFA that can look back",
    machine: "Last symbol is a",
    input: "bba",
    panel: "test",
    body: (
      <>
        A normal DFA reads its input once, left to right, and never looks back. A <strong>two-way DFA</strong> (2DFA) has one extra power: its head can also move{" "}
        <strong>left</strong> and read a symbol again. It still can't write anything. The input sits between two endmarkers, <span className="mono">⊢ w ⊣</span>, so the
        machine knows where the ends are. Each transition reads one symbol and moves: <span className="mono">a → R</span> means "reading a, move right".
      </>
    ),
    task: (
      <>
        This machine walks right to <span className="mono">⊣</span>, steps back once and checks for an a. Press <strong>Run to end</strong> in the Test panel.
      </>
    ),
  },
  {
    title: "How it accepts and rejects",
    machine: "Last symbol is a",
    input: "bab",
    panel: "test",
    body: (
      <>
        The head can reach <span className="mono">⊣</span> again and again, so "the input ran out" can't be the rule for accepting. Instead the run accepts{" "}
        <strong>the moment it enters an accepting state</strong> (double circle), wherever the head is. It rejects if it gets stuck (no move), if it would walk off the
        tape (L on <span className="mono">⊢</span>, R on <span className="mono">⊣</span>), or if it loops forever.
      </>
    ),
    task: (
      <>
        Run <span className="mono">bab</span> and read <strong>Why it was rejected</strong>.
      </>
    ),
  },
  {
    title: "Watch the head move",
    machine: "3rd symbol from the end is a",
    input: "abaab",
    panel: "test",
    body: (
      <>
        The <strong>head trace</strong> under the tape draws one row per step, so time runs down. A one-way DFA always draws a straight diagonal. This machine walks to{" "}
        <span className="mono">⊣</span>, then takes three steps back to look at the 3rd symbol from the end.
      </>
    ),
    task: (
      <>
        Run it, then click the gap between two cells in the trace. The <strong>crossing sequence</strong> lists the state the head was in each time it crossed that line.
      </>
    ),
  },
  {
    title: "Loops are always caught",
    machine: "A two-way DFA that loops",
    input: "ab",
    panel: "test",
    body: (
      <>
        The tape never changes, so a <strong>configuration</strong> is just (state, head position). With |Q| states and n+2 cells there are only |Q|·(n+2) of them. If a
        deterministic machine repeats one, it repeats forever, so the simulator can always answer "loops" instead of "gave up". A Turing machine writes on its tape, so it
        doesn't get this.
      </>
    ),
    task: (
      <>
        Run <span className="mono">ab</span> and find the two dashed circles in the trace: the same configuration, twice.
      </>
    ),
  },
  {
    title: "Still only regular languages",
    machine: "3rd symbol from the end is a",
    panel: "convert",
    body: (
      <>
        Moving left adds no power: every 2DFA has an equivalent ordinary DFA. The proof idea (Shepherdson, 1959) is a small <strong>table</strong> for the prefix u read
        so far. Starting at <span className="mono">⊢</span>, in which state does the head first come out of u on the right? And for each state q, if the head walks back
        into u in q, in which state does it come out again? Two prefixes with the same table behave the same from then on, and there are only finitely many tables, so the
        tables can be the states of a DFA.
      </>
    ),
    task: (
      <>
        In the Convert panel press <strong>2DFA → DFA</strong> and step through the walkthrough. Each new DFA state comes with its table.
      </>
    ),
  },
  {
    title: "So why use them? Size",
    machine: "3rd symbol from the end is a",
    panel: "convert",
    body: (
      <>
        Same power, much smaller machines. "The k-th symbol from the end is a" takes k+2 states with a two-way head, but 2<sup>k</sup> in a DFA, because the DFA must
        remember the last k symbols. For k = {k(3)}: {k(5)} vs {k(8)} (the conversion you just ran). For k = {k(4)}: {k(6)} vs {k(16)}. For k = {k(10)}: {k(12)} vs{" "}
        {k(1024)}.
      </>
    ),
    task: <>Now build one yourself, with a state limit no one-way DFA can meet.</>,
    exercise: { id: "2dfa-4th-last", label: "Open the exercise" },
  },
];

export const LESSONS: Record<string, { title: string; steps: LessonStep[] }> = {
  "two-way": { title: "Two-way automata", steps: TWO_WAY },
};

export function newLessonDoc(id: string): Doc {
  const lesson = LESSONS[id];
  return { ...machineDoc(exampleMachine(lesson.steps[0].machine), `Lesson: ${lesson.title}`), lesson: id };
}

const STEP_KEY = "automata-studio:lesson-step";
const SEEN_KEY = "automata-studio:lesson-seen";

/** Has this browser finished the lesson or said "no thanks"? Then the app stops offering it so loudly. */
export function lessonSeen(id: string): boolean {
  try {
    return (JSON.parse(localStorage.getItem(SEEN_KEY) ?? "[]") as string[]).includes(id);
  } catch {
    return false;
  }
}
export function markLessonSeen(id: string) {
  try {
    const seen = new Set(JSON.parse(localStorage.getItem(SEEN_KEY) ?? "[]") as string[]);
    seen.add(id);
    localStorage.setItem(SEEN_KEY, JSON.stringify([...seen]));
  } catch {
    /* storage blocked: the prompt just keeps showing */
  }
}

/** Banner over a lesson tab. It drives the tab's machine, the side panel and the test input. */
export function LessonBar({
  doc,
  setMachine,
  setPanel,
  suggestInput,
  openExercise,
  onFinish,
}: {
  doc: Doc;
  setMachine(m: Machine): void;
  setPanel(p: LessonPanel): void;
  suggestInput(s: string): void;
  openExercise(id: string): void;
  /** Called when the student reaches the last step. */
  onFinish?: () => void;
}) {
  const lesson = doc.lesson ? LESSONS[doc.lesson] : undefined;
  const [i, setI] = useState(() => {
    try {
      return Math.max(0, Math.min((lesson?.steps.length ?? 1) - 1, Number(localStorage.getItem(`${STEP_KEY}:${doc.id}`)) || 0));
    } catch {
      return 0;
    }
  });
  const [open, setOpen] = useState(true);
  // Which example is on the canvas: only replace it when a step talks about a different one,
  // so a student's edits survive steps about the same machine.
  const shown = useRef(lesson?.steps[0].machine);
  const step = lesson?.steps[i];

  useEffect(() => {
    if (!step) return;
    if (shown.current !== step.machine) {
      setMachine(exampleMachine(step.machine));
      shown.current = step.machine;
    }
    setPanel(step.panel);
    if (step.input !== undefined) suggestInput(step.input);
    if (lesson && i === lesson.steps.length - 1) onFinish?.();
    try {
      localStorage.setItem(`${STEP_KEY}:${doc.id}`, String(i));
    } catch {
      /* storage blocked: the lesson just restarts next time */
    }
  }, [i]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!lesson || !step) return null;
  const last = lesson.steps.length - 1;
  return (
    <div className="exercise-bar lesson-bar">
      <div className="exercise-main">
        <span className="exercise-tag">Lesson</span>
        <button className="exercise-toggle" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
          {open ? "▾" : "▸"}
        </button>
        <div className="exercise-text">
          <strong>{step.title}</strong>{" "}
          <span className="muted small">
            step {i + 1} of {lesson.steps.length}
          </span>
        </div>
        <div className="exercise-actions">
          <button onClick={() => setI(i - 1)} disabled={i === 0}>
            ◀ Back
          </button>
          <button className="primary" onClick={() => setI(i + 1)} disabled={i === last}>
            Next ▶
          </button>
        </div>
      </div>
      {open && (
        <>
          <p className="lesson-body">{step.body}</p>
          <p className="lesson-task">
            <span>
              <strong>Try it:</strong> {step.task}
            </span>
            {step.exercise && (
              <button className="primary lesson-exercise" onClick={() => openExercise(step.exercise!.id)}>
                {step.exercise.label}
              </button>
            )}
          </p>
          <div className="lesson-dots">
            {lesson.steps.map((s, j) => (
              <button key={j} className={j === i ? "on" : j < i ? "done" : ""} title={s.title} aria-label={`Step ${j + 1}: ${s.title}`} onClick={() => setI(j)} />
            ))}
          </div>
        </>
      )}
    </div>
  );
}
