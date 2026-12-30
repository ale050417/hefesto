// Saludo de Año Nuevo en teléfonos reales y en tablet: entra entero, sin
// desbordes, y el botón queda al alcance. Con SHOT_DIR guarda las capturas.

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:hefesto/features/admin/saludos/anio_nuevo.dart';

import 'support/device_kit.dart';

void main() {
  setUpAll(setUpDeviceKit);

  const tablet = Phone('tablet', 800, 1280, top: 24, bottom: 24);
  final close = find.byKey(const ValueKey('anio-nuevo-cerrar'));

  for (final phone in [Phone.small, Phone.iphoneSe, Phone.iphone, Phone.android, tablet]) {
    testWidgets('saludo de Año Nuevo en ${phone.name}', (tester) async {
      await pumpPhone(tester, const AnioNuevoScreen(name: 'Agustin'), phone: phone);
      expect(find.text('¡Feliz Año Nuevo, Agustin!'), findsOneWidget);
      expectReachable(tester, close, what: 'el botón para cerrar');
      await shoot(tester, 'anio_nuevo');
    });
  }

  testWidgets('con letra grande (1,3×) en el teléfono chico se puede desplazar hasta el botón', (tester) async {
    await pumpPhone(tester, const AnioNuevoScreen(name: 'Antonella'), phone: Phone.small, textScale: 1.3);
    await tester.ensureVisible(close);
    await settle(tester);
    expectNoLayoutErrors(tester, 'con letra grande');
    await shoot(tester, 'anio_nuevo_letra_grande');
  });
}
