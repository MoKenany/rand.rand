import { FONT5X7 } from "./font5x7";

export const STANDARD_GRAVITY = 9.80665; // SENSORS_GRAVITY_STANDARD used by Adafruit_Sensor

export interface Vec3 { x: number; y: number; z: number }

/** Accelerometer full-scale ranges supported by the MPU6050 (in g). */
export type AccelRange = 2 | 4 | 8 | 16;

/**
 * Virtual MPU6050 (as seen through Adafruit_MPU6050::getEvent()).
 * The physical acceleration (m/s², gravity included) is quantised to 16-bit
 * raw counts for the selected range, so values beyond the range saturate –
 * exactly like the real chip.
 */
export class MPU6050 {
  address = 0x68;
  range: AccelRange = 2; // power-on default; the sketch never changes it
  noise = 0.02; // m/s² rms
  started = false;
  last: Vec3 = { x: 0, y: 0, z: STANDARD_GRAVITY };
  lastRaw: Vec3 = { x: 0, y: 0, z: 0 };
  saturated = false;
  private seed = 12345;

  begin(): boolean { this.started = true; return true; }

  private rnd(): number {
    // deterministic gaussian-ish noise (xorshift + CLT)
    let s = 0;
    for (let i = 0; i < 3; i++) {
      this.seed ^= this.seed << 13; this.seed ^= this.seed >>> 17; this.seed ^= this.seed << 5;
      s += ((this.seed >>> 0) / 4294967296) - 0.5;
    }
    return s * 2;
  }

  /** returns acceleration in m/s² after range saturation and 16-bit quantisation */
  read(phys: Vec3): Vec3 {
    const lsbPerG = 32768 / this.range;
    let sat = false;
    const q = (v: number) => {
      let raw = Math.round(((v + this.rnd() * this.noise) / STANDARD_GRAVITY) * lsbPerG);
      if (raw > 32767) { raw = 32767; sat = true; }
      if (raw < -32768) { raw = -32768; sat = true; }
      return raw;
    };
    const raw = { x: q(phys.x), y: q(phys.y), z: q(phys.z) };
    this.lastRaw = raw;
    this.saturated = sat;
    this.last = {
      x: (raw.x / lsbPerG) * STANDARD_GRAVITY,
      y: (raw.y / lsbPerG) * STANDARD_GRAVITY,
      z: (raw.z / lsbPerG) * STANDARD_GRAVITY,
    };
    return this.last;
  }
}

/** Virtual SSD1306 128x64 with the Adafruit_GFX classic-font text renderer. */
export class SSD1306 {
  readonly width = 128;
  readonly height = 64;
  address = 0x3c;
  buffer = new Uint8Array(128 * 64); // RAM frame buffer (what the sketch draws)
  glass = new Uint8Array(128 * 64); // what is actually visible (after display())
  started = false;
  frames = 0;
  private cx = 0; private cy = 0; private size = 1; private color = 1;

  begin(): boolean { this.started = true; this.buffer.fill(0); this.glass.fill(0); return true; }
  clearDisplay() { this.buffer.fill(0); }
  setTextSize(s: number) { this.size = Math.max(1, s | 0); }
  setTextColor(c: number) { this.color = c; }
  setCursor(x: number, y: number) { this.cx = x; this.cy = y; }

  private px(x: number, y: number, on: number) {
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return;
    this.buffer[y * this.width + x] = on;
  }

  private drawChar(x: number, y: number, ch: string) {
    const code = ch.charCodeAt(0);
    if (code < 32 || code > 126) return;
    const base = (code - 32) * 5;
    for (let col = 0; col < 5; col++) {
      const bits = FONT5X7[base + col];
      for (let row = 0; row < 8; row++) {
        if (bits & (1 << row)) {
          for (let sx = 0; sx < this.size; sx++)
            for (let sy = 0; sy < this.size; sy++) this.px(x + col * this.size + sx, y + row * this.size + sy, this.color);
        }
      }
    }
  }

  print(text: string) {
    for (const ch of text) {
      if (ch === "\n") { this.cx = 0; this.cy += 8 * this.size; continue; }
      if (this.cx + 6 * this.size > this.width) { this.cx = 0; this.cy += 8 * this.size; } // wrap like GFX
      this.drawChar(this.cx, this.cy, ch);
      this.cx += 6 * this.size;
    }
  }

  display() { this.glass.set(this.buffer); this.frames++; }

  /** text currently visible (best-effort, for tests/UI) */
  visibleText = "";
}

/** Passive piezo buzzer driven by tone()/noTone(). */
export class Buzzer {
  freq = 0;
  get on() { return this.freq > 0; }
}

/** 4-leg tactile switch between GPIO 4 and GND. */
export class PushButton {
  pressed = false;
}
