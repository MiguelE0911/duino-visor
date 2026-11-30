import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { ARCHIVOS, VERSION, nombreCache } from "../js/fuera-de-linea.js";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..");
const aqui = (ruta) => join(RAIZ, ruta);

// Todos los archivos de una carpeta (con subcarpetas), como rutas relativas a movil/ con "/".
function archivosDe(carpeta) {
  return readdirSync(aqui(carpeta), { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile())
    .map((e) => relative(RAIZ, join(e.parentPath ?? e.path, e.name)).replaceAll("\\", "/"));
}

test("lo que se guarda para abrir sin internet incluye cada archivo de la app", () => {
  const esperados = ["index.html", "manifest.json", ...archivosDe("js"), ...archivosDe("css"), ...archivosDe("iconos")];
  const faltan = esperados.filter((a) => !ARCHIVOS.includes(a));
  assert.deepEqual(faltan, [], "agrégalos a ARCHIVOS en js/fuera-de-linea.js");
});

test("todo lo de la lista existe y no se repite", () => {
  for (const a of ARCHIVOS) if (a !== "./") assert.ok(existsSync(aqui(a)), `no existe ${a}`);
  assert.equal(new Set(ARCHIVOS).size, ARCHIVOS.length);
  assert.ok(ARCHIVOS.includes("./"), "la página se pide como ./");
  assert.equal(nombreCache(), `duinovisor-${VERSION}`);
});

test("el service worker usa la lista compartida", () => {
  const sw = readFileSync(aqui("sw.js"), "utf8");
  assert.match(sw, /from "\.\/js\/fuera-de-linea\.js"/);
  const app = readFileSync(aqui("js/app.js"), "utf8");
  assert.match(app, /serviceWorker\.register\("sw\.js", \{ type: "module" \}\)/);
});

// Ancho y alto de un PNG: están en la cabecera IHDR (bytes 16 a 23).
function medidasPng(ruta) {
  const b = readFileSync(ruta);
  assert.equal(b.subarray(1, 4).toString("ascii"), "PNG", `${ruta} no es un PNG`);
  return [b.readUInt32BE(16), b.readUInt32BE(20)];
}

test("el manifest tiene lo que pide Android para instalar la app", () => {
  const m = JSON.parse(readFileSync(aqui("manifest.json"), "utf8"));
  for (const campo of ["name", "short_name", "start_url", "scope", "display", "icons", "background_color", "theme_color"]) {
    assert.ok(m[campo], `falta ${campo}`);
  }
  assert.equal(m.display, "standalone");
  // Rutas relativas: la app vive en /duino-visor/ en GitHub Pages y en / en localhost.
  for (const ruta of [m.start_url, m.scope, m.id, ...m.icons.map((i) => i.src)]) assert.ok(!ruta.startsWith("/"), ruta);
  const png = (proposito, lado) => m.icons.some((i) => i.type === "image/png" && i.purpose === proposito && i.sizes === `${lado}x${lado}`);
  assert.ok(png("any", 192) && png("any", 512) && png("maskable", 512));
});

test("cada ícono del manifest existe y mide lo que dice", () => {
  const m = JSON.parse(readFileSync(aqui("manifest.json"), "utf8"));
  for (const icono of m.icons) {
    assert.ok(existsSync(aqui(icono.src)), `no existe ${icono.src}`);
    assert.ok(ARCHIVOS.includes(icono.src), `${icono.src} no se guarda para abrir sin internet`);
    if (icono.type !== "image/png") continue;
    const [ancho, alto] = medidasPng(aqui(icono.src));
    assert.equal(`${ancho}x${alto}`, icono.sizes, icono.src);
  }
  assert.deepEqual(medidasPng(aqui("iconos/icono-180.png")), [180, 180]);
});

test("la página enlaza el manifest y los íconos", () => {
  const html = readFileSync(aqui("index.html"), "utf8");
  assert.match(html, /<link rel="manifest" href="manifest\.json">/);
  assert.match(html, /<link rel="apple-touch-icon" href="iconos\/icono-180\.png">/);
});
