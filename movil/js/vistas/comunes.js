// Piezas que comparten las pantallas: crear elementos, selectores segmentados, interruptores y botones − / +.

export const crear = (etiqueta, atributos = {}, ...hijos) => {
  const el = document.createElement(etiqueta);
  for (const [k, v] of Object.entries(atributos)) {
    if (k === "texto") el.textContent = v;
    else if (k === "clase") el.className = v;
    else el.setAttribute(k, v);
  }
  el.append(...hijos);
  return el;
};

// Lo mismo para dibujos SVG.
export const svg = (etiqueta, atributos = {}, ...hijos) => {
  const el = document.createElementNS("http://www.w3.org/2000/svg", etiqueta);
  for (const [k, v] of Object.entries(atributos)) {
    if (k === "texto") el.textContent = v;
    else if (k === "clase") el.setAttribute("class", v);
    else el.setAttribute(k, v);
  }
  el.append(...hijos);
  return el;
};

export function segmentado(etiqueta, opciones, alElegir) {
  const grupo = crear("div", { clase: "segmentado", role: "radiogroup", "aria-label": etiqueta });
  for (const [valor, texto] of opciones) {
    const b = crear("button", { type: "button", role: "radio", "aria-checked": "false", "data-valor": valor, texto });
    b.addEventListener("click", () => alElegir(valor));
    grupo.append(b);
  }
  return grupo;
}

export function marcar(grupo, valor) {
  for (const b of grupo.querySelectorAll("[role=radio]")) b.setAttribute("aria-checked", String(b.dataset.valor === valor));
}

// Interruptor on/off. Devuelve el botón; `poner(b, si)` lo marca.
export function interruptor(etiqueta, alTocar) {
  const b = crear("button", { type: "button", clase: "interruptor", role: "switch", "aria-checked": "false",
    "aria-label": etiqueta }, crear("span", { clase: "perilla" }));
  b.addEventListener("click", alTocar);
  return b;
}

// `si` null: no se sabe (la perilla queda al centro, en gris).
export const poner = (boton, si) => {
  boton.setAttribute("aria-checked", String(Boolean(si)));
  boton.classList.toggle("desconocido", si === null);
};

// Un número que se cambia con botones grandes − y +, en vez de escribirlo. alCambiar(nuevo, paso) decide si se
// acepta (`paso` es −paso o +paso; `nuevo` es null si no se sabe el valor).
// Devuelve {el, poner(valor, min, max)}: los botones se desactivan en los extremos. Con valor null se ve «—».
export function pasos(titulo, unidad, paso, alCambiar) {
  const salida = crear("output", { clase: "pasos-valor", texto: "—" });
  const menos = crear("button", { type: "button", clase: "pasos-boton", "aria-label": `Bajar ${titulo.toLowerCase()}`, texto: "−" });
  const mas = crear("button", { type: "button", clase: "pasos-boton", "aria-label": `Subir ${titulo.toLowerCase()}`, texto: "+" });
  let valor = 0;
  menos.addEventListener("click", () => alCambiar(valor === null ? null : valor - paso, -paso));
  mas.addEventListener("click", () => alCambiar(valor === null ? null : valor + paso, paso));
  const el = crear("div", { clase: "fila-pasos" },
    crear("span", { clase: "pasos-titulo", texto: titulo }),
    crear("div", { clase: "pasos", role: "group", "aria-label": titulo }, menos, salida, mas));
  return {
    el,
    poner(v, min, max) {
      valor = v;
      salida.textContent = v === null ? "—" : `${v} ${unidad}`;
      menos.disabled = v !== null && v - paso < min;
      mas.disabled = v !== null && v + paso > max;
    },
  };
}
