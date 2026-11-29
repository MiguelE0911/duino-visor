// Service worker: deja la app lista para abrir sin internet.
// Estrategia «primero la red»: con internet siempre se ve lo último publicado (y se revalida con el servidor,
// así una versión nueva no queda tapada por la vieja); sin internet, o si la red tarda, se usa lo guardado.
// Es de tipo módulo (app.js lo registra con type: "module"), para compartir la lista con las pruebas.
import { ARCHIVOS, nombreCache } from "./js/fuera-de-linea.js";

const CACHE = nombreCache();
const ESPERA_RED_MS = 4000;

self.addEventListener("install", (ev) => {
  ev.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await cache.addAll(ARCHIVOS.map((a) => new Request(a, { cache: "reload" })));
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", (ev) => {
  ev.waitUntil((async () => {
    for (const nombre of await caches.keys()) {
      if (nombre.startsWith("duinovisor-") && nombre !== CACHE) await caches.delete(nombre);
    }
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (ev) => {
  const pedido = ev.request;
  if (pedido.method !== "GET" || new URL(pedido.url).origin !== self.location.origin) return;
  ev.respondWith(primeroLaRed(pedido));
});

async function primeroLaRed(pedido) {
  const cache = await caches.open(CACHE);
  try {
    const respuesta = await conLimite(fetch(pedido, { cache: "no-cache" }), ESPERA_RED_MS);
    if (respuesta.ok) await cache.put(pedido, respuesta.clone());
    return respuesta;
  } catch (e) {
    // La página se guarda como "./"; con ?pausa=… o index.html también vale la misma.
    const guardada = await cache.match(pedido, { ignoreSearch: true })
      ?? (pedido.mode === "navigate" ? await cache.match("./") : undefined);
    if (guardada) return guardada;
    throw e;
  }
}

function conLimite(promesa, ms) {
  return new Promise((resolver, rechazar) => {
    const t = setTimeout(() => rechazar(new Error("la red tarda demasiado")), ms);
    promesa.then((r) => { clearTimeout(t); resolver(r); }, (e) => { clearTimeout(t); rechazar(e); });
  });
}
