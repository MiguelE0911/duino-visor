// Pantalla «Luces»: arriba «Tus luces» (semáforo 3D, qué las controla y encender o apagar todas); debajo una
// tarjeta por LED (interruptor, modo, brillo y ritmo) y las animaciones. Tocar una luz del semáforo abre su tarjeta. Solo crea y pinta elementos: lo que pasa al tocar lo decide
// app.js con las funciones puras de luces.js.
import { LEDS, NOMBRES_RITMO, NOMBRES_SEQ, SECUENCIAS, VELOCIDADES_MOVIL, ledPorId } from "../catalogo.js";
import { conBrillo, conModo, conRitmo, estaEncendida } from "../luces.js";
import { porcentaje, resumenLed, ritmoDe } from "../protocolo.js";
import { crear, marcar, segmentado } from "./comunes.js";
import { crearSemaforo } from "./semaforo.js";

const MODOS_EDITOR = [["ON", "Fija"], ["BLINK", "Parpadea"], ["FADE", "Respira"]];

// acciones: { cambiar(cfg), vistaPrevia(id, cfg|null), alternar(id), todas(encender),
//             animacion(nombre, vel), pausar(), seguir(), detener() }
// estado (en pintar): { cfg: {id: cfg}, enviando: {id: bool}, seq: {nombre, vel, pausada} | null,
//                       termo: bool (el semáforo térmico manda en las luces),
//                       modo: "Control manual" | "Animación: …" | "Semáforo térmico: …" }
export function crearVistaLuces(contenedor, acciones) {
  let estado = { cfg: {}, enviando: {}, seq: null, termo: false };
  let arrastrando = null; // id del LED cuyo brillo se está moviendo (no se pisa con lo que llega de la placa)
  let velElegida = 100; // velocidad con la que empiezan las animaciones (una de VELOCIDADES_MOVIL)
  const tarjetas = {};

  // ---------- una tarjeta por LED, de arriba abajo como en el semáforo
  const lista = crear("ul", { clase: "lista-luces" });
  for (const led of [...LEDS].sort((a, b) => a.fila - b.fila)) {
    const id = led.id;
    const cfgDe = () => estado.cfg[id];
    const bombilla = crear("span", { clase: "bombilla", "aria-hidden": "true" });
    bombilla.style.setProperty("--color", led.color);
    const resumen = crear("span", { clase: "luz-resumen", texto: "—" });
    const abrir = crear("button", { type: "button", clase: "luz-abrir", "aria-expanded": "false", "aria-controls": `editor-${id}` },
      bombilla,
      crear("span", { clase: "luz-textos" }, crear("span", { clase: "luz-nombre", texto: led.luz }), resumen),
      crear("span", { clase: "chevron", "aria-hidden": "true" }));
    const interruptor = crear("button", { type: "button", clase: "interruptor", role: "switch", "aria-checked": "false",
      "aria-label": `Encender ${led.luz.toLowerCase()}` }, crear("span", { clase: "perilla" }));
    interruptor.style.setProperty("--color", led.color);
    interruptor.addEventListener("click", () => acciones.alternar(id));

    const modos = segmentado("Modo", MODOS_EDITOR, (modo) => acciones.cambiar(conModo(cfgDe(), modo)));
    const salidaBrillo = crear("output", { for: `brillo-${id}`, texto: "—" });
    const brillo = crear("input", { type: "range", id: `brillo-${id}`, min: "1", max: "255", step: "1", value: "255" });
    brillo.style.setProperty("--color", led.color);
    brillo.addEventListener("input", () => {
      arrastrando = id;
      const cfg = conBrillo(cfgDe(), Number(brillo.value));
      salidaBrillo.textContent = `${porcentaje(cfg.brillo)} %`;
      brillo.style.setProperty("--relleno", `${(cfg.brillo / 255) * 100}%`);
      acciones.vistaPrevia(id, cfg);
    });
    brillo.addEventListener("change", () => {
      arrastrando = null;
      acciones.vistaPrevia(id, null);
      acciones.cambiar(conBrillo(cfgDe(), Number(brillo.value)));
    });
    const ritmos = segmentado("Ritmo", Object.entries(NOMBRES_RITMO), (r) => acciones.cambiar(conRitmo(cfgDe(), r)));
    const campoRitmo = crear("div", { clase: "campo" }, crear("span", { clase: "campo-titulo", texto: "Ritmo" }), ritmos);
    const avisoSeq = crear("p", { clase: "nota", texto: "Si la cambias, se detiene la animación." });

    const editor = crear("div", { clase: "luz-editor", id: `editor-${id}`, hidden: "" },
      crear("div", { clase: "campo" }, crear("span", { clase: "campo-titulo", texto: "Modo" }), modos),
      crear("div", { clase: "campo" },
        crear("label", { clase: "campo-titulo", for: `brillo-${id}` }, "Brillo ", salidaBrillo), brillo),
      campoRitmo, avisoSeq);
    abrir.addEventListener("click", () => abrirLuz(editor.hidden ? id : null));

    const li = crear("li", { clase: "tarjeta luz", "data-id": id },
      crear("div", { clase: "luz-cabecera" }, abrir, interruptor), editor);
    lista.append(li);
    tarjetas[id] = { li, bombilla, resumen, abrir, interruptor, modos, brillo, salidaBrillo, ritmos, campoRitmo, avisoSeq, editor };
  }

  // Abre el editor de una luz (null: cierra todos) y la marca en el semáforo. Desde el semáforo, además, la
  // tarjeta se desplaza a la vista.
  function abrirLuz(id, { desplazar = false } = {}) {
    for (const [otro, t] of Object.entries(tarjetas)) {
      t.editor.hidden = otro !== id;
      t.abrir.setAttribute("aria-expanded", String(otro === id));
      t.li.classList.toggle("abierta", otro === id);
    }
    semaforo.marcar(id);
    if (id && desplazar) {
      const quieto = matchMedia("(prefers-reduced-motion: reduce)").matches;
      tarjetas[id].li.scrollIntoView({ behavior: quieto ? "auto" : "smooth", block: "center" });
    }
  }

  // ---------- tus luces: semáforo, qué las controla y todas a la vez
  const semaforo = crearSemaforo((id) => {
    const abierta = !tarjetas[id].editor.hidden;
    abrirLuz(abierta ? null : id, { desplazar: !abierta });
  });
  const tituloModo = crear("p", { clase: "modo-titulo", texto: "Control manual" });
  const ayudaModo = crear("p", { clase: "nota", texto: "" });
  const btnTodasOn = crear("button", { type: "button", clase: "boton boton-secundario", texto: "Encender todas" });
  const btnTodasOff = crear("button", { type: "button", clase: "boton boton-secundario", texto: "Apagar todas" });
  btnTodasOn.addEventListener("click", () => acciones.todas(true));
  btnTodasOff.addEventListener("click", () => acciones.todas(false));
  const tusLuces = crear("section", { clase: "tarjeta tus-luces", "aria-labelledby": "titulo-tus-luces" },
    crear("div", { clase: "semaforo-marco" }, semaforo.el),
    crear("div", { clase: "tus-luces-lado" },
      crear("h3", { id: "titulo-tus-luces", texto: "Tus luces" }),
      tituloModo, ayudaModo,
      crear("div", { clase: "botones-todas" }, btnTodasOn, btnTodasOff)));

  // Velocidad: solo tres opciones y ninguna más rápida que la normal (ver VELOCIDADES_MOVIL en catalogo.js).
  const velocidad = segmentado("Velocidad", VELOCIDADES_MOVIL.map(([v, texto]) => [String(v), texto]), (valor) => {
    velElegida = Number(valor);
    marcar(velocidad, valor);
    const seq = estado.seq;
    if (seq && seq.vel !== velElegida) acciones.animacion(seq.nombre, velElegida);
  });
  marcar(velocidad, String(velElegida));

  const botonesSeq = {};
  const grupoSeq = crear("div", { clase: "animaciones" });
  for (const nombre of Object.keys(SECUENCIAS)) {
    const usados = [...new Set(SECUENCIAS[nombre].flatMap(([, b]) => Object.keys(b)))];
    const puntos = crear("span", { clase: "puntos", "aria-hidden": "true" },
      ...usados.map((c) => { const p = crear("span"); p.style.background = ledPorId(c)?.color ?? "#888"; return p; }));
    const b = crear("button", { type: "button", clase: "animacion", "aria-pressed": "false" }, puntos,
      crear("span", { texto: NOMBRES_SEQ[nombre] ?? nombre }));
    b.addEventListener("click", () => {
      const seq = estado.seq;
      // Tocar la que ya está corriendo así no envía nada (antes la reiniciaba): menos órdenes al tocar rápido.
      if (seq && seq.nombre === nombre && seq.vel === velElegida && !seq.pausada) return;
      acciones.animacion(nombre, velElegida);
    });
    botonesSeq[nombre] = b;
    grupoSeq.append(b);
  }
  const btnPausa = crear("button", { type: "button", clase: "boton boton-secundario", texto: "Pausar" });
  const btnDetener = crear("button", { type: "button", clase: "boton boton-secundario", texto: "Detener" });
  btnPausa.addEventListener("click", () => (estado.seq?.pausada ? acciones.seguir() : acciones.pausar()));
  btnDetener.addEventListener("click", () => acciones.detener());
  const controlesSeq = crear("div", { clase: "fila-botones" }, btnPausa, btnDetener);

  const conjunto = crear("section", { clase: "tarjeta conjunto", "aria-labelledby": "titulo-conjunto" },
    crear("div", {},
      crear("h3", { id: "titulo-conjunto", texto: "Animaciones" }),
      crear("p", { clase: "nota", texto: "Todas las luces cambian solas siguiendo un patrón." })),
    grupoSeq,
    crear("div", { clase: "campo" }, crear("span", { clase: "campo-titulo", texto: "Velocidad" }), velocidad),
    controlesSeq,
    crear("p", { clase: "nota", texto: "Por Bluetooth, al cambiar de animación la placa a veces tarda unos segundos en responder. "
      + "Si pasa, espera un momento: no hace falta volver a tocar." }));

  contenedor.append(tusLuces, lista, conjunto);

  return {
    pintar(nuevo) {
      estado = nuevo;
      const seq = estado.seq;
      tituloModo.textContent = estado.modo ?? "Control manual";
      tusLuces.classList.toggle("automatica", Boolean(seq || estado.termo));
      ayudaModo.textContent = seq ? "La animación mueve las luces. Si tocas una, se detiene."
        : estado.termo ? "Las luces muestran la temperatura. Si tocas una, el semáforo se apaga."
          : "Toca una luz del semáforo o de la lista para elegir qué hace.";
      semaforo.describir(Object.fromEntries(Object.entries(estado.cfg).map(([id, cfg]) => [id, resumenLed(cfg)])));
      for (const [id, t] of Object.entries(tarjetas)) {
        const cfg = estado.cfg[id];
        if (!cfg) continue;
        const on = estaEncendida(cfg);
        t.interruptor.setAttribute("aria-checked", String(on));
        t.interruptor.setAttribute("aria-label", `${on ? "Apagar" : "Encender"} ${ledPorId(id).luz.toLowerCase()}`);
        t.resumen.textContent = estado.enviando[id] ? "Enviando…"
          : seq ? "La controla la animación" : estado.termo ? "La controla el termómetro" : resumenLed(cfg);
        t.li.classList.toggle("enviando", Boolean(estado.enviando[id]));
        marcar(t.modos, seq || estado.termo || !on ? "" : cfg.modo);
        if (arrastrando !== id) {
          t.brillo.value = String(Math.max(1, cfg.brillo));
          t.salidaBrillo.textContent = `${porcentaje(cfg.brillo)} %`;
          t.brillo.style.setProperty("--relleno", `${(Math.max(1, cfg.brillo) / 255) * 100}%`);
        }
        t.campoRitmo.hidden = !(cfg.modo === "BLINK" || cfg.modo === "FADE");
        marcar(t.ritmos, ritmoDe(cfg));
        t.avisoSeq.hidden = !seq && !estado.termo;
        t.avisoSeq.textContent = seq ? "Si la cambias, se detiene la animación." : "Si la cambias, se apaga el semáforo térmico.";
      }
      for (const [nombre, b] of Object.entries(botonesSeq)) b.setAttribute("aria-pressed", String(seq?.nombre === nombre));
      // Con una animación en marcha se marca su velocidad (ninguna, si se inició más rápida desde la PC).
      if (seq) {
        marcar(velocidad, String(seq.vel));
        if (VELOCIDADES_MOVIL.some(([v]) => v === seq.vel)) velElegida = seq.vel;
      } else {
        marcar(velocidad, String(velElegida));
      }
      controlesSeq.hidden = !seq;
      btnPausa.textContent = seq?.pausada ? "Seguir" : "Pausar";
    },

    // niveles: {id: 0..1} del brillo de cada bombilla en este instante
    animar(niveles) {
      for (const [id, t] of Object.entries(tarjetas)) t.bombilla.style.setProperty("--nivel", (niveles[id] ?? 0).toFixed(3));
      semaforo.animar(niveles);
    },
  };
}
