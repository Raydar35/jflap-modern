// Pumping lemma games for regular and context-free languages.
//
// Regular: every w ∈ L with |w| ≥ m splits as w = xyz with |xy| ≤ m, |y| ≥ 1,
//          and x yⁱ z ∈ L for every i ≥ 0.
// Context-free: every w ∈ L with |w| ≥ m splits as w = uvxyz with |vxy| ≤ m,
//          |vy| ≥ 1, and u vⁱ x yⁱ z ∈ L for every i ≥ 0.
//
// The game is played between a "prover" (who claims the lemma fails, so L is
// not regular / not context-free) and a "defender". The computer can play either
// side. Pumping is checked for i = 0..MAX_I, which is enough for every language
// in the list (their membership tests are all counting or periodicity conditions).

export type PumpKind = "regular" | "cf";

export interface PumpLanguage {
  id: string;
  kind: PumpKind;
  /** Plain-text description with Unicode super/subscripts. */
  name: string;
  alphabet: string[];
  member(w: string): boolean;
  /** True when the language really is regular (resp. context-free), so the lemma holds. */
  holds: boolean;
  /** A good string of length ≥ m for the prover (or any long string in L when the lemma holds). */
  witness(m: number): string;
  /** Smallest pumping length that works when the lemma holds. */
  minM?: number;
  /** Shown after a game. */
  explanation: string;
}

export const MAX_I = 6;
const count = (w: string, c: string) => w.split("").filter((x) => x === c).length;
const only = (w: string, re: RegExp) => re.test(w);
const rep = (s: string, n: number) => s.repeat(Math.max(0, n));

export const PUMP_LANGUAGES: PumpLanguage[] = [
  // ------------------------------------------------------------- regular
  {
    id: "reg-anbn",
    kind: "regular",
    name: "aⁿbⁿ : n ≥ 0",
    alphabet: ["a", "b"],
    member: (w) => /^a*b*$/.test(w) && count(w, "a") === count(w, "b"),
    holds: false,
    witness: (m) => rep("a", m) + rep("b", m),
    explanation:
      "Pick w = aᵐbᵐ. Because |xy| ≤ m, y lies entirely inside the a's. Pumping with i = 0 (or i = 2) changes the number of a's but not the number of b's, so the result is not in L.",
  },
  {
    id: "reg-wwr",
    kind: "regular",
    name: "wwᴿ : w ∈ {a, b}*",
    alphabet: ["a", "b"],
    member: (w) => w.length % 2 === 0 && w === [...w].reverse().join(""),
    holds: false,
    witness: (m) => rep("a", m) + "bb" + rep("a", m),
    explanation: "Pick w = aᵐbbaᵐ. y is made of a's from the first block only, so pumping breaks the symmetry around the middle bb.",
  },
  {
    id: "reg-na-eq-nb",
    kind: "regular",
    name: "w ∈ {a, b}* : nₐ(w) = n_b(w)",
    alphabet: ["a", "b"],
    member: (w) => count(w, "a") === count(w, "b"),
    holds: false,
    witness: (m) => rep("a", m) + rep("b", m),
    explanation: "Pick w = aᵐbᵐ. y consists only of a's, so any i ≠ 1 makes the number of a's differ from the number of b's.",
  },
  {
    id: "reg-anbkcnk",
    kind: "regular",
    name: "aⁿbᵏcⁿ⁺ᵏ : n, k ≥ 0",
    alphabet: ["a", "b", "c"],
    member: (w) => /^a*b*c*$/.test(w) && count(w, "a") + count(w, "b") === count(w, "c"),
    holds: false,
    witness: (m) => rep("a", m) + "b" + rep("c", m + 1),
    explanation: "Pick w = aᵐbcᵐ⁺¹. y is a non-empty block of a's, so pumping changes n without changing the number of c's.",
  },
  {
    id: "reg-asquare",
    kind: "regular",
    name: "aⁿ : n is a perfect square",
    alphabet: ["a"],
    member: (w) => /^a*$/.test(w) && Number.isInteger(Math.sqrt(w.length)),
    holds: false,
    witness: (m) => rep("a", m * m),
    explanation:
      "Pick w = a^(m²). With 1 ≤ |y| ≤ m, pumping once more gives length m² + |y|, which lies strictly between m² and (m+1)² = m² + 2m + 1, so it is not a square.",
  },
  {
    id: "reg-bbaban",
    kind: "regular",
    name: "bba(ba)ⁿaⁿ⁻¹ : n ≥ 1",
    alphabet: ["a", "b"],
    member: (w) => {
      const r = /^bba((?:ba)+)(a*)$/.exec(w);
      return !!r && r[1].length / 2 === r[2].length + 1;
    },
    holds: false,
    witness: (m) => "bba" + rep("ba", m) + rep("a", m - 1),
    explanation:
      "Pick w = bba(ba)ᵐaᵐ⁻¹. y sits within the first m symbols: either it touches the fixed prefix bba (pumping destroys it) or it lies in the (ba) block, and pumping changes the number of ba's but not the a's at the end.",
  },
  {
    id: "reg-a-even",
    kind: "regular",
    name: "aⁿ : n is even",
    alphabet: ["a"],
    member: (w) => /^(aa)*$/.test(w),
    holds: true,
    minM: 2,
    witness: (m) => rep("a", m + (m % 2)),
    explanation: "This language is regular (a two-state DFA accepts it). Taking x = ε and y = aa always works: adding or removing aa keeps the length even.",
  },
  {
    id: "reg-ab2n",
    kind: "regular",
    name: "(ab)²ⁿ : n ≥ 1",
    alphabet: ["a", "b"],
    member: (w) => w.length > 0 && /^(abab)+$/.test(w),
    holds: true,
    minM: 6,
    witness: (m) => rep("abab", Math.ceil(m / 4) + 1),
    explanation:
      "This language is regular. Taking y = abab (after an initial abab, so that i = 0 never leaves the empty string) keeps the string a positive even number of ab's for every i.",
  },
  {
    id: "reg-anbk-odd-even",
    kind: "regular",
    name: "aⁿbᵏ : n is odd or k is even",
    alphabet: ["a", "b"],
    member: (w) => {
      if (!/^a*b*$/.test(w)) return false;
      return count(w, "a") % 2 === 1 || count(w, "b") % 2 === 0;
    },
    holds: true,
    minM: 3,
    witness: (m) => rep("a", m + ((m + 1) % 2)) + "bb",
    explanation:
      "This language is regular. A defender can always pump something of even length (aa, or bb when the a's are short), which preserves the parity of both blocks.",
  },

  // ------------------------------------------------------------- context-free
  {
    id: "cf-anbncn",
    kind: "cf",
    name: "aⁿbⁿcⁿ : n ≥ 0",
    alphabet: ["a", "b", "c"],
    member: (w) => /^a*b*c*$/.test(w) && count(w, "a") === count(w, "b") && count(w, "b") === count(w, "c"),
    holds: false,
    witness: (m) => rep("a", m) + rep("b", m) + rep("c", m),
    explanation:
      "Pick w = aᵐbᵐcᵐ. Because |vxy| ≤ m, vxy cannot touch both the a's and the c's. Pumping therefore changes at most two of the three counts, and the result is not in L.",
  },
  {
    id: "cf-ww",
    kind: "cf",
    name: "ww : w ∈ {a, b}*",
    alphabet: ["a", "b"],
    member: (w) => w.length % 2 === 0 && w.slice(0, w.length / 2) === w.slice(w.length / 2),
    holds: false,
    witness: (m) => rep("a", m) + rep("b", m) + rep("a", m) + rep("b", m),
    explanation:
      "Pick w = aᵐbᵐaᵐbᵐ. vxy spans at most two neighbouring blocks, so pumping changes blocks in one half without changing the matching blocks in the other half.",
  },
  {
    id: "cf-anbjanbj",
    kind: "cf",
    name: "aⁿbʲaⁿbʲ : n, j ≥ 0",
    alphabet: ["a", "b"],
    member: (w) => {
      if (w.length % 2 || !/^[ab]*$/.test(w)) return false;
      const half = w.length / 2;
      for (let n = 0; n <= half; n++) if (w === rep("a", n) + rep("b", half - n) + rep("a", n) + rep("b", half - n)) return true;
      return false;
    },
    holds: false,
    witness: (m) => rep("a", m) + rep("b", m) + rep("a", m) + rep("b", m),
    explanation:
      "Pick w = aᵐbᵐaᵐbᵐ. vxy fits inside at most two adjacent blocks, so pumping changes one a-block (or b-block) without its partner.",
  },
  {
    id: "cf-aibjck",
    kind: "cf",
    name: "aⁱbʲcᵏ : i > j and i > k",
    alphabet: ["a", "b", "c"],
    member: (w) => /^a*b*c*$/.test(w) && count(w, "a") > count(w, "b") && count(w, "a") > count(w, "c"),
    holds: false,
    witness: (m) => rep("a", m + 1) + rep("b", m) + rep("c", m),
    explanation:
      "Pick w = aᵐ⁺¹bᵐcᵐ. If vy contains an a, then vy has no c's and pumping down (i = 0) leaves at most m a's, no more than the c's. Otherwise vy has b's or c's only, and pumping up gives at least as many b's or c's as a's.",
  },
  {
    id: "cf-na-lt-nb-lt-nc",
    kind: "cf",
    name: "w ∈ {a, b, c}* : nₐ(w) < n_b(w) < n_c(w)",
    alphabet: ["a", "b", "c"],
    member: (w) => only(w, /^[abc]*$/) && count(w, "a") < count(w, "b") && count(w, "b") < count(w, "c"),
    holds: false,
    witness: (m) => rep("a", m) + rep("b", m + 1) + rep("c", m + 2),
    explanation:
      "Pick w = aᵐbᵐ⁺¹cᵐ⁺². vxy cannot contain both a's and c's. If it has a's, pump up to break a < b or b < c; if it has c's, pump down to break b < c; if it has only b's, pump up or down to break a < b or b < c.",
  },
  {
    id: "cf-anbn",
    kind: "cf",
    name: "aⁿbⁿ : n ≥ 0",
    alphabet: ["a", "b"],
    member: (w) => /^a*b*$/.test(w) && count(w, "a") === count(w, "b"),
    holds: true,
    minM: 2,
    witness: (m) => rep("a", Math.ceil(m / 2) + 1) + rep("b", Math.ceil(m / 2) + 1),
    explanation: "This language is context-free. Choosing v = a and y = b around the middle of the string keeps the counts equal for every i.",
  },
  {
    id: "cf-wwr",
    kind: "cf",
    name: "wwᴿ : w ∈ {a, b}*",
    alphabet: ["a", "b"],
    member: (w) => w.length % 2 === 0 && w === [...w].reverse().join(""),
    holds: true,
    minM: 2,
    witness: (m) => rep("a", m) + "bb" + rep("a", m),
    explanation: "This language is context-free. Pumping one symbol on each side of the centre (v and y mirror each other) keeps the string a palindrome of even length.",
  },
];

export const pumpLanguage = (id: string) => PUMP_LANGUAGES.find((l) => l.id === id);

// ---------------------------------------------------------------- splits

/** Regular: lengths [x, y], z is the rest. CF: lengths [u, v, x, y], z is the rest. */
export type Split = number[];

export function parts(w: string, split: Split): string[] {
  const out: string[] = [];
  let pos = 0;
  for (const len of split) {
    out.push(w.slice(pos, pos + len));
    pos += len;
  }
  out.push(w.slice(pos));
  return out;
}

export function pump(kind: PumpKind, w: string, split: Split, i: number): string {
  const p = parts(w, split);
  if (kind === "regular") return p[0] + p[1].repeat(i) + p[2];
  return p[0] + p[1].repeat(i) + p[2] + p[3].repeat(i) + p[4];
}

/** Why a split is not allowed, or null when it is. */
export function splitError(kind: PumpKind, w: string, m: number, split: Split): string | null {
  if (split.some((n) => n < 0 || !Number.isInteger(n))) return "Lengths must be whole numbers ≥ 0.";
  if (split.reduce((a, b) => a + b, 0) > w.length) return "The parts are longer than w.";
  if (kind === "regular") {
    const [x, y] = split;
    if (y < 1) return "y must not be empty (|y| ≥ 1).";
    if (x + y > m) return `|xy| = ${x + y}, but it must be at most m = ${m}.`;
  } else {
    const [, v, x, y] = split;
    if (v + y < 1) return "v and y cannot both be empty (|vy| ≥ 1).";
    if (v + x + y > m) return `|vxy| = ${v + x + y}, but it must be at most m = ${m}.`;
  }
  return null;
}

export function allSplits(kind: PumpKind, w: string, m: number): Split[] {
  const out: Split[] = [];
  const n = w.length;
  if (kind === "regular") {
    for (let x = 0; x < m; x++) for (let y = 1; x + y <= Math.min(m, n); y++) out.push([x, y]);
  } else {
    for (let u = 0; u < n; u++)
      for (let v = 0; v <= m && u + v <= n; v++)
        for (let x = 0; v + x <= m && u + v + x <= n; x++)
          for (let y = 0; v + x + y <= m && u + v + x + y <= n; y++) if (v + y >= 1) out.push([u, v, x, y]);
  }
  return out;
}

/** The first i in 0..MAX_I that pumps w out of the language, or null if none does. */
export function breakingI(lang: PumpLanguage, w: string, split: Split): number | null {
  for (const i of [0, 2, 3, 4, 5, 6].filter((i) => i <= MAX_I)) if (!lang.member(pump(lang.kind, w, split, i))) return i;
  return null;
}

/** Splits that survive every i in 0..MAX_I. */
export function survivingSplits(lang: PumpLanguage, w: string, m: number): Split[] {
  return allSplits(lang.kind, w, m).filter((s) => breakingI(lang, w, s) === null);
}

/** The computer as defender: the split it picks for w, and whether it can win. */
export function defenderSplit(lang: PumpLanguage, w: string, m: number): { split: Split; wins: boolean; total: number; surviving: number } {
  const all = allSplits(lang.kind, w, m);
  const good = all.filter((s) => breakingI(lang, w, s) === null);
  if (good.length) {
    // Prefer short pumped parts: they are the easiest to read.
    const size = (s: Split) => (lang.kind === "regular" ? s[1] : s[1] + s[3]) * 100 + (lang.kind === "regular" ? s[0] : s[0]);
    const best = [...good].sort((a, b) => size(a) - size(b))[0];
    return { split: best, wins: true, total: all.length, surviving: good.length };
  }
  // No winning split; pick one that survives the most values of i so the student has to think.
  const score = (s: Split) => {
    let ok = 0;
    for (let i = 0; i <= MAX_I; i++) if (lang.member(pump(lang.kind, w, s, i))) ok++;
    return ok;
  };
  const best = [...all].sort((a, b) => score(b) - score(a))[0] ?? (lang.kind === "regular" ? [0, 1] : [0, 1, 0, 0]);
  return { split: best, wins: false, total: all.length, surviving: 0 };
}

/** The computer as defender picks m. */
export function defenderM(lang: PumpLanguage, rand = Math.random): number {
  const lo = Math.max(lang.minM ?? 2, 3);
  return lo + Math.floor(rand() * 4);
}

/** Validate a w the student proposes. */
export function wordError(lang: PumpLanguage, w: string, m: number): string | null {
  const bad = [...w].find((c) => !lang.alphabet.includes(c));
  if (bad) return `"${bad}" is not in the alphabet {${lang.alphabet.join(", ")}}.`;
  if (!lang.member(w)) return "That string is not in the language.";
  if (w.length < m) return `w must have length at least m = ${m} (it has ${w.length}).`;
  if (w.length > 80) return "Keep w under 80 symbols.";
  return null;
}
