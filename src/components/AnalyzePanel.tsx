import { useEffect, useMemo, useState } from "react";
import { analyzeFA, compareFA, completeDFA, complementFA, faToGrammar, faToRegex, minimizeDFA, nfaToDfa, productFA, removeEpsilon, type Issue } from "../core/fa";
import { circleLayout, layeredLayout } from "../core/layout";
import { pdaToGrammar, type PdaToCfgResult } from "../core/pdaToCfg";
import type { PdaAcceptance } from "../core/sim";
import { parseRegex, regexToNFA } from "../core/regex";
import { analyzeTwoWay, twoWayToDfa, type TableState, type TwoWayIssue } from "../core/twoway";
import { inputAlphabet, LEFT_END, tapeCount, tapeOps, transitionLabel, type Machine } from "../core/types";
import { machineDoc, subsetDoc, textDoc, type Doc, type MachineDoc, type Walkthrough } from "../store";
import { practiceSetup, startProgress } from "../core/subsetPractice";
import type { Highlight } from "./Canvas";
import { RING_COLORS } from "./geometry";

interface Props {
  doc: MachineDoc;
  docs: Doc[];
  openDoc(d: Doc): void;
  edit(m: Machine): void;
  setHighlight(h: Highlight | undefined): void;
}

// ---------------------------------------------------------------- Inspect

export function InspectPanel({ doc, setHighlight }: Props) {
  const m = doc.machine;
  const names = new Map(m.states.map((s) => [s.id, s.name]));
  const tlabel = (id: string) => {
    const t = m.transitions.find((x) => x.id === id);
    return t ? `${names.get(t.from)} → ${names.get(t.to)} on "${t.read || "ε"}"` : id;
  };
  const a = useMemo(() => (m.type === "fa" ? analyzeFA(m) : null), [m]);
  const tw = useMemo(() => (m.type === "2fa" ? analyzeTwoWay(m) : null), [m]);
  useEffect(() => () => setHighlight(undefined), [setHighlight]);

  const tmove = (id: string) => {
    const t = m.transitions.find((x) => x.id === id);
    return t ? `${names.get(t.from)} → ${names.get(t.to)} (${transitionLabel(t, "2fa")})` : id;
  };
  const describeTw = (i: TwoWayIssue): { text: string; ids: string[] } => {
    switch (i.kind) {
      case "no-initial":
        return { text: "No initial state.", ids: [] };
      case "no-final":
        return { text: "No accepting state: the language is empty.", ids: [] };
      case "multi":
        return { text: `Reads several symbols at once: ${tmove(i.transition)}. A two-way FA reads one cell at a time.`, ids: [i.transition] };
      case "conflict":
        return { text: `${names.get(i.state)} has ${i.transitions.length} moves on '${i.symbol}'`, ids: [i.state, ...i.transitions] };
      case "off-tape":
        return { text: `${tmove(i.transition)} would move ${i.side === "left" ? "left from ⊢" : "right from ⊣"}, off the tape. The run rejects if it gets there.`, ids: [i.transition] };
      case "after-final":
        return { text: `${tmove(i.transition)} is never used: entering an accepting state ends the run.`, ids: [i.transition] };
      case "missing":
        return { text: `${names.get(i.state)} has no move on '${i.symbol}' (the run rejects there)`, ids: [i.state] };
      case "unreachable":
        return { text: `${names.get(i.state)} can never be reached`, ids: [i.state] };
    }
  };
  const twGroup = (kinds: TwoWayIssue["kind"][]) => (tw ? tw.issues.filter((i) => kinds.includes(i.kind)).map(describeTw) : []);

  const describe = (i: Issue): { text: string; ids: string[] } => {
    switch (i.kind) {
      case "no-initial":
        return { text: "No initial state.", ids: [] };
      case "no-final":
        return { text: "No final state: the language is empty.", ids: [] };
      case "epsilon":
        return { text: `ε-transition ${tlabel(i.transition)}`, ids: [i.transition] };
      case "multi":
        return { text: `Reads several symbols at once: ${tlabel(i.transition)}`, ids: [i.transition] };
      case "conflict":
        return { text: `${names.get(i.state)} has ${i.transitions.length} transitions on '${i.symbol}'`, ids: [i.state, ...i.transitions] };
      case "missing":
        return { text: `${names.get(i.state)} has no transition on '${i.symbol}'`, ids: [i.state] };
      case "unreachable":
        return { text: `${names.get(i.state)} can never be reached`, ids: [i.state] };
    }
  };

  const generic = useMemo(() => {
    const issues: { text: string; ids: string[] }[] = [];
    if (!m.states.some((s) => s.initial)) issues.push({ text: "No initial state.", ids: [] });
    if (m.type === "tm" && !m.states.some((s) => s.final)) issues.push({ text: "No accepting (halt) state.", ids: [] });
    if (m.type === "tm" || m.type === "pda") {
      // Nondeterminism check for TMs (same read in same state) — common mistake.
      if (m.type === "tm") {
        const seen = new Map<string, string[]>();
        const k = tapeCount(m);
        for (const t of m.transitions) {
          const reads = tapeOps(t, k).map((o) => o.read || "□").join(", ");
          const key = `${t.from}|${reads}`;
          seen.set(key, [...(seen.get(key) ?? []), t.id]);
        }
        for (const [key, ids] of seen) {
          const [from, reads] = [key.slice(0, key.indexOf("|")), key.slice(key.indexOf("|") + 1)];
          issues.push(...(ids.length > 1 ? [{ text: `${names.get(from)} has ${ids.length} transitions reading ${k > 1 ? `(${reads})` : `'${reads}'`} (nondeterministic)`, ids: [from, ...ids] }] : []));
        }
      }
    }
    if (m.type === "mealy" || m.type === "moore") {
      for (const s of m.states)
        for (const c of inputAlphabet(m)) {
          const n = m.transitions.filter((t) => t.from === s.id && t.read === c).length;
          if (n === 0) issues.push({ text: `${s.name} has no transition on '${c}'`, ids: [s.id] });
          if (n > 1) issues.push({ text: `${s.name} has ${n} transitions on '${c}'`, ids: [s.id] });
        }
    }
    return issues;
  }, [m]); // eslint-disable-line react-hooks/exhaustive-deps

  const list = a ? a.issues.map(describe) : tw ? tw.issues.map(describeTw) : generic;
  const groupsOf = (kinds: Issue["kind"][]) => (a ? a.issues.filter((i) => kinds.includes(i.kind)).map(describe) : []);

  return (
    <div className="panel-body">
      <div className="facts">
        <div>
          <span>States</span>
          <strong>{m.states.length}</strong>
        </div>
        <div>
          <span>Transitions</span>
          <strong>{m.transitions.length}</strong>
        </div>
        <div>
          <span>Alphabet</span>
          <strong className="mono">{`{${inputAlphabet(m).join(", ")}}`}</strong>
        </div>
      </div>
      {a && (
        <div className="badges">
          <span className={`badge-pill ${a.deterministic ? "ok" : "info"}`}>{a.deterministic ? "Deterministic (DFA)" : "Nondeterministic (NFA)"}</span>
          {a.deterministic && <span className={`badge-pill ${a.complete ? "ok" : "info"}`}>{a.complete ? "Complete" : "Partial (missing transitions)"}</span>}
        </div>
      )}
      {a && (
        <p className="muted small">
          {a.deterministic
            ? a.complete
              ? "Every state has exactly one move on every symbol."
              : "Missing transitions implicitly go to a dead (trap) state. Use Convert → Add trap state to make it explicit."
            : "Hover an item below to see where the nondeterminism comes from."}
        </p>
      )}
      {tw && (
        <>
          <div className="badges">
            <span className={`badge-pill ${tw.deterministic ? "ok" : "info"}`}>{tw.deterministic ? "Deterministic (2DFA)" : "Nondeterministic (2NFA)"}</span>
          </div>
          <p className="muted small">
            {tw.deterministic
              ? "Exactly one move or none for each state and symbol. A configuration is just (state, head position), so every run halts or visibly loops."
              : "Some state has two moves on the same symbol. It still simulates, but the conversion to a DFA needs a 2DFA."}
          </p>
        </>
      )}
      {tw ? (
        <>
          <IssueGroup title="Not allowed" items={twGroup(["off-tape", "multi"])} setHighlight={setHighlight} />
          <IssueGroup title="Why it's nondeterministic" items={twGroup(["conflict"])} setHighlight={setHighlight} />
          <IssueGroup title="Missing moves" items={twGroup(["missing"])} setHighlight={setHighlight} />
          <IssueGroup title="Other" items={twGroup(["no-initial", "no-final", "unreachable", "after-final"])} setHighlight={setHighlight} />
        </>
      ) : a ? (
        <>
          <IssueGroup title="Why it's nondeterministic" items={groupsOf(["epsilon", "multi", "conflict"])} setHighlight={setHighlight} />
          <IssueGroup title="Missing transitions" items={groupsOf(["missing"])} setHighlight={setHighlight} />
          <IssueGroup title="Other" items={groupsOf(["no-initial", "no-final", "unreachable"])} setHighlight={setHighlight} />
        </>
      ) : (
        <IssueGroup title="Checks" items={list} setHighlight={setHighlight} />
      )}
      {list.length === 0 && <p className="callout ok">No problems found.</p>}
    </div>
  );
}

function IssueGroup({ title, items, setHighlight }: { title: string; items: { text: string; ids: string[] }[]; setHighlight: Props["setHighlight"] }) {
  if (!items.length) return null;
  return (
    <div className="issue-group">
      <div className="subhead">
        {title} <span className="count">{items.length}</span>
      </div>
      <ul className="issues">
        {items.slice(0, 50).map((it, i) => (
          <li key={i} onMouseEnter={() => setHighlight({ flagged: new Set(it.ids) })} onMouseLeave={() => setHighlight(undefined)}>
            {it.text}
          </li>
        ))}
      </ul>
    </div>
  );
}

// ---------------------------------------------------------------- Convert

export function ConvertPanel({ doc, docs, openDoc, edit, setHighlight }: Props) {
  const m = doc.machine;
  const [error, setError] = useState<string | null>(null);
  const [rounds, setRounds] = useState<string[][][] | null>(null);
  const [elim, setElim] = useState<ReturnType<typeof faToRegex> | null>(null);
  const [cmpText, setCmpText] = useState("");
  const [cmpTarget, setCmpTarget] = useState<string>("regex");
  const [cmpResult, setCmpResult] = useState<string | null>(null);
  const [combineWith, setCombineWith] = useState<string>("");
  const [pdaAcc, setPdaAcc] = useState<PdaAcceptance>("final");
  const [cfg, setCfg] = useState<PdaToCfgResult | null>(null);
  const [tables, setTables] = useState<TableState[] | null>(null);
  useEffect(() => () => setHighlight(undefined), [setHighlight]);
  useEffect(() => {
    setCfg(null);
    setTables(null);
    setRounds(null);
    setElim(null);
    setCmpResult(null);
  }, [m]);

  const otherFAs = docs.filter((d): d is MachineDoc => d.kind === "machine" && d.id !== doc.id && d.machine.type === "fa");
  const a = m.type === "fa" ? analyzeFA(m) : null;
  const tw = m.type === "2fa" ? analyzeTwoWay(m) : null;
  const hasStart = m.states.some((st) => st.initial);

  const guard = (f: () => void) => () => {
    setError(null);
    try {
      f();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const toDfa = guard(() => {
    const { dfa, steps } = nfaToDfa(m);
    const wt: Walkthrough = { title: "Subset construction", steps: [] };
    wt.steps.push({ text: `Start with the ε-closure of the initial state: {${steps[0]?.from.join(",") ?? ""}}`, states: ["d0"], transitions: [] });
    let next = 1;
    steps.forEach((s, i) => {
      const newIds = s.isNew ? [`d${next++}`] : [];
      wt.steps.push({
        text: `From {${s.from.join(",")}} on '${s.symbol}' → {${s.to.join(",")}}${s.to.length === 0 ? " (dead state ∅)" : ""}${s.isNew ? " — a new DFA state" : ""}`,
        states: newIds,
        transitions: [`dt${i}`],
      });
    });
    openDoc(machineDoc(dfa, `${doc.title} → DFA`, wt));
  });

  const twoWayDfa = guard(() => {
    const r = twoWayToDfa(m);
    const rowsText = (t: TableState) => t.rows.map((x) => `${x.from} → ${x.exit}`).join("; ");
    const quote = (u: string) => (u ? `"${u}"` : "ε");
    const wt: Walkthrough = { title: "Shepherdson's construction: one DFA state per behaviour table", steps: [] };
    wt.steps.push({
      text: `T0 is the table for the empty prefix (just ${LEFT_END}): ${rowsText(r.tables[0])}.${r.tables[0].final ? " It is accepting: the machine accepts ε." : ""}`,
      states: ["t0"],
      transitions: [],
    });
    r.steps.forEach((s, i) => {
      const from = r.tables[+s.from.slice(1)];
      const to = r.tables[+s.to.slice(1)];
      wt.steps.push({
        text: s.isNew
          ? `Prefix ${quote(from.prefix + s.symbol)} gives a new table ${s.to}: ${rowsText(to)}.${to.final ? ` Accepting: the machine accepts ${quote(to.prefix)}.` : ""}`
          : `Prefix ${quote(from.prefix + s.symbol)} has the same table as ${quote(to.prefix)}, so ${s.from} on '${s.symbol}' goes back to ${s.to}. Same table, same future.`,
        states: s.isNew ? [`t${+s.to.slice(1)}`] : [],
        transitions: [`tt${i}`],
      });
    });
    setTables(r.tables);
    openDoc(machineDoc(r.dfa, `${doc.title} → DFA`, wt));
  });

  const compareTwoWay = guard(() => {
    const res = compareFA(twoWayToDfa(m).dfa, regexToNFA(parseRegex(cmpText)));
    if (res.equal) setCmpResult(`✓ Equivalent: this two-way DFA and the regex ${cmpText} accept exactly the same strings.`);
    else {
      const w = res.witness === "" ? "ε (the empty string)" : `"${res.witness}"`;
      setCmpResult(`✗ Not equivalent. Shortest counterexample: ${w} is accepted by ${res.acceptedBy === "first" ? "this machine but not by the regex" : "the regex but not by this machine"}.`);
    }
  });

  const minimize = guard(() => {
    const r = minimizeDFA(m);
    setRounds(r.rounds);
    openDoc(machineDoc(r.dfa, `${doc.title} (minimal)`));
  });

  const nameToId = new Map(m.states.map((s) => [s.name, s.id]));
  const showRound = (round: string[][]) => {
    const groups = new Map<string, number>();
    round.forEach((g, i) => g.forEach((n) => nameToId.has(n) && groups.set(nameToId.get(n)!, i)));
    setHighlight({ groups });
  };

  const compare = guard(() => {
    let other: Machine;
    let label: string;
    if (cmpTarget === "regex") {
      other = regexToNFA(parseRegex(cmpText));
      label = `the regex ${cmpText}`;
    } else {
      const d = otherFAs.find((x) => x.id === cmpTarget);
      if (!d) throw new Error("Pick a machine to compare with.");
      other = d.machine;
      label = `“${d.title}”`;
    }
    const res = compareFA(m, other);
    if (res.equal) setCmpResult(`✓ Equivalent: this machine and ${label} accept exactly the same strings.`);
    else {
      const w = res.witness === "" ? "ε (the empty string)" : `"${res.witness}"`;
      setCmpResult(
        res.acceptedBy === "first"
          ? `✗ Not equivalent. Shortest counterexample: ${w} is accepted by this machine but not by ${label}.`
          : `✗ Not equivalent. Shortest counterexample: ${w} is accepted by ${label} but not by this machine.`,
      );
    }
  });

  const combine = (op: "and" | "or" | "diff") =>
    guard(() => {
      const d = otherFAs.find((x) => x.id === combineWith);
      if (!d) throw new Error("Open another finite automaton in a tab first, then pick it here.");
      const sym = { and: "∩", or: "∪", diff: "−" }[op];
      openDoc(machineDoc(productFA(m, d.machine, op), `${doc.title} ${sym} ${d.title}`));
    });

  return (
    <div className="panel-body">
      {error && <p className="callout warn">{error}</p>}

      <Section title="Layout">
        <div className="button-row">
          <button onClick={() => edit(layeredLayout(m))}>Auto-layout (layers)</button>
          <button onClick={() => edit(circleLayout(m))}>Circle</button>
        </div>
      </Section>

      {m.type === "fa" && (
        <>
          <Section title="Determinize & minimize">
            <Action label="NFA → DFA" note="Subset construction, with a step-by-step walkthrough." onClick={toDfa} disabled={!!a?.deterministic} disabledNote="Already a DFA." />
            <Action
              label="Practice NFA → DFA yourself"
              note="You fill in the subset construction table; every step is checked and mistakes are explained."
              onClick={guard(() => openDoc(subsetDoc(m, `${doc.title} → DFA (practice)`, startProgress(practiceSetup(m)))))}
              disabled={!!a?.deterministic}
              disabledNote="Already a DFA: try it on an NFA."
            />
            <Action label="Minimize DFA" note="Merges equivalent states (partition refinement)." onClick={minimize} disabled={!a?.deterministic} disabledNote="Needs a DFA. Convert NFA → DFA first." />
            {rounds && (
              <div className="rounds">
                <div className="muted small">Hover a round to color the states of this machine by block:</div>
                {rounds.map((r, i) => (
                  <div key={i} className="round" onMouseEnter={() => showRound(r)} onMouseLeave={() => setHighlight(undefined)}>
                    <span className="muted">{i === 0 ? "Final vs. non-final" : `Round ${i}`}</span>
                    <span>
                      {r.map((g, j) => (
                        <span key={j} className="block-chip" style={{ borderColor: RING_COLORS[j % RING_COLORS.length] }}>
                          {g.join(" ")}
                        </span>
                      ))}
                    </span>
                  </div>
                ))}
              </div>
            )}
            <Action
              label="Add trap state"
              note="Makes the DFA complete: every missing move goes to an explicit dead state."
              onClick={guard(() => edit(completeDFA(m)))}
              disabled={!a?.deterministic || !!a?.complete}
              disabledNote={a?.complete ? "Already complete." : "Needs a DFA."}
            />
            <Action label="Remove ε-transitions" note="Equivalent NFA without ε-moves." onClick={guard(() => openDoc(machineDoc(removeEpsilon(m), `${doc.title} (no ε)`)))} disabled={!m.transitions.some((t) => t.read === "")} disabledNote="No ε-transitions." />
            <Action label="Complement" note="Accepts exactly the strings this machine rejects (over its alphabet)." onClick={guard(() => openDoc(machineDoc(complementFA(m), `¬ ${doc.title}`)))} />
          </Section>

          <Section title="Other representations">
            <Action
              label="FA → Regular expression"
              note="State elimination; shows each eliminated state."
              onClick={guard(() => {
                const r = faToRegex(m);
                setElim(r);
              })}
            />
            {elim && (
              <div className="elim">
                <ol>
                  {elim.steps.map((s, i) => (
                    <li key={i}>
                      Eliminate <strong>{s.eliminated}</strong>
                      <div className="mono small muted">{s.edges.map((e) => `${e.from}→${e.to}: ${e.regex}`).join("   ")}</div>
                    </li>
                  ))}
                </ol>
                <div className="result-line">
                  <code>{elim.text}</code>
                  <button onClick={() => openDoc(textDoc("regex", elim.text, `${doc.title} as regex`))}>Open</button>
                </div>
              </div>
            )}
            <Action label="FA → Right-linear grammar" note="One variable per state." onClick={guard(() => openDoc(textDoc("grammar", faToGrammar(m), `${doc.title} as grammar`)))} />
          </Section>

          <Section title="Check equivalence">
            <p className="muted small">Compare with a reference answer. You'll get the shortest string the two disagree on.</p>
            <div className="input-row">
              <select value={cmpTarget} onChange={(e) => setCmpTarget(e.target.value)}>
                <option value="regex">a regular expression</option>
                {otherFAs.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.title}
                  </option>
                ))}
              </select>
            </div>
            {cmpTarget === "regex" && (
              <div className="input-row">
                <input className="mono" value={cmpText} onChange={(e) => setCmpText(e.target.value)} placeholder="e.g. (a+b)*abb" onKeyDown={(e) => e.key === "Enter" && compare()} />
              </div>
            )}
            <button className="primary" onClick={compare}>
              Compare
            </button>
            {cmpResult && <p className={`callout ${cmpResult.startsWith("✓") ? "ok" : "warn"}`}>{cmpResult}</p>}
          </Section>

          <Section title="Combine with another FA">
            {otherFAs.length === 0 ? (
              <p className="muted small">Open a second finite automaton in another tab to build intersections, unions and differences.</p>
            ) : (
              <>
                <select value={combineWith} onChange={(e) => setCombineWith(e.target.value)}>
                  <option value="">Choose a machine…</option>
                  {otherFAs.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.title}
                    </option>
                  ))}
                </select>
                <div className="button-row">
                  <button onClick={combine("and")}>∩ Intersection</button>
                  <button onClick={combine("or")}>∪ Union</button>
                  <button onClick={combine("diff")}>− Difference</button>
                </div>
              </>
            )}
          </Section>
        </>
      )}
      {m.type === "2fa" && (
        <>
          <Section title="Two-way → one-way">
            <p className="muted small">
              Moving left adds no power. For the prefix u read so far, a <strong>behaviour table</strong> records where the head comes out on the right: once when it starts at{" "}
              {LEFT_END}, and once for every state it could walk back in with. Equal tables mean the same future, and there are finitely many, so the tables are the states of
              a DFA.
            </p>
            <Action
              label="2DFA → DFA"
              note="Shepherdson's construction, with a step-by-step walkthrough. The result is a normal FA: minimize it to see how many states two-way motion saved."
              onClick={twoWayDfa}
              disabled={!hasStart || !tw?.deterministic}
              disabledNote={hasStart ? "Needs a deterministic two-way FA. The Inspect panel shows the conflicts." : "Add states first (the first one you add is the initial state)."}
            />
            {tables && (
              <>
                <p className="small">
                  {m.states.length} states in this two-way DFA became <strong>{tables.length}</strong> behaviour tables.
                </p>
                <div className="table-list">
                  {tables.map((t) => (
                    <div key={t.name} className={`table-card${t.final ? " final" : ""}`}>
                      <header>
                        <strong>{t.name}</strong>
                        <span className="muted small">shortest prefix {t.prefix ? <code>{t.prefix}</code> : "ε"}</span>
                        {t.final && <span className="badge-pill ok">accepting</span>}
                      </header>
                      <table>
                        <tbody>
                          {t.rows.map((r) => (
                            <tr key={r.from}>
                              <td>{r.from}</td>
                              <td>{r.exit}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ))}
                </div>
              </>
            )}
          </Section>
          <Section title="Check equivalence">
            <p className="muted small">Compare with a regular expression. The machine is converted to a DFA first, so the answer is exact, with the shortest counterexample.</p>
            <div className="input-row">
              <input className="mono" value={cmpText} onChange={(e) => setCmpText(e.target.value)} placeholder="e.g. (a+b)*a(a+b)(a+b)" onKeyDown={(e) => e.key === "Enter" && compareTwoWay()} />
            </div>
            <button className="primary" onClick={compareTwoWay} disabled={!hasStart || !tw?.deterministic || !cmpText.trim()}>
              Compare
            </button>
            {cmpResult && <p className={`callout ${cmpResult.startsWith("✓") ? "ok" : "warn"}`}>{cmpResult}</p>}
          </Section>
        </>
      )}
      {m.type === "pda" && (
        <Section title="PDA → context-free grammar">
          <p className="muted small">
            Each variable [p X q] stands for "go from state p to state q while popping X". Any PDA works: it is normalized first (one bottom marker, one symbol popped per
            step, acceptance turned into an empty stack), and useless rules are removed at the end.
          </p>
          <div className="input-row">
            <label className="small">
              Accept by{" "}
              <select value={pdaAcc} onChange={(e) => (setPdaAcc(e.target.value as PdaAcceptance), setCfg(null))}>
                <option value="final">final state</option>
                <option value="empty">empty stack</option>
                <option value="both">either</option>
              </select>
            </label>
          </div>
          <button className="primary" onClick={guard(() => setCfg(pdaToGrammar(m, pdaAcc)))}>
            Convert
          </button>
          {cfg && (
            <div className="pda-cfg">
              <ol className="small">
                {cfg.notes.map((n) => (
                  <li key={n}>{n}</li>
                ))}
                <li>
                  The construction produced {cfg.rulesBefore} rules; {cfg.grammar.productions.length} are left after removing variables that derive nothing or can't be reached.
                </li>
              </ol>
              {cfg.legend.length > 0 && (
                <table className="legend-table small">
                  <tbody>
                    {cfg.legend.slice(0, 40).map((l) => (
                      <tr key={l.name}>
                        <td className="mono">{l.name}</td>
                        <td className="mono">{l.triple}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              {cfg.legend.length > 40 && <p className="muted small">…and {cfg.legend.length - 40} more variables.</p>}
              <pre className="mono small grammar-preview">{cfg.text}</pre>
              <button onClick={() => openDoc(textDoc("grammar", cfg.text, `${doc.title} as grammar`))}>Open as grammar</button>
            </div>
          )}
        </Section>
      )}
      {m.type !== "fa" && m.type !== "2fa" && (
        <p className="muted small">
          {m.type === "pda" ? "Grammars convert back to PDAs from the grammar editor." : "More conversions are available for finite automata, PDAs and grammars."}
        </p>
      )}
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="section">
      <h3>{title}</h3>
      {children}
    </section>
  );
}

function Action({ label, note, onClick, disabled, disabledNote }: { label: string; note: string; onClick(): void; disabled?: boolean; disabledNote?: string }) {
  return (
    <button className="action" onClick={onClick} disabled={disabled}>
      <strong>{label}</strong>
      <span>{disabled && disabledNote ? disabledNote : note}</span>
    </button>
  );
}
