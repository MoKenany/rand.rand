/** 2D "wearer" picture-in-picture: a figure that acts out the current motion. */
import type { MotionType } from "../sim/motion";

type Pose = { torso: number; head: number; uaF: number; laF: number; uaB: number; laB: number; thF: number; shF: number; thB: number; shB: number };
const P = (o: Partial<Pose> = {}): Pose => ({ torso: 0, head: 0, uaF: 0.1, laF: -0.15, uaB: -0.1, laB: -0.15, thF: 0, shF: 0, thB: 0, shB: 0, ...o });
const mixP = (a: Pose, b: Pose, u: number): Pose => { const o: any = {}; for (const k in a) o[k] = (a as any)[k] + ((b as any)[k] - (a as any)[k]) * u; return o; };
const sm = (u: number) => { u = Math.max(0, Math.min(1, u)); return u * u * (3 - 2 * u); };

const walkP = (ph: number, amp = 0.36): Pose => {
  const s = Math.sin(ph);
  return P({ torso: 0.06, head: 0.05, thF: amp * s, thB: -amp * s, shF: -0.75 * Math.max(0, Math.cos(ph + 0.4)) - 0.08,
    shB: -0.75 * Math.max(0, -Math.cos(ph + 0.4)) - 0.08, uaF: -0.66 * amp * s, laF: -0.35, uaB: 0.66 * amp * s, laB: -0.35 });
};
const STUMBLE = P({ torso: 0.55, head: -0.25, uaF: 1.25, laF: 0.3, uaB: 0.7, laB: 0.4, thF: -0.3, shF: -0.25, thB: 0.4, shB: -0.6 });
const BRACE = P({ torso: 0.15, head: -0.35, uaF: 2.0, laF: 0.2, uaB: 1.7, laB: 0.3, thF: 0.05, shF: -0.15, thB: 0.2, shB: -0.35 });
const LIE = P({ torso: 0.05, head: -0.25, uaF: 2.85, laF: 0.05, uaB: 2.45, laB: 0.45, thF: 0, shF: -0.1, thB: 0.15, shB: -0.5 });
const CROUCH = P({ torso: 0.45, head: -0.2, thF: -1.1, shF: 1.8, thB: -1.0, shB: 1.7, uaF: -0.7, uaB: -0.9, laF: 0.2, laB: 0.2 });
const SIT = P({ torso: 0.05, head: 0.05, thF: 1.5, shF: -1.5, thB: 1.45, shB: -1.45, uaF: 0.4, laF: -0.6, uaB: 0.3, laB: -0.5 });

function joints(x: number, y: number, p: Pose, s: number) {
  const up = (a: number) => [Math.sin(a), -Math.cos(a)];
  const dn = (a: number) => [Math.sin(a), Math.cos(a)];
  const tu = up(p.torso); const S = [x + tu[0] * 58 * s, y + tu[1] * 58 * s];
  const hu = up(p.torso + p.head); const Hd = [S[0] + hu[0] * 22 * s, S[1] + hu[1] * 22 * s];
  const j: Record<string, number[]> = { hip: [x, y], sh: S, head: Hd };
  for (const [side, ua, la, th, sh] of [["f", p.uaF, p.laF, p.thF, p.shF], ["b", p.uaB, p.laB, p.thB, p.shB]] as [string, number, number, number, number][]) {
    const a1 = ua + p.torso * 0.3; let d = dn(a1); const E = [S[0] + d[0] * 31 * s, S[1] + d[1] * 31 * s];
    d = dn(a1 + la); const Hn = [E[0] + d[0] * 29 * s, E[1] + d[1] * 29 * s];
    d = dn(th); const Kn = [x + d[0] * 46 * s, y + d[1] * 46 * s];
    d = dn(th + sh); const F = [Kn[0] + d[0] * 47 * s, Kn[1] + d[1] * 47 * s];
    const toe = [F[0] + Math.cos(th + sh) * 11 * s, F[1] - Math.sin(th + sh) * 11 * s];
    j["el" + side] = E; j["ha" + side] = Hn; j["kn" + side] = Kn; j["ft" + side] = F; j["to" + side] = toe;
  }
  return j;
}
function rot(j: Record<string, number[]>, pv: number[], a: number) {
  const c = Math.cos(a), s = Math.sin(a); const o: Record<string, number[]> = {};
  for (const k in j) { const dx = j[k][0] - pv[0], dy = j[k][1] - pv[1]; o[k] = [pv[0] + dx * c - dy * s, pv[1] + dx * s + dy * c]; }
  return o;
}
function ground(j: Record<string, number[]>, floor: number) {
  const low = Math.max(j.ftf[1], j.ftb[1], j.tof[1], j.tob[1]);
  const o: Record<string, number[]> = {}; for (const k in j) o[k] = [j[k][0], j[k][1] + floor - low - 2]; return o;
}
function snap(j: Record<string, number[]>, floor: number) {
  const low = Math.max(...Object.values(j).map((p) => p[1]));
  const o: Record<string, number[]> = {}; for (const k in j) o[k] = [j[k][0], j[k][1] + floor - 6 - low]; return o;
}

export function drawWearer(cv: HTMLCanvasElement, type: MotionType | "manual", u: number, t: number, opts: { fall: boolean; buzz: boolean; press: boolean; tilt?: number[] }) {
  const c = cv.getContext("2d")!;
  const W = cv.width, H = cv.height, floor = H - 34, s = 0.95;
  c.clearRect(0, 0, W, H);
  if (opts.fall) { const g = c.createRadialGradient(W / 2, H / 2, 10, W / 2, H / 2, W * 0.6); g.addColorStop(0, "rgba(255,71,87,0.22)"); g.addColorStop(1, "rgba(255,71,87,0)"); c.fillStyle = g; c.fillRect(0, 0, W, H); }
  c.strokeStyle = "#2a3a5a"; c.lineWidth = 3; c.beginPath(); c.moveTo(0, floor); c.lineTo(W, floor); c.stroke();
  let scroll = 0;
  let j: Record<string, number[]>;
  const x0 = W / 2 - 10;
  let devOnBody = true, devPos: number[] | null = null;
  if (type === "walk" || type === "jog") {
    const ph = u * 2 * Math.PI * (type === "jog" ? 1.3 : 0.85);
    j = ground(joints(x0, 0, walkP(ph, type === "jog" ? 0.6 : 0.36), s), floor); scroll = u * (type === "jog" ? 160 : 90);
  } else if (type === "dizzy") {
    const sway = 0.07 * Math.sin(t * 1.6);
    const pz = opts.press ? P({ torso: 0.04 + sway, head: 0.15, uaF: 0.35, laF: -1.95 }) : P({ torso: 0.08 + sway, head: 0.25 + sway, uaF: -2.7, laF: -1.9 });
    j = ground(joints(x0, 0, pz, s), floor);
  } else if (type === "jump") {
    if (u < 0.35) j = ground(joints(x0, 0, mixP(P(), CROUCH, sm(u / 0.35)), s), floor);
    else if (u < 0.95) {
      const f = (u - 0.35) / 0.6; const air = P({ torso: 0.05, thF: 0.2, shF: -0.3, thB: -0.1, shB: -0.5, uaF: 2.6, uaB: 2.4 });
      const jj = ground(joints(x0, 0, mixP(CROUCH, air, sm(f * 2)), s), floor); const hgt = 120 * 4 * f * (1 - f);
      j = {}; for (const k in jj) j[k] = [jj[k][0], jj[k][1] - hgt];
    } else { const d = u - 0.95; j = ground(joints(x0, 0, mixP(CROUCH, walkP(d * 8, 0.6), sm(d / 0.4)), s), floor); scroll = Math.max(0, d) * 160; }
  } else if (type === "fall_forward" || type === "fall_backward_flat") {
    const back = type === "fall_backward_flat";
    const tS = back ? 0.3 : 0.5, tI = back ? 0.75 : 0.95;
    if (u < tS) j = ground(joints(x0 - 20, 0, mixP(walkP(u * 5), STUMBLE, sm(u / tS)), s), floor);
    else {
      const f = sm((u - tS) / (tI - tS));
      let pz = mixP(STUMBLE, BRACE, f); if (u > tI) pz = mixP(BRACE, LIE, sm((u - tI) / 0.2));
      const base = ground(joints(x0 - 20, 0, STUMBLE, s), floor);
      let jj = joints(x0 - 20, base.hip[1], pz, s);
      const r = (back ? -1 : 1) * (0.18 + 1.32 * Math.min(1, (u - tS) / (tI - tS)) ** 2.2);
      jj = rot(jj, jj.ftf, r); j = u > tI - 0.02 ? snap(jj, floor) : jj;
    }
  } else if (type === "sit_hard") {
    const f = sm(u / 0.5); const pz = mixP(P(), SIT, f);
    c.fillStyle = "#1c2a46"; c.fillRect(x0 - 70, floor - 60, 70, 10); c.fillRect(x0 - 70, floor - 60, 8, 60); c.fillRect(x0 - 10, floor - 60, 8, 60); c.fillRect(x0 - 74, floor - 130, 8, 80);
    const jj = joints(x0 - 34, floor - 64 - (1 - f) * 40, pz, s); j = jj;
  } else if (type === "drop_device") {
    j = ground(joints(x0 - 40, 0, P({ uaF: 1.1, laF: 0.2 }), s), floor);
    devOnBody = false;
    c.fillStyle = "#1c2a46"; c.fillRect(x0 + 30, floor - 58, 100, 10); c.fillRect(x0 + 40, floor - 48, 8, 48); c.fillRect(x0 + 112, floor - 48, 8, 48);
    const hy = j.haf[1], tableY = floor - 64;
    const f = Math.max(0, Math.min(1, (u - 0.2) / 0.35));
    devPos = u < 0.2 ? [j.haf[0] + 6, hy] : [j.haf[0] + 6 + f * 40, hy + (tableY - hy) * f * f];
  } else if (type === "shake") {
    const sh = Math.sin(t * 30) * 0.6;
    j = ground(joints(x0, 0, P({ uaF: 1.6 + sh, laF: -0.6, uaB: -0.1 }), s), floor);
    devOnBody = false; devPos = j.haf;
  } else if (type === "manual") {
    j = ground(joints(x0, 0, P({ uaF: opts.press ? 0.35 : 0.1, laF: opts.press ? -1.95 : -0.15 }), s), floor);
  } else {
    j = ground(joints(x0, 0, P({ uaF: opts.press ? 0.35 : 0.1, laF: opts.press ? -1.95 : -0.15 }), s), floor);
  }
  // floor marks
  c.strokeStyle = "#16223a"; c.lineWidth = 2;
  for (let k = 0; k < 12; k++) { const xx = ((k * 40 - scroll) % (W + 40) + W + 40) % (W + 40) - 20; c.beginPath(); c.moveTo(xx, floor + 6); c.lineTo(xx - 14, H); c.stroke(); }
  const col = "#d6deec", dark = "#7b869a";
  const limb = (pts: string[], cc: string, w: number) => { c.strokeStyle = cc; c.lineWidth = w * s; c.lineCap = "round"; c.lineJoin = "round"; c.beginPath(); c.moveTo(j[pts[0]][0], j[pts[0]][1]); for (const p of pts.slice(1)) c.lineTo(j[p][0], j[p][1]); c.stroke(); };
  limb(["hip", "knb", "ftb", "tob"], dark, 17); limb(["sh", "elb", "hab"], dark, 14);
  limb(["hip", "sh"], col, 27);
  c.fillStyle = col; c.beginPath(); c.arc(j.head[0], j.head[1], 13.5 * s, 0, 7); c.fill();
  limb(["sh", "head"], col, 10);
  c.beginPath(); c.arc(j.head[0], j.head[1], 13.5 * s, 0, 7); c.fill();
  limb(["hip", "knf", "ftf", "tof"], col, 18); limb(["sh", "elf", "haf"], col, 15);
  const dc = opts.fall ? "#ff4757" : opts.press ? "#ffb020" : "#2de2c8";
  const dp = devOnBody ? [j.hip[0] + (j.sh[0] - j.hip[0]) * 0.08, j.hip[1] + (j.sh[1] - j.hip[1]) * 0.08] : devPos!;
  const g = c.createRadialGradient(dp[0], dp[1], 2, dp[0], dp[1], 40); g.addColorStop(0, dc + "88"); g.addColorStop(1, dc + "00");
  c.fillStyle = g; c.beginPath(); c.arc(dp[0], dp[1], 40, 0, 7); c.fill();
  c.fillStyle = "#0b1220"; c.strokeStyle = dc; c.lineWidth = 2.4; c.beginPath(); c.roundRect(dp[0] - 11, dp[1] - 8, 22, 16, 4); c.fill(); c.stroke();
  if (opts.buzz) for (let k = 0; k < 3; k++) { const ph = ((t * 1.6 + k / 3) % 1); c.strokeStyle = `rgba(255,71,87,${1 - ph})`; c.lineWidth = 2; c.beginPath(); c.arc(dp[0], dp[1], 14 + ph * 40, 0, 7); c.stroke(); }
}
