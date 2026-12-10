// End-to-end smoke test: drives the running dev server in headless Edge/Chrome.
// Usage: npm run dev (in another terminal), then: node scripts/smoke.mjs [url] [screenshotDir]
import { chromium } from "playwright-core";
import fs from "node:fs";
import path from "node:path";

const url = process.argv[2] ?? "http://localhost:5173";
const outDir = process.argv[3] ?? "smoke-shots";
fs.mkdirSync(outDir, { recursive: true });

const candidates = [
  process.env.BROWSER_PATH,
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "/usr/bin/google-chrome",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
].filter(Boolean);
const executablePath = candidates.find((p) => fs.existsSync(p));

const browser = await chromium.launch({ executablePath, headless: true });
const page = await browser.newPage({ viewport: { width: 1400, height: 860 } });
const errors = [];
let expectingCrash = false; // set while a step deliberately breaks a tab
page.on("pageerror", (e) => expectingCrash || errors.push(String(e)));
page.on("console", (m) => m.type() === "error" && !expectingCrash && errors.push(m.text()));
const shot = async (name) => {
  await page.waitForTimeout(350); // let CSS transitions settle
  await page.screenshot({ path: path.join(outDir, `${name}.png`) });
};
const step = async (name, f) => {
  try {
    await f();
    console.log("ok  ", name);
  } catch (e) {
    console.log("FAIL", name, "-", e.message.split("\n")[0]);
    errors.push(`${name}: ${e.message}`);
  }
};

await page.goto(url);
await page.evaluate(() => localStorage.clear());
await page.reload();
await page.waitForSelector(".canvas");
await shot("01-start");

await step("step through NFA on abb", async () => {
  await page.fill(".panel-body input.mono", "babb");
  await page.click("text=Run to end");
  await page.waitForSelector(".verdict.accept");
  await shot("02-accept");
});

await step("convert NFA → DFA with walkthrough", async () => {
  await page.click(".side-tabs >> text=Convert");
  await page.click("text=NFA → DFA");
  await page.waitForSelector(".walkthrough");
  for (let i = 0; i < 4; i++) await page.click("text=Next ▶");
  await shot("03-walkthrough");
  await page.click(".wt-head >> text=Done");
});

await step("minimize the DFA", async () => {
  await page.click("text=Minimize DFA");
  await page.waitForSelector(".tab.on >> text=(minimal)");
  await shot("04-minimal");
});

await step("build an FA by hand", async () => {
  await page.click(".topbar >> text=New");
  await page.click(".card >> text=Finite Automaton");
  const box = await page.locator(".canvas").boundingBox();
  const p1 = { x: box.x + 300, y: box.y + 300 };
  const p2 = { x: box.x + 550, y: box.y + 300 };
  await page.mouse.dblclick(p1.x, p1.y);
  await page.mouse.dblclick(p2.x, p2.y);
  // Shift-drag from q0 to q1
  await page.keyboard.down("Shift");
  await page.mouse.move(p1.x, p1.y);
  await page.mouse.down();
  await page.mouse.move(p2.x - 40, p2.y, { steps: 5 });
  await page.mouse.move(p2.x, p2.y, { steps: 3 });
  await page.mouse.up();
  await page.keyboard.up("Shift");
  await page.waitForSelector(".popover input");
  await page.keyboard.type("a, b");
  await page.keyboard.press("Enter");
  // Make q1 final via context menu
  await page.mouse.click(p2.x, p2.y, { button: "right" });
  await page.click(".context-menu >> text=Final state");
  const labels = await page.locator(".elabel").allTextContents();
  if (labels.length !== 2) throw new Error(`expected 2 labels, got ${labels.join("|")}`);
  await page.click(".side-tabs >> text=Test");
  await page.fill(".panel-body input.mono", "a");
  await page.click("text=Run to end");
  await page.waitForSelector(".verdict.accept");
  await shot("05-handmade");
});

await step("inspect panel", async () => {
  await page.click(".side-tabs >> text=Inspect");
  await page.waitForSelector(".badge-pill");
  await shot("06-inspect");
});

await step("PDA example", async () => {
  await page.click(".topbar >> text=Examples");
  await page.click(".card >> text=Even palindromes");
  await page.click(".side-tabs >> text=Test");
  await page.fill(".panel-body input.mono", "abba");
  await page.click("text=Start");
  for (let i = 0; i < 3; i++) await page.click("text=Step ▶");
  await shot("07-pda-step");
  await page.click("text=End ⏭");
  await page.waitForSelector(".verdict.accept");
});

await step("TM example", async () => {
  await page.click(".topbar >> text=Examples");
  await page.click(".card >> text=Binary increment");
  await page.click(".side-tabs >> text=Test");
  await page.click(".segmented >> text=Multiple inputs");
  await page.fill(".panel-body textarea", "1011\n111\n0");
  await page.waitForSelector("td >> text=1100");
  await shot("08-tm-batch");
});

await step("grammar example", async () => {
  await page.click(".topbar >> text=Examples");
  await page.click(".card >> text=Balanced parentheses");
  await page.fill(".text-doc-tools input.mono", "(()())");
  await page.waitForSelector(".parse-tree");
  await page.click(".segmented >> text=CYK");
  await page.waitForSelector("table.cyk");
  await shot("09-cyk");
  await page.click(".segmented >> text=LL(1)");
  await shot("10-ll1");
});

await step("regex example", async () => {
  await page.click(".topbar >> text=Examples");
  await page.click(".card >> text=Contains aa or bb");
  await page.fill(".text-doc-tools input.mono", "(a+b)*aa(a+b)*");
  await page.waitForSelector(".callout.warn");
  await page.click("text=→ minimal DFA");
  await page.waitForSelector(".canvas");
  await shot("11-regex-dfa");
});

await step("open a JFLAP .jff file", async () => {
  await page.setInputFiles("input[type=file]", new URL("./fixtures/jflap-dfa.jff", import.meta.url).pathname.replace(/^\/([A-Z]:)/, "$1"));
  await page.waitForSelector(".tab.on >> text=jflap-dfa");
  const labels = await page.locator(".elabel").allTextContents();
  if (!labels.includes("ε")) throw new Error("λ-transition not imported as ε: " + labels.join("|"));
  await shot("12-jff");
});

await step("SLR(1) parse table", async () => {
  await page.click(".topbar >> text=Examples");
  await page.click(".card >> text=Arithmetic expressions");
  await page.click(".segmented >> text=SLR(1)");
  await page.fill(".text-doc-tools input.mono", "a+a*(a)");
  await page.waitForSelector(".verdict.accept");
  await page.getByText(/Show the \d+ LR\(0\) item sets/).click();
  await page.waitForSelector(".slr-state");
  await shot("14-slr");
});

await step("PDA → CFG", async () => {
  await page.click(".topbar >> text=Examples");
  await page.click(".card >> text=Even palindromes");
  await page.click(".side-tabs >> text=Convert");
  await page.locator("button.primary", { hasText: "Convert" }).click();
  await page.waitForSelector(".grammar-preview");
  await shot("15-pda-cfg");
  await page.click("text=Open as grammar");
  await page.fill(".text-doc-tools input.mono", "abba");
  await page.waitForSelector(".parse-tree");
});

await step("pumping lemma: break it", async () => {
  await page.click(".topbar >> text=Examples");
  await page.click(".card >> text=aⁿbⁿ is not regular");
  const m = Number((await page.locator(".pstep-title b").first().textContent()).replace(/\D/g, ""));
  await page.fill(".pstep input.mono", "a".repeat(m) + "b".repeat(m));
  await page.click("text=Use this w");
  await page.click(".ipicker >> text=i = 0");
  await page.waitForSelector(".pumping-analysis >> text=L is not regular");
  await shot("16-pumping");
});

await step("pumping lemma: pump it", async () => {
  await page.selectOption(".pumping-head select", "reg-a-even");
  await page.click("text=You try to pump it");
  await page.click("text=/Use m =/");
  await page.click(".split-input:nth-child(2) >> text=+");
  await page.click("text=Lock in this split");
  await page.waitForSelector(".callout.ok");
});

await step("multi-tape TM", async () => {
  await page.click(".topbar >> text=Examples");
  await page.click(".card >> text=aⁿbⁿcⁿ on two tapes");
  await page.click(".side-tabs >> text=Test");
  await page.click(".segmented >> text=Step through");
  await page.fill(".panel-body input.mono", "aabbcc");
  await page.getByRole("button", { name: "Start", exact: true }).click(); // a state is also named "start"
  for (let i = 0; i < 4; i++) await page.click("text=Step ▶");
  await page.waitForSelector(".config .tapes .tape >> nth=1");
  await shot("17-multitape");
  await page.click("text=End ⏭");
  await page.waitForSelector(".verdict.accept");
  await page.setInputFiles("input[type=file]", new URL("./fixtures/jflap-2tape.jff", import.meta.url).pathname.replace(/^\/([A-Z]:)/, "$1"));
  await page.waitForSelector(".tab.on >> text=jflap-2tape");
  const labels = await page.locator(".elabel").allTextContents();
  if (!labels.some((l) => l.includes("□ → a, R"))) throw new Error("tape-2 labels missing: " + labels.join(" / "));
  const tapes = await page.locator(".tape-count select").inputValue();
  if (tapes !== "2") throw new Error("expected 2 tapes, got " + tapes);
});

await step("exercise: regex with automatic checking", async () => {
  await page.click(".topbar >> text=Exercises");
  await page.click(".card >> text=At most one b");
  await page.waitForSelector(".exercise-bar");
  await page.fill(".regex-input", "a*ba*");
  await page.click("text=Check my answer");
  await page.waitForSelector(".exercise-result.bad >> text=rejects ε");
  await shot("18-exercise-wrong");
  await page.fill(".regex-input", "a*(ε+b)a*");
  await page.click("text=Check my answer");
  await page.waitForSelector(".exercise-result.ok");
  await page.click(".topbar >> text=Exercises");
  await page.waitForSelector(".ex-card.solved >> text=At most one b");
  await page.keyboard.press("Escape");
  await page.click(".modal-close").catch(() => {});
});

await step("exercise: DFA must be deterministic", async () => {
  await page.click(".topbar >> text=Exercises");
  await page.click(".card >> text=Even number of a's");
  await page.click(".exercise-bar >> text=Check my answer");
  await page.waitForSelector(".exercise-result.bad >> text=Add some states first");
  if ((await page.locator(".exercise-bar").count()) !== 1) throw new Error("expected exactly one exercise banner");
});

await step("a crash stays inside its tab", async () => {
  expectingCrash = true;
  // A corrupted saved machine (no states array).
  await page.evaluate(() => {
    const broken = {
      docs: [
        { id: "ok", kind: "regex", title: "Fine", text: "ab*" },
        { id: "bad", kind: "machine", title: "Broken", past: [], future: [], machine: { type: "fa", transitions: [] } },
      ],
      active: "bad",
    };
    localStorage.setItem("automata-studio:v1", JSON.stringify(broken));
  });
  await page.reload();
  await page.waitForSelector(".crash");
  await shot("19-crash");
  await page.getByRole("button", { name: "Close this tab" }).click();
  await page.waitForSelector(".regex-input");
  expectingCrash = false;
});

await step("practice NFA → DFA", async () => {
  await page.click(".topbar >> text=Examples");
  await page.click(".card >> text=Ends in abb");
  await page.click(".side-tabs >> text=Convert");
  await page.click("text=Practice NFA → DFA yourself");
  await page.waitForSelector(".subset-practice");
  // First cell: from {q0} on 'a'. A wrong answer ({q0} only) gets an explanation.
  await page.click(".sp-chip >> text=q0");
  await page.click(".sp-editor >> text=/^Check/");
  await page.waitForSelector(".callout.warn >> text=q1 is missing");
  await shot("20-practice-wrong");
  await page.click(".sp-chip >> text=q1");
  await page.click(".sp-editor >> text=/^Check/");
  await page.waitForSelector(".callout.ok >> text=new DFA state");
  await page.waitForSelector(".sp-table tr >> nth=2");
});

await step("two-way DFA: build by hand with endmarkers", async () => {
  await page.click(".topbar >> text=New");
  await page.click(".card >> text=Two-Way Finite Automaton");
  const box = await page.locator(".canvas").boundingBox();
  const p1 = { x: box.x + 300, y: box.y + 300 };
  const p2 = { x: box.x + 550, y: box.y + 300 };
  await page.mouse.dblclick(p1.x, p1.y);
  await page.mouse.dblclick(p2.x, p2.y);
  await page.keyboard.down("Shift");
  await page.mouse.move(p1.x, p1.y);
  await page.mouse.down();
  await page.mouse.move(p2.x - 40, p2.y, { steps: 5 });
  await page.mouse.move(p2.x, p2.y, { steps: 3 });
  await page.mouse.up();
  await page.keyboard.up("Shift");
  await page.waitForSelector(".popover input");
  await page.keyboard.type("<"); // typed < becomes the left endmarker ⊢
  await page.keyboard.press("Enter");
  await page.mouse.click(p2.x, p2.y, { button: "right" });
  await page.click(".context-menu >> text=Accepting state");
  const labels = await page.locator(".elabel").allTextContents();
  if (!labels.some((l) => l.includes("⊢ → R"))) throw new Error(`expected a "⊢ → R" label, got ${labels.join("|")}`);
  await page.click(".side-tabs >> text=Test");
  await page.click("text=Run to end");
  await page.waitForSelector(".verdict.accept");
});

await step("two-way DFA: head trace and crossing sequence", async () => {
  await page.click(".topbar >> text=Examples");
  await page.click(".card >> text=3rd symbol from the end is a");
  await page.fill(".panel-body input.mono", "abaab");
  await page.click("text=Run to end");
  await page.waitForSelector(".verdict.accept");
  if ((await page.locator(".trace-dot").count()) !== 11) throw new Error("expected 11 steps in the head trace");
  await page.locator(".trace-hit").nth(3).click();
  await page.waitForSelector(".trace-note >> text=q0 →");
  await shot("21-two-way-trace");
});

await step("two-way DFA: a loop is a definite reject", async () => {
  await page.click(".topbar >> text=Examples");
  await page.click(".card >> text=A two-way DFA that loops");
  await page.fill(".panel-body input.mono", "ab");
  await page.click("text=Run to end");
  await page.waitForSelector(".verdict.reject >> text=loops forever");
  await page.waitForSelector(".explain >> text=came back");
  await page.click(".segmented >> text=Multiple inputs");
  await page.fill(".panel-body textarea", "aa yes\nab no");
  await page.waitForSelector("td >> text=reject (loops)");
  await page.waitForSelector(".verdict.accept >> text=2/2");
});

await step("two-way DFA → DFA (Shepherdson)", async () => {
  await page.click(".topbar >> text=Examples");
  await page.click(".card >> text=3rd symbol from the end is a");
  await page.click(".side-tabs >> text=Convert");
  await page.click("text=2DFA → DFA");
  await page.waitForSelector(".walkthrough >> text=Shepherdson");
  for (let i = 0; i < 3; i++) await page.click("text=Next ▶");
  await shot("22-two-way-walkthrough");
  await page.click(".wt-head >> text=Done");
  await page.waitForSelector(".tab.on >> text=→ DFA");
  // Back on the 2DFA tab: compare it with a regex (exact, via the conversion).
  await page.locator(".tab", { hasText: "3rd symbol from the end is a" }).filter({ hasNotText: "→ DFA" }).last().click();
  await page.click(".side-tabs >> text=Convert");
  await page.fill(".panel-body input.mono", "(a+b)*a(a+b)(a+b)");
  await page.getByRole("button", { name: "Compare", exact: true }).click();
  await page.waitForSelector(".callout.ok >> text=Equivalent");
});

await step("two-way guided lesson", async () => {
  await page.click(".topbar >> text=Examples");
  await page.click(".card >> text=Guided lesson: two-way automata");
  await page.waitForSelector(".lesson-bar >> text=A DFA that can look back");
  // The lesson opens the Test panel and pre-fills the input.
  await page.waitForFunction(() => document.querySelector(".panel-body input.mono")?.value === "bba", null, { timeout: 5000 });
  await page.getByRole("button", { name: "Run to end" }).click(); // the lesson text also says "Run to end"
  await page.waitForSelector(".verdict.accept");
  for (let i = 0; i < 4; i++) await page.click(".lesson-bar >> text=Next ▶");
  await page.waitForSelector(".lesson-bar >> text=Still only regular languages");
  await page.waitForSelector(".side-tabs .on >> text=Convert");
  await shot("23-lesson");
  await page.click(".lesson-bar >> text=Next ▶");
  await page.click(".lesson-bar >> text=Open the exercise");
  await page.waitForSelector(".exercise-bar >> text=4th symbol from the end");
});

await step("two-way DFA exercise", async () => {
  await page.click(".topbar >> text=Exercises");
  await page.click(".card >> text=4th symbol from the end, small");
  await page.click(".exercise-bar >> text=Check my answer");
  await page.waitForSelector(".exercise-result.bad >> text=Add some states first");
});

await step("dark mode", async () => {
  await page.click("button[title=Theme]");
  await shot("13-dark");
});

await browser.close();
if (errors.length) {
  console.log("\nErrors:\n" + errors.join("\n"));
  process.exit(1);
}
console.log("\nAll smoke steps passed.");
