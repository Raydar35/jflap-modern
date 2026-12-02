import { useMemo, useState } from "react";
import { classify, cyk, derive, grammarToFA, grammarToPDA, ll1, ll1Parse, parseGrammar, printGrammar, showRhs, terminals, toCNF, variables, type Grammar } from "../core/grammar";
import { machineDoc, textDoc, type Doc, type TextDoc } from "../store";
import { ParseTreeView } from "./ParseTree";
import { actionText, itemText, slr, slrParse } from "../core/lr";

interface Props {
  doc: TextDoc;
  setText(t: string): void;
  openDoc(d: Doc): void;
}

type Tool = "brute" | "cyk" | "ll1" | "slr" | "batch";

export function GrammarView({ doc, setText, openDoc }: Props) {
  const parsed = useMemo((): { g: Grammar | null; error: string | null } => {
    try {
      return { g: parseGrammar(doc.text), error: null };
    } catch (e) {
      return { g: null, error: (e as Error).message };
    }
  }, [doc.text]);
  const [tool, setTool] = useState<Tool>("brute");
  const [input, setInput] = useState("");
  const g = parsed.g;

  return (
    <div className="text-doc">
      <div className="text-doc-editor">
        <div className="subhead">Productions</div>
        <textarea className="mono grammar-input" value={doc.text} onChange={(e) => setText(e.target.value)} spellCheck={false} rows={10} placeholder={"S -> aSb | ε"} />
        <p className="muted small">
          One rule per line, <code>|</code> for alternatives. Uppercase letters are variables (the first rule's is the start); everything else is a terminal. Use <code>ε</code>, <code>λ</code> or leave an alternative empty for the empty
          string.
        </p>
        {parsed.error && <p className="callout warn">{parsed.error}</p>}
        {g && (
          <>
            <div className="badges">
              <span className="badge-pill info">{classify(g) === "context-free" ? "Context-free" : classify(g) === "right-linear" ? "Right-linear (regular)" : "Left-linear (regular)"}</span>
              <span className="badge-pill">
                V = {"{"}
                {variables(g).join(", ")}
                {"}"}
              </span>
              <span className="badge-pill">
                Σ = {"{"}
                {terminals(g).join(", ")}
                {"}"}
              </span>
            </div>
            <Conversions g={g} title={doc.title} openDoc={openDoc} />
          </>
        )}
      </div>

      <div className="text-doc-tools">
        <div className="segmented">
          <button className={tool === "brute" ? "on" : ""} onClick={() => setTool("brute")}>
            Derivation
          </button>
          <button className={tool === "cyk" ? "on" : ""} onClick={() => setTool("cyk")}>
            CYK
          </button>
          <button className={tool === "ll1" ? "on" : ""} onClick={() => setTool("ll1")}>
            LL(1)
          </button>
          <button className={tool === "slr" ? "on" : ""} onClick={() => setTool("slr")}>
            SLR(1)
          </button>
          <button className={tool === "batch" ? "on" : ""} onClick={() => setTool("batch")}>
            Multiple
          </button>
        </div>
        {tool !== "batch" && (
          <div className="input-row">
            <input className="mono" value={input} onChange={(e) => setInput(e.target.value)} placeholder="string to parse (empty = ε)" />
          </div>
        )}
        {g && tool === "brute" && <BruteTool g={g} w={input} />}
        {g && tool === "cyk" && <CykTool g={g} w={input} />}
        {g && tool === "ll1" && <LL1Tool g={g} w={input} />}
        {g && tool === "slr" && <SLRTool g={g} w={input} />}
        {g && tool === "batch" && <GrammarBatch g={g} />}
      </div>
    </div>
  );
}

function Conversions({ g, title, openDoc }: { g: Grammar; title: string; openDoc(d: Doc): void }) {
  const [cnf, setCnf] = useState<ReturnType<typeof toCNF> | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const multiCharVars = variables(g).some((v) => v.length > 1);
  return (
    <div className="section">
      <h3>Convert</h3>
      <div className="button-row">
        <button onClick={() => setCnf(toCNF(g))}>→ Chomsky normal form</button>
        <button onClick={() => openDoc(machineDoc(grammarToPDA(g), `${title} → PDA`))} disabled={multiCharVars} title={multiCharVars ? "Needs single-letter variables" : ""}>
          → PDA
        </button>
        <button
          onClick={() => {
            try {
              setErr(null);
              openDoc(machineDoc(grammarToFA(g), `${title} → FA`));
            } catch (e) {
              setErr((e as Error).message);
            }
          }}
          disabled={classify(g) !== "right-linear"}
          title={classify(g) !== "right-linear" ? "Only for right-linear grammars" : ""}
        >
          → FA
        </button>
      </div>
      {err && <p className="callout warn">{err}</p>}
      {cnf && (
        <div className="cnf-log">
          {cnf.log.length === 0 && <p className="muted small">Already in CNF.</p>}
          {cnf.log.map((s, i) => (
            <details key={i} open={i === cnf.log.length - 1}>
              <summary>
                {i + 1}. {s.title}
              </summary>
              <pre className="mono">{s.grammar}</pre>
            </details>
          ))}
          <button onClick={() => openDoc(textDoc("grammar", printGrammar(cnf.grammar), `${title} (CNF)`))}>Open CNF grammar</button>
        </div>
      )}
    </div>
  );
}

function BruteTool({ g, w }: { g: Grammar; w: string }) {
  const res = useMemo(() => derive(g, w), [g, w]);
  if (!res)
    return (
      <div className="verdict reject">
        <strong>Rejected</strong>
        <span>no derivation found{w.length > 12 ? " (search limit reached; try CYK for long strings)" : ""}</span>
      </div>
    );
  return (
    <div className="stack">
      <div className="verdict accept">
        <strong>Accepted</strong>
        <span>leftmost derivation in {res.steps.length - 1} steps</span>
      </div>
      <div className="derivation mono">
        {res.steps.map((f, i) => (
          <span key={i}>
            {i > 0 && " ⇒ "}
            {showRhs(f)}
          </span>
        ))}
      </div>
      <ParseTreeView tree={res.tree} />
    </div>
  );
}

function CykTool({ g, w }: { g: Grammar; w: string }) {
  const res = useMemo(() => cyk(g, w), [g, w]);
  const n = w.length;
  return (
    <div className="stack">
      <div className={`verdict ${res.accepted ? "accept" : "reject"}`}>
        <strong>{res.accepted ? "Accepted" : "Rejected"}</strong>
        <span>{res.accepted ? `${res.cnf.start} is in the top cell` : `${res.cnf.start} is not in the top cell`}</span>
      </div>
      {n > 0 && (
        <div className="cyk-scroll">
          <table className="cyk">
            <tbody>
              {Array.from({ length: n }, (_, row) => {
                const len = n - row; // top row = full string
                return (
                  <tr key={row}>
                    {Array.from({ length: n }, (_, i) => {
                      if (i + len > n) return <td key={i} className="void" />;
                      const cell = res.table[i][len - 1];
                      const top = len === n;
                      return (
                        <td key={i} className={`${cell.length ? "" : "empty"}${top && cell.includes(res.cnf.start) ? " goal" : ""}`} title={`w[${i + 1}..${i + len}] = "${w.slice(i, i + len)}"`}>
                          {cell.length ? cell.join(" ") : "∅"}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
              <tr className="cyk-input">
                {[...w].map((c, i) => (
                  <td key={i}>{c}</td>
                ))}
              </tr>
            </tbody>
          </table>
        </div>
      )}
      <details>
        <summary>CNF grammar used</summary>
        <pre className="mono">{printGrammar(res.cnf)}</pre>
      </details>
      {res.tree && (
        <>
          <div className="subhead">Parse tree (CNF)</div>
          <ParseTreeView tree={res.tree} />
        </>
      )}
    </div>
  );
}

function SLRTool({ g, w }: { g: Grammar; w: string }) {
  const t = useMemo(() => slr(g), [g]);
  const res = useMemo(() => slrParse(g, w, t), [g, w, t]);
  const [showItems, setShowItems] = useState(false);
  const gotoCols = t.variables;
  return (
    <div className="stack">
      {t.conflicts > 0 && (
        <p className="callout warn">
          This grammar is not SLR(1): {t.conflicts} table cell(s) have more than one action (shown in red). The parser below prefers shifting, like yacc.
        </p>
      )}
      <div className="subhead">
        Productions (numbered for reductions)
      </div>
      <ol className="slr-prods mono small" start={0}>
        {t.prods.map((p, i) => (
          <li key={i}>
            {p.lhs} → {showRhs(p.rhs)}
          </li>
        ))}
      </ol>
      <button className="link" onClick={() => setShowItems((x) => !x)}>
        {showItems ? "Hide" : "Show"} the {t.states.length} LR(0) item sets
      </button>
      {showItems && (
        <div className="slr-items">
          {t.states.map((items, s) => (
            <div key={s} className="slr-state">
              <div className="slr-state-n">{s}</div>
              {items.map((it) => (
                <div key={`${it.prod}.${it.dot}`} className="mono small">
                  {itemText(t.prods, it)}
                </div>
              ))}
            </div>
          ))}
        </div>
      )}
      <div className="subhead">Parse table</div>
      <div className="cyk-scroll">
        <table className="results ll1">
          <thead>
            <tr>
              <th></th>
              <th colSpan={t.terminals.length}>ACTION</th>
              <th colSpan={gotoCols.length}>GOTO</th>
            </tr>
            <tr>
              <th>state</th>
              {t.terminals.map((c) => (
                <th key={c} className="mono">
                  {c}
                </th>
              ))}
              {gotoCols.map((c) => (
                <th key={c} className="mono">
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {t.states.map((_, s) => (
              <tr key={s}>
                <td className="mono">{s}</td>
                {t.terminals.map((c) => {
                  const acts = t.action.get(s)?.get(c) ?? [];
                  return (
                    <td key={c} className={`mono${acts.length > 1 ? " conflict" : ""}`}>
                      {acts.map(actionText).join(" / ")}
                    </td>
                  );
                })}
                {gotoCols.map((c) => (
                  <td key={c} className="mono">
                    {t.goto.get(s)?.get(c) ?? ""}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="muted small">sN = shift and go to state N · rN = reduce by production N · acc = accept</p>
      <div className={`verdict ${res.accepted ? "accept" : "reject"}`}>
        <strong>{res.accepted ? "Accepted" : "Rejected"}</strong>
      </div>
      <table className="results trace">
        <thead>
          <tr>
            <th>Stack</th>
            <th>Input</th>
            <th>Action</th>
          </tr>
        </thead>
        <tbody>
          {res.steps.map((s, i) => (
            <tr key={i}>
              <td className="mono">{s.stack}</td>
              <td className="mono">{s.input}</td>
              <td className={s.action.startsWith("error") ? "reject" : ""}>{s.action}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {res.tree && <ParseTreeView tree={res.tree} />}
    </div>
  );
}

function LL1Tool({ g, w }: { g: Grammar; w: string }) {
  const t = useMemo(() => ll1(g), [g]);
  const res = useMemo(() => ll1Parse(g, w, t), [g, w, t]);
  const vars = variables(g);
  const cols = [...terminals(g), "$"];
  return (
    <div className="stack">
      {t.conflicts > 0 && <p className="callout warn">This grammar is not LL(1): {t.conflicts} table cell(s) have more than one rule (shown in red). The parser below picks the first.</p>}
      <table className="results">
        <thead>
          <tr>
            <th></th>
            <th>FIRST</th>
            <th>FOLLOW</th>
          </tr>
        </thead>
        <tbody>
          {vars.map((v) => (
            <tr key={v}>
              <td className="mono">{v}</td>
              <td className="mono">{`{${[...(t.first.get(v) ?? [])].join(", ")}}`}</td>
              <td className="mono">{`{${[...(t.follow.get(v) ?? [])].join(", ")}}`}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="subhead">Parse table</div>
      <div className="cyk-scroll">
        <table className="results ll1">
          <thead>
            <tr>
              <th></th>
              {cols.map((c) => (
                <th key={c} className="mono">
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {vars.map((v) => (
              <tr key={v}>
                <td className="mono">{v}</td>
                {cols.map((c) => {
                  const ps = t.table.get(v)?.get(c) ?? [];
                  return (
                    <td key={c} className={`mono${ps.length > 1 ? " conflict" : ""}`}>
                      {ps.map((p) => `${p.lhs}→${showRhs(p.rhs)}`).join(" / ")}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className={`verdict ${res.accepted ? "accept" : "reject"}`}>
        <strong>{res.accepted ? "Accepted" : "Rejected"}</strong>
      </div>
      <table className="results trace">
        <thead>
          <tr>
            <th>Stack</th>
            <th>Input</th>
            <th>Action</th>
          </tr>
        </thead>
        <tbody>
          {res.steps.map((s, i) => (
            <tr key={i}>
              <td className="mono">{s.stack.join("")}</td>
              <td className="mono">{s.input}</td>
              <td className={s.action.startsWith("error") ? "reject" : ""}>{s.action}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function GrammarBatch({ g }: { g: Grammar }) {
  const [text, setText] = useState("");
  const rows = text
    .split(/\r?\n/)
    .filter((l) => l.trim())
    .map((l) => {
      const w = l.trim().replace(/^[ελ]$/, "");
      return { w, ok: cyk(g, w).accepted };
    });
  return (
    <div className="stack">
      <textarea className="mono" rows={6} value={text} onChange={(e) => setText(e.target.value)} placeholder={"One string per line (ε for empty)"} />
      {rows.length > 0 && (
        <table className="results">
          <tbody>
            {rows.map((r, i) => (
              <tr key={i}>
                <td className="mono">{r.w || "ε"}</td>
                <td className={r.ok ? "accept" : "reject"}>{r.ok ? "accept" : "reject"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
