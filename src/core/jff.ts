// Import/export of JFLAP's .jff XML format, so students can open the files
// they (or their instructor) already made in the original tool.

import type { Machine, MachineType, Move, State, Transition } from "./types";
import { BLANK } from "./types";
import type { Grammar } from "./grammar";

export type JffDoc =
  | { kind: "machine"; machine: Machine }
  | { kind: "grammar"; text: string }
  | { kind: "regex"; text: string };

const TYPE_IN: Record<string, MachineType> = { fa: "fa", pda: "pda", turing: "tm", mealy: "mealy", moore: "moore" };
const TYPE_OUT: Record<MachineType, string> = { fa: "fa", pda: "pda", tm: "turing", mealy: "mealy", moore: "moore" };

const text = (el: Element | null | undefined) => el?.textContent ?? "";
const child = (el: Element, tag: string) => Array.from(el.children).find((c) => c.tagName === tag) ?? null;

export function parseJff(xml: string): JffDoc {
  const doc = new DOMParser().parseFromString(xml, "application/xml");
  if (doc.querySelector("parsererror")) throw new Error("This doesn't look like a valid .jff (XML) file.");
  const root = doc.documentElement;
  const type = text(child(root, "type")).trim();

  if (type === "grammar") {
    const lines = new Map<string, string[]>();
    for (const p of Array.from(root.getElementsByTagName("production"))) {
      const l = text(child(p, "left")).trim();
      const r = text(child(p, "right")).trim();
      if (!lines.has(l)) lines.set(l, []);
      lines.get(l)!.push(r || "ε");
    }
    return { kind: "grammar", text: [...lines].map(([l, rs]) => `${l} -> ${rs.join(" | ")}`).join("\n") };
  }
  if (type === "re") return { kind: "regex", text: text(root.getElementsByTagName("expression")[0]).replace(/!/g, "ε") };

  const mtype = TYPE_IN[type];
  if (!mtype) throw new Error(`Unsupported JFLAP structure type "${type}". Supported: fa, pda, turing, mealy, moore, grammar, re.`);
  if (mtype === "tm" && root.querySelector("tapes") && text(root.querySelector("tapes")) !== "1")
    throw new Error("Multi-tape Turing machines are not supported yet.");

  const states: State[] = Array.from(root.getElementsByTagName("state")).map((s) => ({
    id: `s${s.getAttribute("id")}`,
    name: s.getAttribute("name") ?? `q${s.getAttribute("id")}`,
    x: parseFloat(text(child(s, "x"))) || 0,
    y: parseFloat(text(child(s, "y"))) || 0,
    initial: !!child(s, "initial") || undefined,
    final: !!child(s, "final") || undefined,
    output: child(s, "output") ? text(child(s, "output")) : undefined,
  }));
  // JFLAP 7 may store TM states as <block>; treat them like states.
  for (const b of Array.from(root.getElementsByTagName("block"))) {
    if (b.parentElement?.tagName === "automaton" || b.parentElement === root) {
      states.push({
        id: `s${b.getAttribute("id")}`,
        name: b.getAttribute("name") ?? `q${b.getAttribute("id")}`,
        x: parseFloat(text(child(b, "x"))) || 0,
        y: parseFloat(text(child(b, "y"))) || 0,
        initial: !!child(b, "initial") || undefined,
        final: !!child(b, "final") || undefined,
      });
    }
  }
  const transitions: Transition[] = Array.from(root.getElementsByTagName("transition")).map((t, i) => {
    const base: Transition = { id: `t${i}`, from: `s${text(child(t, "from")).trim()}`, to: `s${text(child(t, "to")).trim()}`, read: text(child(t, "read")) };
    if (mtype === "pda") return { ...base, pop: text(child(t, "pop")), push: text(child(t, "push")) };
    if (mtype === "tm") return { ...base, write: text(child(t, "write")), move: (text(child(t, "move")).trim() || "R") as Move };
    if (mtype === "mealy") return { ...base, output: text(child(t, "transout")) };
    return base;
  });
  return { kind: "machine", machine: { type: mtype, states, transitions } };
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const tag = (name: string, value: string | undefined) => (value ? `<${name}>${esc(value)}</${name}>` : `<${name}/>`);

export function machineToJff(m: Machine): string {
  const idx = new Map(m.states.map((s, i) => [s.id, i]));
  const lines = [`<?xml version="1.0" encoding="UTF-8" standalone="no"?><!--Created with Automata Studio.--><structure>`, `\t<type>${TYPE_OUT[m.type]}</type>`, `\t<automaton>`];
  for (const s of m.states) {
    lines.push(`\t\t<state id="${idx.get(s.id)}" name="${esc(s.name)}">`);
    lines.push(`\t\t\t<x>${s.x.toFixed(1)}</x>`, `\t\t\t<y>${s.y.toFixed(1)}</y>`);
    if (s.initial) lines.push(`\t\t\t<initial/>`);
    if (s.final) lines.push(`\t\t\t<final/>`);
    if (m.type === "moore") lines.push(`\t\t\t${tag("output", s.output)}`);
    lines.push(`\t\t</state>`);
  }
  for (const t of m.transitions) {
    const parts = [`<from>${idx.get(t.from)}</from>`, `<to>${idx.get(t.to)}</to>`];
    const read = m.type === "tm" && t.read === BLANK ? "" : t.read;
    parts.push(tag("read", read));
    if (m.type === "pda") parts.push(tag("pop", t.pop), tag("push", t.push));
    if (m.type === "tm") parts.push(tag("write", t.write === BLANK ? "" : t.write), `<move>${t.move ?? "R"}</move>`);
    if (m.type === "mealy") parts.push(tag("transout", t.output));
    lines.push(`\t\t<transition>${parts.join("")}</transition>`);
  }
  lines.push(`\t</automaton>`, `</structure>`);
  return lines.join("\n");
}

export function grammarToJff(g: Grammar): string {
  const prods = g.productions.map((p) => `\t<production><left>${esc(p.lhs)}</left>${tag("right", p.rhs.join(""))}</production>`);
  return [`<?xml version="1.0" encoding="UTF-8" standalone="no"?><structure>`, `\t<type>grammar</type>`, ...prods, `</structure>`].join("\n");
}
