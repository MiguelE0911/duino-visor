// Lo que guarda el service worker (sw.js) para que la app abra sin internet. El Bluetooth no necesita internet:
// instalada, la app controla la placa aunque no haya wifi.
// pruebas/pwa.test.js comprueba que aquí está cada archivo de js/, css/ e iconos/: si añades uno, agrégalo.
// Puro: sin navegador.

// Súbela si cambias la forma de guardar (no hace falta por cambiar el código: siempre se pide primero a la red).
export const VERSION = 1;

export const ARCHIVOS = [
  "./",
  "index.html",
  "manifest.json",
  "css/estilos.css",
  "iconos/icono.svg",
  "iconos/icono-maskable.svg",
  "iconos/icono-180.png",
  "iconos/icono-192.png",
  "iconos/icono-512.png",
  "iconos/icono-maskable-512.png",
  "js/app.js",
  "js/automatismos.js",
  "js/catalogo.js",
  "js/clima.js",
  "js/envio.js",
  "js/fuera-de-linea.js",
  "js/lineas.js",
  "js/luces.js",
  "js/placa.js",
  "js/preferencias.js",
  "js/protocolo.js",
  "js/simulador.js",
  "js/tema.js",
  "js/transporte.js",
  "js/vistas/ajustes.js",
  "js/vistas/clima.js",
  "js/vistas/comunes.js",
  "js/vistas/luces.js",
  "js/vistas/placa.js",
  "js/vistas/semaforo.js",
];

export const nombreCache = (version = VERSION) => `duinovisor-${version}`;
