// Apariencia: paletas clara y oscura y colores de acento. Espejo de duinovisor/ui/tema.py (mismos nombres y
// colores; tests/firmware/test_contrato.py lo comprueba). El celular añade «auto», que sigue al tema del sistema.
// Puro: devuelve las variables CSS; app.js las pone en <html>.

export const PALETAS = {
  claro: {
    FONDO: "#f4f5f7", SUPERFICIE: "#ffffff", SUPERFICIE_2: "#f1f3f6", BORDE: "#e1e4e9", PISTA: "#e3e6eb",
    TEXTO: "#1c2026", TEXTO_2: "#4f5864", TEXTO_3: "#8a929c",
    EXITO: "#1a7f45", ERROR: "#c2362b", ALARMA: "#c2362b", SOBRE_ACENTO: "#ffffff",
  },
  oscuro: {
    FONDO: "#141415", SUPERFICIE: "#232325", SUPERFICIE_2: "#2b2b2e", BORDE: "#34343a", PISTA: "#3a3a3e",
    TEXTO: "#ece6da", TEXTO_2: "#a39c8e", TEXTO_3: "#6f6a60",
    EXITO: "#a3c48a", ERROR: "#e07a5f", ALARMA: "#b8452f", SOBRE_ACENTO: "#141415",
  },
};

// nombre -> [rótulo, color en tema claro, color en tema oscuro]. Los del claro contrastan con texto blanco; los
// del oscuro, con texto casi negro.
export const ACENTOS = {
  azul: ["Azul", "#2563eb", "#60a5fa"],
  verde: ["Verde azulado", "#0f766e", "#2dd4bf"],
  violeta: ["Violeta", "#7c3aed", "#a78bfa"],
  ambar: ["Ámbar", "#b45309", "#e9a24b"],
  rosa: ["Rosa", "#db2777", "#f472b6"],
};

export const TEMAS = [["auto", "Automático"], ["claro", "Claro"], ["oscuro", "Oscuro"]];
export const TEMA_POR_DEFECTO = "auto";
export const ACENTO_POR_DEFECTO = "azul";

// Colores que solo usa el celular (avisos, clima y sombras), uno por paleta.
const PROPIOS = {
  claro: {
    "--aviso": "#e8890c", "--temperatura": "#e5533d", "--humedad": "#0ea5b7",
    "--sombra": "0 1px 2px rgb(16 24 40 / 6%), 0 4px 12px rgb(16 24 40 / 6%)", "color-scheme": "light",
  },
  oscuro: {
    "--aviso": "#ffa94d", "--temperatura": "#f06a55", "--humedad": "#22c3d6",
    "--sombra": "0 1px 2px rgb(0 0 0 / 45%)", "color-scheme": "dark",
  },
};

// Nombre del escritorio -> variable CSS del celular.
const VARIABLE = {
  FONDO: "--fondo", SUPERFICIE: "--superficie", SUPERFICIE_2: "--superficie-2", BORDE: "--borde", PISTA: "--pista",
  TEXTO: "--texto", TEXTO_2: "--texto-suave", TEXTO_3: "--texto-tenue",
  EXITO: "--ok", ERROR: "--error", ALARMA: "--alarma", SOBRE_ACENTO: "--acento-texto",
};

// Redondeo «al par» como round() de Python, para que los colores mezclados salgan idénticos al escritorio.
function redondear(x) {
  const piso = Math.floor(x), resto = x - piso;
  if (Math.abs(resto - 0.5) < 1e-9) return piso % 2 === 0 ? piso : piso + 1;
  return Math.round(x);
}

const aRgb = (c) => [1, 3, 5].map((i) => Number.parseInt(c.slice(i, i + 2), 16));

// Color entre `a` (f = 0) y `b` (f = 1). Igual que tema.mezclar del escritorio.
export function mezclar(a, b, f) {
  f = Math.max(0, Math.min(1, f));
  const ra = aRgb(a), rb = aRgb(b);
  return "#" + ra.map((x, i) => redondear(x + (rb[i] - x) * f).toString(16).padStart(2, "0")).join("");
}

// "auto" -> "claro" u "oscuro" según el sistema; un valor desconocido, el de por defecto.
export function resolverTema(tema, sistemaOscuro) {
  if (tema === "claro" || tema === "oscuro") return tema;
  return sistemaOscuro ? "oscuro" : "claro";
}

export const temaValido = (t) => TEMAS.some(([v]) => v === t);
export const acentoValido = (a) => Object.hasOwn(ACENTOS, a);

// Colores de acento como los calcula tema.aplicar() del escritorio.
export function coloresAcento(paleta, acento) {
  const oscuro = paleta === "oscuro";
  const base = ACENTOS[acentoValido(acento) ? acento : ACENTO_POR_DEFECTO][oscuro ? 2 : 1];
  return {
    acento: base,
    hover: mezclar(base, oscuro ? "#ffffff" : "#000000", 0.15),
    suave: mezclar(PALETAS[paleta].SUPERFICIE, base, oscuro ? 0.16 : 0.10),
  };
}

// {variable CSS: valor} para una paleta ("claro" | "oscuro", ya resuelta) y un acento.
export function variables(paleta, acento) {
  const p = PALETAS[paleta] ? paleta : "claro";
  const salida = {};
  for (const [nombre, valor] of Object.entries(PALETAS[p])) salida[VARIABLE[nombre]] = valor;
  const a = coloresAcento(p, acento);
  Object.assign(salida, { "--acento": a.acento, "--acento-hover": a.hover, "--acento-suave": a.suave }, PROPIOS[p]);
  return salida;
}
