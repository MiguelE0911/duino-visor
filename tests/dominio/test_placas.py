from duinovisor.dominio.leds import COLORES
from duinovisor.dominio.placa import LEDS
from duinovisor.dominio.placas import PLACA_POR_DEFECTO, PLACAS, adivinar_placa, placa_por_id


def test_adivinar_la_placa_por_la_descripcion_usb():
    assert adivinar_placa("Arduino Mega 2560") == "mega"
    assert adivinar_placa("Arduino Mega 2560 R3") == "mega"
    assert adivinar_placa("Arduino 101") == "101"
    assert adivinar_placa("Genuino 101") == "101"
    assert adivinar_placa("USB-SERIAL CH340") is None             # un clon sin pista: se elige a mano
    assert adivinar_placa("") is None and adivinar_placa(None) is None


def test_placa_por_id_con_valores_rotos():
    assert placa_por_id("101").id == "101"
    assert placa_por_id("no existe").id == PLACA_POR_DEFECTO == "mega"
    assert placa_por_id("").id == PLACA_POR_DEFECTO


def test_cada_placa_tiene_lo_que_arduino_cli_necesita():
    ids = [p.id for p in PLACAS]
    assert len(ids) == len(set(ids)) and {"mega", "101"} <= set(ids)
    for p in PLACAS:
        assert p.fqbn.startswith(p.nucleo + ":"), p.id               # la placa pertenece a su núcleo
        assert p.pistas and all(x == x.lower() for x in p.pistas)


def test_los_pines_de_los_led_tienen_pwm_en_las_dos_placas():
    pwm_101 = {3, 5, 6, 9}                                           # la 101 solo tiene PWM en estos
    pwm_mega = set(range(2, 14)) | {44, 45, 46}
    for led in LEDS:
        assert led.pin in pwm_101 and led.pin in pwm_mega, led.id
    assert len(LEDS) == len(COLORES)
