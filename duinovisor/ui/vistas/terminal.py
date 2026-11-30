"""Vista «Terminal»: consola, comandos a mano, lista de puertos, placa elegida y subida del sketch."""
from __future__ import annotations

import tkinter as tk

from duinovisor.dominio.placas import PLACAS, adivinar_placa
from duinovisor.hardware.enlace import puertos_a_mostrar
from duinovisor.ui import tema as T
from duinovisor.ui.widgets.base import entrada, etiqueta
from duinovisor.ui.widgets.botones import BotonIcono, BotonPildora, Segmentado
from duinovisor.ui.widgets.contenedores import Tarjeta
from duinovisor.ui.widgets.controles import Deslizador

ANCHO_PANEL = 300


class TerminalVistaMixin:
    """Construye la vista «Terminal» (la lógica está en controladores/terminal.py)."""

    def _construir_terminal(self, padre):
        f, px = self.f, self._px
        vt = tk.Frame(padre, bg=T.FONDO)
        vt.columnconfigure(0, weight=3, uniform="vt")
        vt.columnconfigure(1, weight=2, uniform="vt")
        vt.rowconfigure(0, weight=1)
        self.vistas["terminal"] = vt

        # --- consola: todo lo que se envía y recibe, más la salida de la subida
        izq = tk.Frame(vt, bg=T.FONDO)
        izq.grid(row=0, column=0, sticky="nsew", padx=(0, px(7)), pady=(0, px(14)))
        tcon = Tarjeta(izq, "Terminal", f, llenar=True)
        tcon.pack(fill="both", expand=True)
        c = tcon.contenido
        marco = tk.Frame(c, bg=T.SUPERFICIE_2)
        marco.pack(fill="both", expand=True)
        self.txt_term = tk.Text(marco, height=10, state="disabled", wrap="word", bg=T.SUPERFICIE_2, fg=T.TEXTO_2,
                                relief="flat", bd=0, highlightthickness=0, font=(self.f_mono, T.TAM_PEQ),
                                padx=px(10), pady=px(8))
        self.txt_term.pack(fill="both", expand=True)
        self._colorear_log(self.txt_term)
        fila = tk.Frame(c, bg=T.SUPERFICIE)
        fila.pack(fill="x", pady=(px(10), 0))
        etiqueta(fila, ">", self.f_mono, T.TAM_CUERPO, T.ACENTO, negrita=True).pack(side="left", padx=(0, px(8)))
        self.e_cmd = entrada(fila, self.v_cmd, 30, self.f_mono)
        self.e_cmd.configure(justify="left")
        self.e_cmd.pack(side="left", fill="x", expand=True, ipady=px(5))
        self.e_cmd.bind("<Return>", self.enviar_manual)
        BotonPildora(fila, "Enviar", self.enviar_manual, 90, 34, "relleno", f).pack(side="left", padx=(px(8), 0))
        etiqueta(c, "Para probar a mano: PING · STATUS · LED G ON 200 · SEQ VIAL · BUZZ ALARMA · BUZZ MUSICA CUMPLE · BUZZ OFF", f, T.TAM_MINI,
                 T.TEXTO_3).pack(anchor="w", pady=(px(8), 0))

        # --- bocina: volumen y melodías (las luces siguen a la música)
        tbo = Tarjeta(izq, "Bocina", f)
        tbo.pack(fill="x", pady=(px(12), 0))
        b = tbo.contenido
        fila_vol = tk.Frame(b, bg=T.SUPERFICIE)
        fila_vol.pack(fill="x")
        etiqueta(fila_vol, "Volumen", f).pack(side="left")
        etiqueta(fila_vol, "", f, color=T.TEXTO, textvariable=self.v_vol_txt).pack(side="right")
        Deslizador(b, self.v_vol, 1, 5, ancho=ANCHO_PANEL + 120).pack(anchor="w")
        etiqueta(b, "El volumen solo cambia la bocina activa (la pasiva suena siempre igual).", f, T.TAM_MINI,
                 T.TEXTO_3).pack(anchor="w", pady=(0, px(10)))
        melodias = tk.Frame(b, bg=T.SUPERFICIE)
        melodias.pack(anchor="w")
        for texto, clave, ancho in (("Estrellita", "ESTRELLITA", 110), ("Cumpleaños", "CUMPLE", 120),
                                    ("Navidad", "NAVIDAD", 100)):
            BotonPildora(melodias, texto, lambda c=clave: self.tocar_melodia(c), ancho, 34, "relleno", f,
                         T.SUPERFICIE).pack(side="left", padx=(0, px(8)))
        BotonPildora(melodias, "Parar", lambda: self.tocar_melodia("PARAR"), 80, 34, "fantasma", f,
                     T.SUPERFICIE).pack(side="left")

        # --- derecha: puertos y placa, y subida del sketch
        der = tk.Frame(vt, bg=T.FONDO)
        der.grid(row=0, column=1, sticky="nsew", padx=(px(7), 0))
        tpu = Tarjeta(der, "Puertos y placa", f)
        tpu.pack(fill="x", pady=(0, px(12)))
        BotonIcono(tpu.extra, "refrescar", self.actualizar_puertos, 32).pack()
        self.lista_puertos = tk.Frame(tpu.contenido, bg=T.SUPERFICIE)
        self.lista_puertos.pack(fill="x")
        etiqueta(tpu.contenido, "¿Qué placa es?", f, T.TAM_PEQ).pack(anchor="w", pady=(px(10), px(6)))
        Segmentado(tpu.contenido, self.v_placa, [(p.id, p.nombre) for p in PLACAS], ancho=ANCHO_PANEL, columnas=1,
                   alto_fila=32, fuente=f).pack(anchor="w")
        self.b_power_t = BotonPildora(tpu.contenido, "Conectar", self.alternar_conexion, 130, 36, "relleno", f)
        self.b_power_t.pack(anchor="w", pady=(px(10), 0))

        tsk = Tarjeta(der, "Subir el sketch", f)
        tsk.pack(fill="x")
        s = tsk.contenido
        etiqueta(s, "", f, T.TAM_CUERPO, T.TEXTO, textvariable=self.v_info_subida, wraplength=px(ANCHO_PANEL),
                 justify="left").pack(anchor="w")
        etiqueta(s, "", f, T.TAM_PEQ, T.TEXTO_2, textvariable=self.v_cli, wraplength=px(ANCHO_PANEL),
                 justify="left").pack(anchor="w", pady=(px(4), px(12)))
        botones = tk.Frame(s, bg=T.SUPERFICIE)
        botones.pack(anchor="w")
        self.b_subir = BotonPildora(botones, "Subir a la placa", self.subir_sketch, 160, 38, "relleno", f)
        self.b_subir.pack(side="left")
        self.b_cancelar = BotonPildora(botones, "Cancelar", self.cancelar_subida, 100, 38, "fantasma", f)
        self.b_cancelar.pack(side="left", padx=(px(8), 0))
        etiqueta(s, "La app se desconecta, sube el sketch y vuelve a conectar sola. Hace falta arduino-cli y, la "
                    "primera vez, internet.", f, T.TAM_MINI, T.TEXTO_3, wraplength=px(ANCHO_PANEL),
                 justify="left").pack(anchor="w", pady=(px(10), 0))
        self._actualizar_cli()
        self._actualizar_info_subida()

    def _colorear_log(self, texto):
        texto.tag_configure("tx", foreground=T.ACENTO)
        texto.tag_configure("rx", foreground=T.EXITO)
        texto.tag_configure("err", foreground=T.ERROR)
        texto.tag_configure("info", foreground=T.TEXTO_2)

    # ------------------------------------------------------------------ lista de puertos
    def _pintar_puertos(self, infos=None):
        """Dibuja un renglón por puerto; al hacer clic se elige ese puerto (y se adivina la placa)."""
        if infos is not None:
            self._puertos_info = list(infos)
        if not hasattr(self, "lista_puertos"):
            return
        f, px = self.f, self._px
        for w in self.lista_puertos.winfo_children():
            w.destroy()
        if not self._puertos_info:
            etiqueta(self.lista_puertos, "No hay puertos. Conecta la placa con el cable USB y pulsa el botón de "
                     "actualizar.", f, T.TAM_PEQ, T.TEXTO_3, wraplength=px(ANCHO_PANEL), justify="left").pack(
                anchor="w")
            return
        elegido = (self.v_puerto.get() or "").strip()
        visibles, ocultos = puertos_a_mostrar(self._puertos_info, elegido)
        for info in visibles:
            fondo = T.ACENTO_SUAVE if info.dispositivo == elegido else T.SUPERFICIE_2
            fila = tk.Frame(self.lista_puertos, bg=fondo, cursor="hand2")
            fila.pack(fill="x", pady=(0, px(5)))
            nombre = etiqueta(fila, info.dispositivo, f, T.TAM_CUERPO, T.TEXTO, fondo, negrita=True)
            nombre.pack(side="left", padx=(px(10), px(8)), pady=px(6))
            detalle = info.descripcion or ("parece una placa Arduino" if info.es_arduino else "sin descripción")
            texto = etiqueta(fila, detalle, f, T.TAM_PEQ, T.TEXTO_2, fondo, wraplength=px(ANCHO_PANEL - 110),
                             justify="left")
            texto.pack(side="left", pady=px(6))
            for w in (fila, nombre, texto):
                w.bind("<Button-1>", lambda e, i=info: self._elegir_puerto(i))
        if ocultos:
            etiqueta(self.lista_puertos, f"{ocultos} puerto(s) más ocultos (Bluetooth u otros que no son la placa).",
                     f, T.TAM_MINI, T.TEXTO_3, wraplength=px(ANCHO_PANEL), justify="left").pack(anchor="w")

    def _elegir_puerto(self, info):
        self.v_puerto.set(info.dispositivo)
        placa = adivinar_placa(info.descripcion)
        if placa:
            self.v_placa.set(placa)
