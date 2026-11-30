// Cuentas de la pantalla «Clima»: avisos por máximo, frecuencia del sensor deducida de las lecturas, zona del
// semáforo térmico según STATUS, puntos de la gráfica, contorno de la gota y CSV. Puro: sin pantalla ni Bluetooth.
// Espejo de duinovisor/dominio/alarmas.py, ui/widgets/grafica.py (calcular_puntos), ui/widgets/indicadores.py
// (contorno_gota) y almacenamiento/exportar.py.
import { COLORES, LUZ_DE_ZONA, PERIODOS_MOVIL } from "./catalogo.js";
import { ledsDeZona } from "./automatismos.js";
import { mismaLuz } from "./luces.js";

export const ESCALA_T = [0, 50];      // °C: el rango del DHT11
export const ESCALA_H = [0, 100];     // %
export const MAX_EN_GRAFICA = 60;     // lecturas que se dibujan (como MAX_LECTURAS del escritorio)
export const MAX_LECTURAS = 100000;   // lecturas que se guardan para el CSV (como MAX_LECTURAS_CSV)

// "31,2" (coma decimal, sin ceros de más).
export const numeroTexto = (v) => String(Math.round(v * 10) / 10).replace(".", ",");

// ---------------------------------------------------------------- avisos
// Avisa cuando un valor se pasa y cuando vuelve a la normalidad (con histéresis). Igual que alarmas.py.
export class Alarma {
  constructor(nombre, unidad, { maximo = null, minimo = null, histeresis = 1.0 } = {}) {
    Alarma._validar(maximo, minimo);
    Object.assign(this, { nombre, unidad, maximo, minimo, histeresis, activa: false, motivo: "" });
  }

  static _validar(maximo, minimo) {
    if (maximo !== null && minimo !== null && minimo >= maximo) throw new Error("el mínimo debe ser menor que el máximo");
  }

  configurar(maximo, minimo = null) {
    Alarma._validar(maximo, minimo);
    Object.assign(this, { maximo, minimo });
  }

  reiniciar() {
    this.activa = false;
    this.motivo = "";
  }

  // "ACTIVA" al saltar, "RESUELTA" al normalizarse y null si no cambia nada.
  evaluar(valor) {
    if (valor === null || valor === undefined) return null;   // una lectura fallida no dispara ni apaga nada
    const u = this.unidad;
    if (!this.activa) {
      if (this.maximo !== null && valor > this.maximo) {
        this.activa = true;
        this.motivo = `${this.nombre} ${numeroTexto(valor)}${u} supera el máximo de ${numeroTexto(this.maximo)}${u}`;
        return "ACTIVA";
      }
      if (this.minimo !== null && valor < this.minimo) {
        this.activa = true;
        this.motivo = `${this.nombre} ${numeroTexto(valor)}${u} está bajo el mínimo de ${numeroTexto(this.minimo)}${u}`;
        return "ACTIVA";
      }
      return null;
    }
    const arribaOk = this.maximo === null || valor <= this.maximo - this.histeresis;
    const abajoOk = this.minimo === null || valor >= this.minimo + this.histeresis;
    if (arribaOk && abajoOk) {
      this.reiniciar();
      return "RESUELTA";
    }
    return null;
  }
}

// ---------------------------------------------------------------- frecuencia del sensor
// STATUS no dice cada cuánto mide la placa: se deduce del tiempo entre lecturas (Date.now() de cada DATA o
// DATA ERR). Se usa la mediana de los últimos intervalos y se ignoran los muy cortos, que son las lecturas que
// llegan de golpe cuando el Bluetooth del 101 se descongela. Devuelve ms (el de PERIODOS_MOVIL más cercano si
// está a ±25 %, o el valor redondeado al segundo) o null si aún no se sabe (hacen falta 4 lecturas). Si se
// pierde alguna lectura, su intervalo sale doble, pero la mediana no se mueve.
export const MIN_INTERVALO_MS = 500;

export function periodoEstimado(tiempos, cuantos = 7) {
  const intervalos = [];
  for (let i = 1; i < tiempos.length; i++) {
    const d = tiempos[i] - tiempos[i - 1];
    if (d >= MIN_INTERVALO_MS) intervalos.push(d);
  }
  const ultimos = intervalos.slice(-cuantos).sort((a, b) => a - b);
  if (ultimos.length < 3) return null;   // con menos, una sola lectura perdida engañaría
  const m = ultimos.length;
  const mediana = m % 2 ? ultimos[(m - 1) / 2] : (ultimos[m / 2 - 1] + ultimos[m / 2]) / 2;
  for (const [ms] of PERIODOS_MOVIL) if (Math.abs(mediana - ms) <= ms * 0.25) return ms;
  return Math.max(1000, Math.round(mediana / 1000) * 1000);
}

// "2 s", "1 min", "1 min 30 s".
export function duracionTexto(ms) {
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s} s`;
  const min = Math.floor(s / 60), resto = s % 60;
  return resto ? `${min} min ${resto} s` : `${min} min`;
}

// ---------------------------------------------------------------- semáforo térmico
// ¿Qué zona del semáforo térmico muestran las luces que devolvió STATUS? 0..2, -1 si están todas apagadas
// (recién activado, antes de la primera lectura) o null si no encajan (una luz a mano o una animación):
// entonces el semáforo ya no está activo.
export function zonaDeLeds(leds, seq = null) {
  if (seq) return null;
  if (!COLORES.every((c) => leds[c])) return null;
  const encaja = (esperadas) => COLORES.every((c) => mismaLuz(leds[c], esperadas[c]));
  for (let z = -1; z < LUZ_DE_ZONA.length; z++) if (encaja(ledsDeZona(z))) return z;
  return null;
}

// ---------------------------------------------------------------- dibujos
// Lecturas -> segmentos de puntos [x, y] de pantalla. Los huecos (null) cortan la línea; la lectura más
// reciente queda en el borde derecho. Igual que calcular_puntos del escritorio.
export function calcularPuntos(valores, ancho, alto, vmin, vmax, margen, capacidad = MAX_EN_GRAFICA) {
  const [izq, arriba, der, abajo] = margen;
  const w = ancho - izq - der, h = alto - arriba - abajo;
  const n = valores.length;
  const segmentos = [];
  let actual = [];
  valores.forEach((v, i) => {
    if (v === null || v === undefined) {
      if (actual.length) segmentos.push(actual);
      actual = [];
      return;
    }
    const pos = capacidad - n + i;
    const x = izq + (w * pos) / Math.max(capacidad - 1, 1);
    const frac = Math.min(Math.max((v - vmin) / (vmax - vmin), 0), 1);
    actual.push([x, arriba + h * (1 - frac)]);
  });
  if (actual.length) segmentos.push(actual);
  return segmentos;
}

// Puntos de una gota: un círculo de radio r centrado en (cx, cy) y una punta a 2r por encima. Las rectas desde
// la punta tocan el círculo a 60° de la vertical. Igual que contorno_gota del escritorio.
export function contornoGota(cx, cy, r, n = 48) {
  const puntos = [[cx, cy - 2 * r]];
  for (let k = 0; k <= n; k++) {
    const a = ((60 + (240 * k) / n) * Math.PI) / 180;
    puntos.push([cx + r * Math.sin(a), cy - r * Math.cos(a)]);
  }
  return puntos;
}

// ---------------------------------------------------------------- CSV
// lecturas: [{en: Date, t, h}] (t y h null si el sensor falló). Mismo formato que exportar.py: se abre bien en
// Excel (el BOM hace que reconozca los acentos).
export const ENCABEZADO_CSV = ["fecha_hora", "temperatura_c", "humedad_pct", "estado"];

const dos = (n) => String(n).padStart(2, "0");
export const fechaHora = (d) =>
  `${d.getFullYear()}-${dos(d.getMonth() + 1)}-${dos(d.getDate())} ${dos(d.getHours())}:${dos(d.getMinutes())}:${dos(d.getSeconds())}`;

export function csvLecturas(lecturas) {
  const filas = [ENCABEZADO_CSV.join(",")];
  for (const { en, t, h } of lecturas) {
    const ok = t !== null && h !== null;
    filas.push([fechaHora(en), ok ? t.toFixed(1) : "", ok ? h.toFixed(1) : "", ok ? "ok" : "error de sensor"].join(","));
  }
  return "﻿" + filas.join("\r\n") + "\r\n";
}

// "duinovisor-lecturas-20261128-1530.csv"
export const nombreCsv = (d) =>
  `duinovisor-lecturas-${d.getFullYear()}${dos(d.getMonth() + 1)}${dos(d.getDate())}-${dos(d.getHours())}${dos(d.getMinutes())}.csv`;
