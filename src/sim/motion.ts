/**
 * Physical motion models for the wearer. Each returns the acceleration the
 * MPU6050 would physically experience (in g, gravity included, sensor frame).
 * Sensor frame on the belt: +z = up when standing, +x = forward, +y = left.
 */
import type { Vec3 } from "../firmware/devices";

export type Orientation = "upright" | "lying_front" | "lying_back" | "lying_side" | "sitting" | "flat_table";

export const GRAVITY: Record<Orientation, Vec3> = {
  upright: { x: 0, y: 0, z: 1 },
  sitting: { x: 0.34, y: 0, z: 0.94 },
  lying_front: { x: 1, y: 0, z: 0 },
  lying_back: { x: -1, y: 0, z: 0 },
  lying_side: { x: 0, y: 1, z: 0 },
  flat_table: { x: 0, y: 0, z: 1 },
};

export type MotionType =
  | "still" | "walk" | "jog" | "dizzy" | "jump" | "fall_forward" | "fall_backward_flat"
  | "sit_hard" | "drop_device" | "shake" | "keys";

export interface Segment {
  type: MotionType;
  t0: number; // seconds from scenario start
  dur: number;
  orient?: Orientation;
  /** for "keys": piecewise-constant keyframes (seconds relative to scenario start, g units) */
  keys?: { t: number; x: number; y: number; z: number }[];
}

const gauss = (x: number, w: number) => Math.exp(-(x * x) / (2 * w * w));
const lerpV = (a: Vec3, b: Vec3, u: number): Vec3 => ({ x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u, z: a.z + (b.z - a.z) * u });
const add = (a: Vec3, b: Vec3): Vec3 => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z });
const scl = (a: Vec3, k: number): Vec3 => ({ x: a.x * k, y: a.y * k, z: a.z * k });
const clamp01 = (u: number) => Math.max(0, Math.min(1, u));
const smooth = (u: number) => { u = clamp01(u); return u * u * (3 - 2 * u); };

function noise(t: number, seed: number) {
  return Math.sin(t * 12.9898 + seed) * 0.5 + Math.sin(t * 7.233 + seed * 2.1) * 0.3 + Math.sin(t * 23.1 + seed * 0.7) * 0.2;
}

/** impact shape: sharp spike + damped ringing */
function impact(dt: number, peak: Vec3): Vec3 {
  if (dt < -0.03) return { x: 0, y: 0, z: 0 };
  const env = dt < 0 ? gauss(dt, 0.012) : Math.exp(-dt / 0.045) * (1 + 0.25 * Math.sin(dt * 90));
  return scl(peak, env);
}

/** acceleration (g) at local time u seconds inside a segment */
export function segmentAccel(seg: Segment, u: number): Vec3 {
  const o = GRAVITY[seg.orient ?? "upright"];
  switch (seg.type) {
    case "still":
      return add(o, { x: 0.004 * noise(u, 1), y: 0.004 * noise(u, 2), z: 0.004 * noise(u, 3) });
    case "dizzy":
      return add(GRAVITY.upright, { x: 0.07 * Math.sin(u * 2.1), y: 0.06 * Math.sin(u * 1.3 + 1), z: 0.04 * Math.sin(u * 2.7) });
    case "walk": {
      const w = 2 * Math.PI * 1.8 * u;
      return { x: 0.12 * Math.sin(w / 2) + 0.02 * noise(u, 4), y: 0.07 * Math.sin(w / 2 + 1), z: 1 + 0.22 * Math.sin(w) + 0.06 * Math.sin(2 * w + 1) };
    }
    case "jog": {
      const w = 2 * Math.PI * 2.6 * u;
      return { x: 0.25 * Math.sin(w / 2), y: 0.15 * Math.sin(w / 2 + 1), z: 1 + 0.65 * Math.sin(w) };
    }
    case "jump": {
      // crouch 0.35 s, push 0.2 s, flight 0.4 s, landing, then keeps jogging
      if (u < 0.35) return { x: 0.05, y: 0, z: 1 - 0.35 * Math.sin((u / 0.35) * Math.PI) };
      if (u < 0.55) return { x: 0.2, y: 0, z: 1.8 };
      if (u < 0.95) return { x: 0.02, y: 0.01, z: 0.04 };
      const d = u - 0.95;
      const land = impact(d, { x: 1.6, y: 0.8, z: 1.5 });
      const after = d > 0.15 ? segmentAccel({ type: "jog", t0: 0, dur: 9 }, d) : GRAVITY.upright;
      return add(after, land);
    }
    case "fall_forward": {
      // stumble 0.5 s, free fall 0.45 s, impact, lying on the front
      if (u < 0.5) return add(GRAVITY.upright, { x: 0.45 * noise(u * 1.7, 3), y: 0.3 * noise(u, 5), z: 0.35 * noise(u * 1.3, 6) });
      if (u < 0.95) { const k = smooth((u - 0.5) / 0.45); return scl(lerpV(GRAVITY.upright, GRAVITY.lying_front, k), 1 - 0.8 * k); }
      const d = u - 0.95;
      return add(GRAVITY.lying_front, add(impact(d, { x: 2.1, y: 0.7, z: 2.4 }), { x: 0.003 * noise(u, 7), y: 0, z: 0 }));
    }
    case "fall_backward_flat": {
      // slip, free fall, impact almost entirely on ONE axis (flat on the back)
      if (u < 0.3) return add(GRAVITY.upright, { x: -0.3 * Math.sin(u * 20), y: 0, z: 0.2 * noise(u, 8) });
      if (u < 0.75) { const k = smooth((u - 0.3) / 0.45); return scl(lerpV(GRAVITY.upright, GRAVITY.lying_back, k), 1 - 0.85 * k); }
      const d = u - 0.75;
      return add(GRAVITY.lying_back, impact(d, { x: -3.2, y: 0.25, z: 0.3 }));
    }
    case "sit_hard": {
      if (u < 0.4) return { x: 0.15, y: 0, z: 1 - 0.4 * smooth(u / 0.4) };
      const d = u - 0.45;
      return add(lerpV(GRAVITY.upright, GRAVITY.sitting, smooth((u - 0.4) / 0.2)), impact(d, { x: 1.6, y: 0.4, z: 1.7 }));
    }
    case "drop_device": {
      if (u < 0.2) return add(GRAVITY.upright, { x: 0.2 * noise(u, 9), y: 0, z: 0 });
      if (u < 0.55) return { x: 0.02, y: 0.01, z: 0.03 };
      const d = u - 0.55;
      return add(GRAVITY.flat_table, impact(d, { x: 2.2, y: 1.6, z: 2.6 }));
    }
    case "shake": {
      const p = (u * 4) % 1;
      const spike = gauss(p - 0.5, 0.05);
      return { x: 2.2 * spike * Math.sin(u * 31), y: 1.3 * Math.sin(u * 17), z: 1 + 1.6 * spike + 0.6 * Math.sin(u * 23) };
    }
    case "keys": {
      const ks = seg.keys ?? [];
      let cur = { x: 0, y: 0, z: 1 };
      for (const k of ks) { if (k.t - seg.t0 <= u) cur = k; else break; }
      return { x: cur.x, y: cur.y, z: cur.z };
    }
  }
}

export function motionAccel(segs: Segment[], tSec: number): Vec3 {
  let active: Segment | undefined;
  for (const s of segs) if (tSec >= s.t0 && tSec < s.t0 + s.dur) active = s;
  if (!active) {
    // hold the end state of the last finished segment
    let last: Segment | undefined;
    for (const s of segs) if (tSec >= s.t0 + s.dur) last = s;
    if (!last) return { ...GRAVITY.upright };
    return segmentAccel(last, last.dur);
  }
  return segmentAccel(active, tSec - active.t0);
}

/** which body pose the wearer animation should show */
export function poseFor(segs: Segment[], tSec: number): { type: MotionType; u: number; orient: Orientation } {
  let active: Segment | undefined;
  for (const s of segs) if (tSec >= s.t0) active = s;
  if (!active) return { type: "still", u: 0, orient: "upright" };
  return { type: active.type, u: Math.min(tSec - active.t0, active.dur), orient: active.orient ?? "upright" };
}
