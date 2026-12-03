// La placa simulada se compara con el sketch compilado en tests/firmware/test_sketch.py; aquí van los casos
// que dependen del tiempo (animaciones, sensor, semáforo térmico) y el transporte de demostración.
import assert from "node:assert/strict";
import { test } from "node:test";

import { duracionMelodia } from "../js/automatismos.js";
import { COLORES, LUZ_DE_ZONA, MELODIAS, SECUENCIAS } from "../js/catalogo.js";
import { Envio } from "../js/envio.js";
import { leerStatus } from "../js/protocolo.js";
import { PlacaSimulada, TransporteDemo } from "../js/simulador.js";

const estadoDe = (placa, t) => leerStatus(placa.procesar("STATUS", t).filter((l) => l.startsWith("STATE ")).map((l) => l.slice(6)));

test("el sensor manda DATA con el periodo pedido", () => {
  const p = new PlacaSimulada();
  p.procesar("DHT 1000", 0);
  const datos = [];
  for (let t = 0; t <= 3000; t += 10) datos.push(...p.tick(t));
  assert.equal(datos.length, 3);
  assert.match(datos[0], /^DATA T=\d+\.0 H=\d+\.0$/);
});

test("una animación cambia los LEDs con el tiempo y se ve en STATUS", () => {
  const p = new PlacaSimulada();
  assert.deepEqual(p.procesar("SEQ VIAL", 0), ["OK SEQ"]);
  const encendidos = (t) => Object.entries(estadoDe(p, t).leds).filter(([, l]) => l.modo === "ON").map(([c]) => c);
  const [[ms0, paso0], [, paso1]] = SECUENCIAS.VIAL;
  assert.deepEqual(encendidos(100), Object.keys(paso0));
  assert.deepEqual(encendidos(ms0 + 100), Object.keys(paso1));
  assert.deepEqual(estadoDe(p, 5100).seq, { nombre: "VIAL", vel: 100, pausada: false });
});

test("el semáforo térmico enciende el LED de la zona", () => {
  const p = new PlacaSimulada();
  p.lectura = () => [30, 50];                                 // hace calor
  p.procesar("TERMO 22 28", 0);
  p.tick(5000);
  const leds = estadoDe(p, 5000).leds;
  const calor = LUZ_DE_ZONA[2];
  assert.equal(leds[calor.color].modo, calor.modo);
  assert.equal(COLORES.filter((c) => leds[c].modo !== "OFF").length, 1);
});

test("el transporte de demostración responde por el mismo camino que el Bluetooth", async () => {
  const t = new TransporteDemo({ retardoMs: 1 });
  const estados = [];
  t.alEstado = (e) => estados.push(e);
  const envio = new Envio((o) => t.escribir(o));
  t.alLinea = (l) => envio.recibir(l);
  await t.conectar();
  const { respuesta } = await envio.enviar("PING");
  assert.equal(respuesta.tipo, "PONG");
  const { estados: lineas } = await envio.enviar("STATUS");
  assert.equal(lineas.length, COLORES.length + 1);
  await assert.rejects(envio.enviar(`LED ${COLORES[0]} ON 300`), /brillo 0-255/);
  t.desconectar();
  assert.deepEqual(estados, ["conectando", "conectado", "desconectado"]);
});

test("la placa simulada contesta BUZZ, MAT y LCD como el sketch", () => {
  const p = new PlacaSimulada();
  for (const orden of ["BUZZ ON", "buzz vol 2", "BUZZ MUSICA CUMPLE", "BUZZ MUSICA PARAR", "BUZZ TONO 1000 200", "BUZZ ALARMA"]) {
    assert.deepEqual(p.procesar(orden, 0), ["OK BUZZ"], orden);
  }
  assert.equal(p.volumen, 2);
  assert.deepEqual(p.procesar("BUZZ VOL 9", 0), ["ERR volumen 1-5"]);
  assert.deepEqual(p.procesar("BUZZ MUSICA XX", 0), ["ERR musica ESTRELLITA | CUMPLE | NAVIDAD | PARAR"]);
  assert.deepEqual(p.procesar("BUZZ TONO 50 100", 0), ["ERR tono 100-5000 Hz, 20-2000 ms"]);
  assert.deepEqual(p.procesar("MAT BRILLO 9", 0), ["OK MAT"]);
  assert.equal(p.matriz.brillo, 9);
  assert.deepEqual(p.procesar("MAT GIRO 7", 0), ["ERR giro 0-3"]);
  assert.deepEqual(p.procesar("MAT", 0), ["ERR uso MAT ON | OFF | BRILLO 0-15 | GIRO 0-3"]);
  assert.deepEqual(p.procesar("LCD", 0), ["OK LCD 27"]);
  assert.deepEqual(p.procesar("LCD MAPA 2", 0), ["OK LCD MAPA 2"]);
  assert.deepEqual(p.procesar("LCD MAPA 5", 0), ["ERR mapa 1-2"]);
});

test("con música, cada nota enciende un LED distinto y al acabar se apaga todo", () => {
  const p = new PlacaSimulada();
  p.procesar("SEQ VIAL", 0);
  assert.deepEqual(p.procesar("BUZZ MUSICA CUMPLE", 0), ["OK BUZZ"]);
  const encendidos = (t) => Object.entries(estadoDe(p, t).leds).filter(([, l]) => l.modo === "ON").map(([c]) => c);
  const notas = MELODIAS.find(([clave]) => clave === "CUMPLE")[2];
  assert.equal(estadoDe(p, 0).seq, null);                     // la música corta la animación
  assert.deepEqual(encendidos(0), [COLORES[0]]);              // 1.ª nota: el primer LED
  assert.deepEqual(encendidos(notas[0][1]), [COLORES[1]]);    // 2.ª nota: el siguiente
  assert.equal(encendidos(duracionMelodia("CUMPLE") - 1).length, 1);
  assert.deepEqual(encendidos(duracionMelodia("CUMPLE")), []);  // acabó: todo apagado
});

test("lo que mueve las luces corta la música, y la música corta el semáforo térmico", () => {
  const p = new PlacaSimulada();
  p.lectura = () => [30, 50];
  p.procesar("TERMO 22 28", 0);
  p.procesar("BUZZ MUSICA NAVIDAD", 0);
  p.tick(3000);                                               // una lectura con calor: el semáforo no vuelve
  assert.equal(p.termoActivo, false);
  for (const orden of [`LED ${COLORES[1]} ON 20`, "SEQ VIAL", "SEQ OFF", "TERMO 22 28", "TERMO OFF", "BUZZ OFF",
    "BUZZ TIPO PASIVA", "BUZZ MUSICA PARAR"]) {
    p.procesar("BUZZ MUSICA NAVIDAD", 0);
    p.procesar(orden, 100);
    assert.equal(p.musica.activa, false, orden);
  }
  p.procesar("BUZZ MUSICA NAVIDAD", 0);
  for (const orden of ["BUZZ ON", "BUZZ VOL 2", "BUZZ TONO 1000 200", "MAT OFF", "LCD", "STATUS"]) p.procesar(orden, 100);
  assert.equal(p.musica.activa, true);                        // lo que no toca las luces no la corta
});
