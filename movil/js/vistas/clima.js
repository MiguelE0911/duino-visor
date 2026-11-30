// Pantalla «Clima»: termómetro y gota, gráfica de las últimas lecturas, cada cuánto mide el sensor, semáforo
// según la temperatura, avisos por máximo y descarga en CSV. Solo crea y pinta elementos: lo que pasa al tocar
// lo decide app.js (las cuentas están en clima.js).
import { LUZ_DE_ZONA, NOMBRES_ZONA, PERIODOS_MOVIL, ledPorId } from "../catalogo.js";
import { ESCALA_H, ESCALA_T, MAX_EN_GRAFICA, calcularPuntos, contornoGota, duracionTexto } from "../clima.js";
import { crear, interruptor, marcar, pasos, poner, segmentado, svg } from "./comunes.js";

const fraccion = (v, [lo, hi]) => Math.max(0, Math.min(1, (v - lo) / (hi - lo)));
const nombreLed = (z) => ledPorId(LUZ_DE_ZONA[z].color)?.nombre ?? "";
const nombreLuz = (z) => nombreLed(z).toLowerCase();                          // "rojo"
const textoLuz = (z) => ledPorId(LUZ_DE_ZONA[z].color)?.luz.toLowerCase() ?? "";   // "luz roja"

// ---------------------------------------------------------------- termómetro
// Tubo con bulbo y escala de 0 a 50 °C. El mercurio es un rectángulo que se escala desde abajo (con transición).
function crearTermometro() {
  const x = 34, arriba = 14, abajo = 118, rb = 17, yb = abajo + rb - 2;
  const marcas = [];
  for (let v = ESCALA_T[0]; v <= ESCALA_T[1]; v += 10) {
    const y = abajo - fraccion(v, ESCALA_T) * (abajo - arriba);
    marcas.push(svg("line", { x1: x + 14, y1: y, x2: x + 20, y2: y, clase: "marca" }),
      svg("text", { x: x + 24, y: y + 4, clase: "escala", texto: String(v) }));
  }
  const alto = yb - arriba;                    // el mercurio va del tope del tubo al centro del bulbo
  const mercurio = svg("rect", { x: x - 4.5, y: arriba, width: 9, height: alto, rx: 4.5, clase: "mercurio" });
  const bulbo = svg("circle", { cx: x, cy: yb, r: rb - 5, clase: "mercurio-bulbo" });
  const el = svg("svg", { viewBox: "0 0 90 155", clase: "termometro", "aria-hidden": "true" },
    svg("line", { x1: x, y1: arriba, x2: x, y2: abajo, clase: "pista", "stroke-width": 18, "stroke-linecap": "round" }),
    svg("circle", { cx: x, cy: yb, r: rb, clase: "pista-relleno" }),
    ...marcas, mercurio, bulbo);
  return {
    el,
    poner(t) {
      bulbo.classList.toggle("vacio", t === null);
      const visible = t === null ? 0 : (yb - abajo + fraccion(t, ESCALA_T) * (abajo - arriba)) / alto;
      mercurio.style.transform = `scaleY(${visible.toFixed(4)})`;
    },
  };
}

// ---------------------------------------------------------------- gota
// Gota que se llena desde abajo según la humedad: un rectángulo recortado con la forma de la gota.
function crearGota() {
  const r = 40, cx = 60, cy = 150 - 8 - r;
  const d = contornoGota(cx, cy, r).map(([px, py], i) => `${i ? "L" : "M"}${px.toFixed(2)},${py.toFixed(2)}`).join("") + "Z";
  const arriba = cy - 2 * r, abajo = cy + r;
  const agua = svg("rect", { x: 0, y: arriba, width: 120, height: abajo - arriba, clase: "agua" });
  const el = svg("svg", { viewBox: "0 0 120 150", clase: "gota", "aria-hidden": "true" },
    svg("defs", {}, svg("clipPath", { id: "recorte-gota" }, svg("path", { d }))),
    svg("path", { d, clase: "gota-fondo" }),
    svg("g", { "clip-path": "url(#recorte-gota)" }, agua),
    svg("path", { d, clase: "gota-borde" }));
  return {
    el,
    poner(h) {
      agua.style.transform = `scaleY(${(h === null ? 0 : fraccion(h, ESCALA_H)).toFixed(4)})`;
    },
  };
}

// ---------------------------------------------------------------- gráfica
const ANCHO_G = 340, ALTO_G = 190, MARGEN_G = [30, 10, 30, 10];

function crearGrafica() {
  const [izq, arriba, der, abajo] = MARGEN_G;
  const x0 = izq, x1 = ANCHO_G - der, y0 = arriba, y1 = ALTO_G - abajo;
  const rejilla = [];
  for (let i = 0; i <= 5; i++) {
    const y = y0 + ((y1 - y0) * i) / 5;
    rejilla.push(svg("line", { x1: x0, y1: y, x2: x1, y2: y, clase: i === 0 || i === 5 ? "eje" : "rejilla" }),
      svg("text", { x: x0 - 6, y: y + 4, "text-anchor": "end", clase: "escala",
        texto: String(ESCALA_T[1] - ((ESCALA_T[1] - ESCALA_T[0]) * i) / 5) }),
      svg("text", { x: x1 + 6, y: y + 4, clase: "escala",
        texto: String(ESCALA_H[1] - ((ESCALA_H[1] - ESCALA_H[0]) * i) / 5) }));
  }
  const area = svg("path", { clase: "area-t" });
  const lineaT = svg("path", { clase: "linea-t" });
  const lineaH = svg("path", { clase: "linea-h" });
  const sueltos = svg("g");
  const el = svg("svg", { viewBox: `0 0 ${ANCHO_G} ${ALTO_G}`, clase: "grafica", role: "img",
    "aria-label": "Gráfica de temperatura y humedad" }, ...rejilla, area, lineaH, lineaT, sueltos);

  const camino = (seg) => seg.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)}`).join("");
  return {
    el,
    poner(temperaturas, humedades) {
      const segT = calcularPuntos(temperaturas, ANCHO_G, ALTO_G, ...ESCALA_T, MARGEN_G);
      const segH = calcularPuntos(humedades, ANCHO_G, ALTO_G, ...ESCALA_H, MARGEN_G);
      const largos = (segs) => segs.filter((s) => s.length > 1);
      lineaT.setAttribute("d", largos(segT).map(camino).join(""));
      lineaH.setAttribute("d", largos(segH).map(camino).join(""));
      area.setAttribute("d", largos(segT).map((s) => `${camino(s)}L${s.at(-1)[0].toFixed(1)},${y1}L${s[0][0].toFixed(1)},${y1}Z`).join(""));
      // Una lectura suelta (entre dos huecos) se ve como un punto.
      const puntos = [...segT.filter((s) => s.length === 1).map((s) => [s[0], "t"]), ...segH.filter((s) => s.length === 1).map((s) => [s[0], "h"])];
      sueltos.replaceChildren(...puntos.map(([[x, y], c]) => svg("circle", { cx: x, cy: y, r: 2.5, clase: `punto-${c}` })));
    },
  };
}

// ---------------------------------------------------------------- pantalla
// acciones: { frecuencia(ms), termo({activo, tmin, tmax}), avisos({activos, tmax, hmax}), exportar() }
// estado (en pintar): {
//   lectura: {temperatura, humedad, en} | null, fallo: bool (la última lectura falló),
//   temperaturas: [], humedades: [] (las últimas, null en los huecos), version (cambia al llegar una lectura),
//   periodo: ms | null, enviandoPeriodo: ms | null,
//   termo: {activo, tmin, tmax, zona, enviando}, avisos: {activos, tmax, hmax}, alarmas: {t: bool, h: bool},
//   guardadas: número de lecturas para el CSV }
export function crearVistaClima(contenedor, acciones) {
  let estado = null;
  let version = -1;

  // ---------- temperatura y humedad
  const termometro = crearTermometro();
  const gota = crearGota();
  const valorT = crear("span", { texto: "--" });
  const valorH = crear("span", { texto: "--" });
  const zonaT = crear("span", { clase: "nota medida-pie", texto: "" });
  const tarjetaT = crear("div", { clase: "tarjeta medida" },
    crear("span", { clase: "etiqueta", texto: "Temperatura" }),
    crear("span", { clase: "valor" }, valorT, crear("small", { texto: "°C" })),
    termometro.el, zonaT);
  const tarjetaH = crear("div", { clase: "tarjeta medida" },
    crear("span", { clase: "etiqueta", texto: "Humedad" }),
    crear("span", { clase: "valor" }, valorH, crear("small", { texto: "%" })),
    gota.el, crear("span", { clase: "nota medida-pie", texto: "Humedad del aire" }));
  const hora = crear("p", { clase: "nota", "aria-live": "polite", texto: "Esperando la primera lectura del sensor…" });

  // ---------- gráfica
  const grafica = crearGrafica();
  const pieGrafica = crear("p", { clase: "nota", texto: "" });
  const tarjetaGrafica = crear("section", { clase: "tarjeta bloque", "aria-labelledby": "titulo-grafica" },
    crear("div", { clase: "bloque-cabecera" },
      crear("h3", { id: "titulo-grafica", texto: "Últimas lecturas" }),
      crear("span", { clase: "leyenda" },
        crear("span", { clase: "leyenda-t", texto: "Temperatura (°C)" }),
        crear("span", { clase: "leyenda-h", texto: "Humedad (%)" }))),
    grafica.el, pieGrafica);

  // ---------- cada cuánto mide
  const periodos = segmentado("Cada cuánto mide", PERIODOS_MOVIL.map(([ms, t]) => [String(ms), t]),
    (valor) => acciones.frecuencia(Number(valor)));
  const estadoPeriodo = crear("p", { clase: "nota", texto: "" });
  const tarjetaPeriodo = crear("section", { clase: "tarjeta bloque", "aria-labelledby": "titulo-periodo" },
    crear("h3", { id: "titulo-periodo", texto: "Cada cuánto mide" }),
    crear("p", { clase: "nota", texto: "Más seguido da una gráfica más detallada; más espaciado manda menos mensajes por Bluetooth." }),
    periodos, estadoPeriodo);

  // ---------- semáforo según la temperatura
  const cambiarTermo = (cambios) => acciones.termo({ ...estado.termo, ...cambios });
  const swTermo = interruptor("Usar las luces como termómetro", () => cambiarTermo({ activo: !estado.termo.activo }));
  const pasoTmin = pasos(`${nombreLed(0)} por debajo de`, "°C", 1, (v) => {
    if (v >= ESCALA_T[0] && v < estado.termo.tmax) cambiarTermo({ tmin: v });
  });
  const pasoTmax = pasos(`${nombreLed(LUZ_DE_ZONA.length - 1)} desde`, "°C", 1, (v) => {
    if (v <= ESCALA_T[1] && v > estado.termo.tmin) cambiarTermo({ tmax: v });
  });
  const zonaTermo = crear("p", { clase: "chip-info", texto: "" });
  const zonas = LUZ_DE_ZONA.map((_, z) => `${NOMBRES_ZONA[z].toLowerCase()} (${nombreLuz(z)})`);
  const explicacionZonas = `${zonas.slice(0, -1).join(", ")} o ${zonas.at(-1)}`;
  const tarjetaTermo = crear("section", { clase: "tarjeta bloque", "aria-labelledby": "titulo-termo" },
    crear("h3", { id: "titulo-termo", texto: "Semáforo según la temperatura" }),
    crear("p", { clase: "nota", texto: `Las luces indican la temperatura: ${explicacionZonas}. Lo decide la placa, así funciona aunque cierres la app.` }),
    crear("div", { clase: "fila-interruptor" }, crear("span", { texto: "Usar las luces como termómetro" }), swTermo),
    pasoTmin.el, pasoTmax.el, zonaTermo,
    crear("p", { clase: "nota", texto: "Si cambias una luz o pones una animación, el semáforo se apaga." }));

  // ---------- avisos
  const cambiarAvisos = (cambios) => acciones.avisos({ ...estado.avisos, ...cambios });
  const swAvisos = interruptor("Avisarme", () => cambiarAvisos({ activos: !estado.avisos.activos }));
  const pasoAvT = pasos("Temperatura máxima", "°C", 1, (v) => {
    if (v >= ESCALA_T[0] && v <= ESCALA_T[1]) cambiarAvisos({ tmax: v });
  });
  const pasoAvH = pasos("Humedad máxima", "%", 5, (v) => {
    if (v >= ESCALA_H[0] && v <= ESCALA_H[1]) cambiarAvisos({ hmax: v });
  });
  const tarjetaAvisos = crear("section", { clase: "tarjeta bloque", "aria-labelledby": "titulo-avisos" },
    crear("h3", { id: "titulo-avisos", texto: "Avisos" }),
    crear("p", { clase: "nota", texto: "El celular vibra y aparece una franja roja arriba si se pasa de estos valores. Solo con la app abierta." }),
    crear("div", { clase: "fila-interruptor" }, crear("span", { texto: "Avisarme" }), swAvisos),
    pasoAvT.el, pasoAvH.el);

  // ---------- guardar
  const btnCsv = crear("button", { type: "button", clase: "boton boton-secundario", texto: "Descargar lecturas (CSV)" });
  btnCsv.addEventListener("click", () => acciones.exportar());
  const cuantas = crear("p", { clase: "nota", texto: "" });
  const tarjetaCsv = crear("section", { clase: "tarjeta bloque", "aria-labelledby": "titulo-csv" },
    crear("h3", { id: "titulo-csv", texto: "Guardar lecturas" }),
    crear("p", { clase: "nota", texto: "Un archivo que se abre con Excel o Google Sheets, con la fecha y hora de cada lectura." }),
    btnCsv, cuantas);

  contenedor.append(crear("div", { clase: "clima" }, tarjetaT, tarjetaH), hora,
    tarjetaGrafica, tarjetaPeriodo, tarjetaTermo, tarjetaAvisos, tarjetaCsv);

  function pintarHora() {
    const l = estado.lectura;
    if (estado.fallo) hora.textContent = "El sensor no respondió en la última lectura.";
    else if (!l) hora.textContent = "Esperando la primera lectura del sensor…";
    else {
      const seg = Math.round((Date.now() - l.en) / 1000);
      hora.textContent = seg < 2 ? "Actualizado ahora mismo" : `Actualizado hace ${seg} s`;
    }
  }

  return {
    pintar(nuevo) {
      estado = nuevo;
      const l = estado.lectura;
      valorT.textContent = l ? l.temperatura.toFixed(1).replace(".", ",") : "--";
      valorH.textContent = l ? String(Math.round(l.humedad)) : "--";
      termometro.poner(l ? l.temperatura : null);
      gota.poner(l ? l.humedad : null);
      tarjetaT.classList.toggle("alarma", Boolean(estado.alarmas.t));
      tarjetaH.classList.toggle("alarma", Boolean(estado.alarmas.h));
      pintarHora();

      if (estado.version !== version) {
        version = estado.version;
        grafica.poner(estado.temperaturas, estado.humedades);
      }
      const n = estado.temperaturas.filter((v) => v !== null).length;
      pieGrafica.textContent = n === 0 ? "Aún no hay lecturas."
        : estado.periodo ? `Cada punto es una lectura; caben ${MAX_EN_GRAFICA}, unos ${duracionTexto(estado.periodo * MAX_EN_GRAFICA)}.`
          : "Cada punto es una lectura.";

      const p = estado.enviandoPeriodo ?? estado.periodo;
      marcar(periodos, p ? String(p) : "");
      estadoPeriodo.textContent = estado.enviandoPeriodo ? "Enviando…"
        : !estado.periodo ? "Viendo cada cuánto mide la placa…"
          : PERIODOS_MOVIL.some(([ms]) => ms === estado.periodo) ? `La placa mide cada ${duracionTexto(estado.periodo)}.`
            : `La placa mide cada ${duracionTexto(estado.periodo)} (se eligió desde la computadora).`;

      const t = estado.termo;
      poner(swTermo, t.activo);
      pasoTmin.poner(t.tmin, ESCALA_T[0], t.tmax - 1);
      pasoTmax.poner(t.tmax, t.tmin + 1, ESCALA_T[1]);
      zonaTermo.hidden = !t.activo && !t.enviando;
      zonaTermo.textContent = t.enviando ? "Enviando…"
        : t.zona >= 0 ? `Ahora: ${NOMBRES_ZONA[t.zona].toLowerCase()}, ${textoLuz(t.zona)}` : "Esperando una lectura del sensor…";
      zonaT.textContent = t.activo && t.zona >= 0 ? `Semáforo: ${NOMBRES_ZONA[t.zona].toLowerCase()}` : "";

      const a = estado.avisos;
      poner(swAvisos, a.activos);
      pasoAvT.poner(a.tmax, ESCALA_T[0], ESCALA_T[1]);
      pasoAvH.poner(a.hmax, ESCALA_H[0], ESCALA_H[1]);

      btnCsv.disabled = estado.guardadas === 0;
      cuantas.textContent = estado.guardadas === 0 ? "Todavía no hay lecturas guardadas."
        : `${estado.guardadas} ${estado.guardadas === 1 ? "lectura guardada" : "lecturas guardadas"} desde que abriste la app.`;
    },

    // Cada segundo, para el «hace N s».
    pintarHora() { if (estado) pintarHora(); },
  };
}
