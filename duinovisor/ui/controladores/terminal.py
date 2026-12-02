"""Terminal: comandos a mano y subir el sketch a la placa con arduino-cli."""
from __future__ import annotations

import threading
from tkinter import messagebox

from duinovisor.almacenamiento import preferencias
from duinovisor.dominio.placas import placa_por_id
from duinovisor.dominio.protocolo import COMANDO_ALARMA_SONORA
from duinovisor.hardware import subida


class TerminalMixin:
    """Lógica de la vista «Terminal». Los hilos hablan con la ventana por `cola_ui`."""

    # ------------------------------------------------------------------ comandos a mano
    def enviar_manual(self, *_):
        """Manda una línea tal cual a la placa (para probar comandos)."""
        texto = self.v_cmd.get().strip()
        if not texto:
            return
        if not texto.isascii():
            self.log("Los comandos llevan solo letras sin tilde, números y espacios (revisa si escribiste algo "
                     "como ¿, ¡ o ñ).", "err")
        elif self.subiendo:
            self.log("Espera a que termine la subida.", "err")
        elif not self.enlace.conectado:
            self.log("No hay conexión. Conecta la placa primero.", "err")
        elif self.paso_actual is not None or self.pendientes:
            self.log("Espera a que termine Aplicar antes de mandar comandos a mano.", "err")
        else:
            self.v_cmd.set("")
            self.log("→ " + texto, "tx")
            try:
                self.enlace.enviar(texto)
            except Exception as e:
                self.log(f"No se pudo enviar: {e}", "err")
                return
            if texto.split()[0].upper() in ("LED", "TERMO", "SEQ"):
                self.log("Aviso: este comando no pasa por Aplicar, así que el semáforo y los controles de la "
                         "ventana no lo reflejan.", "info")

    def _bocina_libre(self) -> bool:
        """Hay placa conectada y no está ocupada con Aplicar o con una subida (su «OK» se confundiría)."""
        return self.enlace.conectado and not self.subiendo and self.paso_actual is None and not self.pendientes

    def cambiar_volumen(self):
        """La barra de volumen manda `BUZZ VOL n` a la placa (solo cambia la bocina activa)."""
        v = max(1, min(5, int(self.v_vol.get())))
        self.v_vol_txt.set(f"{v} de 5")
        if not self._bocina_libre():
            return
        try:
            self.enlace.enviar(f"BUZZ VOL {v}")
        except Exception:
            pass

    def tocar_melodia(self, nombre: str):
        """Botones de música: `BUZZ MUSICA nombre` (o PARAR), con el volumen de la barra."""
        if not self.enlace.conectado:
            self.log("No hay conexión. Conecta la placa primero.", "err")
            return
        if not self._bocina_libre():
            self.log("Espera a que termine la subida o Aplicar.", "err")
            return
        try:
            if nombre != "PARAR":
                self.enlace.enviar(f"BUZZ VOL {max(1, min(5, int(self.v_vol.get())))}")
            self.enlace.enviar(f"BUZZ MUSICA {nombre}")
        except Exception as e:
            self.log(f"No se pudo enviar: {e}", "err")

    def _sonar_alarma(self):
        """Pide a la bocina de la placa tres pitidos cuando salta una alarma de la app.

        Solo si hay conexión y la placa no está ocupada con Aplicar o con una subida: su «OK» se confundiría con
        la confirmación de un paso.
        """
        if not self.enlace.conectado or self.subiendo or self.paso_actual is not None or self.pendientes:
            return
        try:
            self.enlace.enviar(COMANDO_ALARMA_SONORA)
        except Exception:
            pass                        # la alarma ya se avisó en la ventana; el pitido es un extra

    # ------------------------------------------------------------------ placa elegida
    def _cambio_placa(self):
        self.prefs["placa"] = placa_por_id(self.v_placa.get()).id
        preferencias.guardar(self.prefs)
        self._actualizar_info_subida()

    def _cambio_puerto(self):
        if self._construido:
            self._pintar_puertos()
            self._actualizar_info_subida()

    def _actualizar_info_subida(self):
        if not hasattr(self, "b_subir"):
            return
        placa = placa_por_id(self.v_placa.get())
        puerto = (self.v_puerto.get() or "").strip() or "ningún puerto elegido"
        self.v_info_subida.set(f"{placa.nombre} en {puerto}")

    def _actualizar_cli(self):
        self.v_cli.set("arduino-cli encontrado." if subida.buscar_cli()
                       else "Falta arduino-cli (pulsa Subir para ver cómo instalarlo).")

    # ------------------------------------------------------------------ subir el sketch
    def subir_sketch(self):
        if self.subiendo:
            return
        self.mostrar_vista("terminal")
        puerto = (self.v_puerto.get() or "").strip()
        if not puerto or puerto == "SIMULADOR":
            self.log("Elige en la lista el puerto de la placa (no el simulador) para subir el sketch.", "err")
            return
        cli = subida.buscar_cli()
        self._actualizar_cli()
        if not cli:
            self.log("No encuentro arduino-cli, el programa que compila y sube el sketch.", "err")
            self.log(f"Instálalo desde {subida.URL_CLI} (en Windows: descarga el .zip, extrae arduino-cli.exe y "
                     "ponlo en la carpeta del proyecto o en el PATH) y vuelve a pulsar Subir.", "info")
            return
        placa = placa_por_id(self.v_placa.get())
        if not messagebox.askyesno("Subir sketch", f"Se reemplazará el programa de la placa en {puerto} "
                                   f"({placa.nombre}) por control_leds.ino. ¿Continuar?"):
            return
        if self.enlace.conectado:
            self.desconectar()                           # el puerto tiene que quedar libre
        self.subiendo = True
        self._poner_estado("Subiendo el sketch…", "buscando")
        self._proceso = subida.Proceso()
        proceso = self._proceso
        pasos = subida.armar_comandos(cli, subida.CARPETA_SKETCH, puerto, placa)

        def trabajo():
            try:
                ok = proceso.ejecutar(pasos, lambda linea: self.cola_ui.put(("term", linea)))
            except Exception as e:
                self.cola_ui.put(("term", f"✗ Error inesperado: {e}"))
                ok = False
            self.cola_ui.put(("subida_fin", (ok, puerto)))
        threading.Thread(target=trabajo, daemon=True).start()

    def cancelar_subida(self):
        if self.subiendo and self._proceso is not None:
            self._proceso.cancelar()

    def _evento_terminal(self, tipo: str, dato):
        if tipo == "term":
            if dato.startswith("✗") or "error" in dato.lower():
                marca = "err"
            else:
                marca = "rx" if dato.startswith("✓") else "info"
            self.log(dato, marca)
        elif tipo == "subida_fin":
            ok, puerto = dato
            self.subiendo = False
            self._poner_estado("Sin conexión", "off")
            self.log("Reconectando con la placa…" if ok else "La subida falló. Reconectando con la placa…", "info")
            self.actualizar_puertos(silencioso=True)      # la Arduino 101 puede reaparecer con otro número de COM
            if (self.v_puerto.get() or "").strip() == puerto:
                # La Arduino 101 se reinicia y tarda unos segundos en volver a aparecer: se espera y, si aún no
                # está, conexion.py reintenta unas veces antes de dar el error.
                es_101 = self.v_placa.get() == "101"
                self._reintentos_conexion = 6 if es_101 else 2
                self.after(7000 if es_101 and ok else 1500, self.conectar)
