import type { Sample, Marker } from "../sim/engine";

const MARK_COL: Record<string, string> = {
  hit: "#ffb020", check: "#e6edf7", fall: "#ff4757", manual: "#ff4757", stop: "#22d37a", ok: "#22d37a", press: "#a78bfa", ignored: "#8a9bb8",
};
const MARK_LBL: Record<string, string> = {
  hit: "IMPACT", check: "1 s CHECK", fall: "AUTO FALL", manual: "MANUAL", stop: "STOPPED", ok: "NOT A FALL", press: "PRESS", ignored: "IGNORED",
};

function fit(cv: HTMLCanvasElement) {
  const r = cv.getBoundingClientRect();
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = Math.max(10, Math.round(r.width * dpr)), h = Math.max(10, Math.round(r.height * dpr));
  if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
  return { w, h, dpr };
}

export function drawMagChart(cv: HTMLCanvasElement, samples: Sample[], markers: Marker[], tNow: number, win = 10) {
  const { w, h, dpr } = fit(cv);
  const c = cv.getContext("2d")!;
  c.clearRect(0, 0, w, h);
  const L = 44 * dpr, R = 12 * dpr, T = 10 * dpr, B = 22 * dpr;
  const gw = w - L - R, gh = h - T - B;
  const vmax = 4.5;
  const t0 = Math.max(0, tNow - win), t1 = Math.max(win, tNow);
  const X = (t: number) => L + ((t - t0) / (t1 - t0)) * gw;
  const Y = (v: number) => T + gh - (Math.min(v, vmax) / vmax) * gh;
  // fall shading
  c.fillStyle = "rgba(255,71,87,0.08)";
  let fs: number | null = null;
  for (const s of samples) {
    if (s.t < t0) continue;
    if (s.fall && fs === null) fs = s.t;
    if (!s.fall && fs !== null) { c.fillRect(X(fs), T, X(s.t) - X(fs), gh); fs = null; }
  }
  if (fs !== null) c.fillRect(X(fs), T, X(tNow) - X(fs), gh);
  // band + grid
  c.fillStyle = "rgba(34,211,122,0.12)"; c.fillRect(L, Y(1.2), gw, Y(0.8) - Y(1.2));
  c.font = `${11 * dpr}px Inter, sans-serif`; c.textAlign = "right"; c.textBaseline = "middle";
  for (let v = 0; v <= 4; v++) {
    c.strokeStyle = "#16223a"; c.lineWidth = 1; c.beginPath(); c.moveTo(L, Y(v)); c.lineTo(L + gw, Y(v)); c.stroke();
    c.fillStyle = "#4c5d80"; c.fillText(`${v} g`, L - 8 * dpr, Y(v));
  }
  c.setLineDash([8 * dpr, 6 * dpr]); c.strokeStyle = "#ff4757"; c.lineWidth = 1.5 * dpr;
  c.beginPath(); c.moveTo(L, Y(2.5)); c.lineTo(L + gw, Y(2.5)); c.stroke(); c.setLineDash([]);
  c.textAlign = "center"; c.textBaseline = "top"; c.fillStyle = "#4c5d80";
  for (let t = Math.ceil(t0); t <= t1; t++) c.fillText(`${t}s`, X(t), T + gh + 5 * dpr);
  // markers
  c.textAlign = "left"; c.textBaseline = "top"; c.font = `bold ${10 * dpr}px Inter, sans-serif`;
  let lastX = -1e9, row = 0;
  for (const m of markers) {
    if (m.t < t0 || m.t > t1) continue;
    const x = X(m.t), col = MARK_COL[m.kind] ?? "#8a9bb8";
    c.strokeStyle = col; c.globalAlpha = 0.55; c.lineWidth = 1 * dpr; c.beginPath(); c.moveTo(x, T); c.lineTo(x, T + gh); c.stroke(); c.globalAlpha = 1;
    row = x - lastX < 80 * dpr ? row + 1 : 0; lastX = x;
    c.fillStyle = col; c.fillText(MARK_LBL[m.kind] ?? m.kind, x + 4 * dpr, T + 2 * dpr + (row % 3) * 13 * dpr);
  }
  // line
  c.save(); c.beginPath(); c.rect(L, T, gw, gh); c.clip();
  c.shadowColor = "rgba(45,226,200,0.6)"; c.shadowBlur = 8 * dpr;
  c.strokeStyle = "#2de2c8"; c.lineWidth = 2 * dpr; c.lineJoin = "round"; c.beginPath();
  let first = true;
  for (const s of samples) { if (s.t < t0 - 0.05) continue; const x = X(s.t), y = Y(s.mag); if (first) { c.moveTo(x, y); first = false; } else c.lineTo(x, y); }
  c.stroke(); c.shadowBlur = 0;
  c.fillStyle = "#ffb020";
  for (const s of samples) if (s.sat && s.t >= t0) { c.beginPath(); c.arc(X(s.t), Y(s.mag), 2.6 * dpr, 0, 7); c.fill(); }
  c.restore();
  // readout
  const last = samples[samples.length - 1];
  if (last) {
    c.textAlign = "right"; c.textBaseline = "top"; c.font = `bold ${18 * dpr}px "JetBrains Mono", monospace`;
    c.fillStyle = last.mag > 2.5 ? "#ff4757" : "#2de2c8";
    c.fillText(`${last.mag.toFixed(2)} g`, L + gw - 6 * dpr, T + 4 * dpr);
  }
}

export function drawAxesChart(cv: HTMLCanvasElement, samples: Sample[], tNow: number, range: number, win = 10) {
  const { w, h, dpr } = fit(cv);
  const c = cv.getContext("2d")!;
  c.clearRect(0, 0, w, h);
  const L = 44 * dpr, R = 12 * dpr, T = 6 * dpr, B = 8 * dpr;
  const gw = w - L - R, gh = h - T - B;
  const vmax = Math.max(4, range + 0.5);
  const t0 = Math.max(0, tNow - win), t1 = Math.max(win, tNow);
  const X = (t: number) => L + ((t - t0) / (t1 - t0)) * gw;
  const Y = (v: number) => T + gh / 2 - (Math.max(-vmax, Math.min(vmax, v)) / vmax) * (gh / 2);
  c.font = `${10 * dpr}px Inter, sans-serif`; c.textAlign = "right"; c.textBaseline = "middle";
  for (const v of [-vmax, -2, 0, 2, vmax].map((x) => Math.round(x))) {
    c.strokeStyle = "#16223a"; c.lineWidth = 1; c.beginPath(); c.moveTo(L, Y(v)); c.lineTo(L + gw, Y(v)); c.stroke();
    c.fillStyle = "#4c5d80"; c.fillText(`${v}`, L - 8 * dpr, Y(v));
  }
  c.setLineDash([6 * dpr, 5 * dpr]); c.strokeStyle = "#ffb020"; c.lineWidth = 1.2 * dpr;
  for (const v of [range, -range]) { c.beginPath(); c.moveTo(L, Y(v)); c.lineTo(L + gw, Y(v)); c.stroke(); }
  c.setLineDash([]);
  c.save(); c.beginPath(); c.rect(L, T, gw, gh); c.clip();
  for (const [k, col] of [["x", "#ff6b81"], ["y", "#7bed9f"], ["z", "#70a1ff"]] as const) {
    c.strokeStyle = col; c.lineWidth = 1.6 * dpr; c.beginPath(); let f = true;
    for (const s of samples) { if (s.t < t0 - 0.05) continue; const x = X(s.t), y = Y((s as any)[k]); if (f) { c.moveTo(x, y); f = false; } else c.lineTo(x, y); }
    c.stroke();
  }
  c.restore();
}
