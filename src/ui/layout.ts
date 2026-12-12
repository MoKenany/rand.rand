/**
 * Physical layout of the circuit, taken from the Wokwi diagram / screenshot.
 * Screenshot pixels are converted to millimetres (k = 0.1425 mm/px) so the
 * 3D twin matches the simulated breadboard 1:1.
 */
export const K = 0.1425;
export const CX = 646, CY = 435;
export const mm = (px: number, py: number) => ({ x: (px - CX) * K, z: (py - CY) * K });

export const BB = { x0: 67, x1: 1225, y0: 398, y1: 766, top: 8.5 };
export const HOLE_PITCH_PX = 17.0;
export const colX = (col: number) => 114 + (col - 1) * HOLE_PITCH_PX;
export const ROWS_TOP = { a: 487, b: 503, c: 520, d: 537, e: 553 };
export const ROWS_BOT = { f: 606, g: 623, h: 640, i: 657, j: 674 };
export const RAIL_TOP = { plus: 420, minus: 437 };
export const RAIL_BOT = { plus: 728, minus: 746 };

export const ESP_TOP_ROW = ["5V", "CMD", "D3", "D2", "13", "GND", "12", "14", "27", "26", "25", "33", "32", "35", "34", "VN", "VP", "EN", "3V3"];
export const ESP_BOT_ROW = ["CLK", "D0", "D1", "15", "2", "0", "4", "16", "17", "5", "18", "19", "GND", "21", "RX", "TX", "22", "23", "GND"];
export const espPinX = (i: number) => 404 + i * 17.2;
export const ESP_TOP_Y = 113, ESP_BOT_Y = 284;
export const espPin = (name: string, row: "top" | "bot" = "bot") => {
  const arr = row === "top" ? ESP_TOP_ROW : ESP_BOT_ROW;
  const idx = name === "GND" && row === "bot" ? 18 : arr.indexOf(name);
  return { px: espPinX(idx), py: row === "top" ? ESP_TOP_Y : ESP_BOT_Y };
};

export const MPU_PINS = ["INT", "AD0", "XCL", "XDA", "SDA", "SCL", "GND", "VCC"];
export const mpuPin = (name: string) => ({ px: 232, py: 233 + MPU_PINS.indexOf(name) * 17.1 });
export const OLED_PINS = ["GND", "VCC", "SCL", "SDA"];
export const oledPin = (name: string) => ({ px: 351 + OLED_PINS.indexOf(name) * 17, py: 556 });

export type WireRole = "power" | "gnd" | "sda1" | "scl1" | "sda0" | "scl0" | "buzz" | "btn";

export interface WireDef { id: string; color: number; role: WireRole; pts: [number, number][]; from: string; to: string; startY: "esp" | "mpu" | "bb"; endY: "esp" | "mpu" | "bb" }

export const WIRES: WireDef[] = [
  { id: "mpu-vcc", color: 0xff3b3b, role: "power", from: "MPU6050 VCC", to: "+ rail (3.3 V)", startY: "mpu", endY: "bb", pts: [[232, 353], [250, 353], [250, RAIL_TOP.plus]] },
  { id: "mpu-gnd", color: 0x222222, role: "gnd", from: "MPU6050 GND", to: "− rail", startY: "mpu", endY: "bb", pts: [[232, 336], [268, 336], [268, RAIL_TOP.minus]] },
  { id: "mpu-sda", color: 0x16a34a, role: "sda1", from: "MPU6050 SDA", to: "GPIO 18", startY: "mpu", endY: "esp", pts: [[232, 301], [576, 301], [576, ESP_BOT_Y]] },
  { id: "mpu-scl", color: 0x84e33a, role: "scl1", from: "MPU6050 SCL", to: "GPIO 19", startY: "mpu", endY: "esp", pts: [[232, 318], [593, 318], [593, ESP_BOT_Y]] },
  { id: "oled-sda", color: 0x16a34a, role: "sda0", from: "OLED SDA", to: "GPIO 21", startY: "bb", endY: "esp", pts: [[402, ROWS_TOP.a], [402, 353], [628, 353], [628, ESP_BOT_Y]] },
  { id: "oled-scl", color: 0x84e33a, role: "scl0", from: "OLED SCL", to: "GPIO 22", startY: "bb", endY: "esp", pts: [[385, ROWS_TOP.a], [385, 337], [679, 337], [679, ESP_BOT_Y]] },
  { id: "oled-vcc", color: 0xff3b3b, role: "power", from: "OLED VCC (row 16)", to: "+ rail", startY: "bb", endY: "bb", pts: [[368, ROWS_TOP.a], [368, RAIL_TOP.plus]] },
  { id: "oled-gnd", color: 0x222222, role: "gnd", from: "OLED GND (row 15)", to: "− rail", startY: "bb", endY: "bb", pts: [[351, ROWS_TOP.a], [351, RAIL_TOP.minus]] },
  { id: "esp-3v3", color: 0xff3b3b, role: "power", from: "ESP32 3V3", to: "+ rail", startY: "esp", endY: "bb", pts: [[714, ESP_TOP_Y], [714, 100], [1134, 100], [1134, RAIL_TOP.plus]] },
  { id: "esp-gnd", color: 0x222222, role: "gnd", from: "ESP32 GND", to: "− rail", startY: "esp", endY: "bb", pts: [[714, ESP_BOT_Y], [714, 296], [1168, 296], [1168, 437], [1151, 437]] },
  { id: "buzz-sig", color: 0xf5f5f5, role: "buzz", from: "GPIO 23", to: "Buzzer + (col 41)", startY: "esp", endY: "bb", pts: [[696, ESP_BOT_Y], [696, 385], [794, 385], [794, ROWS_TOP.a]] },
  { id: "buzz-pos", color: 0xff3b3b, role: "buzz", from: "row 41 e", to: "Buzzer +", startY: "bb", endY: "bb", pts: [[794, ROWS_TOP.e], [794, 568]] },
  { id: "buzz-gnd", color: 0x222222, role: "gnd", from: "Buzzer − (col 41 g)", to: "− rail", startY: "bb", endY: "bb", pts: [[794, ROWS_BOT.g], [828, ROWS_BOT.g], [828, RAIL_TOP.minus]] },
  { id: "btn-sig", color: 0xf5f5f5, role: "btn", from: "GPIO 4", to: "Button (col 57)", startY: "esp", endY: "bb", pts: [[507, ESP_BOT_Y], [507, 368], [1066, 368], [1066, ROWS_TOP.b]] },
  { id: "btn-gnd", color: 0x222222, role: "gnd", from: "Button (col 59 i)", to: "− rail", startY: "bb", endY: "bb", pts: [[1100, ROWS_BOT.i], [1150, ROWS_BOT.i], [1150, 455], [1150, RAIL_TOP.minus]] },
  { id: "rail-p", color: 0xff3b3b, role: "power", from: "+ rail half", to: "+ rail half", startY: "bb", endY: "bb", pts: [[625, RAIL_TOP.plus], [660, RAIL_TOP.plus]] },
  { id: "rail-n", color: 0x222222, role: "gnd", from: "− rail half", to: "− rail half", startY: "bb", endY: "bb", pts: [[625, RAIL_TOP.minus], [660, RAIL_TOP.minus]] },
];

export interface PartInfo { name: string; role: string; pins: string; desc: string }
export const PARTS: Record<string, PartInfo> = {
  esp32: { name: "ESP32 DevKitC", role: "The brain", pins: "3V3 · GND · GPIO 4, 18, 19, 21, 22, 23",
    desc: "Dual-core 240 MHz MCU with Wi-Fi/BT. Runs fall_detection.ino: reads the sensor, decides, drives OLED and buzzer." },
  mpu: { name: "MPU6050 (GY-521)", role: "Motion sensor · I²C 0x68 on Wire1", pins: "VCC · GND · SDA→18 · SCL→19",
    desc: "3-axis accelerometer + 3-axis gyro. The firmware turns its 3 axes into |a| in g." },
  oled: { name: "SSD1306 OLED 128×64", role: "Display · I²C 0x3C on Wire", pins: "GND · VCC · SCL→22 · SDA→21",
    desc: "Shows the state with text size 3: Normal / Fall." },
  buzzer: { name: "Piezo buzzer", role: "Alarm · GPIO 23", pins: "+ → GPIO 23 · − → GND",
    desc: "tone(23, 2000) while fall == true, noTone(23) otherwise." },
  button: { name: "Push button", role: "Manual SOS / cancel · GPIO 4", pins: "GPIO 4 (INPUT_PULLUP) ↔ GND",
    desc: "Click it! 2 presses = manual alarm, 3 presses = cancel, 1 press = ignored." },
  breadboard: { name: "Breadboard", role: "Power distribution", pins: "+ rail 3.3 V · − rail GND",
    desc: "The two rail halves are bridged at columns 25–26." },
};
