"""Pruebas de hardware/subida.py: armado de comandos, búsqueda de arduino-cli y ejecución en serie."""
import sys
from pathlib import Path

from duinovisor.dominio.placas import placa_por_id
from duinovisor.hardware import enlace, subida


def test_comandos_en_orden_y_con_la_placa_elegida():
    for id_, fqbn in (("mega", "arduino:avr:mega:cpu=atmega2560"), ("101", "arduino:arc32:arduino_101")):
        pasos = subida.armar_comandos("cli", Path("firmware/control_leds"), "COM5", placa_por_id(id_))
        cmds = [c for _, c in pasos]
        assert [c[1] for c in cmds] == ["core", "lib", "compile", "upload"]
        assert cmds[0][-1] == placa_por_id(id_).nucleo
        assert cmds[2][2:4] == ["--fqbn", fqbn] and cmds[2][-1].endswith("control_leds")
        assert cmds[3][:4] == ["cli", "upload", "-p", "COM5"] and fqbn in cmds[3]
        assert "DHT sensor library" in cmds[1]


def test_el_sketch_que_se_sube_existe_y_su_carpeta_se_llama_como_el_archivo():
    assert (subida.CARPETA_SKETCH / "control_leds.ino").is_file()


def test_buscar_cli(monkeypatch, tmp_path):
    monkeypatch.setattr(subida.shutil, "which", lambda n: None)
    monkeypatch.delenv("LOCALAPPDATA", raising=False)
    assert subida.buscar_cli() is None
    falso = tmp_path / "arduino-cli.exe"
    falso.write_text("x")
    assert subida.buscar_cli([str(falso)]) == str(falso)
    monkeypatch.setattr(subida.shutil, "which", lambda n: "/usr/bin/arduino-cli")
    assert subida.buscar_cli() == "/usr/bin/arduino-cli"


def _py(codigo):
    return [sys.executable, "-c", codigo]


def test_ejecutar_en_serie_y_se_detiene_en_el_primer_fallo():
    salida = []
    pasos = [("uno", _py("print('a')")), ("dos", _py("import sys; print('b'); sys.exit(3)")),
             ("tres", _py("print('NUNCA')"))]
    assert subida.Proceso().ejecutar(pasos, salida.append) is False
    assert "a" in salida and "b" in salida and "NUNCA" not in salida
    assert any("código 3" in x for x in salida)


def test_ejecutar_todo_bien_y_programa_inexistente():
    salida = []
    assert subida.Proceso().ejecutar([("uno", _py("print('ok')"))], salida.append) is True
    assert salida[-1].startswith("✓")
    salida.clear()
    assert subida.Proceso().ejecutar([("x", ["no-existe-este-programa-123"])], salida.append) is False
    assert any("No se pudo ejecutar" in x for x in salida)


def test_cancelar_antes_de_empezar():
    p = subida.Proceso()
    p.cancelar()
    salida = []
    assert p.ejecutar([("uno", _py("print('a')"))], salida.append) is False
    assert salida == ["Cancelado."]


def test_describir_puertos(monkeypatch):
    class P:
        def __init__(self, device, description, vid):
            self.device, self.description, self.vid = device, description, vid

    monkeypatch.setattr(enlace, "listar_puertos", lambda: [
        P("COM16", "Arduino Mega 2560 (COM16)", 0x2341), P("COM3", "n/a", None), P("COM5", "Puerto Bluetooth", None)])
    info = enlace.describir_puertos()
    assert [(i.dispositivo, i.descripcion, i.es_arduino) for i in info] == [
        ("COM16", "Arduino Mega 2560", True), ("COM3", "", False), ("COM5", "Puerto Bluetooth", False)]
