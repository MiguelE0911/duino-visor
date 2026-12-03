import assert from "node:assert/strict";
import { test } from "node:test";

import { MusicaLocal, duracionMelodia } from "../js/automatismos.js";
import { BRILLO_MUSICA, COLORES, MELODIAS, PLACA_DE_FABRICA, VOLUMEN_MAX } from "../js/catalogo.js";
import {
  anotarPlaca, cortaLaMusica, melodiaQueEmpieza, placaDesconocida, placaVisible, siguienteValor,
} from "../js/placa.js";

test("al conectar no se sabe nada de la bocina, la matriz ni la pantalla", () => {
  const p = placaDesconocida();
  assert.equal(p.sonido, null);
  assert.equal(p.volumen, null);
  assert.deepEqual(p.matriz, { activa: null, brillo: null, giro: null });
  assert.equal(p.lcdMapa, null);
});

test("cada orden aceptada fija su valor, también si se escribió en la terminal", () => {
  let p = placaDesconocida();
  for (const orden of ["BUZZ OFF", "buzz vol 3", "MAT ON", "MAT BRILLO 9", "MAT GIRO 2", "LCD MAPA 2"]) p = anotarPlaca(p, orden);
  assert.deepEqual(p, { sonido: false, volumen: 3, melodia: null, matriz: { activa: true, brillo: 9, giro: 2 }, lcdMapa: 2 });
  const antes = structuredClone(p);
  anotarPlaca(p, "MAT BRILLO 1");
  assert.deepEqual(p, antes);                                         // no cambia el estado que recibe
  assert.deepEqual(anotarPlaca(p, "LCD"), p);                         // probar la pantalla no cambia nada
});

test("la melodía empieza con BUZZ MUSICA y la corta lo que mueve las luces o silencia la bocina", () => {
  const sonando = anotarPlaca(placaDesconocida(), "BUZZ MUSICA CUMPLE");
  assert.equal(sonando.melodia, "CUMPLE");
  for (const orden of [`LED ${COLORES[0]} ON 9`, "SEQ VIAL", "SEQ OFF", "TERMO 22 28", "TERMO OFF", "BUZZ OFF",
    "BUZZ TIPO PASIVA", "BUZZ MUSICA PARAR"]) {
    assert.equal(cortaLaMusica(orden), true, orden);
    assert.equal(anotarPlaca(sonando, orden).melodia, null, orden);
  }
  for (const orden of ["SEQ PAUSA", "SEQ SEGUIR", "BUZZ ON", "BUZZ VOL 2", "BUZZ TONO 1000 200", "MAT OFF", "LCD", "DHT 2000"]) {
    assert.equal(cortaLaMusica(orden), false, orden);
    assert.equal(anotarPlaca(sonando, orden).melodia, "CUMPLE", orden);
  }
  assert.equal(anotarPlaca(sonando, "BUZZ MUSICA NAVIDAD").melodia, "NAVIDAD");
  assert.equal(melodiaQueEmpieza("BUZZ MUSICA PARAR"), null);
});

test("− / + parten del valor de fábrica si no se sabe el actual, y no salen del rango", () => {
  assert.equal(siguienteValor("volumen", null, -1), PLACA_DE_FABRICA.volumen - 1);
  assert.equal(siguienteValor("volumen", null, +1), VOLUMEN_MAX);
  assert.equal(siguienteValor("brillo", null, +1), PLACA_DE_FABRICA.matriz.brillo + 1);
  assert.equal(siguienteValor("brillo", 0, -1), 0);
  assert.equal(siguienteValor("giro", 2, +1), 3);
  assert.equal(siguienteValor("giro", 3, +1), 3);
});

test("se ve lo que espera a enviarse por encima de lo confirmado", () => {
  const confirmado = anotarPlaca(placaDesconocida(), "MAT BRILLO 4");
  const v = placaVisible(confirmado, { brillo: 7, volumen: 2 });
  assert.equal(v.matriz.brillo, 7);
  assert.equal(v.volumen, 2);
  assert.equal(v.matriz.giro, null);
  assert.deepEqual(placaVisible(confirmado, {}), confirmado);
});

test("la música local enciende un LED por nota, en orden, y se acaba con la última", () => {
  const m = new MusicaLocal();
  assert.equal(m.brillos(0), null);
  m.iniciar("CUMPLE", 1000);
  const notas = MELODIAS.find(([clave]) => clave === "CUMPLE")[2];
  let inicio = 1000;
  notas.forEach(([hz, ms], k) => {
    const b = m.brillos(inicio);
    assert.deepEqual(b, Object.fromEntries(COLORES.map((c, i) => [c, hz > 0 && i === k % COLORES.length ? BRILLO_MUSICA : 0])));
    inicio += ms;
  });
  assert.equal(inicio - 1000, duracionMelodia("CUMPLE"));
  assert.equal(m.terminada(inicio - 1), false);
  assert.equal(m.terminada(inicio), true);
  assert.equal(m.brillos(inicio), null);
  assert.throws(() => m.iniciar("NOEXISTE", 0));
});
