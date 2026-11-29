import assert from "node:assert/strict";
import { test } from "node:test";

import {
  ACENTOS, PALETAS, TEMAS, acentoValido, coloresAcento, mezclar, resolverTema, temaValido, variables,
} from "../js/tema.js";

test("las dos paletas tienen los mismos colores", () => {
  assert.deepEqual(Object.keys(PALETAS.claro), Object.keys(PALETAS.oscuro));
  for (const p of Object.values(PALETAS)) for (const c of Object.values(p)) assert.match(c, /^#[0-9a-f]{6}$/);
});

test("cada acento tiene rótulo y un color para cada tema", () => {
  assert.equal(Object.keys(ACENTOS).length, 5);
  for (const [rotulo, claro, oscuro] of Object.values(ACENTOS)) {
    assert.ok(rotulo);
    assert.match(claro, /^#[0-9a-f]{6}$/);
    assert.match(oscuro, /^#[0-9a-f]{6}$/);
  }
});

test("«Automático» sigue al sistema", () => {
  assert.equal(resolverTema("auto", true), "oscuro");
  assert.equal(resolverTema("auto", false), "claro");
  assert.equal(resolverTema("claro", true), "claro");
  assert.equal(resolverTema("oscuro", false), "oscuro");
  assert.equal(resolverTema("rarísimo", true), "oscuro");
  assert.ok(temaValido("auto") && !temaValido("rojo") && TEMAS.length === 3);
  assert.ok(acentoValido("rosa") && !acentoValido("toString"));
});

test("los colores mezclados salen iguales que en el escritorio", () => {
  // Valores de duinovisor/ui/tema.py (ACENTO, ACENTO_SUAVE, ACENTO_HOVER).
  assert.deepEqual(coloresAcento("claro", "azul"), { acento: "#2563eb", suave: "#e9effd", hover: "#1f54c8" });
  assert.deepEqual(coloresAcento("oscuro", "ambar"), { acento: "#e9a24b", suave: "#43372b", hover: "#ecb066" });
  assert.deepEqual(coloresAcento("oscuro", "rosa"), { acento: "#f472b6", suave: "#44303c", hover: "#f687c1" });
  assert.equal(mezclar("#000000", "#ffffff", 0.5), "#808080");    // 127,5 -> 128 (al par, como Python)
  assert.equal(mezclar("#000000", "#030303", 0.5), "#020202");    // 1,5 -> 2
  assert.equal(mezclar("#000000", "#050505", 0.5), "#020202");    // 2,5 -> 2
});

test("las variables CSS cubren todo lo que usa la hoja de estilos", () => {
  for (const paleta of ["claro", "oscuro"]) {
    const v = variables(paleta, "verde");
    for (const nombre of ["--fondo", "--superficie", "--superficie-2", "--borde", "--pista", "--texto", "--texto-suave",
      "--texto-tenue", "--ok", "--error", "--alarma", "--acento", "--acento-texto", "--acento-suave", "--acento-hover",
      "--aviso", "--temperatura", "--humedad", "--sombra"]) {
      assert.ok(v[nombre], `${paleta}: falta ${nombre}`);
    }
    assert.equal(v["--acento"], ACENTOS.verde[paleta === "claro" ? 1 : 2]);
  }
  assert.equal(variables("claro", "inventado")["--acento"], ACENTOS.azul[1]);
});
