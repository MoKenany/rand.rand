import { MPU6050, SSD1306, Buzzer, PushButton, Vec3 } from "./devices";

export const HIGH = 1, LOW = 0;
export type PinMode = "INPUT" | "OUTPUT" | "INPUT_PULLUP";

export interface SerialLine { t: number; text: string; kind: SerialKind }
export type SerialKind = "status" | "info" | "hit" | "check" | "fall" | "manual" | "stop" | "ok" | "press" | "ignored";

export function classifyLine(text: string): SerialKind {
  if (text.startsWith("Acc: ")) return "status";
  if (text.startsWith("Strong hit")) return "hit";
  if (text.startsWith("Acc after")) return "check";
  if (text.startsWith(">>> AUTO FALL")) return "fall";
  if (text.startsWith(">>> MANUAL FALL")) return "manual";
  if (text.startsWith(">>> ALARM STOPPED")) return "stop";
  if (text.startsWith("Device still moving")) return "ok";
  if (text.startsWith("Button press")) return "press";
  if (text.startsWith("Single press")) return "ignored";
  return "info";
}

/** Arduino.print(float) prints 2 decimals */
export function arduinoFloat(v: number): string {
  if (!isFinite(v)) return isNaN(v) ? "nan" : "inf";
  return v.toFixed(2);
}

/**
 * Virtual ESP32 DevKitC with everything the sketch touches:
 * GPIO, tone, serial, the two I²C buses and the attached devices.
 */
export class Board {
  timeUs = 0;
  readonly mpu = new MPU6050();
  readonly oled = new SSD1306();
  readonly buzzer = new Buzzer();
  readonly button = new PushButton();
  pinModes = new Map<number, PinMode>();
  serialOpen = false;
  baud = 0;
  serial: SerialLine[] = [];
  private lineBuf = "";
  i2c = [
    { name: "Wire", sda: -1, scl: -1, started: false, bytes: 0, lastUs: -1e12 },
    { name: "Wire1", sda: -1, scl: -1, started: false, bytes: 0, lastUs: -1e12 },
  ];
  /** physical acceleration source (m/s²); set by the simulation */
  accelSource: (tMs: number) => Vec3 = () => ({ x: 0, y: 0, z: 9.80665 });
  onSerial?: (l: SerialLine) => void;

  millis(): number { return Math.floor(this.timeUs / 1000); }
  pinMode(pin: number, mode: PinMode) { this.pinModes.set(pin, mode); }

  digitalRead(pin: number): number {
    if (pin === 4) {
      const mode = this.pinModes.get(4);
      if (this.button.pressed) return LOW; // button shorts GPIO4 to GND
      return mode === "INPUT_PULLUP" ? HIGH : LOW; // floating input would be undefined
    }
    return LOW;
  }

  tone(pin: number, f: number) { if (pin === 23) this.buzzer.freq = f; }
  noTone(pin: number) { if (pin === 23) this.buzzer.freq = 0; }

  serialBegin(baud: number) { this.serialOpen = true; this.baud = baud; }
  print(s: string) { if (this.serialOpen) this.lineBuf += s; }
  println(s = "") {
    if (!this.serialOpen) return;
    const text = this.lineBuf + s;
    this.lineBuf = "";
    const l: SerialLine = { t: this.timeUs / 1000, text, kind: classifyLine(text) };
    this.serial.push(l);
    if (this.serial.length > 5000) this.serial.splice(0, 1000);
    this.onSerial?.(l);
  }

  wireBegin(bus: 0 | 1, sda: number, scl: number) {
    this.i2c[bus].sda = sda; this.i2c[bus].scl = scl; this.i2c[bus].started = true;
  }
  i2cTx(bus: 0 | 1, bytes: number) { this.i2c[bus].bytes += bytes; this.i2c[bus].lastUs = this.timeUs; }

  readAccel() {
    const phys = this.accelSource(this.timeUs / 1000);
    return this.mpu.read(phys);
  }
}
