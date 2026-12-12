import "./styles.css";
import wokwiPng from "./assets/wokwi-circuit.png";
import firmwareSource from "../firmware/fall_detection.ino?raw";
import { Simulation, runScenario, expectationFor } from "./sim/engine";
import { SCENARIOS, Scenario } from "./sim/scenarios";
import { GRAVITY, Orientation, poseFor, segmentAccel, MotionType, Segment } from "./sim/motion";
import type { AccelRange } from "./firmware/devices";
import type { SerialLine } from "./firmware/board";
import { classifyLine } from "./firmware/board";
import { Twin3D } from "./ui/twin3d";
import { drawMagChart, drawAxesChart } from "./ui/charts";
import { drawWearer } from "./ui/wearer";
import { PARTS, WIRES } from "./ui/layout";

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const esc = (s: string) => s.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]!));

// ------------------------------------------------------------------ state
const sim = new Simulation();
let playing = true;
let speed = 1;
let soundOn = false;
let live = false;
let currentScenario: Scenario | null = SCENARIOS[2];
let lastFrame = performance.now();
let ended = false;
const CUSTOM_KEY = "fall-twin.custom-scenarios.v1";

// ------------------------------------------------------------------ 3D
const twin = new Twin3D($("three"));
twin.onPress = (down) => setUiButton(down);
const tooltip = $("tooltip");
twin.onHover = (part, x, y) => {
  if (!part) { tooltip.style.display = "none"; return; }
  let html = "";
  if (part.startsWith("wire:")) {
    const w = WIRES.find((w) => "wire:" + w.id === part)!;
    html = `<h4>Wire · ${w.from} → ${w.to}</h4><p>${roleText(w.role)}</p>`;
  } else {
    const p = PARTS[part]; if (!p) { tooltip.style.display = "none"; return; }
    html = `<h4>${p.name}</h4><p><b style="color:#2de2c8">${p.role}</b><br/>${p.desc}</p><div class="kv">${p.pins}</div><div class="kv" style="margin-top:6px">${liveFor(part)}</div>`;
  }
  tooltip.innerHTML = html;
  tooltip.style.display = "block";
  const host = $("viewport").getBoundingClientRect();
  tooltip.style.left = Math.min(x + 16, host.width - 300) + "px";
  tooltip.style.top = Math.min(y + 16, host.height - 160) + "px";
};
function roleText(r: string) {
  return ({ power: "3.3 V supply", gnd: "Ground return", sda1: "I²C bus 1 (Wire1) data – MPU6050", scl1: "I²C bus 1 (Wire1) clock – MPU6050",
    sda0: "I²C bus 0 (Wire) data – OLED", scl0: "I²C bus 0 (Wire) clock – OLED", buzz: "GPIO 23 tone output", btn: "GPIO 4 input (pulled up)" } as any)[r] ?? r;
}
function liveFor(part: string) {
  const b = sim.board;
  if (part === "mpu") { const a = b.mpu.last; return `ax ${(a.x / 9.80665).toFixed(2)} · ay ${(a.y / 9.80665).toFixed(2)} · az ${(a.z / 9.80665).toFixed(2)} g<br/>|a| ${sim.state.acc.toFixed(2)} g · range ±${b.mpu.range} g${b.mpu.saturated ? " · SATURATED" : ""}`; }
  if (part === "oled") return `shows "${b.oled.visibleText || "—"}" · frames ${b.oled.frames}`;
  if (part === "buzzer") return b.buzzer.on ? `ON · ${b.buzzer.freq} Hz` : "off";
  if (part === "button") return `GPIO 4 = ${b.digitalRead(4) ? "HIGH" : "LOW"} · clicks ${sim.state.clicks}`;
  if (part === "esp32") return `millis() ${b.millis()} · line ${sim.currentLine} · ${sim.state.phase}`;
  return "";
}

document.querySelectorAll<HTMLButtonElement>("#camBtns button").forEach((b) => b.addEventListener("click", () => twin.preset(b.dataset.cam!)));
document.querySelectorAll<HTMLButtonElement>(".vtabs .tab").forEach((b) => b.addEventListener("click", () => {
  document.querySelectorAll(".vtabs .tab").forEach((x) => x.classList.toggle("active", x === b));
  const v = b.dataset.view;
  $("three").classList.toggle("active", v === "3d"); $("photoView").classList.toggle("active", v === "photo"); $("pinView").classList.toggle("active", v === "pins");
  $("camBtns").style.display = v === "3d" ? "" : "none";
  document.querySelectorAll<HTMLElement>(".pip").forEach((p) => (p.style.display = v === "3d" ? "" : "none"));
  $("scenarioBanner").style.visibility = v === "3d" ? "" : "hidden";
}));
function tabs(sel: string, attr: string, prefix: string) {
  document.querySelectorAll<HTMLButtonElement>(sel).forEach((b) => b.addEventListener("click", () => {
    document.querySelectorAll(sel).forEach((x) => x.classList.toggle("active", x === b));
    const key = (b.dataset as any)[attr];
    document.querySelectorAll(`[id^="${prefix}"]`).forEach((p) => p.classList.toggle("active", p.id === prefix + key));
    if (prefix === "bt-" && key === "code") scrollCode(true);
  }));
}
tabs(".rtabs .tab", "rt", "rt-");
tabs(".btabs .tab", "bt", "bt-");

($("wokwiImg") as HTMLImageElement).src = wokwiPng;

// ------------------------------------------------------------------ pin map
$("pinView").innerHTML = `<h2 style="margin-bottom:10px">Connections (from diagram.json)</h2><table class="pins"><thead><tr><th>Wire</th><th>From</th><th>To</th><th>Signal</th></tr></thead><tbody>${
  WIRES.map((w) => `<tr><td><span class="sw" style="background:#${w.color.toString(16).padStart(6, "0")};${w.color === 0x222222 ? "outline:1px solid #555" : ""}"></span>${w.id}</td><td>${w.from}</td><td>${w.to}</td><td>${roleText(w.role)}</td></tr>`).join("")
}</tbody></table>
<h2 style="margin:18px 0 10px">ESP32 pins used by the firmware</h2><table class="pins"><thead><tr><th>Pin</th><th>Mode</th><th>Code</th><th>Device</th></tr></thead><tbody>
<tr><td>GPIO 21 / 22</td><td>I²C bus 0 SDA/SCL</td><td><code>Wire.begin(21, 22)</code></td><td>SSD1306 OLED · 0x3C</td></tr>
<tr><td>GPIO 18 / 19</td><td>I²C bus 1 SDA/SCL</td><td><code>Wire1.begin(18, 19)</code></td><td>MPU6050 · 0x68</td></tr>
<tr><td>GPIO 23</td><td>OUTPUT (tone)</td><td><code>tone(buzzerPin, 2000)</code></td><td>Buzzer +</td></tr>
<tr><td>GPIO 4</td><td>INPUT_PULLUP</td><td><code>digitalRead(buttonPin)</code></td><td>Push button → GND</td></tr>
<tr><td>3V3 / GND</td><td>power</td><td>—</td><td>breadboard rails</td></tr></tbody></table>`;

// ------------------------------------------------------------------ scenarios
function badgeFor(s: Scenario, range: AccelRange) {
  const e = expectationFor(s, range);
  return `<span class="badge ${e.finalFall ? "fall" : "normal"}">${e.finalFall ? "→ FALL" : "→ NORMAL"}</span>`;
}
const testResults = new Map<string, boolean>();
function renderScenarios() {
  const range = sim.range;
  const el = $("scenarioList");
  el.innerHTML = "";
  for (const group of ["core", "edge"] as const) {
    const h = document.createElement("div"); h.className = "section-t";
    h.textContent = group === "core" ? "Core behaviour" : "Edge cases & limitations"; el.appendChild(h);
    for (const s of SCENARIOS.filter((x) => x.category === group)) el.appendChild(scenCard(s, range));
  }
  const cl = $("customList"); cl.innerHTML = "";
  const custom = loadCustom();
  if (!custom.length) cl.innerHTML = `<div class="hint">No saved scenarios yet.</div>`;
  for (const s of custom) cl.appendChild(scenCard(s, range, true));
}
function scenCard(s: Scenario, range: AccelRange, custom = false) {
  const d = document.createElement("div");
  d.className = "scen" + (currentScenario?.id === s.id && !live ? " active" : "");
  const r = testResults.get(s.id);
  d.innerHTML = `<div class="ic">${s.icon}</div><div><div class="t">${esc(s.title)}${r === undefined ? "" : `<span class="res ${r ? "ok" : "bad"}">${r ? "✓" : "✗"}</span>`}</div><div class="v">${esc(s.verdict ?? s.description.slice(0, 60))}</div></div>
    <div style="display:flex;flex-direction:column;gap:4px;align-items:flex-end">${badgeFor(s, range)}${custom ? `<button class="small del" title="Delete">✕</button>` : s.category === "edge" ? `<span class="badge edge">EDGE</span>` : ""}</div>`;
  d.addEventListener("click", (e) => {
    if ((e.target as HTMLElement).classList.contains("del")) { deleteCustom(s.id); renderScenarios(); return; }
    loadScenario(s);
  });
  return d;
}
function loadScenario(s: Scenario | null) {
  stopLive();
  currentScenario = s;
  sim.loadScenario(s);
  clearSerial();
  ended = false;
  playing = true; updatePlay();
  renderScenarios();
  const bn = $("scenarioBanner");
  if (s) {
    const e = expectationFor(s, sim.range);
    bn.innerHTML = `<b>${s.icon} ${esc(s.title)}</b> · ${esc(s.description)}<br/><span style="color:#8a9bb8">Expected with ±${sim.range} g:</span> <b style="color:${e.finalFall ? "#ff4757" : "#22d37a"}">${e.finalFall ? "FALL" : "NORMAL"}</b> <span id="bnRes"></span>`;
    bn.style.display = "block";
    $("modeChip").textContent = "SCENARIO";
  } else { bn.style.display = "none"; $("modeChip").textContent = "SANDBOX"; }
}
$("btnRunAll").addEventListener("click", () => {
  let ok = 0;
  const all = [...SCENARIOS, ...loadCustom()];
  for (const s of all) { const r = runScenario(s, sim.range); testResults.set(s.id, r.pass); if (r.pass) ok++; }
  $("testSummary").innerHTML = `<b>${ok}/${all.length}</b> scenarios behave as expected with ±${sim.range} g (headless run of the emulated firmware).`;
  renderScenarios();
});

// custom scenarios -------------------------------------------------
function loadCustom(): Scenario[] { try { return JSON.parse(localStorage.getItem(CUSTOM_KEY) || "[]"); } catch { return []; } }
function saveCustom(list: Scenario[]) { try { localStorage.setItem(CUSTOM_KEY, JSON.stringify(list)); } catch { /* storage unavailable */ } }
function deleteCustom(id: string) { saveCustom(loadCustom().filter((s) => s.id !== id)); }
$("btnExport").addEventListener("click", () => download("fall-twin-scenarios.json", JSON.stringify(loadCustom(), null, 2), "application/json"));
$("btnImport").addEventListener("click", () => $<HTMLInputElement>("fileImport").click());
$<HTMLInputElement>("fileImport").addEventListener("change", async (e) => {
  const f = (e.target as HTMLInputElement).files?.[0]; if (!f) return;
  try {
    const arr = JSON.parse(await f.text()) as Scenario[];
    const cur = loadCustom(); for (const s of arr) if (s && s.id && s.motion) { s.category = "custom"; cur.push(s); }
    saveCustom(cur); renderScenarios();
  } catch { toast("Not a valid scenario file."); }
});
function download(name: string, data: string, type: string) {
  try {
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([data], { type })); a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  } catch { /* downloads blocked (sandboxed frame) */ }
  // also copy, so it works where downloads are blocked
  navigator.clipboard?.writeText(data).then(() => toast(`${name}: downloaded / copied to clipboard`), () => toast(`${name}: download started`));
}
function toast(msg: string) {
  const t = document.createElement("div");
  t.textContent = msg;
  Object.assign(t.style, { position: "fixed", bottom: "18px", left: "50%", transform: "translateX(-50%)", background: "#0d1628", border: "1px solid #2de2c8", color: "#e6edf7", padding: "8px 14px", borderRadius: "10px", zIndex: "50", fontSize: "12.5px" });
  document.body.appendChild(t); setTimeout(() => t.remove(), 2600);
}
function ask(q: string, def: string): string {
  try { const r = window.prompt(q, def); return r && r.trim() ? r.trim() : def; } catch { return def; }
}

// ------------------------------------------------------------------ top controls
function updatePlay() { $("btnPlay").textContent = playing ? "❚❚" : "▶"; }
$("btnPlay").addEventListener("click", () => { playing = !playing; if (ended && playing) { loadScenario(currentScenario); } updatePlay(); });
$("btnReset").addEventListener("click", () => loadScenario(currentScenario));
$("btnStep").addEventListener("click", () => { playing = false; updatePlay(); sim.advanceTo(sim.t + 0.01); });
$<HTMLSelectElement>("selSpeed").addEventListener("change", (e) => { speed = parseFloat((e.target as HTMLSelectElement).value); });
$<HTMLSelectElement>("selRange").addEventListener("change", (e) => {
  const r = parseInt((e.target as HTMLSelectElement).value) as AccelRange;
  sim.setRange(r); testResults.clear(); $("testSummary").innerHTML = ""; loadScenario(currentScenario);
});
$("btnSound").addEventListener("click", () => { soundOn = !soundOn; $("btnSound").textContent = soundOn ? "🔊" : "🔇"; ensureAudio(); });
window.addEventListener("keydown", (e) => {
  if ((e.target as HTMLElement).tagName === "INPUT" || (e.target as HTMLElement).tagName === "SELECT") return;
  if (e.code === "Space") { e.preventDefault(); $("btnPlay").click(); }
  if (e.key === "r") $("btnReset").click();
  if (e.key === ".") $("btnStep").click();
  if (e.key === "b" && !e.repeat) setUiButton(true);
  const n = parseInt(e.key); if (n >= 1 && n <= 9 && SCENARIOS[n - 1]) loadScenario(SCENARIOS[n - 1]);
});
window.addEventListener("keyup", (e) => { if (e.key === "b") setUiButton(false); });

// ------------------------------------------------------------------ audio
let actx: AudioContext | null = null, osc: OscillatorNode | null = null, gain: GainNode | null = null;
function ensureAudio() {
  if (actx) return;
  try {
    actx = new AudioContext(); osc = actx.createOscillator(); gain = actx.createGain();
    osc.type = "square"; osc.frequency.value = 2000; gain.gain.value = 0; osc.connect(gain).connect(actx.destination); osc.start();
  } catch { actx = null; }
}
function updateAudio() {
  if (!gain || !actx) return;
  const on = soundOn && playing && sim.board.buzzer.on;
  gain.gain.setTargetAtTime(on ? 0.035 : 0, actx.currentTime, 0.01);
}

// ------------------------------------------------------------------ serial monitor
const serialEl = $("serial");
let serialCount = 0;
sim.onSerial = (l) => appendSerial(l);
function appendSerial(l: SerialLine) {
  const d = document.createElement("div");
  const st = l.kind === "status" ? (l.text.endsWith("Fall") ? " status f" : " status") : "";
  d.className = "ln " + l.kind + st;
  d.innerHTML = `<span class="ts">${(l.t / 1000).toFixed(3).padStart(8, " ")}</span>${esc(l.text)}`;
  if (l.kind === "status" && !$<HTMLInputElement>("chkStatus").checked) d.style.display = "none";
  serialEl.appendChild(d);
  if (++serialCount > 1500) { serialEl.firstChild?.remove(); serialCount--; }
}
function clearSerial() { serialEl.innerHTML = ""; serialCount = 0; }
$("btnClearSerial").addEventListener("click", clearSerial);
$("chkStatus").addEventListener("change", () => {
  const on = $<HTMLInputElement>("chkStatus").checked;
  serialEl.querySelectorAll<HTMLElement>(".status").forEach((e) => (e.style.display = on ? "" : "none"));
});
$("btnSaveSerial").addEventListener("click", () => download("serial-log.txt", [...serialEl.querySelectorAll(".ln")].map((e) => e.textContent).join("\n"), "text/plain"));

// ------------------------------------------------------------------ code view
const SRC = firmwareSource.replace(/\r/g, "").split("\n");
const KW = new Set(["if", "else", "float", "bool", "int", "unsigned", "long", "void", "return", "true", "false", "String", "sensors_event_t"]);
const TOK = /(\/\/.*$)|("[^"]*")|(\b0x[0-9A-Fa-f]+\b|\b\d+\.?\d*\b)|(#include)|(\b[A-Za-z_]\w*\b)(?=\s*\()|(\b[A-Za-z_]\w*\b)|(\s+)|(.)/g;
function hl(line: string) {
  return line.replace(TOK, (m, com, st, num, inc, fn, id) => {
    const e = esc(m);
    if (com) return `<span class="tk-c">${e}</span>`; if (st) return `<span class="tk-s">${e}</span>`;
    if (num) return `<span class="tk-n">${e}</span>`; if (inc) return `<span class="tk-k">${e}</span>`;
    if (fn) return `<span class="${KW.has(fn) ? "tk-k" : "tk-f"}">${e}</span>`; if (id && KW.has(id)) return `<span class="tk-k">${e}</span>`;
    return e;
  });
}
const codeEl = $("code");
codeEl.innerHTML = SRC.map((l, i) => `<div class="cl" data-l="${i + 1}"><span class="n">${i + 1}</span>${hl(l) || " "}</div>`).join("");
const codeLines = [...codeEl.querySelectorAll<HTMLElement>(".cl")];
let lastCodeLine = -1, lastScroll = 0;
function scrollCode(force = false) {
  const now = performance.now();
  if (!force && now - lastScroll < 400) return;
  lastScroll = now;
  const el = codeLines[sim.currentLine - 1]; if (!el) return;
  const top = el.offsetTop - codeEl.clientHeight / 2;
  codeEl.scrollTo({ top, behavior: force ? "auto" : "smooth" });
}
function updateCode() {
  if (!$("bt-code").classList.contains("active")) return;
  const nowMs = sim.timeUs / 1000;
  for (let i = 0; i < codeLines.length; i++) {
    const h = sim.lineHeat.get(i + 1);
    const warm = h !== undefined && nowMs - h < 250;
    codeLines[i].classList.toggle("warm", warm);
  }
  if (lastCodeLine !== sim.currentLine) {
    codeLines[lastCodeLine - 1]?.classList.remove("cur");
    codeLines[sim.currentLine - 1]?.classList.add("cur");
    lastCodeLine = sim.currentLine;
    scrollCode();
  }
}

// ------------------------------------------------------------------ live state pane
$("rt-state").innerHTML = `
  <div class="fsm"><div class="st n" id="fsmN">NORMAL</div><div class="ar">⇄</div><div class="st f" id="fsmF">FALL</div></div>
  <div class="grid2">
    <div class="kv-box"><div class="k">|a| (getAcc)</div><div class="v big" id="vAcc">–</div><div class="s" id="vAccS"></div></div>
    <div class="kv-box"><div class="k">after (2nd read)</div><div class="v big" id="vAfter">–</div><div class="s">must be 0.8 – 1.2 g</div></div>
    <div class="kv-box"><div class="k">fall</div><div class="v" id="vFall">false</div><div class="s">bool state flag</div></div>
    <div class="kv-box"><div class="k">clicks</div><div class="v" id="vClicks">0</div><div class="bar"><i id="vClickBar"></i></div><div class="s" id="vClickS">600 ms decision window</div></div>
    <div class="kv-box"><div class="k">millis()</div><div class="v" id="vMillis">0</div><div class="s" id="vLastPrint">lastPrint 0</div></div>
    <div class="kv-box"><div class="k">delay()</div><div class="v" id="vDelay">–</div><div class="bar"><i id="vDelayBar"></i></div></div>
  </div>
  <div class="phase">Firmware is <b id="vPhase">booting</b> · line <b id="vLine">–</b></div>
  <div class="section-t">Pins & buses</div>
  <div class="grid2">
    <div class="kv-box"><div class="k">GPIO 4 · button</div><div class="v"><span class="led amber" id="ledBtn"></span><span id="vBtn">HIGH</span></div><div class="s">INPUT_PULLUP · LOW = pressed</div></div>
    <div class="kv-box"><div class="k">GPIO 23 · buzzer</div><div class="v"><span class="led red" id="ledBuz"></span><span id="vBuz">noTone</span></div><div class="s">tone(23, 2000)</div></div>
    <div class="kv-box"><div class="k">Wire · 21/22 → OLED</div><div class="v"><span class="led" id="ledB0"></span><span id="vB0">0 B</span></div><div class="s">0x3C · display() ≈ 25 ms</div></div>
    <div class="kv-box"><div class="k">Wire1 · 18/19 → MPU</div><div class="v"><span class="led" id="ledB1"></span><span id="vB1">0 B</span></div><div class="s">0x68 · getEvent() ≈ 2 ms</div></div>
  </div>
  <div class="section-t">MPU6050 raw</div>
  <div class="kv-box"><div class="v" id="vRaw" style="font-size:13px">–</div><div class="s" id="vRawS"></div></div>`;

// ------------------------------------------------------------------ sandbox pane
const ORIENTS: [Orientation, string][] = [["upright", "Upright"], ["sitting", "Sitting"], ["lying_front", "Lying (front)"], ["lying_back", "Lying (back)"], ["lying_side", "Lying (side)"], ["flat_table", "On a table"]];
const ACTIONS: [MotionType, string, number, Orientation | null][] = [
  ["walk", "🚶 Walk 5 s", 5, null], ["jump", "🦘 Jump", 3.5, null], ["fall_forward", "🤕 Fall forward", 3, "lying_front"],
  ["fall_backward_flat", "⚠️ Flat fall", 3, "lying_back"], ["sit_hard", "🪑 Sit hard", 2.5, "sitting"], ["shake", "🫨 Shake 3 s", 3, null],
  ["drop_device", "📦 Drop device", 2.5, "flat_table"], ["dizzy", "😵 Dizzy 4 s", 4, null],
];
$("rt-sandbox").innerHTML = `
  <p class="hint" style="margin-top:0">Drive the virtual MPU6050 yourself — like Wokwi's sensor panel, plus ready-made motions. The firmware reacts exactly as on the board.</p>
  <button id="btnSandbox" class="small" style="margin-bottom:8px">Switch to sandbox mode</button>
  <div class="section-t">Orientation (gravity only)</div>
  <div class="btngrid" id="orientBtns">${ORIENTS.map(([k, l]) => `<button class="small" data-o="${k}">${l}</button>`).join("")}</div>
  <div class="section-t">Acceleration (g)</div>
  <div class="sliders">${["x", "y", "z"].map((a) => `<div class="srow"><b>a${a}</b><input type="range" min="-4" max="4" step="0.01" value="${a === "z" ? 1 : 0}" id="sl${a}"/><span class="val" id="sv${a}">${a === "z" ? "1.00" : "0.00"}</span></div>`).join("")}</div>
  <div class="section-t">Motions</div>
  <div class="btngrid" id="actBtns">${ACTIONS.map(([k, l], i) => `<button class="small" data-i="${i}">${l}</button>`).join("")}</div>
  <button class="bigbtn" id="bigBtn">HOLD = PRESS BUTTON (B)</button>
  <div class="rec" id="recBox"><span class="recdot"></span><button class="small" id="btnRec">● Record</button><button class="small" id="btnRecStop" disabled>■ Stop & save</button><span class="hint" id="recInfo" style="margin:0"></span></div>`;
$("btnSandbox").addEventListener("click", () => loadScenario(null));
function ensureSandbox() { if (sim.mode !== "manual") loadScenario(null); }
function setBase(v: { x: number; y: number; z: number }, record = true) {
  sim.manual.base = { ...v };
  for (const a of ["x", "y", "z"] as const) { $<HTMLInputElement>("sl" + a).value = String(v[a]); $("sv" + a).textContent = v[a].toFixed(2); }
  if (record) rec("accel", { ...v });
}
document.querySelectorAll<HTMLButtonElement>("#orientBtns button").forEach((b) => b.addEventListener("click", () => { ensureSandbox(); setBase(GRAVITY[b.dataset.o as Orientation]); }));
for (const a of ["x", "y", "z"] as const) $<HTMLInputElement>("sl" + a).addEventListener("input", (e) => {
  ensureSandbox();
  const v = { ...sim.manual.base, [a]: parseFloat((e.target as HTMLInputElement).value) };
  setBase(v);
});
document.querySelectorAll<HTMLButtonElement>("#actBtns button").forEach((b) => b.addEventListener("click", () => {
  ensureSandbox();
  const [type, , dur, endO] = ACTIONS[parseInt(b.dataset.i!)];
  injectMotion(type, dur, endO);
}));
function injectMotion(type: MotionType, dur: number, endO: Orientation | null, record = true) {
  const t0 = sim.t;
  const seg: Segment = { type, t0: 0, dur, orient: endO ?? undefined };
  sim.manual.events.push({ t0, seg });
  if (endO) { const v = segmentAccel(seg, dur); sim.pendingBase = { t: t0 + dur, v: GRAVITY[endO] }; void v; }
  if (record) rec("motion", { type, dur, endO });
  manualPose = { type, t0, dur };
}
let manualPose: { type: MotionType; t0: number; dur: number } | null = null;
const big = $("bigBtn");
big.addEventListener("pointerdown", () => setUiButton(true));
window.addEventListener("pointerup", () => { if (sim.uiButton) setUiButton(false); });
function setUiButton(down: boolean) {
  if (sim.uiButton === down) return;
  sim.uiButton = down; big.classList.toggle("down", down);
  rec("btn", down);
}

// recorder ----------------------------------------------------------
let recording: { t0: number; events: { t: number; kind: string; v: any }[]; base: any } | null = null;
function rec(kind: string, v: any) { if (recording) recording.events.push({ t: sim.t - recording.t0, kind, v }); }
$("btnRec").addEventListener("click", () => {
  ensureSandbox();
  recording = { t0: sim.t, events: [], base: { ...sim.manual.base } };
  $("recBox").classList.add("on"); $<HTMLButtonElement>("btnRecStop").disabled = false; $<HTMLButtonElement>("btnRec").disabled = true;
});
$("btnRecStop").addEventListener("click", () => {
  if (!recording) return;
  const r = recording; recording = null;
  $("recBox").classList.remove("on"); $<HTMLButtonElement>("btnRecStop").disabled = true; $<HTMLButtonElement>("btnRec").disabled = false;
  const dur = Math.max(1, sim.t - r.t0) + 1.5;
  const keys = [{ t: 0, ...r.base }, ...r.events.filter((e) => e.kind === "accel").map((e) => ({ t: e.t, ...e.v }))];
  const motion: Segment[] = [{ type: "keys", t0: 0, dur, keys }];
  for (const e of r.events.filter((e) => e.kind === "motion")) {
    motion.push({ type: e.v.type, t0: e.t, dur: e.v.dur, orient: e.v.endO ?? undefined });
    if (e.v.endO) keys.push({ t: e.t + e.v.dur, ...GRAVITY[e.v.endO as Orientation] });
    keys.sort((a, b) => a.t - b.t);
  }
  const presses: { t: number; hold: number }[] = [];
  let down: number | null = null;
  for (const e of r.events.filter((e) => e.kind === "btn")) {
    if (e.v && down === null) down = e.t;
    if (!e.v && down !== null) { presses.push({ t: down, hold: Math.max(0.05, e.t - down) }); down = null; }
  }
  const name = ask("Name for this scenario:", `My scenario ${loadCustom().length + 1}`);
  const draft: Scenario = { id: "c" + Date.now(), title: name, icon: "⭐", category: "custom", description: "Recorded in the sandbox.", duration: dur, motion, presses, expect: { finalFall: false } };
  const res = runScenario(draft, sim.range);
  const key = res.serial.filter((l) => !l.startsWith("Acc: ") && l !== "System started");
  draft.expect = { finalFall: res.finalFall, includes: [...new Set(key.filter((l) => l.startsWith(">>>")))] };
  draft.verdict = `Recorded · ends ${res.finalFall ? "FALL" : "NORMAL"}`;
  const list = loadCustom(); list.push(draft); saveCustom(list); renderScenarios();
  $("recInfo").textContent = `Saved “${name}”.`;
});

// ------------------------------------------------------------------ real device (Web Serial)
const hasSerial = "serial" in navigator;
$("rt-live").innerHTML = `<div class="live-box">
  <p>Mirror a <b>real</b> ESP32 running <code>fall_detection.ino</code>. The twin reads the board's USB serial log (115200 baud) and reflects its state, |a| readings and events — no firmware changes needed.</p>
  <button id="btnConnect" class="primary" ${hasSerial ? "" : "disabled"}>Connect device</button>
  <button id="btnDisconnect" class="small" disabled>Disconnect</button>
  <div class="live-status" id="liveStatus">${hasSerial ? "Not connected." : "Web Serial is not available here. Open the app in desktop Chrome or Edge (https or localhost)."}</div>
  <p class="hint">Live mode receives one reading every 0.5 s (the firmware's status print), so the chart is coarser than in simulation.</p></div>`;
let port: any = null, reader: any = null, liveT0 = 0;
$("btnConnect").addEventListener("click", async () => {
  try {
    port = await (navigator as any).serial.requestPort();
    await port.open({ baudRate: 115200 });
    startLive();
    const dec = new TextDecoderStream(); port.readable.pipeTo(dec.writable).catch(() => {});
    reader = dec.readable.getReader();
    let buf = "";
    for (;;) {
      const { value, done } = await reader.read(); if (done) break;
      buf += value; let i;
      while ((i = buf.indexOf("\n")) >= 0) { const line = buf.slice(0, i).replace(/\r$/, ""); buf = buf.slice(i + 1); if (line.trim()) onLiveLine(line); }
    }
  } catch (err: any) { $("liveStatus").textContent = "Connection failed: " + (err?.message ?? err); stopLive(); }
});
$("btnDisconnect").addEventListener("click", () => stopLive());
function startLive() {
  live = true; playing = false; updatePlay(); clearSerial();
  sim.loadScenario(null); sim.samples = []; sim.markers = []; liveT0 = performance.now();
  $("modeChip").textContent = "LIVE"; $("liveStatus").textContent = "Connected · listening at 115200 baud";
  $<HTMLButtonElement>("btnDisconnect").disabled = false; $("scenarioBanner").style.display = "none";
  setOled("Normal");
}
async function stopLive() {
  if (!live) return;
  live = false; $("modeChip").textContent = "SIM";
  try { await reader?.cancel(); await port?.close(); } catch { /* ignore */ }
  reader = null; port = null; $<HTMLButtonElement>("btnDisconnect").disabled = true; $("liveStatus").textContent = "Disconnected.";
}
function setOled(text: string) { const o = sim.board.oled; o.clearDisplay(); o.setTextSize(3); o.setTextColor(1); o.setCursor(10, 20); o.print(text); o.display(); o.visibleText = text; }
function onLiveLine(text: string) {
  const t = (performance.now() - liveT0) / 1000;
  const l: SerialLine = { t: t * 1000, text, kind: classifyLine(text) };
  appendSerial(l);
  sim.timeUs = t * 1e6; sim.board.timeUs = sim.timeUs;
  const m = /^Acc: ([\d.]+) g \| State: (\w+)/.exec(text);
  if (m) {
    const mag = parseFloat(m[1]); const fall = m[2] === "Fall";
    sim.state.acc = mag;
    if (fall !== sim.state.fall) setOled(fall ? "Fall" : "Normal");
    sim.state.fall = fall; sim.board.buzzer.freq = fall ? 2000 : 0;
    sim.samples.push({ t, x: 0, y: 0, z: mag, mag, fall, buzz: fall, btn: false, sat: false });
  } else if (l.kind !== "info") {
    sim.markers.push({ t, kind: l.kind, text });
    if (l.kind === "fall" || l.kind === "manual") { sim.state.fall = true; setOled("Fall"); sim.board.buzzer.freq = 2000; }
    if (l.kind === "stop") { sim.state.fall = false; setOled("Normal"); sim.board.buzzer.freq = 0; }
    const ma = /^Acc after 1 s: ([\d.]+)/.exec(text); if (ma) sim.state.after = parseFloat(ma[1]);
  }
}

// ------------------------------------------------------------------ frame loop
const oledCv = $<HTMLCanvasElement>("oled"), wearerCv = $<HTMLCanvasElement>("wearer");
let lastOled = -1;
function updatePanels() {
  const s = sim.state, b = sim.board;
  const pill = $("statePill");
  const booted = b.oled.frames > 0;
  pill.className = "state-pill " + (!booted ? "" : s.fall ? "fall" : "normal");
  $("stateText").textContent = !booted ? "BOOTING" : s.fall ? "FALL" : "NORMAL";
  $("simClock").textContent = `${sim.t.toFixed(3)} s`;
  $("fsmN").classList.toggle("on", booted && !s.fall); $("fsmF").classList.toggle("on", s.fall);
  $("vAcc").textContent = `${s.acc.toFixed(2)} g`; ($("vAcc").style.color = s.acc > 2.5 ? "var(--red)" : "");
  $("vAccS").textContent = s.acc > 2.5 ? "above 2.5 g → impact!" : "threshold 2.5 g";
  $("vAfter").textContent = s.after === null ? "–" : `${s.after.toFixed(2)} g`;
  $("vFall").textContent = String(s.fall); $("vFall").style.color = s.fall ? "var(--red)" : "var(--green)";
  $("vClicks").textContent = String(s.clicks);
  const since = b.millis() - s.lastClick;
  $<HTMLElement>("vClickBar").style.width = s.clicks > 0 ? Math.min(100, (since / 600) * 100) + "%" : "0%";
  $("vClickS").textContent = s.clicks > 0 ? `${Math.min(600, since)} / 600 ms since last press` : "600 ms decision window";
  $("vMillis").textContent = String(b.millis()); $("vLastPrint").textContent = `lastPrint ${s.lastPrint} · lastClick ${s.lastClick}`;
  if (s.delayUntil) {
    const total = s.phase.includes("200") ? 200 : 1000; const left = Math.max(0, s.delayUntil - b.millis());
    $("vDelay").textContent = `${total - left} / ${total} ms`; $<HTMLElement>("vDelayBar").style.width = ((total - left) / total) * 100 + "%";
  } else { $("vDelay").textContent = "–"; $<HTMLElement>("vDelayBar").style.width = "0%"; }
  $("vPhase").textContent = live ? "running on the real board" : s.phase; $("vLine").textContent = live ? "–" : String(sim.currentLine);
  const btnLow = b.button.pressed;
  $("ledBtn").classList.toggle("on", btnLow); $("vBtn").textContent = btnLow ? "LOW" : "HIGH";
  $("ledBuz").classList.toggle("on", b.buzzer.on); $("vBuz").textContent = b.buzzer.on ? "2000 Hz" : "noTone";
  const recent = (bus: 0 | 1, w: number) => b.timeUs - b.i2c[bus].lastUs < w;
  $("ledB0").classList.toggle("on", recent(0, 120000)); $("vB0").textContent = `${(b.i2c[0].bytes / 1024).toFixed(1)} KB`;
  $("ledB1").classList.toggle("on", recent(1, 40000)); $("vB1").textContent = `${(b.i2c[1].bytes / 1024).toFixed(1)} KB`;
  const r = b.mpu.lastRaw, a = b.mpu.last;
  $("vRaw").innerHTML = `raw x ${r.x} · y ${r.y} · z ${r.z}<br/>→ ${(a.x / 9.80665).toFixed(2)}, ${(a.y / 9.80665).toFixed(2)}, ${(a.z / 9.80665).toFixed(2)} g`;
  $("vRawS").innerHTML = `range ±${b.mpu.range} g · ${32768 / b.mpu.range} LSB/g ${b.mpu.saturated ? '· <b style="color:var(--amber)">SATURATED</b>' : ""}`;
  if (sim.mode === "manual") {
    for (const a of ["x", "y", "z"] as const) {
      const el = $<HTMLInputElement>("sl" + a);
      if (document.activeElement !== el && Math.abs(parseFloat(el.value) - sim.manual.base[a]) > 0.004) { el.value = String(sim.manual.base[a]); $("sv" + a).textContent = sim.manual.base[a].toFixed(2); }
    }
  }
  if (b.oled.frames !== lastOled) { lastOled = b.oled.frames; twin.drawOled(oledCv, b.oled.glass, s.fall); }
  // wearer
  let type: MotionType | "manual" = "manual", u = 0;
  if (sim.mode === "scenario" && sim.scenario) { const p = poseFor(sim.scenario.motion, sim.t); type = p.type; u = p.u; }
  else if (manualPose && sim.t < manualPose.t0 + manualPose.dur + 3) { type = manualPose.type; u = Math.min(sim.t - manualPose.t0, manualPose.dur); }
  if (live) type = "manual";
  drawWearer(wearerCv, type === "keys" ? "manual" : type, u, sim.t, { fall: s.fall, buzz: b.buzzer.on, press: btnLow });
  // scenario result
  if (sim.mode === "scenario" && sim.scenario && !live && sim.t >= sim.scenario.duration && !ended) {
    ended = true; playing = false; updatePlay();
    const e = expectationFor(sim.scenario, sim.range);
    const serial = sim.board.serial.map((x) => x.text);
    const ok = s.fall === e.finalFall && (e.includes ?? []).every((i) => serial.some((x) => x.includes(i))) && (e.excludes ?? []).every((i) => !serial.some((x) => x.includes(i)));
    const res = document.getElementById("bnRes");
    if (res) res.innerHTML = ok ? ` · <b style="color:#22d37a">✓ behaved as expected</b>` : ` · <b style="color:#ff4757">✗ different from expectation</b>`;
  }
}

function frame(now: number) {
  const dt = Math.min(0.1, (now - lastFrame) / 1000); lastFrame = now;
  if (playing && !live) sim.advanceTo(sim.t + dt * speed);
  twin.update(sim, now);
  updatePanels();
  updateCode();
  updateAudio();
  const range = sim.range;
  drawMagChart($<HTMLCanvasElement>("chartMag"), sim.samples, sim.markers, sim.t);
  drawAxesChart($<HTMLCanvasElement>("chartAxes"), sim.samples, sim.t, live ? 4 : range);
  if ($<HTMLInputElement>("chkAuto").checked) serialEl.scrollTop = serialEl.scrollHeight;
  requestAnimationFrame(frame);
}

renderScenarios();
loadScenario(currentScenario);
requestAnimationFrame(frame);
