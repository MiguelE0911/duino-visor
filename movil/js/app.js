// Arranque y pantalla de la app del celular. Une el transporte (Bluetooth o demo), el envío con confirmación
// y lo que se muestra. La lógica que no necesita la pantalla está en los otros módulos, con sus pruebas.
import { LEDS, MELODIAS, NOMBRES_SEQ, NOMBRES_ZONA, ledPorId } from "./catalogo.js";
import { MusicaLocal, SecuenciaLocal, duracionMelodia, ledsDeZona, zonaTermo } from "./automatismos.js";
import { Alarma, MAX_EN_GRAFICA, MAX_LECTURAS, csvLecturas, nombreCsv, periodoEstimado, zonaDeLeds } from "./clima.js";
import { Envio } from "./envio.js";
import { apagar, encender, estaEncendida, mismaLuz, ordenesTodas, trasOrdenSeq } from "./luces.js";
import {
  anotarPlaca, cortaLaMusica, melodiaQueEmpieza, placaDesconocida, placaVisible, siguienteValor,
} from "./placa.js";
import { POR_DEFECTO, cargar as cargarPrefs, guardar as guardarPrefsEn } from "./preferencias.js";
import {
  brilloEn, comandoDht, comandoLcd, comandoLed, comandoMatriz, comandoMusica, comandoSeq, comandoSonido, comandoTermo,
  comandoTono, comandoVolumen, interpretar, ledConfig, leerStatus, lineaValida,
} from "./protocolo.js";
import { TransporteDemo } from "./simulador.js";
import { TransporteBle, motivoSinBluetooth } from "./transporte.js";
import { ACENTO_POR_DEFECTO, TEMA_POR_DEFECTO, acentoValido, resolverTema, temaValido, variables } from "./tema.js";
import { crearVistaApariencia } from "./vistas/ajustes.js";
import { crearVistaClima } from "./vistas/clima.js";
import { crearVistaLuces } from "./vistas/luces.js";
import { crearVistaPlaca } from "./vistas/placa.js";

const CADA_CUANTO_STATUS_MS = 5000;
const CALMA_ANTES_DE_STATUS_MS = 3000;   // la consulta periódica espera a que dejes de tocar
const MAX_REGISTRO = 80;          // líneas visibles en la terminal
const MAX_REGISTRO_COPIA = 600;   // líneas que se guardan para «Copiar registro»

const ESPERA_UMBRAL_MS = 600;     // los − / + (semáforo térmico, volumen, matriz) esperan a que dejes de tocar
const MAX_TIEMPOS_DATA = 12;      // lecturas recientes con las que se deduce cada cuánto mide el sensor

const $ = (id) => document.getElementById(id);

// localStorage puede no existir o estar bloqueado (navegación privada): entonces no se recuerda nada.
const almacen = (() => { try { return window.localStorage; } catch { return null; } })();
const prefs = cargarPrefs(almacen);
const umbralesValidos = ({ tmin, tmax }) => Number.isInteger(tmin) && Number.isInteger(tmax) && tmin < tmax;
if (!umbralesValidos(prefs.termo)) prefs.termo = { ...POR_DEFECTO.termo };

const app = {
  // La placa no dice cómo tiene la bocina, la matriz ni la pantalla: se sabe lo que aceptó desde que se conectó
  // (js/placa.js). `placaPendiente`: lo que − / + van a enviar cuando dejes de tocar ({volumen, brillo, giro}).
  placa: placaDesconocida(),
  placaPendiente: {},
  musica: new MusicaLocal(),   // copia local de la melodía que suena: las luces siguen las notas
  vistaPlaca: null,
  transporte: null,
  envio: null,
  esDemo: false,
  leds: {},            // lo que la placa confirmó (STATUS u OK de una orden)
  t0: {},              // performance.now() en que cada LED empezó su configuración actual (para animarla)
  recordados: {},      // última configuración encendida de cada LED (el interruptor la recupera)
  pendiente: {},       // id -> {cfg, n}: enviado y esperando OK
  previa: {},          // id -> cfg mientras se arrastra el brillo
  contador: 0,
  ultimaOrden: 0,      // Date.now() del último gesto (la consulta periódica espera a que pase la calma)
  danadas: 0,          // líneas que llegaron rotas (diagnóstico)
  registro: [],        // todo lo enviado y recibido, con su tiempo, para «Copiar registro»
  t0Registro: performance.now(),
  seq: new SecuenciaLocal(),   // copia local de la animación, para dibujarla
  seqInfo: null,       // {nombre, vel, pausada} según STATUS
  lectura: null,       // {temperatura, humedad, en}: la última lectura buena
  fallo: false,        // la última lectura del sensor falló (DATA ERR)
  historial: [],       // {en: Date, t, h} de cada lectura (t y h null si falló); {hueco: true} al reconectar
  guardadas: 0,        // lecturas del historial (sin contar los huecos), para el CSV
  versionClima: 0,     // cambia con cada lectura: la gráfica solo se redibuja entonces
  tiemposData: [],     // Date.now() de las últimas lecturas: de ahí sale cada cuánto mide la placa
  periodo: null,       // ms entre lecturas (deducido, o el que se envió con DHT)
  enviandoPeriodo: null,
  // Semáforo térmico. STATUS no dice si está activo: se recuerda lo último que se envió (preferencias) y se
  // contrasta con las luces que devuelve STATUS (zonaDeLeds). `vistoDato`: ya llegó una lectura desde que se
  // activó o se conectó (antes, todas las luces apagadas es lo normal). `porConfirmar`: se dedujo de lo
  // recordado y hay que mirar la placa tras la primera lectura. `objetivo`: lo que se está enviando.
  termo: { ...prefs.termo, zona: -1, vistoDato: false, porConfirmar: false, enviando: false, objetivo: null },
  avisos: prefs.avisos,
  apariencia: {
    tema: temaValido(prefs.apariencia.tema) ? prefs.apariencia.tema : TEMA_POR_DEFECTO,
    acento: acentoValido(prefs.apariencia.acento) ? prefs.apariencia.acento : ACENTO_POR_DEFECTO,
  },
  visible: "conexion", // pantalla que se ve ahora
  enPantallas: false,  // conectada: se ven las pestañas
  alarmaT: new Alarma("Temperatura", " °C"),
  alarmaH: new Alarma("Humedad", " %"),
  lenta: false,        // la placa dejó de contestar (el Bluetooth del 101 a veces se congela unos segundos)
  pantalla: "luces",
  vista: null,
  vistaClima: null,
  vistaAjustes: null,
};

function guardarPrefs() {
  const { activo, tmin, tmax } = app.termo;
  guardarPrefsEn(almacen, { termo: { activo, tmin, tmax }, avisos: app.avisos, apariencia: app.apariencia });
}

// ---------------------------------------------------------------- apariencia
// Tema y acento como el escritorio (js/tema.js). «Automático» sigue al modo del celular, también si cambia
// con la app abierta.
const sistemaOscuro = matchMedia("(prefers-color-scheme: dark)");

function aplicarApariencia() {
  const { tema, acento } = app.apariencia;
  const paleta = resolverTema(tema, sistemaOscuro.matches);
  const raiz = document.documentElement;
  raiz.setAttribute("data-tema", paleta);
  const colores = variables(paleta, acento);
  for (const [nombre, valor] of Object.entries(colores)) raiz.style.setProperty(nombre, valor);
  $("meta-tema").setAttribute("content", colores["--superficie"]);   // barra del sistema, del color de la cabecera
  $("btn-tema").setAttribute("aria-label", paleta === "oscuro" ? "Cambiar a tema claro" : "Cambiar a tema oscuro");
  app.vistaAjustes?.pintar({ tema, acento, paleta });
}

function cambiarApariencia(cambios) {
  app.apariencia = { ...app.apariencia, ...cambios };
  guardarPrefs();
  aplicarApariencia();
}

// ---------------------------------------------------------------- conexión
const TEXTO_ESTADO = {
  desconectado: "Sin conexión",
  buscando: "Buscando…",
  conectando: "Conectando…",
  conectado: "Conectada",
  reconectando: "Reconectando…",
};

function conectar(transporte, esDemo) {
  if (app.transporte) {
    app.transporte.alEstado = () => {};
    app.transporte.desconectar();
  }
  app.transporte = transporte;
  app.esDemo = esDemo;
  app.envio = new Envio((orden) => {
    registrar("→ " + orden, "tx");
    return transporte.escribir(orden);
  }, {
    alPerder: (orden) => {
      registrar(`… sin respuesta a «${orden}»`, "err");
      pintarDiagnostico();
      marcarLenta(true);
    },
    alAceptar: alAceptarOrden,
  });
  app.danadas = 0;
  app.registro = [];
  app.t0Registro = performance.now();
  $("registro").replaceChildren();
  pintarDiagnostico();
  transporte.alLinea = alLinea;
  transporte.alEstado = alEstado;
  mostrarErrorConexion(null);
  // conectar() abre el selector de Bluetooth: tiene que ocurrir dentro del toque, sin esperas antes.
  transporte.conectar().catch((e) => mostrarErrorConexion(e));
}

// El problema queda escrito en la tarjeta de conexión (con el detalle técnico debajo) hasta el próximo intento.
function mostrarErrorConexion(e) {
  $("error-conexion").hidden = !e;
  if (!e) return;
  $("error-conexion-texto").textContent = e.message ?? String(e);
  $("error-conexion-detalle").textContent = e.detalle ? `Detalle técnico: ${e.detalle}` : "";
}

// ¿Está encendido el Bluetooth? Se avisa antes de tocar el botón (no todos los navegadores lo saben).
async function vigilarBluetooth() {
  const bt = navigator.bluetooth;
  if (!bt?.getAvailability) return;
  const pintar = (si) => {
    if (motivoSinBluetooth()) return;
    $("sin-bluetooth").hidden = si;
    $("sin-bluetooth").textContent = "El Bluetooth del celular parece apagado. Enciéndelo para buscar la placa.";
  };
  try {
    pintar(await bt.getAvailability());
    bt.addEventListener("availabilitychanged", (ev) => pintar(ev.value));
  } catch { /* sin información: no se avisa */ }
}

function alEstado(estado, detalle) {
  const pastilla = $("pastilla");
  pastilla.dataset.estado = estado;
  $("pastilla-texto").textContent = estado === "conectado" && app.esDemo ? "Demostración" : TEXTO_ESTADO[estado];
  $("det-conexion").textContent = TEXTO_ESTADO[estado] + (app.esDemo ? " (sin placa)" : " (Bluetooth)");
  $("det-placa").textContent = app.transporte?.nombre ?? "—";

  $("aviso-reconexion").hidden = estado !== "reconectando";
  if (estado === "reconectando") {
    app.envio?.cancelarTodo();
    const seg = Math.round((detalle?.esperaMs ?? 0) / 1000);
    $("aviso-reconexion-texto").textContent = `Intento ${detalle?.intento ?? 1}: volveré a probar en ${seg} s. Acerca el celular a la placa.`;
  }
  if (estado === "conectado") {
    olvidarPlaca();
    prepararClima();
    mostrarConectado(true);
    comprobarPlaca();
  }
  if (estado === "desconectado") {
    app.envio?.cancelarTodo();
    mostrarConectado(false);
  }
  if (estado !== "conectado") marcarLenta(false);   // ya lo explica la pantalla de conexión o el aviso de reconexión
  const ocupado = estado === "buscando" || estado === "conectando";
  $("btn-buscar").disabled = ocupado || motivoSinBluetooth() !== null;
  $("btn-demo").disabled = ocupado;
}

// Al conectar: ¿es nuestra placa? Luego, qué tiene encendido.
async function comprobarPlaca() {
  try {
    await app.envio.enviar("PING");
    await leerEstado();
  } catch (e) {
    if (e.codigo === "CANCELADO" || e.codigo === "REEMPLAZADO") return;
    mostrarMensaje("La placa no contesta como se esperaba. Comprueba que tenga cargado el programa control_leds.ino.", true);
  }
}

async function leerEstado() {
  const { estados } = await app.envio.enviar("STATUS", { clave: "STATUS" });
  const { leds: nuevos, seq: seqLeida, completo } = leerStatus(estados);
  // Si se perdió alguna línea, se aplica solo lo que llegó bien y se vuelve a preguntar enseguida.
  const leds = completo ? nuevos : { ...app.leds, ...nuevos };
  const seq = completo ? seqLeida : app.seqInfo;
  if (!completo) setTimeout(() => refrescar(), 300);
  if (completo && app.termo.activo && !app.termo.enviando) {
    // ¿Siguen las luces como las pone el semáforo? Si no, alguien lo apagó (una luz o animación desde la PC).
    const z = zonaDeLeds(leds, seq);
    if (z === null || (z === -1 && app.termo.vistoDato)) apagarTermoLocal();
    else app.termo.zona = z;
    pintarClima();
  }
  const ahora = performance.now();
  for (const [id, cfg] of Object.entries(leds)) {
    if (JSON.stringify(app.leds[id]) !== JSON.stringify(cfg)) app.t0[id] = ahora;
    if (!seq && !app.termo.activo && !app.musica.activa && estaEncendida(cfg)) app.recordados[id] = cfg;
  }
  app.leds = leds;
  if (seq) {
    if (!app.seq.activa || app.seq.nombre !== seq.nombre || app.seq.vel !== seq.vel) app.seq.iniciar(seq.nombre, seq.vel, ahora);
    if (seq.pausada) app.seq.pausar(ahora); else app.seq.seguir(ahora);
  } else {
    app.seq.detener();
  }
  app.seqInfo = seq;
  pintarLuces();
  return completo;
}

// Después de una orden: se vuelve a leer la placa (otras luces pueden haber cambiado, p. ej. al cortar una
// animación). Si quedan órdenes en cola, lo hará la última.
// Devuelve true si se leyó la placa entera.
async function refrescar() {
  if (app.envio && app.transporte?.conectado && !app.envio.ocupado) {
    try { return await leerEstado(); } catch { /* el próximo STATUS periódico lo arregla */ }
  } else {
    pintarLuces();
  }
  return false;
}

function avisarFallo(e) {
  if (e?.codigo !== "CANCELADO" && e?.codigo !== "REEMPLAZADO") mostrarMensaje(e?.message ?? String(e), true);
}

// ---------------------------------------------------------------- acciones de la pantalla Luces
const visible = (id) => app.previa[id] ?? app.pendiente[id]?.cfg ?? app.leds[id] ?? ledConfig(id);

async function cambiarLed(cfg) {
  if (!app.transporte?.conectado) return;
  const id = cfg.color;
  let orden;
  try {
    orden = comandoLed(cfg);
  } catch (e) {
    mostrarMensaje(e.message, true);
    return;
  }
  const n = ++app.contador;
  app.pendiente[id] = { cfg, n };
  app.t0[id] = performance.now();
  app.ultimaOrden = Date.now();
  pintarLuces();
  const habiaAnimacion = Boolean(app.seqInfo);
  let releer = false;
  try {
    // Clave por luz: si tocas rápido, en la fila solo queda el último cambio de cada una.
    await app.envio.enviar(orden, { clave: `LED ${id}` });
    if (app.termo.activo) {
      // La orden cortó el semáforo térmico: la placa apagó todas las luces antes de poner esta.
      const ahora = performance.now();
      for (const { id: otro } of LEDS) {
        if (otro === id) continue;
        if (estaEncendida(app.leds[otro] ?? ledConfig(otro))) app.t0[otro] = ahora;
        app.leds[otro] = apagar(app.leds[otro] ?? ledConfig(otro));
      }
      apagarTermoLocal();
    }
    app.leds[id] = cfg;                     // confirmado; una orden de LED corta animación y semáforo térmico
    if (estaEncendida(cfg)) app.recordados[id] = cfg;
    app.seq.detener();
    app.seqInfo = null;
    releer = habiaAnimacion;                 // al cortar la animación cambian las demás luces: hay que mirarlas
  } catch (e) {
    if (e?.codigo === "REEMPLAZADO") return; // la orden nueva se encarga
    if (e?.codigo === "SIN_RESPUESTA") {
      // Casi siempre se perdió solo el OK y la luz sí cambió: se pregunta a la placa antes de alarmar.
      if (app.pendiente[id]?.n === n) delete app.pendiente[id];
      const seSabe = await refrescar();
      if (seSabe && app.pendiente[id] === undefined && !mismaLuz(app.leds[id], cfg)) {
        mostrarMensaje(`No se pudo cambiar la ${ledPorId(id).luz.toLowerCase()}. Toca de nuevo.`, true);
      }
      return;
    }
    avisarFallo(e);
    releer = true;                           // no se sabe cómo quedó: preguntar a la placa
  } finally {
    if (app.pendiente[id]?.n === n) delete app.pendiente[id];
  }
  if (releer) await refrescar(); else pintarLuces();
}

// Las órdenes de animación no piden STATUS: con su OK ya se sabe cómo quedó la placa (trasOrdenSeq), igual
// que con las luces sueltas. Un STATUS son 6-7 paquetes seguidos y es lo que peor lleva el Bluetooth del 101.
async function ordenAnimacion(orden) {
  if (!app.transporte?.conectado) return;
  app.ultimaOrden = Date.now();
  try {
    await app.envio.enviar(orden, { clave: "SEQ" });
  } catch (e) {
    if (e?.codigo === "REEMPLAZADO") return;
    avisarFallo(e);
    await refrescar();                         // no se sabe cómo quedó: preguntar a la placa
    return;
  }
  if (!/^SEQ (OFF|PAUSA|SEGUIR)\b/.test(orden)) apagarTermoLocal();   // empezar una animación corta el semáforo
  const antes = app.seqInfo;
  const { leds, seq } = trasOrdenSeq({ leds: app.leds, seq: app.seqInfo }, orden);
  const ahora = performance.now();
  for (const [id, cfg] of Object.entries(leds)) if (!mismaLuz(cfg, app.leds[id])) app.t0[id] = ahora;
  app.leds = leds;
  app.seqInfo = seq;
  if (!seq) app.seq.detener();
  else if (!antes || antes.nombre !== seq.nombre || antes.vel !== seq.vel || !/PAUSA|SEGUIR/.test(orden)) {
    app.seq.iniciar(seq.nombre, seq.vel, ahora);   // empezar (o reempezar) desde el primer paso, como la placa
  } else if (seq.pausada) app.seq.pausar(ahora);
  else app.seq.seguir(ahora);
  pintarLuces();
}

const accionesLuces = {
  cambiar: cambiarLed,
  vistaPrevia(id, cfg) {
    if (cfg) app.previa[id] = cfg; else delete app.previa[id];
  },
  alternar(id) {
    const cfg = visible(id);
    cambiarLed(estaEncendida(cfg) ? apagar(cfg) : encender(cfg, app.recordados[id]));
  },
  todas(encendidas) {
    if (!encendidas && app.seqInfo) {
      ordenAnimacion("SEQ OFF");               // detener la animación ya las deja apagadas
      return;
    }
    if (!encendidas && app.termo.activo) {
      enviarTermo(false);                      // apagar el semáforo también las apaga
      return;
    }
    const actuales = Object.fromEntries(LEDS.map((l) => [l.id, visible(l.id)]));
    for (const { cfg } of ordenesTodas(encendidas, actuales, app.recordados)) {
      // Una luz que ya está así no se toca (reiniciaría su parpadeo), salvo que haya que cortar una animación.
      // Con el semáforo térmico, la primera orden apaga las demás luces: hay que enviarlas todas.
      if (app.seqInfo || app.termo.activo || !mismaLuz(cfg, actuales[cfg.color])) cambiarLed(cfg);
    }
  },
  animacion: (nombre, vel) => ordenAnimacion(comandoSeq(nombre, vel)),
  pausar: () => ordenAnimacion("SEQ PAUSA"),
  seguir: () => ordenAnimacion("SEQ SEGUIR"),
  detener: () => ordenAnimacion("SEQ OFF"),
};

// Orden escrita en la terminal. Después se vuelve a leer el estado para que se vea el cambio.
async function enviarAMano(texto) {
  const orden = texto.trim().toUpperCase();
  if (!orden || !app.transporte?.conectado) return;
  $("orden").value = "";
  try {
    await app.envio.enviar(orden);
    anotarOrdenAMano(orden);
    if (orden !== "STATUS") await leerEstado();
  } catch (e) {
    avisarFallo(e);
  }
}

// Cada línea que manda la placa: si no es la respuesta a una orden, puede ser una lectura del sensor.
// Si la placa deja de contestar se avisa arriba, y mientras tanto no se le insiste con STATUS (al descongelarse
// llegarían todas las respuestas de golpe). Cualquier línea que llegue, aunque sea una lectura, quita el aviso.
function marcarLenta(si) {
  app.lenta = si;
  $("aviso-lento").hidden = !si;
}

function alLinea(linea) {
  if (app.lenta) marcarLenta(false);
  const m = interpretar(linea);
  const valida = lineaValida(linea);
  registrar("← " + linea, m.tipo === "ERR" || m.tipo === "DATA_ERR" || !valida ? "err" : "");
  if (!valida) {                             // una línea rota: se perdió un trozo por el camino
    app.danadas += 1;
    pintarDiagnostico();
  }
  if (app.envio?.recibir(linea)) return;
  if (m.tipo === "DATA") nuevaLectura(m.temperatura, m.humedad);
  else if (m.tipo === "DATA_ERR") nuevaLectura(null, null);
}

// ---------------------------------------------------------------- pantalla
function mostrarConectado(si) {
  app.enPantallas = si;
  $("pestanas").hidden = !si;
  mostrar(si ? app.pantalla : "conexion");
  if (!si) {
    Object.assign(app, { leds: {}, pendiente: {}, previa: {}, seqInfo: null });
    app.seq.detener();
    pintarLuces();
    app.lectura = null;
    app.fallo = false;
    for (const a of [app.alarmaT, app.alarmaH]) a.reiniciar();
    pintarAlarma();
    pintarClima();
  }
}

// Muestra una pantalla: "conexion", "luces", "clima", "placa" o "ajustes". Ajustes también se abre sin placa (desde la
// pantalla de conexión, con «Volver»); entonces no muestra la tarjeta de la conexión.
const PANTALLAS = ["conexion", "luces", "clima", "placa", "ajustes"];
function mostrar(nombre) {
  for (const p of PANTALLAS) $(`pantalla-${p}`).hidden = p !== nombre;
  for (const b of document.querySelectorAll(".pestana")) {
    if (b.dataset.pantalla === nombre) b.setAttribute("aria-current", "page");
    else b.removeAttribute("aria-current");
  }
  if (nombre !== app.visible) window.scrollTo(0, 0);
  app.visible = nombre;
  $("btn-volver").hidden = !(nombre === "ajustes" && !app.enPantallas);
  $("tarjeta-detalles").hidden = !app.enPantallas;
}

// Una pestaña (con la placa conectada): se recuerda para volver a ella al reconectar.
function irA(pantalla) {
  app.pantalla = pantalla;
  mostrar(pantalla);
}

// «Control manual», «Animación: …» o «Semáforo térmico: …», para la tarjeta «Tus luces».
function modoLuces() {
  const seq = app.seqInfo;
  if (app.musica.activa) {
    const nombre = MELODIAS.find(([clave]) => clave === app.musica.nombre)?.[1] ?? app.musica.nombre;
    return `Música: ${nombre} (las luces siguen las notas)`;
  }
  if (seq) return `Animación: ${NOMBRES_SEQ[seq.nombre] ?? seq.nombre}${seq.pausada ? " (en pausa)" : ""}`;
  if (app.termo.activo) {
    return `Semáforo térmico: ${app.termo.zona >= 0 ? NOMBRES_ZONA[app.termo.zona].toLowerCase() : "esperando una lectura"}`;
  }
  return "Control manual";
}

function pintarLuces() {
  const cfg = {}, enviando = {};
  for (const { id } of LEDS) {
    cfg[id] = visible(id);
    enviando[id] = Boolean(app.pendiente[id]);
  }
  app.vista.pintar({ cfg, enviando, seq: app.seqInfo, termo: app.termo.activo, modo: modoLuces() });
}

// Brillo de cada bombilla en este instante, calculado desde lo confirmado (o lo que se está enviando).
function animarLuces() {
  if (app.visible === "luces" && app.transporte?.conectado) {
    const ahora = performance.now();
    const brillos = app.seq.brillos(ahora) ?? app.musica.brillos(ahora);
    const niveles = {};
    for (const { id } of LEDS) {
      const propio = app.previa[id] ?? app.pendiente[id]?.cfg;
      const b = !propio && brillos ? brillos[id] : brilloEn(visible(id), ahora - (app.t0[id] ?? ahora));
      niveles[id] = b / 255;
    }
    app.vista.animar(niveles);
  }
  requestAnimationFrame(animarLuces);
}

// ---------------------------------------------------------------- pantalla Clima
// Al conectar (o reconectar): lo que se sabía de la placa anterior ya no vale. El historial se conserva, con un
// hueco para que la gráfica no una lecturas separadas por la desconexión.
function prepararClima() {
  if (app.historial.length && !app.historial.at(-1).hueco) {
    app.historial.push({ hueco: true });
    app.versionClima += 1;
  }
  Object.assign(app, { tiemposData: [], periodo: null, enviandoPeriodo: null, fallo: false });
  Object.assign(app.termo, { zona: -1, vistoDato: false, porConfirmar: app.termo.activo, enviando: false, objetivo: null });
  pintarClima();
}

// Cada DATA (t y h) o DATA ERR (null, null).
function nuevaLectura(t, h) {
  const ahora = Date.now();
  app.tiemposData.push(ahora);
  if (app.tiemposData.length > MAX_TIEMPOS_DATA) app.tiemposData.shift();
  if (app.enviandoPeriodo === null) app.periodo = periodoEstimado(app.tiemposData) ?? app.periodo;

  app.historial.push({ en: new Date(ahora), t, h });
  app.guardadas += 1;
  if (app.historial.length > MAX_LECTURAS) {
    const quitada = app.historial.shift();
    if (!quitada.hueco) app.guardadas -= 1;
  }
  app.versionClima += 1;
  app.fallo = t === null;
  if (t !== null) {
    app.lectura = { temperatura: t, humedad: h, en: ahora };
    if (app.termo.activo && !app.termo.enviando) espejoTermo(t);
  }
  revisarAvisos(t, h);
  pintarClima();
}

// La placa decide la zona del semáforo con cada lectura; aquí se calcula igual para que la pantalla Luces lo
// muestre al momento, sin pedir STATUS (como ui/controladores/espejo.py del escritorio).
function espejoTermo(t) {
  const primera = !app.termo.vistoDato;
  app.termo.vistoDato = true;
  const nueva = zonaTermo(t, app.termo.zona, app.termo.tmin, app.termo.tmax);
  if (nueva !== app.termo.zona) {
    app.termo.zona = nueva;
    const ahora = performance.now();
    for (const [id, cfg] of Object.entries(ledsDeZona(nueva))) {
      if (!mismaLuz(cfg, app.leds[id])) app.t0[id] = ahora;
      app.leds[id] = cfg;
    }
    pintarLuces();
  }
  // Si «activo» venía de lo recordado, se comprueba con la placa ahora que ya debería tener una zona.
  if (primera && app.termo.porConfirmar) {
    app.termo.porConfirmar = false;
    setTimeout(() => refrescar(), 400);
  }
}

function apagarTermoLocal() {
  if (!app.termo.activo) return;
  Object.assign(app.termo, { activo: false, zona: -1, porConfirmar: false });
  guardarPrefs();
  pintarClima();
}

// Enviar TERMO (activo) o TERMO OFF. Al confirmarse, la placa detuvo la animación, apagó las luces y espera la
// próxima lectura para elegir la zona.
let temporizadorTermo = null;
async function enviarTermo(activo) {
  clearTimeout(temporizadorTermo);
  if (!app.transporte?.conectado) return;
  const { tmin, tmax } = app.termo;
  Object.assign(app.termo, { enviando: true, objetivo: activo });
  app.ultimaOrden = Date.now();
  pintarClima();
  try {
    await app.envio.enviar(comandoTermo(activo ? [tmin, tmax] : null), { clave: "TERMO" });
  } catch (e) {
    if (e?.codigo === "REEMPLAZADO") return;   // la orden nueva se encarga
    Object.assign(app.termo, { enviando: false, objetivo: null });
    if (e?.codigo !== "CANCELADO") mostrarMensaje("No se pudo cambiar el semáforo térmico. Toca de nuevo.", true);
    pintarClima();
    return;
  }
  Object.assign(app.termo, { activo, zona: -1, vistoDato: false, porConfirmar: false, enviando: false, objetivo: null });
  const ahora = performance.now();
  for (const { id } of LEDS) {
    const cfg = app.leds[id] ?? ledConfig(id);
    if (estaEncendida(cfg)) app.t0[id] = ahora;
    app.leds[id] = apagar(cfg);
  }
  app.seq.detener();
  app.seqInfo = null;
  guardarPrefs();
  pintarLuces();
  pintarClima();
}

// Avisos por máximo: franja roja, vibración y una línea en el registro (como las alarmas del escritorio).
function revisarAvisos(t, h) {
  if (!app.avisos.activos) return;
  app.alarmaT.configurar(app.avisos.tmax);
  app.alarmaH.configurar(app.avisos.hmax);
  for (const [alarma, valor] of [[app.alarmaT, t], [app.alarmaH, h]]) {
    const evento = alarma.evaluar(valor);
    if (evento === "ACTIVA") {
      registrar("Aviso: " + alarma.motivo, "err");
      // El navegador solo deja vibrar si ya se tocó la página alguna vez.
      if (navigator.userActivation?.hasBeenActive !== false) {
        try { navigator.vibrate?.([200, 100, 200]); } catch { /* sin vibración */ }
      }
    } else if (evento === "RESUELTA") {
      registrar(`${alarma.nombre} volvió a la normalidad.`);
      mostrarMensaje(`${alarma.nombre}: volvió a la normalidad.`);
    }
  }
  pintarAlarma();
}

function pintarAlarma() {
  const motivos = [app.alarmaT, app.alarmaH].filter((a) => a.activa).map((a) => a.motivo);
  $("aviso-alarma").hidden = motivos.length === 0;
  $("aviso-alarma-texto").textContent = motivos.join(" · ");
}

// Todas las lecturas desde que se abrió la app, en un CSV que se descarga.
function exportar() {
  const lecturas = app.historial.filter((l) => !l.hueco);
  if (!lecturas.length) return;
  const url = URL.createObjectURL(new Blob([csvLecturas(lecturas)], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = nombreCsv(new Date());
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  mostrarMensaje(`Se descargaron ${lecturas.length} ${lecturas.length === 1 ? "lectura" : "lecturas"}.`);
}

// Una orden escrita a mano en la terminal también puede cambiar el sensor o el semáforo (la bocina, la matriz y la
// pantalla se anotan en alAceptarOrden, para cualquier orden).
function anotarOrdenAMano(orden) {
  const p = orden.split(/\s+/);
  if (p[0] === "DHT") {
    app.periodo = Number(p[1]);
    app.tiemposData = [];
  } else if (p[0] === "TERMO" && p[1] === "OFF") {
    apagarTermoLocal();
  } else if (p[0] === "TERMO") {
    Object.assign(app.termo, { activo: true, tmin: Number(p[1]), tmax: Number(p[2]), zona: -1, vistoDato: false });
    app.seq.detener();
    app.seqInfo = null;
    guardarPrefs();
  }
  pintarClima();
}

// ---------------------------------------------------------------- bocina, matriz y pantalla
// Cada orden que la placa confirma, venga de donde venga (pestañas o terminal): se anota cómo quedan la bocina,
// la matriz y la pantalla, y se sigue a la melodía. En la placa la última orden manda: la música corta la animación
// y el semáforo térmico, y una luz, SEQ, TERMO, BUZZ OFF o BUZZ TIPO cortan la música.
function alAceptarOrden(orden) {
  const nombre = melodiaQueEmpieza(orden);
  if (cortaLaMusica(orden)) pararMusicaLocal();
  if (nombre) empezarMusicaLocal(nombre);
  const antes = app.placa;
  app.placa = anotarPlaca(antes, orden);
  if (JSON.stringify(antes) !== JSON.stringify(app.placa)) pintarPlaca();
}

let temporizadorMusica = null;

function empezarMusicaLocal(nombre) {
  apagarTermoLocal();
  app.seq.detener();
  app.seqInfo = null;
  const ahora = performance.now();
  for (const { id } of LEDS) {
    app.leds[id] = apagar(app.leds[id] ?? ledConfig(id));
    app.t0[id] = ahora;
  }
  app.musica.iniciar(nombre, ahora);
  temporizadorMusica = setTimeout(() => {    // la placa la termina sola y apaga las luces
    pararMusicaLocal();
    app.placa = { ...app.placa, melodia: null };
    pintarPlaca();
  }, duracionMelodia(nombre));
  pintarLuces();
}

// Como silenciarBocina() del sketch: si sonaba una melodía, se acaba y quedan todas las luces apagadas.
function pararMusicaLocal() {
  clearTimeout(temporizadorMusica);
  if (!app.musica.activa) return;
  app.musica.detener();
  const ahora = performance.now();
  for (const { id } of LEDS) {
    app.leds[id] = apagar(app.leds[id] ?? ledConfig(id));
    app.t0[id] = ahora;
  }
  pintarLuces();
}

// Al conectar (o reconectar) no se sabe cómo tiene la placa la bocina y la matriz, ni si sigue sonando música.
function olvidarPlaca() {
  pararMusicaLocal();
  for (const t of Object.values(temporizadoresPasos)) clearTimeout(t);
  app.placa = placaDesconocida();
  app.placaPendiente = {};
  pintarPlaca();
}

function pintarPlaca() {
  const enviando = Object.keys(app.placaPendiente);
  app.vistaPlaca?.pintar({ ...placaVisible(app.placa, app.placaPendiente), enviando });
}

// Envía una orden de la pestaña Placa (alAceptarOrden la anota si la placa la acepta). Devuelve la respuesta o null.
async function ordenPlaca(orden, clave) {
  if (!app.transporte?.conectado) return null;
  app.ultimaOrden = Date.now();
  try {
    return await app.envio.enviar(orden, { clave });
  } catch (e) {
    avisarFallo(e);
    return null;
  } finally {
    pintarPlaca();
  }
}

// − / + del volumen y de la matriz: el número cambia al momento y la orden sale cuando dejas de tocar (como los
// umbrales del semáforo térmico), así varios toques seguidos son una sola orden.
const temporizadoresPasos = {};
const ORDEN_DEL_PASO = {
  volumen: (v) => [comandoVolumen(v), "BUZZ VOL"],
  brillo: (v) => [comandoMatriz("BRILLO", v), "MAT BRILLO"],
  giro: (v) => [comandoMatriz("GIRO", v), "MAT GIRO"],
};

function cambiarPaso(nombre, paso) {
  if (!app.transporte?.conectado) return;
  const actual = placaVisible(app.placa, app.placaPendiente);
  const valor = nombre === "volumen" ? actual.volumen : actual.matriz[nombre];
  app.placaPendiente[nombre] = siguienteValor(nombre, valor, paso);
  app.ultimaOrden = Date.now();
  pintarPlaca();
  clearTimeout(temporizadoresPasos[nombre]);
  temporizadoresPasos[nombre] = setTimeout(() => enviarPaso(nombre), ESPERA_UMBRAL_MS);
}

async function enviarPaso(nombre) {
  const valor = app.placaPendiente[nombre];
  if (valor === undefined) return;
  const [orden, clave] = ORDEN_DEL_PASO[nombre](valor);
  await ordenPlaca(orden, clave);          // si falla, se vuelve a ver lo confirmado
  if (app.placaPendiente[nombre] === valor) delete app.placaPendiente[nombre];
  pintarPlaca();
}

const accionesPlaca = {
  sonido: (si) => ordenPlaca(comandoSonido(si), "BUZZ SONIDO"),
  paso: cambiarPaso,
  melodia: (nombre) => ordenPlaca(comandoMusica(nombre), "BUZZ MUSICA"),
  async tono() {
    if (await ordenPlaca(comandoTono(1000, 200), "BUZZ TONO") && app.placa.sonido === false) {
      mostrarMensaje("La bocina está en silencio: el tono de prueba suena igual.");
    }
  },
  matriz: (activa) => ordenPlaca(comandoMatriz(activa ? "ON" : "OFF"), "MAT ONOFF"),
  async lcdProbar() {
    const r = await ordenPlaca(comandoLcd(), "LCD");
    if (r) mostrarMensaje(`Pantalla encontrada (dirección 0x${r.respuesta.texto.replace("LCD ", "")}). Se vuelve a arrancar.`);
  },
  lcdMapa: (n) => ordenPlaca(comandoLcd(n), "LCD MAPA"),
};

const accionesClima = {
  async frecuencia(ms) {
    if (!app.transporte?.conectado || ms === (app.enviandoPeriodo ?? app.periodo)) return;
    app.enviandoPeriodo = ms;
    app.ultimaOrden = Date.now();
    pintarClima();
    try {
      await app.envio.enviar(comandoDht(ms), { clave: "DHT" });
      app.periodo = ms;
      app.tiemposData = [];
    } catch (e) {
      if (e?.codigo === "REEMPLAZADO") return;
      avisarFallo(e);
    }
    app.enviandoPeriodo = null;
    pintarClima();
  },

  // El interruptor se envía al momento; los umbrales, cuando dejas de tocar − / + (si está activo).
  termo({ activo, tmin, tmax }) {
    const actual = app.termo.objetivo ?? app.termo.activo;
    const cambiaUmbral = tmin !== app.termo.tmin || tmax !== app.termo.tmax;
    Object.assign(app.termo, { tmin, tmax });
    guardarPrefs();
    if (activo !== actual) {
      enviarTermo(activo);
    } else if (activo && cambiaUmbral && app.transporte?.conectado) {
      Object.assign(app.termo, { enviando: true, objetivo: true });
      clearTimeout(temporizadorTermo);
      temporizadorTermo = setTimeout(() => enviarTermo(true), ESPERA_UMBRAL_MS);
    }
    pintarClima();
  },

  avisos(cfg) {
    app.avisos = cfg;
    guardarPrefs();
    if (!cfg.activos) {
      for (const a of [app.alarmaT, app.alarmaH]) a.reiniciar();
      pintarAlarma();
    } else if (app.lectura) {
      revisarAvisos(app.lectura.temperatura, app.lectura.humedad);   // se ve el efecto al momento
    }
    pintarClima();
  },

  exportar,
};

function pintarClima() {
  if (!app.vistaClima) return;
  const ultimas = app.historial.slice(-MAX_EN_GRAFICA);
  const { activo, tmin, tmax, zona, enviando, objetivo } = app.termo;
  app.vistaClima.pintar({
    lectura: app.lectura,
    fallo: app.fallo,
    temperaturas: ultimas.map((l) => l.t ?? null),
    humedades: ultimas.map((l) => l.h ?? null),
    version: app.versionClima,
    periodo: app.periodo,
    enviandoPeriodo: app.enviandoPeriodo,
    termo: { activo: objetivo ?? activo, tmin, tmax, zona, enviando },
    avisos: app.avisos,
    alarmas: { t: app.alarmaT.activa, h: app.alarmaH.activa },
    guardadas: app.guardadas,
  });
}

// Todo el registro como texto, para pegarlo en un mensaje si algo falla.
async function copiarRegistro() {
  const texto = [
    "DuinoVisor · registro de la app del celular",
    `Conexión: ${$("det-conexion").textContent} · Mensajes perdidos: ${$("det-perdidas").textContent}`,
    "", ...app.registro,
  ].join("\n");
  try {
    await navigator.clipboard.writeText(texto);
    mostrarMensaje("Registro copiado. Pégalo en un mensaje para revisarlo.");
  } catch {
    mostrarMensaje("No se pudo copiar el registro en este navegador.", true);
  }
}

// Diagnóstico en Ajustes → Conexión: si la comunicación se traba, aquí se ve por qué.
function pintarDiagnostico() {
  const perdidas = app.envio?.perdidas ?? 0;
  $("det-perdidas").textContent = perdidas === 0 && app.danadas === 0
    ? "Ninguno"
    : `${perdidas} sin respuesta · ${app.danadas} dañados`;
}

function registrar(texto, clase = "") {
  const seg = ((performance.now() - app.t0Registro) / 1000).toFixed(2).padStart(7);
  app.registro.push(`${seg} s  ${texto}`);
  if (app.registro.length > MAX_REGISTRO_COPIA) app.registro.shift();
  const ol = $("registro");
  const li = document.createElement("li");
  li.textContent = `${seg}  ${texto}`;
  if (clase) li.className = clase;
  ol.append(li);
  while (ol.children.length > MAX_REGISTRO) ol.firstChild.remove();
  ol.scrollTop = ol.scrollHeight;
}

let temporizadorMensaje = null;
function mostrarMensaje(texto, error = false) {
  const m = $("mensaje");
  m.replaceChildren(
    Object.assign(document.createElement("span"), { className: "mensaje-icono", textContent: error ? "!" : "✓" }),
    Object.assign(document.createElement("span"), { textContent: texto }),
  );
  if (error) m.append(Object.assign(document.createElement("small"), { textContent: "Toca para cerrar" }));
  m.classList.toggle("error", error);
  m.hidden = true;            // reinicia la animación de entrada
  void m.offsetWidth;
  m.hidden = false;
  clearTimeout(temporizadorMensaje);
  temporizadorMensaje = setTimeout(() => { m.hidden = true; }, error ? 7000 : 3500);
}

// ---------------------------------------------------------------- arranque
function iniciar() {
  app.vista = crearVistaLuces($("vista-luces"), accionesLuces);
  app.vistaClima = crearVistaClima($("vista-clima"), accionesClima);
  app.vistaPlaca = crearVistaPlaca($("vista-placa"), accionesPlaca);
  pintarPlaca();
  app.vistaAjustes = crearVistaApariencia($("vista-ajustes"), {
    tema: (tema) => cambiarApariencia({ tema }),
    acento: (acento) => cambiarApariencia({ acento }),
  });
  aplicarApariencia();
  sistemaOscuro.addEventListener("change", () => { if (app.apariencia.tema === "auto") aplicarApariencia(); });
  // Luna o sol: pasa al tema contrario del que se ve (deja de ser automático).
  $("btn-tema").addEventListener("click", () => {
    cambiarApariencia({ tema: document.documentElement.getAttribute("data-tema") === "oscuro" ? "claro" : "oscuro" });
  });
  $("btn-ir-ajustes").addEventListener("click", () => mostrar("ajustes"));
  $("btn-volver").addEventListener("click", () => mostrar("conexion"));
  mostrar("conexion");
  pintarLuces();
  pintarClima();
  const motivo = motivoSinBluetooth();
  if (motivo) {
    $("sin-bluetooth").textContent = motivo;
    $("sin-bluetooth").hidden = false;
    $("btn-buscar").disabled = true;
  } else {
    vigilarBluetooth();
  }
  $("btn-buscar").addEventListener("click", () => conectar(new TransporteBle(), false));
  $("btn-demo").addEventListener("click", () => conectar(TransporteDemo.desdeUrl(location.search), true));
  $("btn-desconectar").addEventListener("click", () => app.transporte?.desconectar());
  $("btn-copiar-registro").addEventListener("click", copiarRegistro);
  $("btn-dejar").addEventListener("click", () => app.transporte?.desconectar());
  for (const b of document.querySelectorAll(".pestana")) b.addEventListener("click", () => irA(b.dataset.pantalla));
  $("mensaje").addEventListener("click", () => { $("mensaje").hidden = true; });
  $("form-orden").addEventListener("submit", (e) => {
    e.preventDefault();
    enviarAMano($("orden").value);
  });

  // Otra app (el escritorio) puede cambiar la placa: se vuelve a leer su estado cada pocos segundos.
  setInterval(() => {
    const calma = Date.now() - app.ultimaOrden > CALMA_ANTES_DE_STATUS_MS;
    if (app.transporte?.conectado && !app.envio.ocupado && calma && !app.lenta && document.visibilityState === "visible") {
      leerEstado().catch(() => {});
    }
  }, CADA_CUANTO_STATUS_MS);
  setInterval(() => app.vistaClima.pintarHora(), 1000);
  requestAnimationFrame(animarLuces);
  registrarFueraDeLinea();
  ofrecerInstalar();
}

// ---------------------------------------------------------------- app instalable
// El service worker (sw.js) guarda la app para abrirla sin internet. Si no se puede (navegador viejo, http),
// la app funciona igual, solo que necesita la red para abrir.
function registrarFueraDeLinea() {
  if (!("serviceWorker" in navigator)) return;
  navigator.serviceWorker.register("sw.js", { type: "module" }).catch((e) => {
    console.info("Sin modo fuera de línea:", e?.message ?? e);
  });
}

// Chrome y Edge avisan (beforeinstallprompt) cuando la app se puede instalar: entonces aparece el botón.
function ofrecerInstalar() {
  const yaInstalada = matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
  if (yaInstalada) return;
  let aviso = null;
  window.addEventListener("beforeinstallprompt", (ev) => {
    ev.preventDefault();                       // se instala con nuestro botón, no con la barra del navegador
    aviso = ev;
    $("instalar").hidden = false;
  });
  $("btn-instalar").addEventListener("click", async () => {
    if (!aviso) return;
    const pedido = aviso;
    aviso = null;
    $("instalar").hidden = true;
    pedido.prompt();
    const { outcome } = await pedido.userChoice;
    if (outcome !== "accepted") mostrarMensaje("Puedes instalarla cuando quieras desde el menú del navegador.");
  });
  window.addEventListener("appinstalled", () => {
    $("instalar").hidden = true;
    mostrarMensaje("Listo: DuinoVisor quedó instalada. Búscala con su ícono.");
  });
}

iniciar();
