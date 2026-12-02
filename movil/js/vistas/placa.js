// Pantalla «Placa»: bocina (sonido, volumen y melodías), matriz de LEDs 8x8 y pantalla LCD. Como la tarjeta
// «Bocina» y las órdenes MAT y LCD del escritorio. Solo crea y pinta elementos: lo que pasa al tocar lo decide
// app.js. La placa no cuenta cómo tiene estos ajustes: se muestra lo último que se le envió.
// (La terminal, con el registro y la orden a mano, está en index.html, debajo de estas tarjetas.)
import { MAT_BRILLO_MAX, MAT_GIRO_MAX, MELODIAS, VOLUMEN_MAX, VOLUMEN_MIN } from "../catalogo.js";
import { crear, interruptor, marcar, pasos, poner, segmentado } from "./comunes.js";

// acciones: { sonido(si), volumen(v), melodia(nombre | null), tono(), matriz({activa, brillo, giro}),
//             lcdProbar(), lcdMapa(n) }
// estado (en pintar): { sonido, volumen, melodia, matriz: {activa, brillo, giro}, lcdMapa }
export function crearVistaPlaca(contenedor, acciones) {
  const estado = { sonido: true, volumen: VOLUMEN_MAX, melodia: null, matriz: { activa: true, brillo: 4, giro: 0 }, lcdMapa: 1 };

  // ---------- bocina
  const swSonido = interruptor("Sonido de la bocina", () => acciones.sonido(!estado.sonido));
  const pasoVolumen = pasos("Volumen", "de 5", 1, (v) => {
    if (v >= VOLUMEN_MIN && v <= VOLUMEN_MAX) acciones.volumen(v);
  });
  const botonesMelodia = {};
  const melodias = crear("div", { clase: "rejilla-botones" });
  for (const [clave, nombre] of MELODIAS) {
    const b = crear("button", { type: "button", clase: "boton boton-secundario boton-melodia", "aria-pressed": "false", texto: nombre });
    b.addEventListener("click", () => acciones.melodia(estado.melodia === clave ? null : clave));
    botonesMelodia[clave] = b;
    melodias.append(b);
  }
  const probar = crear("button", { type: "button", clase: "boton boton-secundario", texto: "Probar la bocina" });
  probar.addEventListener("click", () => acciones.tono());
  const detener = crear("button", { type: "button", clase: "boton boton-secundario", texto: "Parar la música" });
  detener.addEventListener("click", () => acciones.melodia(null));
  const tarjetaBocina = crear("section", { clase: "tarjeta bloque", "aria-labelledby": "titulo-bocina" },
    crear("div", {},
      crear("h3", { id: "titulo-bocina", texto: "Bocina" }),
      crear("p", { clase: "nota", texto: "Pita al cambiar de luz y con el semáforo del clima. Con una bocina activa las melodías "
        + "solo marcan el ritmo; con una pasiva suenan las notas. Las luces siguen la música." })),
    crear("label", { clase: "fila-interruptor" }, crear("span", { texto: "Sonido" }), swSonido),
    pasoVolumen.el,
    crear("div", { clase: "fila-ajuste" },
      crear("span", { clase: "fila-ajuste-titulo", texto: "Melodías" }), melodias,
      crear("div", { clase: "rejilla-botones" }, probar, detener)));

  // ---------- matriz
  const cambiarMat = (cambios) => acciones.matriz({ ...estado.matriz, ...cambios });
  const swMat = interruptor("Matriz de LEDs", () => cambiarMat({ activa: !estado.matriz.activa }));
  const pasoBrillo = pasos("Brillo", `de ${MAT_BRILLO_MAX}`, 1, (v) => {
    if (v >= 0 && v <= MAT_BRILLO_MAX) cambiarMat({ brillo: v });
  });
  const pasoGiro = pasos("Giro", "× 90°", 1, (v) => {
    if (v >= 0 && v <= MAT_GIRO_MAX) cambiarMat({ giro: v });
  });
  const tarjetaMatriz = crear("section", { clase: "tarjeta bloque", "aria-labelledby": "titulo-matriz" },
    crear("div", {},
      crear("h3", { id: "titulo-matriz", texto: "Matriz de LEDs" }),
      crear("p", { clase: "nota", texto: "Dibuja una flecha (verde), una exclamación (amarillo) o una equis (rojo) según la luz "
        + "encendida. Si la figura sale girada, cambia el giro." })),
    crear("label", { clase: "fila-interruptor" }, crear("span", { texto: "Encendida" }), swMat),
    pasoBrillo.el, pasoGiro.el);

  // ---------- pantalla LCD
  const mapas = segmentado("Mapa de pines de la pantalla", [[1, "Mapa 1"], [2, "Mapa 2"]], (v) => acciones.lcdMapa(Number(v)));
  const probarLcd = crear("button", { type: "button", clase: "boton boton-secundario", texto: "Probar la pantalla" });
  probarLcd.addEventListener("click", () => acciones.lcdProbar());
  const tarjetaLcd = crear("section", { clase: "tarjeta bloque", "aria-labelledby": "titulo-lcd" },
    crear("div", {},
      crear("h3", { id: "titulo-lcd", texto: "Pantalla LCD" }),
      crear("p", { clase: "nota", texto: "Muestra la temperatura, la humedad y lo que hace el semáforo. «Probar» busca la pantalla y la "
        + "vuelve a arrancar. Si se ven cuadritos o nada de letras, prueba el otro mapa de pines." })),
    probarLcd,
    crear("div", { clase: "fila-ajuste" }, crear("span", { clase: "fila-ajuste-titulo", texto: "Mapa de pines" }), mapas));

  contenedor.append(tarjetaBocina, tarjetaMatriz, tarjetaLcd);

  return {
    pintar(nuevo) {
      Object.assign(estado, nuevo, { matriz: { ...estado.matriz, ...(nuevo.matriz ?? {}) } });
      poner(swSonido, estado.sonido);
      pasoVolumen.poner(estado.volumen, VOLUMEN_MIN, VOLUMEN_MAX);
      for (const [clave, b] of Object.entries(botonesMelodia)) b.setAttribute("aria-pressed", String(estado.melodia === clave));
      detener.disabled = estado.melodia === null;
      poner(swMat, estado.matriz.activa);
      pasoBrillo.poner(estado.matriz.brillo, 0, MAT_BRILLO_MAX);
      pasoGiro.poner(estado.matriz.giro, 0, MAT_GIRO_MAX);
      marcar(mapas, String(estado.lcdMapa));
    },
  };
}
