import { describe, it, expect } from "vitest";
import { SCENARIOS } from "../src/sim/scenarios";
import { runScenario, Simulation } from "../src/sim/engine";
import { Board, arduinoFloat } from "../src/firmware/board";
import { MPU6050 } from "../src/firmware/devices";

describe("virtual hardware", () => {
  it("prints floats like Arduino (2 decimals)", () => {
    expect(arduinoFloat(1)).toBe("1.00");
    expect(arduinoFloat(1.016)).toBe("1.02");
  });

  it("MPU6050 at rest reads ~1 g and saturates at the selected range", () => {
    const m = new MPU6050(); m.noise = 0;
    const r = m.read({ x: 0, y: 0, z: 9.80665 });
    expect(Math.hypot(r.x, r.y, r.z) / 9.81).toBeCloseTo(1.0, 2);
    m.range = 2;
    const s = m.read({ x: 4 * 9.80665, y: 0, z: 0 });
    expect(s.x / 9.80665).toBeLessThan(2.0001);
    expect(m.saturated).toBe(true);
    m.range = 8;
    const u = m.read({ x: 4 * 9.80665, y: 0, z: 0 });
    expect(u.x / 9.80665).toBeCloseTo(4, 2);
  });

  it("GPIO4 uses the pull-up: HIGH idle, LOW pressed", () => {
    const b = new Board(); b.pinMode(4, "INPUT_PULLUP");
    expect(b.digitalRead(4)).toBe(1);
    b.button.pressed = true;
    expect(b.digitalRead(4)).toBe(0);
  });
});

describe("firmware boot", () => {
  it("prints 'System started', shows Normal and logs status every ~500 ms", () => {
    const sim = new Simulation();
    sim.loadScenario(null);
    sim.advanceTo(3);
    const lines = sim.board.serial.map((l) => l.text);
    expect(lines[0]).toBe("System started");
    expect(sim.board.oled.visibleText).toBe("Normal");
    const status = lines.filter((l) => l.startsWith("Acc: "));
    expect(status.length).toBeGreaterThanOrEqual(4);
    expect(status[0]).toMatch(/^Acc: (0\.99|1\.00|1\.01) g \| State: Normal$/);
    expect(sim.board.i2c[0].started && sim.board.i2c[1].started).toBe(true);
  });
});

describe("saved scenarios behave as the real firmware would", () => {
  for (const s of SCENARIOS) {
    it(`${s.id}: ${s.title}`, () => {
      const r = runScenario(s, 2);
      expect(r.problems, r.serial.filter((x) => !x.startsWith("Acc: ")).join("\n")).toEqual([]);
    });
  }
  it("flat fall is detected once the range is ±8 g", () => {
    const s = SCENARIOS.find((x) => x.id === "flatfall")!;
    const r = runScenario(s, 8);
    expect(r.problems).toEqual([]);
  });
});

import { readFileSync } from "node:fs";
describe("emulator stays in sync with firmware/fall_detection.ino", () => {
  const src = readFileSync(new URL("../firmware/fall_detection.ino", import.meta.url), "utf8").replace(/\r/g, "").split("\n");
  const at = (n: number) => src[n - 1];
  it.each([
    [28, "mpu.getEvent"], [43, "mpu.begin(0x68, &Wire1)"], [53, "lastPrint > 500"], [63, "acc > 2.5 && fall == false"],
    [65, "delay(1000)"], [69, "after > 0.8 && after < 1.2"], [79, "digitalRead(buttonPin) == LOW"], [84, "delay(200)"],
    [88, "millis() - lastClick > 600"], [89, "clicks == 2"], [94, "clicks >= 3"], [106, "tone(buzzerPin, 2000)"],
  ])("line %i contains %s", (n, text) => { expect(at(n)).toContain(text); });
});
