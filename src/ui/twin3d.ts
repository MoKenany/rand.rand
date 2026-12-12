import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import type { Simulation } from "../sim/engine";
import {
  mm, K, BB, colX, ROWS_TOP, ROWS_BOT, RAIL_TOP, RAIL_BOT, ESP_TOP_ROW, ESP_BOT_ROW, espPinX, ESP_TOP_Y, ESP_BOT_Y,
  MPU_PINS, OLED_PINS, WIRES, WireDef, PARTS,
} from "./layout";

const USED = new Set(["3V3", "GND", "4", "18", "19", "21", "22", "23"]);

function std(color: number, o: Partial<THREE.MeshStandardMaterialParameters> = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.55, metalness: 0.05, ...o });
}
const GOLD = () => std(0xd4af37, { metalness: 0.9, roughness: 0.3 });

function canvasTex(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void) {
  const cv = document.createElement("canvas"); cv.width = w; cv.height = h;
  const c = cv.getContext("2d")!; draw(c);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

function box(w: number, h: number, d: number, mat: THREE.Material | THREE.Material[]) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.castShadow = true; m.receiveShadow = true;
  return m;
}

/** box whose top face uses a texture */
function topTexBox(w: number, h: number, d: number, side: THREE.Material, top: THREE.Texture, topOpts: Partial<THREE.MeshStandardMaterialParameters> = {}) {
  const topMat = new THREE.MeshStandardMaterial({ map: top, roughness: 0.6, metalness: 0.05, ...topOpts });
  // BoxGeometry face order: +x, -x, +y, -y, +z, -z
  return box(w, h, d, [side, side, topMat, side, side, side]);
}

export class Twin3D {
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera: THREE.PerspectiveCamera;
  controls: OrbitControls;
  private host: HTMLElement;
  private pickables: THREE.Object3D[] = [];
  private oledTex!: THREE.CanvasTexture;
  private oledCanvas!: HTMLCanvasElement;
  private lastOledFrame = -1;
  private buzzerTop!: THREE.MeshStandardMaterial;
  private rings: THREE.Mesh[] = [];
  private btnCap!: THREE.Group;
  private wireMats = new Map<string, { mat: THREE.MeshStandardMaterial; def: WireDef }>();
  private arrow!: THREE.ArrowHelper;
  private mpuOrigin = new THREE.Vector3();
  private camTarget: { pos: THREE.Vector3; look: THREE.Vector3 } | null = null;
  hovered: string | null = null;
  onPress?: (down: boolean) => void;
  onHover?: (part: string | null, x: number, y: number) => void;
  private raycaster = new THREE.Raycaster();
  private ptr = new THREE.Vector2();
  private pressing = false;

  constructor(host: HTMLElement) {
    this.host = host;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    host.appendChild(this.renderer.domElement);
    this.camera = new THREE.PerspectiveCamera(38, 1, 1, 2000);
    this.camera.position.set(0, 150, 170);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.target.set(0, 5, 10);
    this.controls.maxPolarAngle = Math.PI * 0.49;
    this.controls.minDistance = 40; this.controls.maxDistance = 420;

    const pm = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.background = new THREE.Color(0x070c18);
    this.scene.fog = new THREE.Fog(0x070c18, 380, 900);

    const hemi = new THREE.HemisphereLight(0xbfd8ff, 0x101820, 0.55); this.scene.add(hemi);
    const key = new THREE.DirectionalLight(0xffffff, 2.2);
    key.position.set(-80, 180, 120); key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    Object.assign(key.shadow.camera, { left: -140, right: 140, top: 120, bottom: -120, near: 10, far: 500 });
    key.shadow.bias = -0.0004;
    this.scene.add(key);
    const rim = new THREE.DirectionalLight(0x2de2c8, 0.7); rim.position.set(120, 60, -140); this.scene.add(rim);

    this.buildDesk();
    this.buildBreadboard();
    this.buildESP32();
    this.buildMPU();
    this.buildOLED();
    this.buildBuzzer();
    this.buildButton();
    this.buildWires();

    const ro = new ResizeObserver(() => this.resize()); ro.observe(host);
    this.resize();
    this.bindPointer();
    this.preset("overview", true);
  }

  // ------------------------------------------------------------------ scene parts
  private buildDesk() {
    const tex = canvasTex(1024, 1024, (c) => {
      const g = c.createRadialGradient(512, 512, 50, 512, 512, 720);
      g.addColorStop(0, "#152235"); g.addColorStop(1, "#070c18"); c.fillStyle = g; c.fillRect(0, 0, 1024, 1024);
      c.strokeStyle = "rgba(45,226,200,0.07)"; c.lineWidth = 2;
      for (let i = 0; i <= 1024; i += 32) { c.beginPath(); c.moveTo(i, 0); c.lineTo(i, 1024); c.stroke(); c.beginPath(); c.moveTo(0, i); c.lineTo(1024, i); c.stroke(); }
    });
    const desk = new THREE.Mesh(new THREE.PlaneGeometry(700, 700), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.9 }));
    desk.rotation.x = -Math.PI / 2; desk.receiveShadow = true; desk.position.y = -0.01;
    this.scene.add(desk);
  }

  private tag(o: THREE.Object3D, part: string) {
    o.traverse((m) => { m.userData.part = part; });
    this.pickables.push(o);
  }

  private buildBreadboard() {
    const w = (BB.x1 - BB.x0) * K, d = (BB.y1 - BB.y0) * K;
    const c = mm((BB.x0 + BB.x1) / 2, (BB.y0 + BB.y1) / 2);
    const S = 6; // px per screenshot-px in texture
    const tex = canvasTex(Math.round((BB.x1 - BB.x0) * S), Math.round((BB.y1 - BB.y0) * S), (g) => {
      const X = (px: number) => (px - BB.x0) * S, Y = (py: number) => (py - BB.y0) * S;
      g.fillStyle = "#f1f1ee"; g.fillRect(0, 0, g.canvas.width, g.canvas.height);
      g.fillStyle = "#dedfdb"; g.fillRect(0, Y(575), g.canvas.width, (590 - 575) * S);
      const hole = (px: number, py: number) => { g.fillStyle = "#5d5f62"; g.fillRect(X(px) - 9, Y(py) - 9, 18, 18); g.fillStyle = "#2a2b2d"; g.fillRect(X(px) - 6, Y(py) - 6, 12, 12); };
      for (let col = 1; col <= 63; col++) {
        for (const r of Object.values(ROWS_TOP)) hole(colX(col), r);
        for (const r of Object.values(ROWS_BOT)) hole(colX(col), r);
      }
      for (const [plus, minus] of [[RAIL_TOP.plus, RAIL_TOP.minus], [RAIL_BOT.plus, RAIL_BOT.minus]]) {
        for (let col = 2; col <= 62; col++) { if ((col - 2) % 6 === 5) continue; hole(colX(col) - 3, plus); hole(colX(col) - 3, minus); }
        g.strokeStyle = "#e05a5a"; g.lineWidth = 6; g.beginPath(); g.moveTo(X(80), Y(plus - 12)); g.lineTo(X(1210), Y(plus - 12)); g.stroke();
        g.strokeStyle = "#5a8de0"; g.beginPath(); g.moveTo(X(80), Y(minus + 12)); g.lineTo(X(1210), Y(minus + 12)); g.stroke();
      }
      g.fillStyle = "#8a8c90"; g.font = `${8 * S}px Inter, sans-serif`; g.textAlign = "center";
      for (const col of [1, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55, 60]) { g.fillText(String(col), X(colX(col)), Y(472)); g.fillText(String(col), X(colX(col)), Y(698)); }
      g.font = `bold ${9 * S}px Inter`; g.fillStyle = "#e05a5a"; g.fillText("+", X(83), Y(RAIL_TOP.plus + 2)); g.fillStyle = "#5a8de0"; g.fillText("−", X(83), Y(RAIL_TOP.minus + 4));
      g.font = `${7 * S}px Inter`; g.fillStyle = "#8a8c90";
      "abcde".split("").forEach((r, i) => g.fillText(r, X(97), Y(Object.values(ROWS_TOP)[i] + 3)));
      "fghij".split("").forEach((r, i) => g.fillText(r, X(97), Y(Object.values(ROWS_BOT)[i] + 3)));
    });
    const bb = topTexBox(w, BB.top, d, std(0xe7e7e3, { roughness: 0.8 }), tex, { roughness: 0.75 });
    bb.position.set(c.x, BB.top / 2, c.z);
    this.scene.add(bb); this.tag(bb, "breadboard");
  }

  private buildESP32() {
    const g = new THREE.Group();
    const L = 54, W = 28, T = 1.6;
    const pcbTex = canvasTex(1080, 560, (c) => {
      c.fillStyle = "#111215"; c.fillRect(0, 0, 1080, 560);
      c.strokeStyle = "#1d1f24"; c.lineWidth = 5;
      for (let i = 0; i < 9; i++) { c.beginPath(); c.moveTo(200 + i * 22, 140); c.lineTo(200 + i * 22, 300 + i * 8); c.lineTo(420, 300 + i * 8); c.stroke(); }
      c.font = "bold 18px Inter"; c.textAlign = "center";
      const px2 = (px: number) => (((px - 560) * K) / 54 + 0.5) * 1080;
      for (let i = 0; i < 19; i++) {
        const x = px2(espPinX(i));
        for (const [row, y, ty] of [[ESP_TOP_ROW, 26, 64], [ESP_BOT_ROW, 534, 500]] as [string[], number, number][]) {
          const nm = row[i];
          c.fillStyle = "#c9a54a"; c.beginPath(); c.arc(x, y, 13, 0, 7); c.fill();
          c.fillStyle = "#111215"; c.beginPath(); c.arc(x, y, 5, 0, 7); c.fill();
          c.save(); c.translate(x, ty); c.rotate(-Math.PI / 2);
          c.fillStyle = USED.has(nm) && !(nm === "GND" && (row === ESP_TOP_ROW || i !== 18)) ? "#2de2c8" : "#e8e8e8";
          c.textAlign = row === ESP_TOP_ROW ? "right" : "left"; c.fillText(nm, 0, 6); c.restore();
        }
      }
      c.fillStyle = "#d8d8d8"; c.font = "bold 26px Inter"; c.textAlign = "left"; c.fillText("ESP32-DevKitC V4", 150, 300);
      c.fillStyle = "#ff3b3b"; c.fillRect(140, 200, 22, 12);
    });
    const pcb = topTexBox(L, T, W, std(0x111215), pcbTex);
    pcb.position.y = 9 + T / 2; g.add(pcb);
    // module + shield
    const mod = box(18, 0.8, 25.5, std(0x15161a)); mod.position.set(L / 2 - 9 + 2, 9 + T + 0.4, 0); g.add(mod);
    const shieldTex = canvasTex(512, 512, (c) => {
      const gr = c.createLinearGradient(0, 0, 512, 512); gr.addColorStop(0, "#d9dce1"); gr.addColorStop(1, "#aeb3ba");
      c.fillStyle = gr; c.fillRect(0, 0, 512, 512);
      c.fillStyle = "#3a3d44"; c.font = "bold 46px Inter"; c.textAlign = "center";
      c.save(); c.translate(256, 256); c.rotate(-Math.PI / 2); c.fillText("ESP32-WROOM-32", 0, -10);
      c.font = "28px Inter"; c.fillText("Wi-Fi · BT · BLE", 0, 40); c.restore();
      c.strokeStyle = "#3a3d44"; c.lineWidth = 6; c.beginPath(); c.arc(420, 90, 36, 0, 7); c.stroke();
    });
    const shield = topTexBox(16, 2.9, 17.6, std(0xc4c8ce, { metalness: 0.95, roughness: 0.28 }), shieldTex, { metalness: 0.8, roughness: 0.3 });
    shield.position.set(L / 2 - 9 - 1, 9 + T + 0.8 + 1.45, 0); g.add(shield);
    const antTex = canvasTex(256, 256, (c) => {
      c.fillStyle = "#15161a"; c.fillRect(0, 0, 256, 256); c.strokeStyle = "#c9a54a"; c.lineWidth = 10;
      c.beginPath(); let y = 20; c.moveTo(40, y);
      for (let i = 0; i < 6; i++) { c.lineTo(216, y); y += 18; c.lineTo(216, y); c.lineTo(40, y); y += 18; c.lineTo(40, y); }
      c.stroke();
    });
    const ant = topTexBox(6.5, 0.82, 18, std(0x15161a), antTex); ant.position.set(L / 2 + 2 + 1, 9 + T + 0.41, 0); g.add(ant);
    // usb, buttons, chips
    const usb = box(6, 3, 8, std(0xbfc3c9, { metalness: 0.95, roughness: 0.25 })); usb.position.set(-L / 2 - 0.5, 9 + T + 1.5, 0); g.add(usb);
    for (const z of [-9, 9]) {
      const b = box(4.5, 1.6, 4, std(0xa0a4aa, { metalness: 0.7 })); b.position.set(-L / 2 + 6, 9 + T + 0.8, z); g.add(b);
      const k = box(2, 1, 2, std(0x1a1a1a)); k.position.set(-L / 2 + 6, 9 + T + 2, z); g.add(k);
    }
    const chip = box(5, 1, 5, std(0x18191c)); chip.position.set(-L / 2 + 14, 9 + T + 0.5, 0); g.add(chip);
    const reg = box(6.5, 1.6, 3.5, std(0x18191c)); reg.position.set(-L / 2 + 13, 9 + T + 0.8, 8); g.add(reg);
    // headers & pins
    const cy = (ESP_TOP_Y + ESP_BOT_Y) / 2;
    for (const z of [(ESP_TOP_Y - cy) * K, (ESP_BOT_Y - cy) * K]) {
      const hdr = box(19 * 2.45, 2.5, 2.5, std(0x0c0c0c)); hdr.position.set((espPinX(9) - 560) * K, 9 - 1.25, z); g.add(hdr);
      for (let i = 0; i < 19; i++) {
        const p = box(0.64, 9, 0.64, GOLD()); p.position.set((espPinX(i) - 560) * K, 4.5, z); g.add(p);
      }
    }
    const c = mm(560, (ESP_TOP_Y + ESP_BOT_Y) / 2);
    g.position.set(c.x, 0, c.z);
    // scale to match screenshot pin spacing (17.2 px ≈ 2.45 mm)
    this.scene.add(g); this.tag(g, "esp32");
  }

  private buildMPU() {
    const g = new THREE.Group();
    const Wx = 15.4, Dz = 20.4, T = 1.6;
    const tex = canvasTex(400, 530, (c) => {
      c.fillStyle = "#1e5bc6"; c.fillRect(0, 0, 400, 530);
      for (const [x, y] of [[70, 60], [70, 470]]) { c.fillStyle = "#c9a54a"; c.beginPath(); c.arc(x, y, 44, 0, 7); c.fill(); c.fillStyle = "#0b1730"; c.beginPath(); c.arc(x, y, 30, 0, 7); c.fill(); }
      c.font = "bold 22px Inter"; c.textAlign = "right";
      MPU_PINS.forEach((n, i) => {
        const y = 30 + i * 67;
        c.fillStyle = "#c9a54a"; c.beginPath(); c.arc(360, y, 16, 0, 7); c.fill(); c.fillStyle = "#123"; c.beginPath(); c.arc(360, y, 7, 0, 7); c.fill();
        c.fillStyle = ["SDA", "SCL", "GND", "VCC"].includes(n) ? "#2de2c8" : "#ffffff"; c.fillText(n, 330, y + 8);
      });
      c.fillStyle = "#fff"; c.font = "bold 30px Inter"; c.save(); c.translate(120, 300); c.rotate(-Math.PI / 2); c.fillText("GY-521", 0, 0); c.restore();
      c.strokeStyle = "#fff"; c.lineWidth = 4; c.beginPath(); c.moveTo(230, 430); c.lineTo(300, 430); c.moveTo(230, 430); c.lineTo(230, 360); c.stroke();
      c.font = "bold 22px Inter"; c.fillStyle = "#fff"; c.textAlign = "left"; c.fillText("X", 306, 438); c.fillText("Y", 222, 352);
    });
    const pcb = topTexBox(Wx, T, Dz, std(0x1e5bc6), tex); pcb.position.y = 9 + T / 2; g.add(pcb);
    const chipTex = canvasTex(128, 128, (c) => { c.fillStyle = "#121316"; c.fillRect(0, 0, 128, 128); c.fillStyle = "#9aa0a8"; c.font = "bold 16px Inter"; c.textAlign = "center"; c.fillText("MPU-6050", 64, 60); c.font = "11px Inter"; c.fillText("InvenSense", 64, 82); });
    const chip = topTexBox(4.2, 0.9, 4.2, std(0x121316), chipTex); chip.position.set(0, 9 + T + 0.45, 0); g.add(chip);
    for (let i = 0; i < 6; i++) { const cap = box(1.6, 0.6, 0.8, std(0xa88458)); cap.position.set(-4 + (i % 3) * 3, 9 + T + 0.3, -6 + Math.floor(i / 3) * 12); g.add(cap); }
    const led = box(1.2, 0.5, 0.8, std(0xff2a2a, { emissive: 0xff2a2a, emissiveIntensity: 1.5 })); led.position.set(-5, 9 + T + 0.25, 7); g.add(led);
    const hdr = box(2.5, 2.5, 8 * 2.44, std(0x0c0c0c)); hdr.position.set(Wx / 2 - 1.3, 9 - 1.25, 0); g.add(hdr);
    for (let i = 0; i < 8; i++) { const p = box(0.64, 9, 0.64, GOLD()); p.position.set(Wx / 2 - 1.3, 4.5, -8.6 + i * 2.44); g.add(p); }
    const c = mm(188, 293); g.position.set(c.x, 0, c.z);
    this.mpuOrigin.set(c.x, 9 + T + 1, c.z);
    this.scene.add(g); this.tag(g, "mpu");
    this.arrow = new THREE.ArrowHelper(new THREE.Vector3(0, 1, 0), this.mpuOrigin.clone(), 10, 0x2de2c8, 3, 2);
    (this.arrow.line.material as THREE.LineBasicMaterial).linewidth = 2;
    this.scene.add(this.arrow);
  }

  private buildOLED() {
    const g = new THREE.Group();
    const Wx = 26.5, Dz = 21.7, T = 1.2, base = BB.top + 2.5;
    const tex = canvasTex(530, 434, (c) => {
      c.fillStyle = "#163c86"; c.fillRect(0, 0, 530, 434);
      for (const [x, y] of [[30, 30], [500, 30], [30, 404], [500, 404]]) { c.fillStyle = "#c9a54a"; c.beginPath(); c.arc(x, y, 18, 0, 7); c.fill(); c.fillStyle = "#08122b"; c.beginPath(); c.arc(x, y, 11, 0, 7); c.fill(); }
      c.font = "bold 18px Inter"; c.textAlign = "center"; c.fillStyle = "#fff";
      OLED_PINS.forEach((n, i) => { const x = 175 + i * 60; c.fillText(n, x, 78); c.fillStyle = "#c9a54a"; c.beginPath(); c.arc(x, 30, 12, 0, 7); c.fill(); c.fillStyle = "#fff"; });
      c.fillStyle = "#c9954a"; c.fillRect(215, 392, 100, 30);
    });
    const pcb = topTexBox(Wx, T, Dz, std(0x163c86), tex); pcb.position.y = base + T / 2; g.add(pcb);
    this.oledCanvas = document.createElement("canvas"); this.oledCanvas.width = 512; this.oledCanvas.height = 256;
    this.oledTex = new THREE.CanvasTexture(this.oledCanvas); this.oledTex.colorSpace = THREE.SRGBColorSpace;
    this.oledTex.magFilter = THREE.NearestFilter;
    const glassSide = std(0x050608, { roughness: 0.15, metalness: 0.2 });
    const glassTop = new THREE.MeshStandardMaterial({ map: this.oledTex, emissiveMap: this.oledTex, emissive: 0xffffff, emissiveIntensity: 1.0, roughness: 0.12, metalness: 0.1, color: 0x111111 });
    const glass = box(25, 1.4, 14.5, [glassSide, glassSide, glassTop, glassSide, glassSide, glassSide]);
    glass.position.set(0, base + T + 0.7, 1.4); g.add(glass);
    for (let i = 0; i < 4; i++) { const p = box(0.64, 3.2, 0.64, GOLD()); p.position.set(-3.6 + i * 2.42, base - 1.2, -Dz / 2 + 1.3); g.add(p); }
    const hdr = box(4 * 2.42, 2.4, 2.4, std(0x0c0c0c)); hdr.position.set(0, base - 1.2, -Dz / 2 + 1.3); g.add(hdr);
    const c = mm(377, 621); g.position.set(c.x, 0, c.z);
    this.scene.add(g); this.tag(g, "oled");
  }

  private buildBuzzer() {
    const g = new THREE.Group();
    const r = 7.5, h = 8;
    const body = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, 64), std(0x0d0d0e, { roughness: 0.35 }));
    body.position.y = BB.top + h / 2 + 0.3; body.castShadow = true; g.add(body);
    const topTex = canvasTex(256, 256, (c) => {
      c.fillStyle = "#0d0d0e"; c.fillRect(0, 0, 256, 256);
      c.strokeStyle = "#2b2b2e"; c.lineWidth = 5; for (const rr of [100, 70]) { c.beginPath(); c.arc(128, 128, rr, 0, 7); c.stroke(); }
      c.fillStyle = "#000"; c.beginPath(); c.arc(128, 128, 22, 0, 7); c.fill();
      c.fillStyle = "#cfcfcf"; c.font = "bold 46px Inter"; c.textAlign = "center"; c.fillText("+", 190, 90);
    });
    this.buzzerTop = new THREE.MeshStandardMaterial({ map: topTex, roughness: 0.35, emissive: 0xff2030, emissiveIntensity: 0 });
    const top = new THREE.Mesh(new THREE.CircleGeometry(r, 64), this.buzzerTop);
    top.rotation.x = -Math.PI / 2; top.position.y = BB.top + h + 0.31; g.add(top);
    for (let i = 0; i < 3; i++) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(r, 0.35, 8, 64), new THREE.MeshBasicMaterial({ color: 0xff3b4b, transparent: true, opacity: 0 }));
      ring.rotation.x = -Math.PI / 2; ring.position.y = BB.top + h + 1; g.add(ring); this.rings.push(ring);
    }
    const c = mm(718, 581); g.position.set(c.x, 0, c.z);
    this.scene.add(g); this.tag(g, "buzzer");
  }

  private buildButton() {
    const g = new THREE.Group();
    const s = 11.5;
    const base = box(s, 3.4, s, std(0x18181b, { roughness: 0.5 })); base.position.y = BB.top + 1.7; g.add(base);
    const plate = box(s, 0.35, s, std(0xb9bec6, { metalness: 0.9, roughness: 0.3 })); plate.position.y = BB.top + 3.6; g.add(plate);
    for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      const d = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.7, 0.2, 16), std(0x3a3d44)); d.position.set(dx * 4.6, BB.top + 3.85, dz * 4.6); g.add(d);
    }
    this.btnCap = new THREE.Group();
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(3.6, 3.8, 3.4, 48), std(0x121214, { roughness: 0.45 }));
    cap.castShadow = true; this.btnCap.add(cap);
    this.btnCap.position.y = BB.top + 3.8 + 1.7; g.add(this.btnCap);
    const c = mm(1083, 582); g.position.set(c.x, 0, c.z);
    this.scene.add(g); this.tag(g, "button");
  }

  private buildWires() {
    WIRES.forEach((wd, idx) => {
      const H = 12.5 + (idx % 7) * 0.7;
      const y0 = wd.startY === "esp" ? 11 : wd.startY === "mpu" ? 11 : BB.top + 0.2;
      const y1 = wd.endY === "esp" ? 11 : wd.endY === "mpu" ? 11 : BB.top + 0.2;
      const flat = wd.startY === "bb" && wd.endY === "bb" && wd.pts.length <= 3;
      const hh = flat ? BB.top + 2.2 : H;
      const pts3: THREE.Vector3[] = [];
      const P = (px: number, py: number, y: number) => { const m = mm(px, py); return new THREE.Vector3(m.x, y, m.z); };
      const [sx, sy] = wd.pts[0], [ex, ey] = wd.pts[wd.pts.length - 1];
      pts3.push(P(sx, sy, y0));
      pts3.push(P(sx, sy, hh));
      for (let i = 1; i < wd.pts.length - 1; i++) pts3.push(P(wd.pts[i][0], wd.pts[i][1], hh));
      pts3.push(P(ex, ey, hh));
      pts3.push(P(ex, ey, y1));
      const path = new THREE.CurvePath<THREE.Vector3>();
      const R = 1.6;
      let prev = pts3[0];
      for (let i = 1; i < pts3.length - 1; i++) {
        const a = pts3[i - 1], b = pts3[i], c = pts3[i + 1];
        const d1 = b.clone().sub(a), d2 = c.clone().sub(b);
        const r = Math.min(R, d1.length() / 2, d2.length() / 2);
        const p1 = b.clone().sub(d1.normalize().multiplyScalar(r));
        const p2 = b.clone().add(d2.normalize().multiplyScalar(r));
        if (prev.distanceTo(p1) > 0.01) path.add(new THREE.LineCurve3(prev, p1));
        path.add(new THREE.QuadraticBezierCurve3(p1, b, p2));
        prev = p2;
      }
      path.add(new THREE.LineCurve3(prev, pts3[pts3.length - 1]));
      const mat = std(wd.color, { roughness: 0.4, emissive: wd.color, emissiveIntensity: 0 });
      const tube = new THREE.Mesh(new THREE.TubeGeometry(path, Math.max(32, pts3.length * 24), 0.48, 10, false), mat);
      tube.castShadow = true;
      tube.userData.part = "wire:" + wd.id;
      this.scene.add(tube); this.pickables.push(tube);
      // plug tips
      for (const p of [pts3[0], pts3[pts3.length - 1]]) {
        const tip = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.75, 2.2, 12), std(0x111111)); tip.position.copy(p).add(new THREE.Vector3(0, 1.1, 0)); this.scene.add(tip);
      }
      this.wireMats.set(wd.id, { mat, def: wd });
    });
  }

  // ------------------------------------------------------------------ interaction
  private bindPointer() {
    const el = this.renderer.domElement;
    const pick = (e: PointerEvent) => {
      const r = el.getBoundingClientRect();
      this.ptr.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      this.raycaster.setFromCamera(this.ptr, this.camera);
      const hit = this.raycaster.intersectObjects(this.pickables, true)[0];
      return { part: (hit?.object.userData.part as string) ?? null, x: e.clientX - r.left, y: e.clientY - r.top };
    };
    el.addEventListener("pointermove", (e) => {
      const p = pick(e); this.hovered = p.part;
      el.style.cursor = p.part === "button" ? "pointer" : "";
      this.onHover?.(p.part, p.x, p.y);
    });
    el.addEventListener("pointerleave", () => { this.hovered = null; this.onHover?.(null, 0, 0); });
    el.addEventListener("pointerdown", (e) => {
      const p = pick(e);
      if (p.part === "button") { this.pressing = true; this.controls.enabled = false; this.onPress?.(true); }
    });
    window.addEventListener("pointerup", () => {
      if (this.pressing) { this.pressing = false; this.controls.enabled = true; this.onPress?.(false); }
    });
  }

  preset(name: string, instant = false) {
    const P: Record<string, [number[], number[]]> = {
      overview: [[-30, 112, 128], [-8, 4, 6]],
      top: [[0, 230, 1], [0, 0, 8]],
      esp: [[-12, 78, 38], [-12, 8, -30]],
      mpu: [[-95, 60, -5], [-64, 8, -20]],
      oled: [[-38, 62, 75], [-38, 10, 27]],
      io: [[62, 88, 100], [44, 8, 22]],
    };
    const [p, l] = P[name] ?? P.overview;
    const pos = new THREE.Vector3(...p), look = new THREE.Vector3(...l);
    if (instant) { this.camera.position.copy(pos); this.controls.target.copy(look); this.controls.update(); }
    else this.camTarget = { pos, look };
  }

  private resize() {
    const w = this.host.clientWidth, h = this.host.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this.renderer.domElement.style.width = "100%"; this.renderer.domElement.style.height = "100%";
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
  }

  // ------------------------------------------------------------------ live update
  drawOled(target: HTMLCanvasElement, glass: Uint8Array, fall: boolean) {
    const c = target.getContext("2d")!;
    const W = target.width, Hh = target.height, sx = W / 128, sy = Hh / 64;
    c.fillStyle = "#020305"; c.fillRect(0, 0, W, Hh);
    c.fillStyle = fall ? "#ff7b7b" : "#dff2ff";
    for (let y = 0; y < 64; y++) for (let x = 0; x < 128; x++) if (glass[y * 128 + x]) c.fillRect(x * sx, y * sy, sx * 0.86, sy * 0.86);
  }

  update(sim: Simulation, now: number) {
    const b = sim.board;
    if (b.oled.frames !== this.lastOledFrame) {
      this.lastOledFrame = b.oled.frames;
      this.drawOled(this.oledCanvas, b.oled.glass, sim.state.fall);
      this.oledTex.needsUpdate = true;
    }
    // buzzer
    const on = b.buzzer.on;
    this.buzzerTop.emissiveIntensity = on ? 0.35 + 0.35 * Math.sin(now * 0.03) : 0;
    this.rings.forEach((r, i) => {
      const m = r.material as THREE.MeshBasicMaterial;
      if (!on) { m.opacity = 0; return; }
      const ph = ((now / 700) + i / 3) % 1;
      r.scale.setScalar(1 + ph * 2.2); r.position.y = BB.top + 9 + ph * 6; m.opacity = (1 - ph) * 0.8;
    });
    // button
    this.btnCap.position.y = BB.top + 3.8 + 1.7 - (b.button.pressed ? 1.2 : 0);
    // wires activity
    const tUs = b.timeUs;
    const act = (bus: 0 | 1, win: number) => Math.max(0, 1 - (tUs - b.i2c[bus].lastUs) / win);
    const pulse = 0.5 + 0.5 * Math.sin(now * 0.02);
    for (const { mat, def } of this.wireMats.values()) {
      let k = 0;
      if (def.role === "sda1" || def.role === "scl1") k = act(1, 40000) * 0.9;
      if (def.role === "sda0" || def.role === "scl0") k = act(0, 120000) * 1.2;
      if (def.role === "buzz") k = on ? 0.4 + 0.6 * pulse : 0;
      if (def.role === "btn") k = b.button.pressed ? 1.2 : 0;
      if (this.hovered === "wire:" + def.id) k = Math.max(k, 0.9);
      mat.emissiveIntensity = k * (def.color === 0x222222 ? 0 : 1);
      if (def.color === 0xf5f5f5) mat.emissive.setHex(def.role === "buzz" ? 0xff4757 : 0x2de2c8);
    }
    // acceleration arrow (sensor frame -> world: x->x, y->-z, z->y)
    const a = b.mpu.last;
    const v = new THREE.Vector3(a.x, a.z, -a.y).multiplyScalar(1 / 9.80665);
    const len = Math.max(0.05, v.length());
    this.arrow.setDirection(v.clone().normalize());
    this.arrow.setLength(4 + len * 7, 2.6, 1.8);
    this.arrow.setColor(b.mpu.saturated ? 0xffb020 : 0x2de2c8);
    // camera tween
    if (this.camTarget) {
      this.camera.position.lerp(this.camTarget.pos, 0.08);
      this.controls.target.lerp(this.camTarget.look, 0.08);
      if (this.camera.position.distanceTo(this.camTarget.pos) < 0.5) this.camTarget = null;
    }
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  }
}

export { PARTS };
