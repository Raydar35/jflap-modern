import { useMemo, useState } from "react";
import { compareFA, minimizeDFA, nfaToDfa } from "../core/fa";
import { parseRegex, printRegex, regexAlphabet, regexToNFA, simplify, type Regex } from "../core/regex";
import { quickRun } from "../core/sim";
import { machineDoc, type Doc, type TextDoc } from "../store";
import { renumber } from "../core/types";

interface Props {
  doc: TextDoc;
  setText(t: string): void;
  openDoc(d: Doc): void;
}

export function RegexView({ doc, setText, openDoc }: Props) {
  const parsed = useMemo((): { r: Regex | null; error: string | null } => {
    if (!doc.text.trim()) return { r: null, error: null };
    try {
      return { r: parseRegex(doc.text), error: null };
    } catch (e) {
      return { r: null, error: (e as Error).message };
    }
  }, [doc.text]);
  const nfa = useMemo(() => (parsed.r ? regexToNFA(parsed.r) : null), [parsed.r]);
  const [tests, setTests] = useState("");
  const [other, setOther] = useState("");
  const r = parsed.r;

  const cmp = useMemo(() => {
    if (!nfa || !other.trim()) return null;
    try {
      return { res: compareFA(nfa, regexToNFA(parseRegex(other))), error: null };
    } catch (e) {
      return { res: null, error: (e as Error).message };
    }
  }, [nfa, other]);

  const simplified = r ? printRegex(simplify(r)) : "";

  return (
    <div className="text-doc">
      <div className="text-doc-editor">
        <div className="subhead">Regular expression</div>
        <input className="mono regex-input" value={doc.text} onChange={(e) => setText(e.target.value)} placeholder="(a+b)*abb" spellCheck={false} />
        <p className="muted small">
          <code>+</code> or <code>|</code> union · juxtaposition = concatenation · <code>*</code> star · <code>( )</code> grouping · <code>ε</code> (or <code>!</code>, JFLAP-style) empty string · <code>∅</code> empty language
        </p>
        {parsed.error && <p className="callout warn">{parsed.error}</p>}
        {r && (
          <>
            <div className="badges">
              <span className="badge-pill">Σ = {`{${regexAlphabet(r).join(", ")}}`}</span>
              {simplified !== printRegex(r) && <span className="badge-pill info">simplifies to {simplified}</span>}
            </div>
            <div className="section">
              <h3>Convert</h3>
              <div className="button-row">
                <button onClick={() => openDoc(machineDoc(nfa!, `${doc.title} → ε-NFA`))}>→ ε-NFA (Thompson)</button>
                <button onClick={() => openDoc(machineDoc(renumber(nfaToDfa(nfa!).dfa), `${doc.title} → DFA`))}>→ DFA</button>
                <button onClick={() => openDoc(machineDoc(renumber(minimizeDFA(nfaToDfa(nfa!).dfa).dfa), `${doc.title} → minimal DFA`))}>→ minimal DFA</button>
              </div>
            </div>
          </>
        )}
      </div>
      <div className="text-doc-tools">
        <div className="subhead">Test strings</div>
        <textarea className="mono" rows={6} value={tests} onChange={(e) => setTests(e.target.value)} placeholder="One string per line (ε for empty)" />
        {nfa && tests.trim() && (
          <table className="results">
            <tbody>
              {tests
                .split(/\r?\n/)
                .filter((l) => l.trim())
                .map((l, i) => {
                  const w = l.trim().replace(/^[ελ]$/, "");
                  const ok = quickRun(nfa, w).verdict === "accept";
                  return (
                    <tr key={i}>
                      <td className="mono">{w || "ε"}</td>
                      <td className={ok ? "accept" : "reject"}>{ok ? "match" : "no match"}</td>
                    </tr>
                  );
                })}
            </tbody>
          </table>
        )}
        <div className="subhead" style={{ marginTop: 16 }}>
          Compare with another expression
        </div>
        <input className="mono" value={other} onChange={(e) => setOther(e.target.value)} placeholder="e.g. (a|b)*a b b" />
        {cmp?.error && <p className="callout warn">{cmp.error}</p>}
        {cmp?.res &&
          (cmp.res.equal ? (
            <p className="callout ok">✓ Equivalent: both describe the same language.</p>
          ) : (
            <p className="callout warn">
              ✗ Different. Shortest counterexample: <code>{cmp.res.witness || "ε"}</code> matches {cmp.res.acceptedBy === "first" ? "the first expression only" : "the second expression only"}.
            </p>
          ))}
      </div>
    </div>
  );
}
