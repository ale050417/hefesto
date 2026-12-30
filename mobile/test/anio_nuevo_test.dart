// Saludo de Año Nuevo: solo el 1 de enero (hora de Argentina) y una sola vez.

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:hefesto/features/admin/saludos/anio_nuevo.dart';
import 'package:shared_preferences/shared_preferences.dart';

void main() {
  test('solo el 1 de enero de Argentina', () {
    expect(esAnioNuevo(DateTime.utc(2027, 1, 1, 2, 59)), isFalse); // 31/12 23:59
    expect(esAnioNuevo(DateTime.utc(2027, 1, 1, 3)), isTrue); // 1/1 00:00
    expect(esAnioNuevo(DateTime.utc(2027, 1, 2, 2, 59)), isTrue); // 1/1 23:59
    expect(esAnioNuevo(DateTime.utc(2027, 1, 2, 3)), isFalse); // 2/1 00:00
    expect(esAnioNuevo(DateTime.utc(2026, 12, 29, 15)), isFalse);
  });

  test('saluda por el primer nombre', () {
    expect(primerNombre('agustin'), 'Agustin');
    expect(primerNombre('  Antonella  García '), 'Antonella');
    expect(primerNombre(null), '');
    expect(primerNombre('alguien@correo.com'), '');
  });

  testWidgets('se abre el 1 de enero, se cierra y no vuelve a salir', (tester) async {
    SharedPreferences.setMockInitialValues({});
    final prefs = await SharedPreferences.getInstance();
    late BuildContext ctx;
    await tester.pumpWidget(MaterialApp(
      home: Builder(builder: (c) {
        ctx = c;
        return const Scaffold(body: Text('panel'));
      }),
    ));
    Future<void> open(DateTime now) async {
      maybeShowAnioNuevo(ctx, prefs: prefs, userId: 'u1', fullName: 'agustin', now: now);
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 600));
    }

    // Otro día: nada.
    await open(DateTime.utc(2026, 12, 31, 15));
    expect(find.text('2027'), findsNothing);

    await open(DateTime.utc(2027, 1, 1, 15));
    expect(find.text('2027'), findsOneWidget);
    expect(find.text('¡Feliz Año Nuevo, Agustin!'), findsOneWidget);
    expect(find.textContaining('Gracias por ser parte del equipo'), findsOneWidget);
    expect(tester.takeException(), isNull);
    await tester.tap(find.byKey(const ValueKey('anio-nuevo-cerrar')));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 600));
    expect(find.text('2027'), findsNothing);

    // Ya lo vio: no se repite.
    await open(DateTime.utc(2027, 1, 1, 18));
    expect(find.text('2027'), findsNothing);
  });
}
