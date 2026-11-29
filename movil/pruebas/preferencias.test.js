import assert from "node:assert/strict";
import { test } from "node:test";

import { POR_DEFECTO, cargar, guardar } from "../js/preferencias.js";

const memoria = () => {
  const datos = new Map();
  return { getItem: (k) => datos.get(k) ?? null, setItem: (k, v) => datos.set(k, String(v)), datos };
};

test("sin nada guardado valen los valores por defecto (y son una copia)", () => {
  const p = cargar(memoria());
  assert.deepEqual(p, POR_DEFECTO);
  p.termo.tmin = 5;
  assert.equal(POR_DEFECTO.termo.tmin, 22);
});

test("lo guardado se recupera", () => {
  const m = memoria();
  const p = cargar(m);
  p.termo = { activo: true, tmin: 20, tmax: 26 };
  assert.equal(guardar(m, p), true);
  assert.deepEqual(cargar(m).termo, { activo: true, tmin: 20, tmax: 26 });
});

test("solo se aceptan valores del mismo tipo; lo demás vuelve al valor por defecto", () => {
  const m = memoria();
  m.setItem("duinovisor", JSON.stringify({ termo: { activo: "sí", tmin: 18, tmax: null, otro: 1 }, avisos: 3, raro: true }));
  const p = cargar(m);
  assert.deepEqual(p.termo, { activo: false, tmin: 18, tmax: 28 });
  assert.deepEqual(p.avisos, POR_DEFECTO.avisos);
  assert.equal("raro" in p, false);
});

test("un almacén roto o bloqueado no rompe la app", () => {
  const m = memoria();
  m.setItem("duinovisor", "{no es json");
  assert.deepEqual(cargar(m), POR_DEFECTO);
  const bloqueado = { getItem() { throw new Error("bloqueado"); }, setItem() { throw new Error("bloqueado"); } };
  assert.deepEqual(cargar(bloqueado), POR_DEFECTO);
  assert.deepEqual(cargar(undefined), POR_DEFECTO);
  assert.equal(guardar(bloqueado, POR_DEFECTO), false);
});
