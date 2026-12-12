/**
 * Faithful, step-by-step port of fall_detection.ino.
 *
 * The Arduino loop() is written as a JavaScript generator. Every `yield`
 * reports the source line being executed and how long it takes (µs), so the
 * simulation can advance a virtual clock — including blocking delay() calls —
 * and the GUI can highlight the line that is running.
 *
 * Timing model (ESP32, Arduino core):
 *  - MPU6050 getEvent(): 14-byte I²C burst read            ≈ 2 ms
 *  - SSD1306 display(): 1 KB frame buffer at 400 kHz        ≈ 25 ms
 *  - mpu.begin(): reset + configuration                     ≈ 100 ms
 */
import { Board, LOW, arduinoFloat } from "./board";

export interface Step { line: number; us: number }

export const T = {
  STMT: 2,
  PRINT: 60,
  MPU_READ: 2000,
  OLED_FLUSH: 25000,
  OLED_BEGIN: 30000,
  MPU_BEGIN: 100000,
};

export interface SketchState {
  fall: boolean;
  clicks: number;
  lastClick: number;
  lastPrint: number;
  acc: number;
  after: number | null;
  phase: string; // human readable: what the firmware is doing now
  delayUntil: number; // ms, when inside delay()
}

export function newState(): SketchState {
  return { fall: false, clicks: 0, lastClick: 0, lastPrint: 0, acc: 0, after: null, phase: "boot", delayUntil: 0 };
}

const L = (line: number, us = T.STMT): Step => ({ line, us });

function* showText(b: Board, text: string): Generator<Step, void, void> {
  yield L(17); b.oled.clearDisplay();
  yield L(18); b.oled.setTextSize(3);
  yield L(19); b.oled.setTextColor(1);
  yield L(20); b.oled.setCursor(10, 20);
  yield L(21, 40); b.oled.print(text);
  yield L(22, T.OLED_FLUSH); b.i2cTx(0, 1025); b.oled.display(); b.oled.visibleText = text;
}

function* getAcc(b: Board): Generator<Step, number, void> {
  yield L(27);
  yield L(28, T.MPU_READ);
  const a = b.readAccel(); b.i2cTx(1, 15);
  yield L(29, 6);
  return Math.sqrt(a.x * a.x + a.y * a.y + a.z * a.z) / 9.81;
}

export function* program(b: Board, s: SketchState): Generator<Step, void, void> {
  // ---------------- setup()
  s.phase = "setup";
  yield L(35, 100); b.serialBegin(115200);
  yield L(36); b.pinMode(23, "OUTPUT");
  yield L(37); b.pinMode(4, "INPUT_PULLUP");
  yield L(39, 50); b.wireBegin(0, 21, 22);
  yield L(40, 50); b.wireBegin(1, 18, 19);
  yield L(42, T.OLED_BEGIN); b.oled.begin(); b.i2cTx(0, 30);
  yield L(43, T.MPU_BEGIN); b.mpu.begin(); b.i2cTx(1, 12);
  yield L(45); yield* showText(b, "Normal");
  yield L(46, T.PRINT); b.println("System started");

  // ---------------- loop()
  for (;;) {
    s.phase = "reading sensor";
    yield L(50);
    s.acc = yield* getAcc(b);

    yield L(53);
    if (b.millis() - s.lastPrint > 500) {
      yield L(54); s.lastPrint = b.millis();
      yield L(55, T.PRINT); b.print("Acc: ");
      yield L(56, T.PRINT); b.print(arduinoFloat(s.acc));
      yield L(57, T.PRINT); b.print(" g | State: ");
      yield L(58);
      if (s.fall) { yield L(58, T.PRINT); b.println("Fall"); }
      else { yield L(59, T.PRINT); b.println("Normal"); }
    }

    yield L(63);
    if (s.acc > 2.5 && s.fall === false) {
      s.phase = "impact! checking";
      yield L(64, T.PRINT); b.println("Strong hit detected, checking...");
      s.phase = "delay(1000)";
      s.delayUntil = b.millis() + 1000;
      yield L(65, 1_000_000);
      s.delayUntil = 0;
      yield L(66);
      s.phase = "second reading";
      const after = yield* getAcc(b);
      s.after = after;
      yield L(67, T.PRINT); b.print("Acc after 1 s: ");
      yield L(68, T.PRINT); b.println(arduinoFloat(after));
      yield L(69);
      if (after > 0.8 && after < 1.2) {
        yield L(70); s.fall = true;
        yield L(71); yield* showText(b, "Fall");
        yield L(72, T.PRINT); b.println(">>> AUTO FALL detected");
      } else {
        yield L(74, T.PRINT); b.println("Device still moving, not a fall");
      }
    }

    yield L(79);
    if (b.digitalRead(4) === LOW) {
      s.phase = "button pressed";
      yield L(80); s.clicks = s.clicks + 1;
      yield L(81); s.lastClick = b.millis();
      yield L(82, T.PRINT); b.print("Button press #");
      yield L(83, T.PRINT); b.println(String(s.clicks));
      s.phase = "debounce delay(200)";
      s.delayUntil = b.millis() + 200;
      yield L(84, 200_000);
      s.delayUntil = 0;
    }

    yield L(88);
    if (s.clicks > 0 && b.millis() - s.lastClick > 600) {
      s.phase = "deciding presses";
      yield L(89);
      if (s.clicks === 2) {
        yield L(90); s.fall = true;
        yield L(91); yield* showText(b, "Fall");
        yield L(92, T.PRINT); b.println(">>> MANUAL FALL (2 presses)");
      } else {
        yield L(94);
        if (s.clicks >= 3) {
          yield L(95); s.fall = false;
          yield L(96); yield* showText(b, "Normal");
          yield L(97, T.PRINT); b.println(">>> ALARM STOPPED (3 presses)");
        } else {
          yield L(100, T.PRINT); b.println("Single press, ignored");
        }
      }
      yield L(102); s.clicks = 0;
    }

    yield L(106);
    if (s.fall) { b.tone(23, 2000); }
    else { yield L(107); b.noTone(23); }
    s.phase = s.fall ? "ALARM" : "monitoring";
  }
}
