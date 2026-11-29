// Puente para las pruebas de Python (tests/firmware/):
//   node puente.js catalogo    imprime el catálogo de la app en JSON
//   node puente.js tema        imprime las paletas y acentos (js/tema.js) en JSON
//   node puente.js responder   lee órdenes por stdin y escribe las respuestas de la placa simulada ("< línea")
import * as catalogo from "../../js/catalogo.js";
import { PlacaSimulada } from "../../js/simulador.js";
import { ACENTOS, PALETAS, coloresAcento } from "../../js/tema.js";

const modo = process.argv[2];
if (modo === "catalogo") {
  const { ledPorId, ...datos } = catalogo;
  process.stdout.write(JSON.stringify(datos));
} else if (modo === "tema") {
  // Paletas, acentos y los colores derivados de cada combinación, para compararlos con duinovisor/ui/tema.py.
  const derivados = {};
  for (const paleta of Object.keys(PALETAS)) for (const a of Object.keys(ACENTOS)) derivados[`${paleta}/${a}`] = coloresAcento(paleta, a);
  process.stdout.write(JSON.stringify({ PALETAS, ACENTOS, derivados }));
} else if (modo === "responder") {
  let entrada = "";
  process.stdin.setEncoding("utf8");
  process.stdin.on("data", (d) => { entrada += d; });
  process.stdin.on("end", () => {
    const placa = new PlacaSimulada();
    const salida = [];
    for (const orden of entrada.split(/\r?\n/)) {
      if (orden) for (const r of placa.procesar(orden, 0)) salida.push(`< ${r}`);
    }
    process.stdout.write(salida.join("\n") + "\n");
  });
} else {
  process.stderr.write("uso: node puente.js catalogo | tema | responder\n");
  process.exit(2);
}
