import assert from "node:assert/strict";
import { test } from "node:test";

import { COLORES, LUZ_DE_ZONA, PERIODOS_MOVIL } from "../js/catalogo.js";
import { ledsDeZona } from "../js/automatismos.js";
import {
  Alarma, calcularPuntos, contornoGota, csvLecturas, duracionTexto, nombreCsv, numeroTexto, periodoEstimado, zonaDeLeds,
} from "../js/clima.js";
import { leerStatus } from "../js/protocolo.js";

// ---------------------------------------------------------------- avisos (los mismos casos que test_alarmas.py)
test("aviso por máximo con histéresis", () => {
  const a = new Alarma("Humedad", " %", { maximo: 80, histeresis: 2 });
  assert.equal(a.evaluar(79), null);
  assert.equal(a.activa, false);
  assert.equal(a.evaluar(81), "ACTIVA");
  assert.ok(a.activa && a.motivo.includes("81") && a.motivo.includes("80"));
  assert.equal(a.evaluar(90), null);                 // ya estaba activa: no repite el aviso
  assert.equal(a.evaluar(79), null);                 // aún no baja lo suficiente
  assert.ok(a.activa);
  assert.equal(a.evaluar(78), "RESUELTA");
  assert.equal(a.activa, false);
});

test("aviso por mínimo; una lectura fallida no cambia nada", () => {
  const a = new Alarma("Temperatura", " °C", { maximo: 35, minimo: 10, histeresis: 1 });
  assert.equal(a.evaluar(null), null);
  assert.equal(a.evaluar(9), "ACTIVA");
  assert.ok(a.motivo.includes("bajo el mínimo"));
  assert.equal(a.evaluar(null), null);
  assert.ok(a.activa);
  assert.equal(a.evaluar(10.5), null);
  assert.equal(a.evaluar(11), "RESUELTA");
});

test("el aviso valida los umbrales y se reinicia", () => {
  assert.throws(() => new Alarma("x", "", { maximo: 10, minimo: 20 }));
  const a = new Alarma("x", "", { maximo: 10 });
  a.evaluar(11);
  a.reiniciar();
  assert.equal(a.activa, false);
  assert.equal(a.evaluar(11), "ACTIVA");
});

test("el motivo usa coma decimal", () => {
  const a = new Alarma("Temperatura", " °C", { maximo: 30 });
  a.evaluar(31.2);
  assert.equal(a.motivo, "Temperatura 31,2 °C supera el máximo de 30 °C");
  assert.equal(numeroTexto(24), "24");
});

// ---------------------------------------------------------------- frecuencia
const cada = (ms, n, desde = 0) => Array.from({ length: n }, (_, i) => desde + i * ms);

test("la frecuencia se deduce del tiempo entre lecturas", () => {
  assert.equal(periodoEstimado([]), null);
  assert.equal(periodoEstimado(cada(2000, 3)), null);          // con tres lecturas aún no se fía
  for (const [ms] of PERIODOS_MOVIL) assert.equal(periodoEstimado(cada(ms, 6)), ms);
  assert.equal(periodoEstimado([0, 2100, 3950, 6020, 8000]), 2000); // pequeñas variaciones del Bluetooth
});

test("una lectura perdida por el Bluetooth no cambia la frecuencia", () => {
  assert.equal(periodoEstimado([0, 2000, 6000, 8000]), 2000);
  assert.equal(periodoEstimado([0, 4000, 6000, 8000, 12000, 14000]), 2000);
});

test("las lecturas que llegan de golpe tras un atasco no cuentan", () => {
  const atasco = [...cada(5000, 4), 40000, 40050, 40100, 40150, 45000, 50000];
  assert.equal(periodoEstimado(atasco), 5000);
});

test("un periodo que el celular no ofrece se redondea al segundo", () => {
  assert.equal(periodoEstimado(cada(1000, 6)), 1000);
  assert.equal(periodoEstimado(cada(120000, 4)), 120000);
  assert.equal(duracionTexto(1000), "1 s");
  assert.equal(duracionTexto(60000), "1 min");
  assert.equal(duracionTexto(90000), "1 min 30 s");
});

// ---------------------------------------------------------------- semáforo térmico
const statusDe = (cfgs) => leerStatus(COLORES.map((c) => {
  const x = cfgs[c];
  return `${c} ${x.modo} ${x.modo === "OFF" ? 0 : x.brillo} ${x.modo === "BLINK" ? x.on_ms : 0} ${x.modo === "BLINK" ? x.off_ms : 0} 0`;
}).concat("SEQ OFF")).leds;

test("STATUS dice en qué zona está el semáforo térmico", () => {
  for (let z = 0; z < LUZ_DE_ZONA.length; z++) assert.equal(zonaDeLeds(statusDe(ledsDeZona(z))), z);
  assert.equal(zonaDeLeds(statusDe(ledsDeZona(-1))), -1);      // todas apagadas: aún sin lectura
});

test("una luz puesta a mano o una animación quieren decir que el semáforo ya no está", () => {
  const leds = statusDe(ledsDeZona(0));
  const otra = COLORES.find((c) => c !== LUZ_DE_ZONA[0].color);
  assert.equal(zonaDeLeds({ ...leds, [otra]: { ...leds[otra], modo: "ON", brillo: 255 } }), null);
  const propia = LUZ_DE_ZONA[0].color;
  assert.equal(zonaDeLeds({ ...leds, [propia]: { ...leds[propia], brillo: 100 } }), null);
  assert.equal(zonaDeLeds(leds, { nombre: "VIAL", vel: 100, pausada: false }), null);
  assert.equal(zonaDeLeds({}), null);
});

// ---------------------------------------------------------------- dibujos
test("la gráfica alinea a la derecha y corta en los huecos", () => {
  const margen = [10, 10, 10, 10];
  const seg = calcularPuntos([0, 50, null, 100], 120, 120, 0, 100, margen, 4);
  assert.equal(seg.length, 2);
  assert.deepEqual(seg[0], [[10, 110], [43.333333333333336, 60]]);
  assert.deepEqual(seg[1], [[110, 10]]);
  const pocas = calcularPuntos([200], 120, 120, 0, 100, margen, 4);   // se recorta al tope
  assert.deepEqual(pocas, [[[110, 10]]]);
});

test("la gota tiene la punta arriba y el fondo a r por debajo del centro", () => {
  const p = contornoGota(50, 60, 20, 48);
  assert.deepEqual(p[0], [50, 20]);
  assert.equal(p.length, 50);
  const ys = p.map(([, y]) => y);
  assert.ok(Math.abs(Math.max(...ys) - 80) < 1e-9);
  assert.ok(Math.abs(p[1][0] - p.at(-1)[0] - 2 * 20 * Math.sin(Math.PI / 3)) < 1e-9);  // simétrica
});

// ---------------------------------------------------------------- CSV
test("el CSV tiene el mismo formato que el del escritorio", () => {
  const en = new Date(2026, 10, 28, 9, 5, 7);
  const texto = csvLecturas([{ en, t: 24.5, h: 51 }, { en, t: null, h: null }]);
  assert.ok(texto.startsWith("﻿"));
  assert.deepEqual(texto.slice(1).split("\r\n"), [
    "fecha_hora,temperatura_c,humedad_pct,estado",
    "2026-11-28 09:05:07,24.5,51.0,ok",
    "2026-11-28 09:05:07,,,error de sensor",
    "",
  ]);
  assert.equal(nombreCsv(en), "duinovisor-lecturas-20261128-0905.csv");
});
