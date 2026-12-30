// Guía de "Qué hay de nuevo": se abre sola una vez, se puede volver a ver y no
// muestra lo que la persona no puede usar.

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:hefesto/core/providers.dart';
import 'package:hefesto/core/theme/app_theme.dart';
import 'package:hefesto/features/admin/novedades/novedades.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'support/produccion_fallas_filamentos_kit.dart';

void main() {
  final all = meWith({'consultas': allActions, 'pedidos': allActions, 'productos': allActions});
  final seller = meWith({'consultas': ['ver', 'crear']});

  test('pendingNovedades: última la primera vez, lo perdido después, nada al día', () {
    const releases = [
      NovedadRelease('2', [NovedadStep(Icons.add, 'b', '')]),
      NovedadRelease('1', [NovedadStep(Icons.add, 'a', '')]),
      NovedadRelease('0', [NovedadStep(Icons.add, 'z', '')]),
    ];
    List<String> t(String? seen) => [for (final s in pendingNovedades(releases, seen, all)) s.title];
    expect(t(null), ['b']);
    expect(t('0'), ['b', 'a']);
    expect(t('2'), isEmpty);
  });

  test('quien no cotiza ni ve pedidos no recibe esos pasos', () {
    // La guía del 21/12, que mezcla pasos para todos y pasos con permiso.
    final guia = [for (final r in novedades) if (r.id == '2026-12-21') r];
    final titles = [for (final s in pendingNovedades(guia, null, seller)) s.title];
    expect(titles, contains('Reenviá los videos por WhatsApp'));
    expect(titles, isNot(contains('Recordatorios de demora')));
    expect(titles, isNot(contains('Pedidos archivados')));
  });

  testWidgets('se abre sola la primera vez, se recorre y no vuelve a aparecer', (tester) async {
    SharedPreferences.setMockInitialValues({});
    final prefs = await SharedPreferences.getInstance();
    Future<void> openPanel() async {
      await tester.pumpWidget(ProviderScope(
        key: UniqueKey(),
        overrides: [sharedPrefsProvider.overrideWithValue(prefs)],
        child: MaterialApp(
          theme: AppTheme.of(HefestoThemeMode.dark),
          home: NovedadesGate(me: all, child: const Scaffold(body: Text('panel'))),
        ),
      ));
      await tester.pumpAndSettle();
    }

    await openPanel();
    expect(find.text('Qué hay de nuevo'), findsOneWidget);
    expect(find.text('1 de ${novedades.first.steps.length}'), findsOneWidget);
    while (find.text('Siguiente').evaluate().isNotEmpty) {
      await tester.tap(find.text('Siguiente'));
      await tester.pumpAndSettle();
    }
    await tester.tap(find.text('Entendido'));
    await tester.pumpAndSettle();
    expect(find.text('Qué hay de nuevo'), findsNothing);

    await openPanel();
    expect(find.text('Qué hay de nuevo'), findsNothing);
  });
}
