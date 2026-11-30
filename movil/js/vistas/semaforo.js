// Semáforo 3D de la pantalla Luces: carcasa con bisel, visera, lente con brillo y reflejo, poste. Copia el dibujo
// de SemaforoVirtual (duinovisor/ui/widgets/luces.py) en SVG: misma geometría base de 112 de ancho y 76 de alto por
// luz. Cada luz es un botón; la elegida lleva un anillo del color de acento. El brillo de cada lente es la variable
// CSS --nivel (0..1), la misma que anima las bombillas de las tarjetas.
import { LEDS } from "../catalogo.js";
import { svg } from "./comunes.js";

const BASE_W = 112, ALTO_LUZ = 76, ALTO_EXTRA = 34, RADIO = 24;

// alElegir(id): se toca una luz.
export function crearSemaforo(alElegir) {
  const orden = [...LEDS].sort((a, b) => a.fila - b.fila);
  const w = BASE_W, h = ALTO_EXTRA + ALTO_LUZ * orden.length, cx = w / 2;
  const paso = (h - ALTO_EXTRA) / orden.length;
  const centroY = (i) => 4 + paso * (i + 0.5) + 2;

  const degradados = orden.map((led) => svg("radialGradient", { id: `resplandor-${led.id}` },
    svg("stop", { offset: "0%", "stop-color": led.color, "stop-opacity": "0.75" }),
    svg("stop", { offset: "55%", "stop-color": led.color, "stop-opacity": "0.28" }),
    svg("stop", { offset: "100%", "stop-color": led.color, "stop-opacity": "0" })));

  const luces = {};
  const grupos = orden.map((led, i) => {
    const y = centroY(i), r = RADIO;
    const g = svg("g", { clase: "sem-luz", role: "button", tabindex: "0", "aria-label": led.luz, "data-id": led.id },
      svg("circle", { cx, cy: y, r: r + 20, fill: `url(#resplandor-${led.id})`, clase: "sem-resplandor" }),
      svg("circle", { cx, cy: y, r: r + 3, fill: "#050505", stroke: "#26262a" }),
      svg("circle", { cx, cy: y, r, clase: "sem-lente" }),
      svg("ellipse", { cx: cx - r * 0.07, cy: y - r * 0.03, rx: r * 0.59, ry: r * 0.59, clase: "sem-brillo" }),
      svg("ellipse", { cx: cx - r * 0.38, cy: y - r * 0.53, rx: r * 0.24, ry: r * 0.17, clase: "sem-reflejo" }),
      svg("path", { d: `M${cx - r - 6},${y - r + 1}A${r + 6},13 0 0 1 ${cx + r + 6},${y - r + 1}Z`, fill: "#070708", stroke: "#1d1d20" }),
      svg("circle", { cx, cy: y, r: r + 7, clase: "sem-anillo" }),
      svg("circle", { cx, cy: y, r: r + 12, clase: "sem-toque" }));
    g.style.setProperty("--color", led.color);
    g.style.setProperty("--nivel", "0");
    const elegir = () => alElegir(led.id);
    g.addEventListener("click", elegir);
    g.addEventListener("keydown", (ev) => {
      if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); elegir(); }
    });
    luces[led.id] = g;
    return g;
  });

  const el = svg("svg", { viewBox: `0 0 ${w} ${h}`, clase: "semaforo", role: "group", "aria-label": "Semáforo: toca una luz para elegir qué hace" },
    svg("defs", {}, ...degradados),
    svg("rect", { x: cx - 6, y: h - 28, width: 12, height: 28, fill: "#1d1d1f", stroke: "#2b2b2e" }),       // poste
    svg("rect", { x: cx - 22, y: h - 6, width: 44, height: 5, fill: "#1d1d1f", stroke: "#2b2b2e" }),
    svg("rect", { x: 12, y: 4, width: w - 24, height: h - 30, rx: 18, fill: "#121214", stroke: "#34343a", "stroke-width": 2 }),
    svg("line", { x1: 18, y1: 24, x2: 18, y2: h - 46, stroke: "#2c2c30", "stroke-width": 2 }),                 // bisel (luz)
    svg("line", { x1: w - 18, y1: 24, x2: w - 18, y2: h - 46, stroke: "#050505", "stroke-width": 3 }),         // bisel (sombra)
    ...grupos);

  return {
    el,
    // niveles: {id: 0..1}
    animar(niveles) {
      for (const [id, g] of Object.entries(luces)) g.style.setProperty("--nivel", (niveles[id] ?? 0).toFixed(3));
    },
    marcar(id) {
      for (const [otro, g] of Object.entries(luces)) g.classList.toggle("elegida", otro === id);
    },
    // resumenes: {id: "Encendida · 100 %"} para lectores de pantalla
    describir(resumenes) {
      for (const led of orden) luces[led.id].setAttribute("aria-label", `${led.luz}: ${resumenes[led.id] ?? ""}`);
    },
  };
}
