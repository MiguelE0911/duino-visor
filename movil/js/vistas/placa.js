// Pantalla «Placa»: bocina (sonido, volumen y melodías), matriz de LEDs 8x8 y pantalla LCD. Como la tarjeta
// «Bocina» y las órdenes MAT y LCD del escritorio. Solo crea y pinta elementos: lo que pasa al tocar lo decide
// app.js. La placa no cuenta cómo tiene estos ajustes: se ve «—» hasta que se cambian desde aquí (js/placa.js).
// (La terminal, con el registro y la orden a mano, está en index.html, debajo de estas tarjetas.)
import { MAT_BRILLO_MAX, MAT_GIRO_MAX, MELODIAS, VOLUMEN_MAX, VOLUMEN_MIN } from "../catalogo.js";
import { crear, interruptor, marcar, pasos, poner, segmentado } from "./comunes.js";

const NO_SE_SABE = "La placa no informa estos ajustes: se ven en cuanto los cambies desde aquí.";

// acciones: { sonido(si), paso(nombre, ±1) con nombre volumen | brillo | giro, melodia(nombre | null), tono(),
//             matriz(activa), lcdProbar(), lcdMapa(n) }
// estado (en pintar): { sonido, volumen, melodia, matriz: {activa, brillo, giro}, lcdMapa, enviando: [nombres] };
// cualquier valor puede ser null (no se sabe).
export function crearVistaPlaca(contenedor, acciones) {
  const estado = { sonido: null, matriz: { activa: null } };

  // ---------- bocina
  const swSonido = interruptor("Sonido de la bocina", () => acciones.sonido(!estado.sonido));
  const pasoVolumen = pasos("Volumen", `de ${VOLUMEN_MAX}`, 1, (_, paso) => acciones.paso("volumen", paso));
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
  const estadoBocina = crear("p", { clase: "nota", texto: "" });
  const tarjetaBocina = crear("section", { clase: "tarjeta bloque", "aria-labelledby": "titulo-bocina" },
    crear("div", {},
      crear("h3", { id: "titulo-bocina", texto: "Bocina" }),
      crear("p", { clase: "nota", texto: "Pita al cambiar de luz y con el semáforo del clima. Con una bocina activa las melodías "
        + "solo marcan el ritmo; con una pasiva suenan las notas. Las luces siguen la música, y tocar una luz o una "
        + "animación la corta." })),
    crear("label", { clase: "fila-interruptor" }, crear("span", { texto: "Sonido" }), swSonido),
    pasoVolumen.el,
    crear("div", { clase: "fila-ajuste" },
      crear("span", { clase: "fila-ajuste-titulo", texto: "Melodías" }), melodias,
      crear("div", { clase: "rejilla-botones" }, probar, detener)),
    estadoBocina);

  // ---------- matriz
  const swMat = interruptor("Matriz de LEDs", () => acciones.matriz(!estado.matriz.activa));
  const pasoBrillo = pasos("Brillo", `de ${MAT_BRILLO_MAX}`, 1, (_, paso) => acciones.paso("brillo", paso));
  const pasoGiro = pasos("Giro", "× 90°", 1, (_, paso) => acciones.paso("giro", paso));
  const estadoMatriz = crear("p", { clase: "nota", texto: "" });
  const tarjetaMatriz = crear("section", { clase: "tarjeta bloque", "aria-labelledby": "titulo-matriz" },
    crear("div", {},
      crear("h3", { id: "titulo-matriz", texto: "Matriz de LEDs" }),
      crear("p", { clase: "nota", texto: "Dibuja una flecha (verde), una exclamación (amarillo) o una equis (rojo) según la luz "
        + "encendida. Si la figura sale girada, cambia el giro." })),
    crear("label", { clase: "fila-interruptor" }, crear("span", { texto: "Encendida" }), swMat),
    pasoBrillo.el, pasoGiro.el, estadoMatriz);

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
      Object.assign(estado, nuevo);
      const enviando = new Set(nuevo.enviando ?? []);
      const { matriz } = estado;
      poner(swSonido, estado.sonido);
      pasoVolumen.poner(estado.volumen, VOLUMEN_MIN, VOLUMEN_MAX);
      for (const [clave, b] of Object.entries(botonesMelodia)) b.setAttribute("aria-pressed", String(estado.melodia === clave));
      detener.disabled = estado.melodia === null;
      const sonando = MELODIAS.find(([clave]) => clave === estado.melodia)?.[1];
      estadoBocina.textContent = enviando.has("volumen") ? "Enviando…"
        : sonando ? `Suena «${sonando}».`
          : estado.sonido === null || estado.volumen === null ? NO_SE_SABE : "";
      poner(swMat, matriz.activa);
      pasoBrillo.poner(matriz.brillo, 0, MAT_BRILLO_MAX);
      pasoGiro.poner(matriz.giro, 0, MAT_GIRO_MAX);
      estadoMatriz.textContent = enviando.has("brillo") || enviando.has("giro") ? "Enviando…"
        : [matriz.activa, matriz.brillo, matriz.giro].includes(null) ? NO_SE_SABE : "";
      marcar(mapas, estado.lcdMapa === null ? "" : String(estado.lcdMapa));
    },
  };
}
