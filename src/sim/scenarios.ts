import type { Segment } from "./motion";
import type { AccelRange } from "../firmware/devices";

export interface Press { t: number; hold: number }

export interface Expectation {
  finalFall: boolean;
  includes?: string[];
  excludes?: string[];
}

export interface Scenario {
  id: string;
  title: string;
  icon: string;
  category: "core" | "edge" | "custom";
  description: string;
  duration: number; // seconds of simulated time
  motion: Segment[];
  presses: Press[];
  /** expected firmware behaviour for each accelerometer range (default = as-is firmware, ±2 g) */
  expect: Expectation;
  expectByRange?: Partial<Record<AccelRange, Expectation>>;
  verdict?: string; // short engineering note shown in the UI
}

const P = (t: number, hold = 0.12): Press => ({ t, hold });

export const SCENARIOS: Scenario[] = [
  {
    id: "walk", title: "Normal walking", icon: "🚶", category: "core",
    description: "Steady walking. |a| oscillates around 1 g and never reaches the 2.5 g impact threshold.",
    duration: 8, presses: [],
    motion: [{ type: "still", t0: 0, dur: 1 }, { type: "walk", t0: 1, dur: 7 }],
    expect: { finalFall: false, excludes: ["Strong hit"] },
    verdict: "No impact → stays Normal.",
  },
  {
    id: "jump", title: "Jump (no false alarm)", icon: "🦘", category: "core",
    description: "The landing produces a spike above 2.5 g, but one second later the person is still moving, so the stillness check rejects it.",
    duration: 7, presses: [],
    motion: [{ type: "still", t0: 0, dur: 1.5 }, { type: "jump", t0: 1.5, dur: 5.5 }],
    expect: { finalFall: false, includes: ["Strong hit detected", "Device still moving, not a fall"], excludes: [">>> AUTO FALL"] },
    verdict: "Impact + motion afterwards → not a fall.",
  },
  {
    id: "fall", title: "Real fall (forward)", icon: "🤕", category: "core",
    description: "Stumble, free fall, a multi-axis impact, then lying still. Both checks pass → automatic alarm.",
    duration: 8, presses: [],
    motion: [{ type: "walk", t0: 0, dur: 2.5 }, { type: "fall_forward", t0: 2.5, dur: 5.5 }],
    expect: { finalFall: true, includes: ["Strong hit detected", ">>> AUTO FALL detected"] },
    verdict: "Impact > 2.5 g, then ≈ 1 g → FALL.",
  },
  {
    id: "sos", title: "Manual SOS (2 presses)", icon: "🆘", category: "core",
    description: "The wearer feels dizzy and presses the button twice. 600 ms after the last press the firmware counts 2 → manual alarm.",
    duration: 6, presses: [P(2.0), P(2.45)],
    motion: [{ type: "dizzy", t0: 0, dur: 6 }],
    expect: { finalFall: true, includes: ["Button press #2", ">>> MANUAL FALL (2 presses)"] },
    verdict: "2 presses → FALL.",
  },
  {
    id: "cancel", title: "Cancel alarm (3 presses)", icon: "✅", category: "core",
    description: "Alarm raised with two presses, then help arrives and presses three times to stop it.",
    duration: 8, presses: [P(1.0), P(1.45), P(4.5), P(4.9), P(5.3)],
    motion: [{ type: "dizzy", t0: 0, dur: 8 }],
    expect: { finalFall: false, includes: [">>> MANUAL FALL (2 presses)", ">>> ALARM STOPPED (3 presses)"] },
    verdict: "≥ 3 presses → back to Normal.",
  },
  {
    id: "single", title: "Accidental single press", icon: "👆", category: "core",
    description: "One short press is ignored, so a random touch never raises or cancels an alarm.",
    duration: 4, presses: [P(1.5)],
    motion: [{ type: "still", t0: 0, dur: 4 }],
    expect: { finalFall: false, includes: ["Button press #1", "Single press, ignored"] },
    verdict: "1 press → ignored.",
  },
  {
    id: "flatfall", title: "Hard fall flat on the back", icon: "⚠️", category: "edge",
    description: "The impact lands almost entirely on ONE axis (≈3.2 g). With the MPU6050's default ±2 g range that axis saturates at 2 g, |a| stays below 2.5 g and the fall is MISSED. Switch the range to ±8 g to see it detected.",
    duration: 7, presses: [],
    motion: [{ type: "walk", t0: 0, dur: 2 }, { type: "fall_backward_flat", t0: 2, dur: 5 }],
    expect: { finalFall: false, excludes: ["Strong hit"] },
    expectByRange: {
      4: { finalFall: true, includes: [">>> AUTO FALL detected"] },
      8: { finalFall: true, includes: [">>> AUTO FALL detected"] },
      16: { finalFall: true, includes: [">>> AUTO FALL detected"] },
    },
    verdict: "Missed at ±2 g (saturation) · detected at ±8 g.",
  },
  {
    id: "sit", title: "Sitting down hard", icon: "🪑", category: "edge",
    description: "Dropping heavily onto a chair gives a spike above 2.5 g followed by stillness – the firmware cannot tell it from a fall.",
    duration: 6, presses: [],
    motion: [{ type: "still", t0: 0, dur: 1.5 }, { type: "sit_hard", t0: 1.5, dur: 4.5 }],
    expect: { finalFall: true, includes: [">>> AUTO FALL detected"] },
    verdict: "False positive (impact + stillness).",
  },
  {
    id: "drop", title: "Device dropped on a table", icon: "📦", category: "edge",
    description: "The device is not worn: it falls, hits the table and lies still. The pattern is identical to a fall.",
    duration: 6, presses: [],
    motion: [{ type: "still", t0: 0, dur: 1.5 }, { type: "drop_device", t0: 1.5, dur: 4.5, orient: "flat_table" }],
    expect: { finalFall: true, includes: [">>> AUTO FALL detected"] },
    verdict: "False positive (device not worn).",
  },
  {
    id: "shake", title: "Vigorous shaking", icon: "🫨", category: "edge",
    description: "Repeated spikes above 2.5 g. Each one starts a 1-second check, and each check finds the device still moving.",
    duration: 6.5, presses: [],
    motion: [{ type: "still", t0: 0, dur: 1 }, { type: "shake", t0: 1, dur: 8 }],
    expect: { finalFall: false, includes: ["Device still moving, not a fall"], excludes: [">>> AUTO FALL"] },
    verdict: "Repeated checks, no alarm.",
  },
  {
    id: "hold", title: "Button held for 1 second", icon: "✋", category: "edge",
    description: "The sketch counts a press every 200 ms while the pin stays LOW, so one long press counts as ≥ 3 presses and is read as 'cancel'.",
    duration: 6, presses: [P(1.0), P(1.45), P(3.0, 1.0)],
    motion: [{ type: "still", t0: 0, dur: 6 }],
    expect: { finalFall: false, includes: [">>> MANUAL FALL (2 presses)", ">>> ALARM STOPPED (3 presses)"] },
    verdict: "Long press = many presses (no edge detection).",
  },
  {
    id: "pressdelay", title: "Press during the 1-s check", icon: "⏳", category: "edge",
    description: "Two presses made while the firmware is blocked in delay(1000) after a jump landing are never seen.",
    duration: 7, presses: [P(2.75, 0.1), P(3.05, 0.1)],
    motion: [{ type: "still", t0: 0, dur: 1.5 }, { type: "jump", t0: 1.5, dur: 5.5 }],
    expect: { finalFall: false, includes: ["Strong hit detected"], excludes: ["Button press"] },
    verdict: "Blocking delay() hides inputs.",
  },
];
