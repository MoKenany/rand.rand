# Fall Detection · Digital Twin

An interactive **digital twin** of the ESP32 fall-detection wearable: a 3D model of the real breadboard circuit, a cycle-by-cycle **emulation of `fall_detection.ino`**, live charts, a serial monitor, a library of saved test scenarios, a sandbox to drive the sensor yourself, and a **live link to a real board** over Web Serial.

![Digital twin screenshot](docs/screenshot.png)

## Hardware being twinned

| Part | Role | Connection |
|---|---|---|
| ESP32 DevKitC V4 | Runs the firmware | USB power |
| MPU6050 (GY-521) | Accelerometer + gyro, I²C `0x68` | **Wire1** · SDA → GPIO 18 · SCL → GPIO 19 |
| SSD1306 OLED 128×64 | Shows `Normal` / `Fall`, I²C `0x3C` | **Wire** · SDA → GPIO 21 · SCL → GPIO 22 |
| Piezo buzzer | 2 kHz alarm | + → GPIO 23 · − → GND |
| Push button | 2 presses = SOS, 3 = cancel | GPIO 4 (`INPUT_PULLUP`) ↔ GND |

Sources of truth live in [`firmware/`](firmware): the sketch [`fall_detection.ino`](firmware/fall_detection.ino) and the Wokwi wiring [`diagram.json`](firmware/diagram.json). A full hardware/firmware reference is in [`docs/`](docs/Fall-Detection-Hardware-and-Firmware-Reference.pdf).

## What the twin does

- **3D twin** (Three.js) — ESP32, MPU6050, OLED, buzzer, button, breadboard and every wire placed 1:1 from the Wokwi layout. The OLED shows the real frame buffer, the buzzer rings, I²C wires light up on traffic, an arrow shows the measured acceleration vector. Hover anything for live data; **click the 3D button** to press it.
- **Faithful firmware emulation** — `loop()` is ported line by line as a generator running on a virtual clock: blocking `delay()`, the 500 ms status print, the 1-s impact check, the 200 ms debounce and the 600 ms press window behave exactly like the sketch. Serial output is identical (`Acc: 1.02 g | State: Normal`, `>>> AUTO FALL detected`, …). The code panel highlights the line being executed.
- **Realistic sensor model** — 16-bit quantisation and full-scale **saturation**. The firmware never calls `setAccelerometerRange()`, so the MPU6050 stays at **±2 g**; switch the range to see how that changes detection.
- **Saved scenarios** — core behaviour (walking, jump, real fall, SOS, cancel, single press) and edge cases (flat fall missed at ±2 g, sitting down hard, dropping the device, shaking, long press, press during `delay()`), each with an expected outcome. **Run all tests** replays them headless and reports pass/fail.
- **Sandbox + recorder** — set orientation or raw ax/ay/az like Wokwi's sensor panel, trigger motions, hold the button, record your own scenario, export/import JSON.
- **Real device** — connect the physical ESP32 (Chrome/Edge, Web Serial, 115200 baud) and the twin mirrors its state and readings from the serial log, with no firmware changes.

## Run it

```bash
npm install
npm run dev          # http://localhost:5173
npm test             # emulator + scenario tests (Vitest)
npm run build        # static site in dist/
npm run build:single # one self-contained HTML file in dist-single/
```

Keyboard: `Space` play/pause · `R` reset · `.` step 10 ms · hold `B` to press the button · `1`–`9` load a scenario.

## Timing model

| Operation | Modelled cost |
|---|---|
| `mpu.getEvent()` (14-byte I²C read) | ≈ 2 ms |
| `display.display()` (1 KB at 400 kHz) | ≈ 25 ms |
| `mpu.begin()` | ≈ 100 ms |
| `delay(1000)` / `delay(200)` | exact, blocking |

## Project layout

```
firmware/            fall_detection.ino + Wokwi diagram.json (hardware source of truth)
src/firmware/        virtual ESP32 board, MPU6050, SSD1306 (+5x7 font), buzzer, button, sketch port
src/sim/             motion models, saved scenarios, simulation engine
src/ui/              3D twin, charts, wearer view, circuit layout
tests/               Vitest: devices, boot, every saved scenario, sync with the .ino
docs/                hardware & firmware reference PDF, screenshot
```

## Deploy

The included GitHub Actions workflow tests and builds on every push and deploys `main` to **GitHub Pages**. Enable it once in *Settings → Pages → Source: GitHub Actions*.
