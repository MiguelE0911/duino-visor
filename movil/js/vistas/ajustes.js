// Pantalla «Ajustes», tarjeta «Apariencia»: tema (Automático / Claro / Oscuro) y color de acento, como la
// Configuración del escritorio. Cada ajuste lleva una frase que explica qué cambia. Solo crea y pinta elementos.
// (Los detalles técnicos y «Acerca de» están en index.html.)
import { ACENTOS, TEMAS } from "../tema.js";
import { crear, marcar, segmentado } from "./comunes.js";

function filaAjuste(titulo, descripcion, control) {
  return crear("div", { clase: "fila-ajuste" },
    crear("div", { clase: "fila-ajuste-textos" },
      crear("span", { clase: "fila-ajuste-titulo", texto: titulo }),
      crear("p", { clase: "nota", texto: descripcion })),
    control);
}

// acciones: { tema(valor), acento(valor) }; estado (en pintar): { tema, acento, paleta: "claro" | "oscuro" }
export function crearVistaApariencia(contenedor, acciones) {
  const temas = segmentado("Tema", TEMAS, (v) => acciones.tema(v));

  const muestras = crear("div", { clase: "muestras", role: "radiogroup", "aria-label": "Color de acento" });
  const botones = {};
  for (const [clave, [rotulo]] of Object.entries(ACENTOS)) {
    const b = crear("button", { type: "button", clase: "muestra", role: "radio", "aria-checked": "false", "data-valor": clave },
      crear("span", { clase: "muestra-color", "aria-hidden": "true" }),
      crear("span", { clase: "muestra-nombre", texto: rotulo }));
    b.addEventListener("click", () => acciones.acento(clave));
    botones[clave] = b;
    muestras.append(b);
  }

  contenedor.append(crear("section", { clase: "tarjeta bloque", "aria-labelledby": "titulo-apariencia" },
    crear("div", {},
      crear("h3", { id: "titulo-apariencia", texto: "Apariencia" }),
      crear("p", { clase: "nota", texto: "Cómo se ve la app. Se recuerda al volver a abrirla." })),
    filaAjuste("Tema", "Automático sigue el modo del celular. Claro para lugares con luz; oscuro cansa menos la vista de noche. "
      + "El botón de la luna o el sol de arriba también lo cambia.", temas),
    filaAjuste("Color de acento", "El color de los botones, las pestañas elegidas y la gráfica.", muestras)));

  return {
    pintar({ tema, acento, paleta }) {
      marcar(temas, tema);
      for (const [clave, b] of Object.entries(botones)) {
        b.setAttribute("aria-checked", String(clave === acento));
        b.style.setProperty("--muestra", ACENTOS[clave][paleta === "oscuro" ? 2 : 1]);
      }
    },
  };
}
