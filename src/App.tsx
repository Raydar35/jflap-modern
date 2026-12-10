import { useCallback, useEffect, useRef, useState } from "react";
import { ConvertPanel, InspectPanel } from "./components/AnalyzePanel";
import { Canvas, type CanvasHandle, type Highlight, type Tool } from "./components/Canvas";
import { GrammarView } from "./components/GrammarView";
import { RegexView } from "./components/RegexView";
import { PumpingView } from "./components/PumpingView";
import { SubsetPracticeView } from "./components/SubsetPractice";
import { partialDfa, practiceSetup } from "./core/subsetPractice";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { ExerciseBar, ExercisesDialog, newExerciseDoc } from "./components/Exercises";
import { TestPanel } from "./components/TestPanel";
import { LessonBar, lessonSeen, markLessonSeen, newLessonDoc } from "./components/Lesson";
import { exerciseById } from "./core/exercises";
import { grammarToJff, JFF_UNSUPPORTED, machineToJff, parseJff } from "./core/jff";
import { parseGrammar } from "./core/grammar";
import { setTapeCount, tapeCount, type Machine, type MachineType } from "./core/types";
import { EXAMPLES, type Example } from "./examples";
import { download, exportPng, serializeCanvas } from "./exportImage";
import { decodeShare, encodeShare, machineDoc, newMachineDoc, textDoc, TYPE_NAMES, useAppState, type Doc, type MachineDoc } from "./store";

type Panel = "test" | "inspect" | "convert";
type Modal = "new" | "examples" | "exercises" | "help" | null;

const SHORT: Record<MachineType, string> = { fa: "FA", pda: "PDA", tm: "TM", mealy: "Mealy", moore: "Moore", "2fa": "2FA" };

function initialState() {
  const ex = EXAMPLES[1];
  const d = machineDoc(ex.machine!, ex.title);
  return { docs: [d], active: d.id };
}

export default function App() {
  const [state, dispatch] = useAppState(initialState);
  const [modal, setModal] = useState<Modal>(null);
  const [panel, setPanel] = useState<Panel>("test");
  const [tool, setTool] = useState<Tool>("select");
  const [highlight, setHighlight] = useState<Highlight | undefined>();
  const [suggest, setSuggest] = useState<{ input: string; n: number } | undefined>();
  const [twoWaySeen, setTwoWaySeen] = useState(() => lessonSeen("two-way"));
  const seeTwoWay = () => {
    markLessonSeen("two-way");
    setTwoWaySeen(true);
  };
  const [toast, setToast] = useState<string | null>(null);
  const [theme, setTheme] = useState<"light" | "dark" | "system">(() => (localStorage.getItem("as-theme") as "light" | "dark") ?? "system");
  const canvasRef = useRef<CanvasHandle>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const doc = state.docs.find((d) => d.id === state.active) ?? null;
  const openDoc = useCallback((d: Doc) => dispatch({ type: "open", doc: d }), [dispatch]);
  const notify = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 2600);
  };

  useEffect(() => {
    if (theme === "system") document.documentElement.removeAttribute("data-theme");
    else document.documentElement.setAttribute("data-theme", theme);
    try {
      localStorage.setItem("as-theme", theme);
    } catch {
      /* ignore */
    }
  }, [theme]);

  // Shared links: #share=<code>
  useEffect(() => {
    const m = location.hash.match(/^#share=(.+)$/);
    if (!m) return;
    decodeShare(m[1])
      .then((d) => {
        openDoc(d);
        history.replaceState(null, "", location.pathname);
      })
      .catch(() => notify("That share link is broken or incomplete."));
  }, [openDoc]);

  useEffect(() => setHighlight(undefined), [state.active]);

  // Global shortcuts.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement).tagName;
      const typing = tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
      if (!doc || doc.kind !== "machine") return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z" && !typing) {
        e.preventDefault();
        dispatch({ type: e.shiftKey ? "redo" : "undo", id: doc.id });
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y" && !typing) {
        e.preventDefault();
        dispatch({ type: "redo", id: doc.id });
      } else if (!typing && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const map: Record<string, Tool> = { v: "select", s: "state", t: "transition", d: "delete" };
        if (map[e.key]) setTool(map[e.key]);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [doc, dispatch]);

  // ------------------------------------------------------------ files
  const importFile = async (file: File) => {
    const text = await file.text();
    const title = file.name.replace(/\.(jff|json|txt)$/i, "");
    try {
      if (/\.json$/i.test(file.name)) {
        const p = JSON.parse(text);
        if (p.states && p.transitions) openDoc(machineDoc(p as Machine, title));
        else if (p.kind === "machine") openDoc(machineDoc(p.machine, p.title ?? title));
        else if (p.kind) openDoc(textDoc(p.kind, p.text, p.title ?? title));
        else throw new Error("Unrecognized JSON file.");
        return;
      }
      const res = parseJff(text);
      if (res.kind === "machine") {
        // JFLAP files sometimes have every state at (0,0) when generated by scripts.
        openDoc(machineDoc(res.machine, title));
      } else openDoc(textDoc(res.kind, res.text, title));
      notify(`Opened ${file.name}`);
    } catch (e) {
      notify((e as Error).message);
    }
  };

  const saveJff = () => {
    if (!doc) return;
    const name = doc.title.replace(/[^\w\- ()]+/g, "_") || "untitled";
    if (doc.kind === "machine") {
      if (doc.machine.type === "2fa") notify(JFF_UNSUPPORTED);
      else download(`${name}.jff`, machineToJff(doc.machine), "application/xml");
    }
    else if (doc.kind === "grammar") {
      try {
        download(`${name}.jff`, grammarToJff(parseGrammar(doc.text)), "application/xml");
      } catch (e) {
        notify((e as Error).message);
      }
    } else if (doc.kind === "pumping") notify("Pumping lemma games aren't saved as files. Use a share link instead.");
    else if (doc.kind === "subset") download(`${name}.jff`, machineToJff(partialDfa(practiceSetup(doc.nfa), doc.progress)), "application/xml");
    else download(`${name}.jff`, `<?xml version="1.0" encoding="UTF-8" standalone="no"?><structure><type>re</type><expression>${doc.text.replace(/ε/g, "!")}</expression></structure>`, "application/xml");
  };

  const share = async () => {
    if (!doc) return;
    const code = await encodeShare(doc);
    const url = `${location.origin}${location.pathname}#share=${code}`;
    try {
      await navigator.clipboard.writeText(url);
      notify("Share link copied to clipboard");
    } catch {
      prompt("Copy this link:", url);
    }
  };

  const openExample = (ex: Example) => {
    if (ex.lesson) openDoc(newLessonDoc(ex.lesson));
    else if (ex.machine) openDoc(machineDoc(structuredClone(ex.machine), ex.title));
    else if (ex.grammar) openDoc(textDoc("grammar", ex.grammar, ex.title));
    else if (ex.regex) openDoc(textDoc("regex", ex.regex, ex.title));
    else if (ex.pumping) openDoc(textDoc("pumping", ex.pumping, ex.title));
    setModal(null);
  };

  const mdoc = doc?.kind === "machine" ? (doc as MachineDoc) : null;
  // Two-way FAs are rarely covered in class: offer the lesson wherever one is being built.
  const learnTwoWay = mdoc?.machine.type === "2fa" && !mdoc.lesson && !mdoc.exercise ? () => openDoc(newLessonDoc("two-way")) : undefined;

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <svg width="22" height="22" viewBox="0 0 32 32" aria-hidden>
            <circle cx="16" cy="16" r="13" fill="none" stroke="var(--accent)" strokeWidth="3" />
            <circle cx="16" cy="16" r="8" fill="none" stroke="var(--accent-2)" strokeWidth="3" />
          </svg>
          <span>Automata Studio</span>
        </div>
        <nav className="menu">
          <button onClick={() => setModal("new")}>New</button>
          <button onClick={() => fileRef.current?.click()}>Open</button>
          <button onClick={() => setModal("examples")}>Examples</button>
          <button onClick={() => setModal("exercises")}>Exercises</button>
          <span className="sep" />
          <button onClick={saveJff} disabled={!doc} title="Save in JFLAP's .jff format">
            Save .jff
          </button>
          {mdoc && (
            <>
              <button onClick={() => canvasRef.current?.svg() && exportPng(canvasRef.current.svg()!, `${mdoc.title}.png`)}>PNG</button>
              <button onClick={() => canvasRef.current?.svg() && download(`${mdoc.title}.svg`, serializeCanvas(canvasRef.current.svg()!).text, "image/svg+xml")}>SVG</button>
            </>
          )}
          <button onClick={share} disabled={!doc}>
            Share link
          </button>
        </nav>
        <div className="topbar-right">
          <button className="icon" title="Theme" onClick={() => setTheme(theme === "system" ? "dark" : theme === "dark" ? "light" : "system")}>
            {theme === "dark" ? "☾" : theme === "light" ? "☀" : "◐"}
          </button>
          <button className="icon" title="Help & shortcuts" onClick={() => setModal("help")}>
            ?
          </button>
        </div>
        <input
          ref={fileRef}
          type="file"
          accept=".jff,.json,.xml"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) importFile(f);
            e.target.value = "";
          }}
        />
      </header>

      <div className="tabs">
        {state.docs.map((d) => (
          <div key={d.id} className={`tab${d.id === state.active ? " on" : ""}`} onClick={() => dispatch({ type: "activate", id: d.id })}>
            <span className="tab-kind">{d.kind === "machine" ? SHORT[d.machine.type] : d.kind === "grammar" ? "CFG" : d.kind === "pumping" ? "PL" : d.kind === "subset" ? "NFA→DFA" : "RE"}</span>
            <span
              className="tab-title"
              onDoubleClick={() => {
                const t = prompt("Rename", d.title);
                if (t) dispatch({ type: "rename", id: d.id, title: t });
              }}
              title="Double-click to rename"
            >
              {d.title}
            </span>
            <button
              className="tab-close"
              onClick={(e) => {
                e.stopPropagation();
                dispatch({ type: "close", id: d.id });
              }}
              aria-label="Close tab"
            >
              ×
            </button>
          </div>
        ))}
        <button className="tab-new" onClick={() => setModal("new")} aria-label="New">
          +
        </button>
      </div>

      <main
        className="workspace-col"
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          const f = e.dataTransfer.files[0];
          if (f) importFile(f);
        }}
      >
        {doc?.exercise && <ExerciseBar key={`exercise-${doc.id}`} doc={doc} />}
        {mdoc?.lesson && (
          <LessonBar
            key={`lesson-${mdoc.id}`}
            doc={mdoc}
            setMachine={(m) => {
              dispatch({ type: "edit", id: mdoc.id, machine: m });
              setTimeout(() => canvasRef.current?.fit(), 50); // a different machine: frame it
            }}
            setPanel={setPanel}
            suggestInput={(input) => setSuggest((s) => ({ input, n: (s?.n ?? 0) + 1 }))}
            onFinish={seeTwoWay}
            openExercise={(id) => {
              const ex = exerciseById(id);
              if (ex) openDoc(newExerciseDoc(ex));
            }}
          />
        )}
        <ErrorBoundary
          key={`view-${doc?.id ?? "none"}`}
          onUndo={mdoc ? () => dispatch({ type: "undo", id: mdoc.id }) : undefined}
          onClose={doc ? () => dispatch({ type: "close", id: doc.id }) : undefined}
        >
        <div className="workspace">
        {!doc && <Welcome onNew={() => setModal("new")} onExamples={() => setModal("examples")} onExercises={() => setModal("exercises")} onOpen={() => fileRef.current?.click()} />}

        {mdoc && (
          <>
            <div className="editor">
              <div className="toolbar">
                {(
                  [
                    ["select", "↖", "Select & move (V)"],
                    ["state", "◯", "Add states (S)"],
                    ["transition", "→", "Add transitions (T)"],
                    ["delete", "✕", "Delete (D)"],
                  ] as [Tool, string, string][]
                ).map(([t, icon, label]) => (
                  <button key={t} className={tool === t ? "on" : ""} onClick={() => setTool(t)} title={label} aria-label={label}>
                    {icon}
                  </button>
                ))}
                <span className="sep" />
                <button onClick={() => dispatch({ type: "undo", id: mdoc.id })} disabled={!mdoc.past.length} title="Undo (Ctrl+Z)" aria-label="Undo">
                  ↶
                </button>
                <button onClick={() => dispatch({ type: "redo", id: mdoc.id })} disabled={!mdoc.future.length} title="Redo (Ctrl+Shift+Z)" aria-label="Redo">
                  ↷
                </button>
                <span className="sep" />
                <button onClick={() => canvasRef.current?.fit()} title="Fit to screen" aria-label="Fit to screen">
                  ⤢
                </button>
              </div>
              <div className="canvas-area">
                <div className="canvas-title">
                  <span>{TYPE_NAMES[mdoc.machine.type]}</span>
                  {mdoc.machine.type === "tm" && (
                    <label className="tape-count" title="Number of tapes. The input starts on tape 1; the others start blank.">
                      <select value={tapeCount(mdoc.machine)} onChange={(e) => dispatch({ type: "edit", id: mdoc.id, machine: setTapeCount(mdoc.machine, Number(e.target.value)) })}>
                        {[1, 2, 3, 4, 5].map((n) => (
                          <option key={n} value={n}>
                            {n} {n === 1 ? "tape" : "tapes"}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  {mdoc.machine.notes && <span className="muted"> · {mdoc.machine.notes}</span>}
                </div>
                {mdoc.walkthrough && <WalkthroughBar doc={mdoc} onClose={() => dispatch({ type: "walkthrough", id: mdoc.id })} key={mdoc.id + "-wt"} canvasRef={canvasRef} setHighlight={setHighlight} highlight={highlight} tool={tool} dispatch={dispatch} />}
                {!mdoc.walkthrough && (
                  <Canvas
                    key={mdoc.id}
                    ref={canvasRef}
                    machine={mdoc.machine}
                    tool={tool}
                    highlight={highlight}
                    onEdit={(m, commit) => dispatch({ type: "edit", id: mdoc.id, machine: m, commit })}
                    onCheckpoint={(m) => dispatch({ type: "checkpoint", id: mdoc.id, machine: m })}
                    emptyExtra={
                      learnTwoWay &&
                      (twoWaySeen ? (
                        <button className="link-button" onClick={learnTwoWay}>
                          Revisit the two-way lesson
                        </button>
                      ) : (
                        <div className="learn-card">
                          <strong>Never used a two-way automaton?</strong>
                          <span>A six-step lesson walks you through it inside this editor, about ten minutes.</span>
                          <div className="button-row center">
                            <button className="primary" onClick={learnTwoWay}>
                              Want to learn? Start the lesson
                            </button>
                            <button onClick={() => openExample(EXAMPLES.find((e) => e.title === "Last symbol is a")!)}>Open a simple example</button>
                            <button className="ghost" onClick={seeTwoWay} title="Hide this for good; the lesson stays under New and Examples">
                              No thanks
                            </button>
                          </div>
                        </div>
                      ))
                    }
                  />
                )}
              </div>
            </div>
            <aside className="side">
              <div className="side-tabs">
                {(["test", "inspect", "convert"] as Panel[]).map((p) => (
                  <button key={p} className={panel === p ? "on" : ""} onClick={() => setPanel(p)}>
                    {p === "test" ? "Test" : p === "inspect" ? "Inspect" : "Convert"}
                  </button>
                ))}
              </div>
              {panel === "test" && (
                <TestPanel key={mdoc.id} machine={mdoc.machine} setHighlight={setHighlight} suggest={mdoc.lesson ? suggest : undefined} onLearn={twoWaySeen ? undefined : learnTwoWay} />
              )}
              {panel === "inspect" && (
                <InspectPanel key={mdoc.id} doc={mdoc} docs={state.docs} openDoc={openDoc} edit={(m) => dispatch({ type: "edit", id: mdoc.id, machine: m })} setHighlight={setHighlight} />
              )}
              {panel === "convert" && (
                <ConvertPanel key={mdoc.id} doc={mdoc} docs={state.docs} openDoc={openDoc} edit={(m) => dispatch({ type: "edit", id: mdoc.id, machine: m })} setHighlight={setHighlight} />
              )}
            </aside>
          </>
        )}

        {doc?.kind === "grammar" && <GrammarView key={doc.id} doc={doc} setText={(t) => dispatch({ type: "text", id: doc.id, text: t })} openDoc={openDoc} />}
        {doc?.kind === "subset" && <SubsetPracticeView key={doc.id} doc={doc} setProgress={(p) => dispatch({ type: "subset", id: doc.id, progress: p })} openDoc={openDoc} />}
        {doc?.kind === "pumping" && <PumpingView key={doc.id} doc={doc} setText={(t) => dispatch({ type: "text", id: doc.id, text: t })} />}
        {doc?.kind === "regex" && <RegexView key={doc.id} doc={doc} setText={(t) => dispatch({ type: "text", id: doc.id, text: t })} openDoc={openDoc} />}
        </div>
        </ErrorBoundary>
      </main>

      {modal && (
        <div className="modal-backdrop" onClick={() => setModal(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            {modal === "new" && (
              <NewDialog
                onPick={(d) => {
                  openDoc(d);
                  setModal(null);
                }}
              />
            )}
            {modal === "examples" && <ExamplesDialog onPick={openExample} />}
            {modal === "exercises" && (
              <ExercisesDialog
                onPick={(ex) => {
                  openDoc(newExerciseDoc(ex));
                  setModal(null);
                }}
              />
            )}
            {modal === "help" && <HelpDialog />}
            <button className="modal-close" onClick={() => setModal(null)} aria-label="Close">
              ×
            </button>
          </div>
        </div>
      )}
      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}

// ---------------------------------------------------------------- walkthrough

function WalkthroughBar({
  doc,
  onClose,
  canvasRef,
  highlight,
  tool,
  dispatch,
}: {
  doc: MachineDoc;
  onClose(): void;
  canvasRef: React.RefObject<CanvasHandle>;
  setHighlight(h: Highlight | undefined): void;
  highlight?: Highlight;
  tool: Tool;
  dispatch: ReturnType<typeof useAppState>[1];
}) {
  const wt = doc.walkthrough!;
  const [k, setK] = useState(0);
  const upto = wt.steps.slice(0, k + 1);
  const visible = { states: new Set(upto.flatMap((s) => s.states)), transitions: new Set(upto.flatMap((s) => s.transitions)) };
  const current = wt.steps[k];
  const hl: Highlight = { ...highlight, edges: new Set(current.transitions), active: new Map(current.states.map((s) => [s, 1])) };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).tagName === "INPUT") return;
      if (e.key === "ArrowRight") setK((x) => Math.min(wt.steps.length - 1, x + 1));
      if (e.key === "ArrowLeft") setK((x) => Math.max(0, x - 1));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [wt.steps.length]);
  return (
    <>
      <div className="walkthrough">
        <div className="wt-head">
          <strong>{wt.title}</strong>
          <span className="muted">
            step {k + 1} of {wt.steps.length}
          </span>
          <span style={{ flex: 1 }} />
          <button onClick={() => setK(0)} disabled={k === 0}>
            ⏮
          </button>
          <button onClick={() => setK(k - 1)} disabled={k === 0}>
            ◀
          </button>
          <button className="primary" onClick={() => setK(k + 1)} disabled={k === wt.steps.length - 1}>
            Next ▶
          </button>
          <button onClick={() => setK(wt.steps.length - 1)} disabled={k === wt.steps.length - 1}>
            ⏭
          </button>
          <button className="ghost" onClick={onClose} title="Finish the walkthrough and edit the result">
            Done
          </button>
        </div>
        <input type="range" min={0} max={wt.steps.length - 1} value={k} onChange={(e) => setK(+e.target.value)} />
        <div className="wt-text">{current.text}</div>
      </div>
      <Canvas
        key={doc.id + "-wt"}
        ref={canvasRef}
        machine={doc.machine}
        tool={tool}
        highlight={hl}
        visible={visible}
        readOnly
        onEdit={(m, commit) => dispatch({ type: "edit", id: doc.id, machine: m, commit })}
        onCheckpoint={() => {}}
      />
    </>
  );
}

// ---------------------------------------------------------------- dialogs

function Welcome({ onNew, onExamples, onExercises, onOpen }: { onNew(): void; onExamples(): void; onExercises(): void; onOpen(): void }) {
  return (
    <div className="welcome">
      <h1>Automata Studio</h1>
      <p>Build, simulate and convert finite automata (one-way and two-way), pushdown automata, Turing machines, grammars and regular expressions — right in your browser.</p>
      <div className="button-row center">
        <button className="primary big" onClick={onNew}>
          New…
        </button>
        <button className="big" onClick={onExamples}>
          Browse examples
        </button>
        <button className="big" onClick={onExercises}>
          Practice exercises
        </button>
        <button className="big" onClick={onOpen}>
          Open a .jff file
        </button>
      </div>
      <p className="muted small">You can also drop a JFLAP file anywhere on this page.</p>
    </div>
  );
}

function NewDialog({ onPick }: { onPick(d: Doc): void }) {
  const items: { label: string; desc: string; make(): Doc }[] = [
    { label: "Finite Automaton", desc: "DFA, NFA or ε-NFA", make: () => newMachineDoc("fa") },
    { label: "Pushdown Automaton", desc: "Nondeterministic, with a stack", make: () => newMachineDoc("pda") },
    { label: "Turing Machine", desc: "Single tape, L / R / S moves", make: () => newMachineDoc("tm") },
    {
      label: "Multi-tape Turing Machine",
      desc: "2–5 tapes, each with its own head",
      make: () => {
        const d = newMachineDoc("tm");
        return { ...d, title: "Untitled 2-tape Turing Machine", machine: setTapeCount(d.machine, 2) };
      },
    },
    { label: "Two-Way Finite Automaton", desc: "The head moves left and right over ⊢ w ⊣", make: () => newMachineDoc("2fa") },
    { label: "Learn: two-way automata", desc: "New to them? A six-step guided lesson in the real editor", make: () => newLessonDoc("two-way") },
    { label: "Mealy Machine", desc: "Output on transitions", make: () => newMachineDoc("mealy") },
    { label: "Moore Machine", desc: "Output on states", make: () => newMachineDoc("moore") },
    { label: "Grammar", desc: "CFG: derivations, CYK, LL(1), SLR(1), CNF", make: () => textDoc("grammar", "S -> aSb | ε", "Untitled grammar") },
    { label: "Regular Expression", desc: "Convert, test, compare", make: () => textDoc("regex", "(a+b)*abb", "Untitled regex") },
    { label: "Pumping Lemma", desc: "Regular and context-free pumping games", make: () => textDoc("pumping", "reg-anbn", "Pumping lemma") },
  ];
  return (
    <>
      <h2>Create something new</h2>
      <div className="card-grid">
        {items.map((it) => (
          <button key={it.label} className="card" onClick={() => onPick(it.make())}>
            <strong>{it.label}</strong>
            <span>{it.desc}</span>
          </button>
        ))}
      </div>
    </>
  );
}

function ExamplesDialog({ onPick }: { onPick(e: Example): void }) {
  return (
    <>
      <h2>Examples</h2>
      <div className="card-grid">
        {EXAMPLES.map((ex) => (
          <button key={ex.title} className="card" onClick={() => onPick(ex)}>
            <span className="card-topic">{ex.topic}</span>
            <strong>{ex.title}</strong>
            <span>{ex.blurb}</span>
          </button>
        ))}
      </div>
    </>
  );
}

function HelpDialog() {
  return (
    <div className="help">
      <h2>How to use Automata Studio</h2>
      <h3>Editing</h3>
      <ul>
        <li>
          <strong>Double-click</strong> empty space to add a state. The first state is the initial state.
        </li>
        <li>
          <strong>Drag from a state's outer ring</strong> (or <kbd>Shift</kbd>+drag) to another state to add a transition. Drop on empty space to create a new state and connect to it. Drop on the same state for a self-loop.
        </li>
        <li>
          <strong>Right-click</strong> a state for initial / final / rename / delete. <strong>Double-click</strong> a label to edit it.
        </li>
        <li>Drag the background to pan, scroll to zoom. Hold <kbd>Alt</kbd> while dragging a state to snap to the grid.</li>
        <li>Leave a field empty for ε (finite and pushdown automata) or the blank □ (Turing machines). In an FA, type <code>a, b</code> to add both transitions at once.</li>
        <li>
          In a two-way FA, type <code>&lt;</code> for the left endmarker ⊢ and <code>&gt;</code> for the right endmarker ⊣, and pick L or R for the head.
        </li>
      </ul>
      <h3>Shortcuts</h3>
      <table className="results">
        <tbody>
          <tr>
            <td>
              <kbd>V</kbd> <kbd>S</kbd> <kbd>T</kbd> <kbd>D</kbd>
            </td>
            <td>Select / add state / add transition / delete tools</td>
          </tr>
          <tr>
            <td>
              <kbd>I</kbd> / <kbd>F</kbd>
            </td>
            <td>Toggle initial / final on the selected state</td>
          </tr>
          <tr>
            <td>
              <kbd>Enter</kbd>
            </td>
            <td>Rename selected state</td>
          </tr>
          <tr>
            <td>
              <kbd>Del</kbd>
            </td>
            <td>Delete selection</td>
          </tr>
          <tr>
            <td>
              <kbd>Ctrl</kbd>+<kbd>Z</kbd> / <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>Z</kbd>
            </td>
            <td>Undo / redo</td>
          </tr>
          <tr>
            <td>
              <kbd>←</kbd> <kbd>→</kbd>
            </td>
            <td>Previous / next step in a conversion walkthrough</td>
          </tr>
        </tbody>
      </table>
      <h3>Coming from JFLAP?</h3>
      <ul>
        <li>
          <em>Input → Step with Closure</em> is the <strong>Test → Step through</strong> panel. Nondeterministic branches are shown as a count on each state and listed as configurations.
        </li>
        <li>
          <em>Input → Multiple Run</em> is <strong>Test → Multiple inputs</strong>. Add <code>yes</code>/<code>no</code> after an input to check expected answers.
        </li>
        <li>
          <em>Convert → Convert to DFA / Minimize DFA / Convert FA to RE / Convert to Grammar</em> are in the <strong>Convert</strong> panel. <em>Test → Compare Equivalence</em> also gives you a counterexample.
        </li>
        <li>
          <em>Test → Highlight Nondeterminism</em> is the <strong>Inspect</strong> panel.
        </li>
        <li>
          <em>Grammar → Build LL(1) / SLR(1) Parse Table</em> are the <strong>LL(1)</strong> and <strong>SLR(1)</strong> tools in a grammar tab. <em>Convert → Convert PDA to Grammar</em> is in a PDA's <strong>Convert</strong> panel and works on any PDA, not only ones in JFLAP's special form.
        </li>
        <li>
          To practice the subset construction yourself, use <strong>Convert → Practice NFA → DFA yourself</strong> on an NFA. Every cell you fill in is checked.
        </li>
        <li>
          <strong>Exercises</strong> (top bar) has no JFLAP equivalent: build the answer, press <em>Check my answer</em>, and get the shortest string where it goes wrong.
        </li>
        <li>
          <em>Multi-Tape Turing Machine</em> is <strong>New → Multi-tape Turing Machine</strong>, or change the number of tapes on any Turing machine from the menu next to its title.
        </li>
        <li>
          <em>Regular / Context-Free Pumping Lemma</em> is <strong>New → Pumping Lemma</strong>. You can play either side, and afterwards it tells you whether your choice could have been beaten.
        </li>
        <li>
          <strong>Two-way finite automata</strong> are not in JFLAP: <strong>New → Two-Way Finite Automaton</strong>. The Test panel draws the head's path step by step and
          shows crossing sequences, and <strong>Convert → 2DFA → DFA</strong> runs Shepherdson's construction.
        </li>
        <li>
          <strong>Open</strong> reads .jff files and <strong>Save .jff</strong> writes them, so files move between both tools.
        </li>
      </ul>
      <p className="muted small">Your work is saved automatically in this browser. Use Save .jff or Share link to keep a copy elsewhere.</p>
    </div>
  );
}
