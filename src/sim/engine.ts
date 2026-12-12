import { Board, SerialLine } from "../firmware/board";
import { program, newState, SketchState, Step } from "../firmware/sketch";
import type { AccelRange, Vec3 } from "../firmware/devices";
import { motionAccel, Segment } from "./motion";
import type { Scenario, Press, Expectation } from "./scenarios";

const G = 9.80665;

export interface Sample { t: number; x: number; y: number; z: number; mag: number; fall: boolean; buzz: boolean; btn: boolean; sat: boolean }
export interface Marker { t: number; kind: SerialLine["kind"]; text: string }

export type InputMode = "scenario" | "manual";

/** Manual (sandbox) input: a base vector plus queued one-shot motions. */
export interface ManualInput {
  base: Vec3; // g
  events: { t0: number; seg: Segment }[];
  buttonDown: boolean;
}

export class Simulation {
  board!: Board;
  state!: SketchState;
  private gen!: Generator<Step, void, void>;
  timeUs = 0;
  currentLine = 0;
  lineHeat = new Map<number, number>(); // line -> last time (ms) executed
  samples: Sample[] = [];
  markers: Marker[] = [];
  mode: InputMode = "scenario";
  scenario: Scenario | null = null;
  manual: ManualInput = { base: { x: 0, y: 0, z: 1 }, events: [], buttonDown: false };
  range: AccelRange = 2;
  noise = 0.02;
  private lastSampleUs = -1e9;
  onSerial?: (l: SerialLine) => void;
  /** recorder of manual inputs */
  recording: { t: number; kind: "accel" | "btn"; v: any }[] | null = null;
  /** button pressed from the UI (3D click / big button) — works in every mode */
  uiButton = false;
  /** manual base vector to apply when an injected motion finishes */
  pendingBase: { t: number; v: Vec3 } | null = null;

  constructor() { this.reset(); }

  reset() {
    this.board = new Board();
    this.board.mpu.range = this.range;
    this.board.mpu.noise = this.noise;
    this.board.accelSource = (tMs) => this.physAccel(tMs / 1000);
    this.board.onSerial = (l) => {
      if (l.kind !== "status" && l.kind !== "info") this.markers.push({ t: l.t / 1000, kind: l.kind, text: l.text });
      this.onSerial?.(l);
    };
    this.state = newState();
    this.gen = program(this.board, this.state);
    this.timeUs = 0;
    this.currentLine = 0;
    this.lineHeat.clear();
    this.samples = [];
    this.markers = [];
    this.lastSampleUs = -1e9;
    this.manual.events = [];
    this.pendingBase = null;
  }

  setRange(r: AccelRange) { this.range = r; this.board.mpu.range = r; }

  loadScenario(s: Scenario | null) {
    this.scenario = s;
    this.mode = s ? "scenario" : "manual";
    this.reset();
  }

  /** physical acceleration in m/s² at simulation time t (s) */
  physAccel(t: number): Vec3 {
    let g: Vec3;
    if (this.mode === "scenario" && this.scenario) {
      g = motionAccel(this.scenario.motion, t);
    } else {
      g = { ...this.manual.base };
      for (const e of this.manual.events) {
        if (t >= e.t0 && t < e.t0 + e.seg.dur) {
          g = motionAccel([{ ...e.seg, t0: e.t0 }], t);
        }
      }
    }
    return { x: g.x * G, y: g.y * G, z: g.z * G };
  }

  buttonDownAt(t: number): boolean {
    if (this.mode === "scenario" && this.scenario) {
      return this.uiButton || this.scenario.presses.some((p: Press) => t >= p.t && t < p.t + p.hold);
    }
    return this.uiButton || this.manual.buttonDown;
  }

  get t(): number { return this.timeUs / 1e6; }

  /** advance the virtual clock to `targetSec`, executing firmware steps */
  advanceTo(targetSec: number) {
    const target = targetSec * 1e6;
    let guard = 0;
    while (this.timeUs < target && guard++ < 200000) {
      if (this.pendingBase && this.timeUs / 1e6 >= this.pendingBase.t) { this.manual.base = this.pendingBase.v; this.pendingBase = null; }
      // inputs are sampled continuously (button can change mid-step for long delays)
      this.board.button.pressed = this.buttonDownAt(this.timeUs / 1e6);
      this.board.timeUs = this.timeUs;
      const r = this.gen.next();
      if (r.done) break;
      const st = r.value;
      this.currentLine = st.line;
      this.lineHeat.set(st.line, this.timeUs / 1000);
      // long blocking steps (delay) are split so the UI/plots keep flowing
      const endUs = this.timeUs + st.us;
      if (st.us > 5000) {
        while (this.timeUs < endUs) {
          this.timeUs = Math.min(endUs, this.timeUs + 5000);
          this.sample(true);
        }
      } else {
        this.timeUs = endUs;
        this.sample(false);
      }
    }
    this.board.timeUs = this.timeUs;
  }

  /** record plot samples every 10 ms (sensor as the firmware would read it) */
  private sample(blocking: boolean) {
    if (this.timeUs - this.lastSampleUs < 10000) return;
    this.lastSampleUs = this.timeUs;
    const t = this.timeUs / 1e6;
    const a = blocking ? this.board.mpu.read(this.physAccel(t)) : this.board.mpu.last;
    const mag = Math.hypot(a.x, a.y, a.z) / 9.81;
    this.samples.push({ t, x: a.x / G, y: a.y / G, z: a.z / G, mag, fall: this.state.fall, buzz: this.board.buzzer.on,
      btn: this.board.button.pressed, sat: this.board.mpu.saturated });
    if (this.samples.length > 60000) this.samples.splice(0, 10000);
  }
}

export interface RunResult { pass: boolean; finalFall: boolean; serial: string[]; problems: string[]; expectation: Expectation }

export function expectationFor(s: Scenario, range: AccelRange): Expectation {
  return s.expectByRange?.[range] ?? s.expect;
}

/** run a scenario headless and compare with its expectation */
export function runScenario(s: Scenario, range: AccelRange = 2): RunResult {
  const sim = new Simulation();
  sim.range = range;
  sim.loadScenario(s);
  sim.advanceTo(s.duration);
  const serial = sim.board.serial.map((l) => l.text);
  const exp = expectationFor(s, range);
  const problems: string[] = [];
  if (sim.state.fall !== exp.finalFall) problems.push(`final state ${sim.state.fall ? "FALL" : "NORMAL"}, expected ${exp.finalFall ? "FALL" : "NORMAL"}`);
  for (const inc of exp.includes ?? []) if (!serial.some((x) => x.includes(inc))) problems.push(`missing "${inc}"`);
  for (const exc of exp.excludes ?? []) if (serial.some((x) => x.includes(exc))) problems.push(`unexpected "${exc}"`);
  return { pass: problems.length === 0, finalFall: sim.state.fall, serial, problems, expectation: exp };
}
