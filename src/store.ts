// App state: a set of open documents (tabs), each with its own undo history.
// Documents are persisted to localStorage so a refresh never loses work.

import { useEffect, useReducer } from "react";
import type { PracticeProgress } from "./core/subsetPractice";
import { emptyMachine, uid, type Machine, type MachineType } from "./core/types";

export interface Walkthrough {
  title: string;
  steps: { text: string; states: string[]; transitions: string[] }[];
}

interface Base {
  id: string;
  title: string;
  /** Set when this tab is an attempt at a practice exercise (see core/exercises.ts). */
  exercise?: string;
  /** Set when this tab hosts a guided lesson (see components/Lesson.tsx). */
  lesson?: string;
}
export interface MachineDoc extends Base {
  kind: "machine";
  machine: Machine;
  past: Machine[];
  future: Machine[];
  walkthrough?: Walkthrough;
}
export interface TextDoc extends Base {
  kind: "grammar" | "regex" | "pumping";
  text: string;
}
/** Interactive NFA → DFA practice (see core/subsetPractice.ts). */
export interface SubsetDoc extends Base {
  kind: "subset";
  nfa: Machine;
  progress: PracticeProgress;
}
export type Doc = MachineDoc | TextDoc | SubsetDoc;

export interface AppState {
  docs: Doc[];
  active: string | null;
}

export type Action =
  | { type: "open"; doc: Doc }
  | { type: "close"; id: string }
  | { type: "activate"; id: string }
  | { type: "rename"; id: string; title: string }
  /** Replace the machine; `commit:false` skips the undo stack (e.g. while dragging). */
  | { type: "edit"; id: string; machine: Machine; commit?: boolean }
  /** Push the given machine as an undo point (used at the start of a drag). */
  | { type: "checkpoint"; id: string; machine: Machine }
  | { type: "undo"; id: string }
  | { type: "redo"; id: string }
  | { type: "text"; id: string; text: string }
  | { type: "walkthrough"; id: string; walkthrough?: Walkthrough }
  | { type: "subset"; id: string; progress: PracticeProgress };

const HISTORY = 100;

function reducer(state: AppState, a: Action): AppState {
  const mapDoc = (id: string, f: (d: Doc) => Doc): AppState => ({ ...state, docs: state.docs.map((d) => (d.id === id ? f(d) : d)) });
  switch (a.type) {
    case "open":
      return { docs: [...state.docs, a.doc], active: a.doc.id };
    case "close": {
      const idx = state.docs.findIndex((d) => d.id === a.id);
      const docs = state.docs.filter((d) => d.id !== a.id);
      const active = state.active === a.id ? docs[Math.min(idx, docs.length - 1)]?.id ?? null : state.active;
      return { docs, active };
    }
    case "activate":
      return { ...state, active: a.id };
    case "rename":
      return mapDoc(a.id, (d) => ({ ...d, title: a.title }));
    case "edit":
      return mapDoc(a.id, (d) => {
        if (d.kind !== "machine") return d;
        if (a.commit === false) return { ...d, machine: a.machine };
        return { ...d, machine: a.machine, past: [...d.past, d.machine].slice(-HISTORY), future: [] };
      });
    case "checkpoint":
      return mapDoc(a.id, (d) => (d.kind === "machine" ? { ...d, past: [...d.past, a.machine].slice(-HISTORY), future: [] } : d));
    case "undo":
      return mapDoc(a.id, (d) => {
        if (d.kind !== "machine" || !d.past.length) return d;
        return { ...d, machine: d.past[d.past.length - 1], past: d.past.slice(0, -1), future: [d.machine, ...d.future] };
      });
    case "redo":
      return mapDoc(a.id, (d) => {
        if (d.kind !== "machine" || !d.future.length) return d;
        return { ...d, machine: d.future[0], future: d.future.slice(1), past: [...d.past, d.machine] };
      });
    case "text":
      return mapDoc(a.id, (d) => (d.kind === "grammar" || d.kind === "regex" || d.kind === "pumping" ? { ...d, text: a.text } : d));
    case "walkthrough":
      return mapDoc(a.id, (d) => (d.kind === "machine" ? { ...d, walkthrough: a.walkthrough } : d));
    case "subset":
      return mapDoc(a.id, (d) => (d.kind === "subset" ? { ...d, progress: a.progress } : d));
  }
}

export function machineDoc(machine: Machine, title: string, walkthrough?: Walkthrough): MachineDoc {
  return { id: uid("doc"), kind: "machine", title, machine, past: [], future: [], walkthrough };
}
export function subsetDoc(nfa: Machine, title: string, progress: PracticeProgress): SubsetDoc {
  return { id: uid("doc"), kind: "subset", title, nfa, progress };
}
export function textDoc(kind: TextDoc["kind"], text: string, title: string): TextDoc {
  return { id: uid("doc"), kind, title, text };
}

export const TYPE_NAMES: Record<MachineType, string> = {
  fa: "Finite Automaton",
  pda: "Pushdown Automaton",
  tm: "Turing Machine",
  mealy: "Mealy Machine",
  moore: "Moore Machine",
  "2fa": "Two-Way Finite Automaton",
};

export function newMachineDoc(type: MachineType): MachineDoc {
  return machineDoc(emptyMachine(type), `Untitled ${TYPE_NAMES[type]}`);
}

const KEY = "automata-studio:v1";

function load(): AppState | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const s = JSON.parse(raw) as AppState;
    s.docs = s.docs.map((d) => (d.kind === "machine" ? { ...d, past: [], future: [] } : d));
    return s.docs.length ? s : null;
  } catch {
    return null;
  }
}

function save(s: AppState) {
  try {
    const slim = { ...s, docs: s.docs.map((d) => (d.kind === "machine" ? { ...d, past: [], future: [] } : d)) };
    localStorage.setItem(KEY, JSON.stringify(slim));
  } catch {
    /* storage full or blocked: ignore */
  }
}

export function useAppState(initial: () => AppState) {
  const [state, dispatch] = useReducer(reducer, undefined, () => load() ?? initial());
  useEffect(() => {
    const t = setTimeout(() => save(state), 300);
    return () => clearTimeout(t);
  }, [state]);
  return [state, dispatch] as const;
}

// ---------------------------------------------------------------- share links

function toB64Url(bytes: Uint8Array) {
  let s = "";
  bytes.forEach((b) => (s += String.fromCharCode(b)));
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function fromB64Url(s: string) {
  const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

export async function encodeShare(doc: Doc): Promise<string> {
  // A practice session is shared as its NFA, so the recipient can start their own.
  const payload =
    doc.kind === "machine" ? { kind: doc.kind, title: doc.title, machine: doc.machine } : doc.kind === "subset" ? { kind: "machine", title: doc.title, machine: doc.nfa } : { kind: doc.kind, title: doc.title, text: doc.text };
  const stream = new Blob([JSON.stringify(payload)]).stream().pipeThrough(new CompressionStream("deflate-raw"));
  return toB64Url(new Uint8Array(await new Response(stream).arrayBuffer()));
}

export async function decodeShare(code: string): Promise<Doc> {
  const stream = new Blob([fromB64Url(code)]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  const p = JSON.parse(await new Response(stream).text());
  return p.kind === "machine" ? machineDoc(p.machine, p.title) : textDoc(p.kind, p.text, p.title);
}
