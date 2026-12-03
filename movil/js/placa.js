// Bocina, matriz y pantalla vistas desde la app. La placa no cuenta cómo las tiene (STATUS no lo dice) y el 101 no
// se reinicia al reconectar por Bluetooth, así que al conectar no se sabe nada: cada valor empieza en null y la
// pantalla muestra «—» hasta que la placa acepta una orden que lo fija. Puro: sin Bluetooth ni pantalla.
import { MAT_BRILLO_MAX, MAT_GIRO_MAX, PLACA_DE_FABRICA, VOLUMEN_MAX, VOLUMEN_MIN } from "./catalogo.js";

export const placaDesconocida = () => ({
  sonido: null, volumen: null, melodia: null, matriz: { activa: null, brillo: null, giro: null }, lcdMapa: null,
});

const palabras = (orden) => orden.trim().toUpperCase().split(/\s+/);

// ¿Corta esta orden (ya aceptada) la melodía que suena? En la placa, la última orden manda: un LED, SEQ (salvo
// PAUSA y SEGUIR) y TERMO mueven las luces; BUZZ OFF, BUZZ TIPO y otra BUZZ MUSICA silencian la bocina.
export function cortaLaMusica(orden) {
  const [que, accion] = palabras(orden);
  if (que === "LED" || que === "TERMO") return true;
  if (que === "SEQ") return accion !== "PAUSA" && accion !== "SEGUIR";
  return que === "BUZZ" && (accion === "OFF" || accion === "TIPO" || accion === "MUSICA");
}

// La melodía que empieza con esta orden, o null.
export function melodiaQueEmpieza(orden) {
  const [que, accion, nombre] = palabras(orden);
  return que === "BUZZ" && accion === "MUSICA" && nombre !== "PARAR" ? nombre : null;
}

// El estado tras una orden que la placa aceptó (OK), sea de la pestaña Placa o escrita en la terminal.
// No cambia `estado`: devuelve uno nuevo.
export function anotarPlaca(estado, orden) {
  const [que, accion, valor] = palabras(orden);
  const v = Number(valor);
  const nuevo = { ...estado, matriz: { ...estado.matriz } };
  if (cortaLaMusica(orden)) nuevo.melodia = melodiaQueEmpieza(orden);
  if (que === "BUZZ") {
    if (accion === "ON" || accion === "OFF") nuevo.sonido = accion === "ON";
    else if (accion === "VOL") nuevo.volumen = v;
  } else if (que === "MAT") {
    if (accion === "ON" || accion === "OFF") nuevo.matriz.activa = accion === "ON";
    else if (accion === "BRILLO") nuevo.matriz.brillo = v;
    else if (accion === "GIRO") nuevo.matriz.giro = v;
  } else if (que === "LCD" && accion === "MAPA") {
    nuevo.lcdMapa = v;
  }
  return nuevo;
}

// Los números que se cambian con − / +: su rango y su valor de fábrica.
export const AJUSTES_CON_PASOS = {
  volumen: { min: VOLUMEN_MIN, max: VOLUMEN_MAX, fabrica: PLACA_DE_FABRICA.volumen },
  brillo: { min: 0, max: MAT_BRILLO_MAX, fabrica: PLACA_DE_FABRICA.matriz.brillo },
  giro: { min: 0, max: MAT_GIRO_MAX, fabrica: PLACA_DE_FABRICA.matriz.giro },
};

// El valor tras tocar − (paso −1) o + (paso +1). Si no se sabe el actual, se parte del de fábrica (lo que tiene la
// placa si nadie lo cambió). Nunca sale del rango.
export function siguienteValor(nombre, actual, paso) {
  const { min, max, fabrica } = AJUSTES_CON_PASOS[nombre];
  return Math.min(max, Math.max(min, (actual ?? fabrica) + paso));
}

// Lo que muestra la pestaña: lo confirmado, con encima lo que se está por enviar (− / + esperan a que dejes de tocar).
export function placaVisible(estado, pendientes) {
  const { volumen = estado.volumen, brillo = estado.matriz.brillo, giro = estado.matriz.giro } = pendientes;
  return { ...estado, volumen, matriz: { ...estado.matriz, brillo, giro } };
}
