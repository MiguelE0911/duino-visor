// Lo que la app recuerda en el celular (localStorage): el semáforo térmico que se envió y los avisos.
// Como almacenamiento/preferencias.py del escritorio: siempre devuelve valores completos y cada uno se acepta
// solo si es del mismo tipo que su valor por defecto. Nunca lanza: si no se puede leer o guardar (navegación
// privada, almacenamiento bloqueado), la app sigue con los valores por defecto.
// Puro: el almacén se pasa como parámetro (en la app, window.localStorage).

const CLAVE = "duinovisor";

export const POR_DEFECTO = {
  termo: { activo: false, tmin: 22, tmax: 28 },
  avisos: { activos: false, tmax: 30, hmax: 70 },
  apariencia: { tema: "auto", acento: "azul" },   // valores de js/tema.js (app.js comprueba que existan)
};

const esObjeto = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

// `leido` encima de `base`, campo a campo, solo si el tipo coincide.
function mezclar(base, leido) {
  if (!esObjeto(base)) return typeof leido === typeof base && (typeof base !== "number" || Number.isFinite(leido)) ? leido : base;
  const salida = { ...base };
  if (!esObjeto(leido)) return salida;
  for (const k of Object.keys(base)) if (k in leido) salida[k] = mezclar(base[k], leido[k]);
  return salida;
}

export function cargar(almacen, porDefecto = POR_DEFECTO) {
  let leido = null;
  try {
    leido = JSON.parse(almacen?.getItem(CLAVE) ?? "null");
  } catch {
    leido = null;
  }
  return mezclar(structuredClone(porDefecto), leido);
}

// Devuelve false si no se pudo guardar.
export function guardar(almacen, valores, porDefecto = POR_DEFECTO) {
  try {
    almacen.setItem(CLAVE, JSON.stringify(mezclar(porDefecto, valores)));
    return true;
  } catch {
    return false;
  }
}
