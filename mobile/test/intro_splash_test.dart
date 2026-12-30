// Entrada animada: se ve al abrir, termina sola, se puede saltear y no tapa
// la app después.

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:hefesto/core/splash/intro_splash.dart';

void main() {
  Widget app({bool reduce = false}) => MaterialApp(
        home: MediaQuery(
          data: MediaQueryData(size: const Size(390, 844), disableAnimations: reduce),
          child: const IntroSplash(
            accent: Color(0xFFC9A84C),
            replayable: true,
            child: Scaffold(body: Center(child: Text('la app'))),
          ),
        ),
      );

  testWidgets('se muestra, termina sola y deja la app a la vista', (tester) async {
    await tester.pumpWidget(app());
    await tester.pump(const Duration(milliseconds: 1500));
    expect(find.text('FORJADO EN CAPAS'), findsOneWidget);
    expect(tester.takeException(), isNull);
    await tester.pump(const Duration(milliseconds: 2000));
    await tester.pump();
    expect(find.text('FORJADO EN CAPAS'), findsNothing);
    expect(find.text('la app'), findsOneWidget);
  });

  testWidgets('tocando se saltea', (tester) async {
    await tester.pumpWidget(app());
    await tester.pump(const Duration(milliseconds: 300));
    await tester.tapAt(const Offset(100, 100));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 700));
    await tester.pump();
    expect(find.text('FORJADO EN CAPAS'), findsNothing);
  });

  testWidgets('con "reducir movimiento" dura menos de un segundo', (tester) async {
    await tester.pumpWidget(app(reduce: true));
    await tester.pump(const Duration(milliseconds: 950));
    await tester.pump();
    expect(find.text('FORJADO EN CAPAS'), findsNothing);
  });
}
