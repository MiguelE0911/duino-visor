// Genera los íconos PNG de la app (los que pide Android para instalarla) a partir de los SVG de iconos/.
// Usa Edge o Chrome sin ventana. Hay que volver a correrlo si se cambia icono.svg o icono-maskable.svg:
//   cd movil && node pruebas/herramientas/iconos.mjs
// Si el navegador está en otro lugar: NAVEGADOR="ruta/al/navegador" node pruebas/herramientas/iconos.mjs
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ICONOS = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "iconos");
const SALIDAS = [
  ["icono.svg", "icono-192.png", 192],
  ["icono.svg", "icono-512.png", 512],
  ["icono.svg", "icono-180.png", 180],
  ["icono-maskable.svg", "icono-maskable-512.png", 512],
];

const CANDIDATOS = [
  process.env.NAVEGADOR,
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
].filter(Boolean);
const navegador = CANDIDATOS.find((r) => existsSync(r));
if (!navegador) {
  console.error("No encontré Edge ni Chrome. Indica la ruta con la variable NAVEGADOR.");
  process.exit(1);
}

const PUERTO = 9335;
const perfil = mkdtempSync(join(tmpdir(), "duinovisor-iconos-"));
const proceso = spawn(navegador, ["--headless=new", `--remote-debugging-port=${PUERTO}`, `--user-data-dir=${perfil}`,
  "--no-first-run", "--disable-extensions", "about:blank"], { stdio: "ignore" });
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

try {
  let destinos = [];
  for (let i = 0; i < 50 && !destinos.length; i++) {
    try { destinos = await (await fetch(`http://127.0.0.1:${PUERTO}/json`)).json(); } catch { await esperar(200); }
  }
  const ws = new WebSocket(destinos.find((d) => d.type === "page").webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener("open", r));
  let id = 0;
  const pendientes = new Map();
  ws.addEventListener("message", (ev) => {
    const m = JSON.parse(ev.data);
    pendientes.get(m.id)?.(m);
    pendientes.delete(m.id);
  });
  const cdp = (method, params = {}) => new Promise((r) => { const n = ++id; pendientes.set(n, r); ws.send(JSON.stringify({ id: n, method, params })); });

  await cdp("Page.enable");
  await cdp("Emulation.setDefaultBackgroundColorOverride", { color: { r: 0, g: 0, b: 0, a: 0 } });  // esquinas transparentes
  for (const [svg, png, lado] of SALIDAS) {
    await cdp("Emulation.setDeviceMetricsOverride", { width: lado, height: lado, deviceScaleFactor: 1, mobile: false });
    await cdp("Page.navigate", { url: pathToFileURL(join(ICONOS, svg)).href });
    await esperar(400);
    const r = await cdp("Page.captureScreenshot", { format: "png", clip: { x: 0, y: 0, width: lado, height: lado, scale: 1 } });
    writeFileSync(join(ICONOS, png), Buffer.from(r.result.data, "base64"));
    console.log(`${png} (${lado}×${lado}) desde ${svg}`);
  }
  ws.close();
} finally {
  proceso.kill();
  await esperar(300);
  try { rmSync(perfil, { recursive: true, force: true }); } catch { /* el navegador aún lo usa: queda en temp */ }
}
