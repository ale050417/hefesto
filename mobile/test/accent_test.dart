// Color de acento de la tienda en la app (pedido de Ale, 2026-12-11: "la
// apariencia, si se cambia en web, que impacte en móvil y viceversa"): la app
// toma de `/home` el mismo color que muestra la web y se pinta con él.

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:hefesto/core/api/models.dart';
import 'package:hefesto/core/providers.dart';
import 'package:hefesto/core/theme/app_theme.dart';
import 'package:shared_preferences/shared_preferences.dart';

void main() {
  // El acento es un valor de toda la app: cada prueba lo deja como estaba.
  tearDown(() => Brand.applyAccent(null));

  group('parseHexColor', () {
    test('lee #RRGGBB con o sin numeral y espacios', () {
      expect(parseHexColor('#D7263D'), const Color(0xFFD7263D));
      expect(parseHexColor(' c9a84c '), const Color(0xFFC9A84C));
    });
    test('lo que no es un color da null', () {
      expect(parseHexColor(null), isNull);
      expect(parseHexColor(''), isNull);
      expect(parseHexColor('#FFF'), isNull);
      expect(parseHexColor('rojo'), isNull);
    });
  });

  group('Brand.applyAccent', () {
    test('sin acento es el dorado de la marca, con texto oscuro encima', () {
      expect(Brand.gold, Brand.defaultGold);
      expect(Brand.goldBright, const Color(0xFFD4AF37));
      expect(Brand.goldDeep, const Color(0xFFA8863A));
      expect(Brand.goldFg, const Color(0xFF1A1505));
    });

    test('con el rojo de Navidad cambia el color, sus tonos y el texto de encima', () {
      expect(Brand.applyAccent(const Color(0xFFD7263D)), isTrue);
      expect(Brand.gold, const Color(0xFFD7263D));
      expect(Brand.goldBright.computeLuminance(), greaterThan(Brand.gold.computeLuminance()));
      expect(Brand.goldDeep.computeLuminance(), lessThan(Brand.gold.computeLuminance()));
      expect(Brand.goldGradient.colors, [Brand.goldBright, Brand.goldDeep]);
      // Sobre un rojo oscuro se lee el blanco.
      expect(Brand.goldFg, Colors.white);
      expect(Brand.applyAccent(const Color(0xFFD7263D)), isFalse, reason: 'el mismo color no cambia nada');
    });

    test('un acento claro lleva texto oscuro', () {
      Brand.applyAccent(const Color(0xFFFFD54F));
      expect(Brand.goldFg, const Color(0xFF1A1505));
    });

    test('volver a null devuelve el dorado exacto de siempre', () {
      Brand.applyAccent(const Color(0xFF2E8B57));
      Brand.applyAccent(null);
      expect(Brand.gold, Brand.defaultGold);
      expect(Brand.goldBright, const Color(0xFFD4AF37));
      expect(Brand.goldFg, const Color(0xFF1A1505));
    });

    test('el tema toma el acento, y en modo claro lo oscurece para que se lea', () {
      Brand.applyAccent(const Color(0xFFD7263D));
      expect(AppTheme.of(HefestoThemeMode.dark).colorScheme.primary, const Color(0xFFD7263D));
      final lightText = AppTheme.of(HefestoThemeMode.light).textButtonTheme.style!.foregroundColor!.resolve({})!;
      expect(lightText.computeLuminance(), lessThanOrEqualTo(0.18));
    });

    test('shadeColor hace la misma cuenta que la web', () {
      // shade("#D7263D", 14) en la web = #dd4458; shade(…, -16) = #b52033.
      expect(shadeColor(const Color(0xFFD7263D), 14).toARGB32(), 0xFFDD4458);
      expect(shadeColor(const Color(0xFFD7263D), -16).toARGB32(), 0xFFB52033);
    });
  });

  group('BrandInfo.accent', () {
    test('usa el color vigente que manda el servidor (el de la temporada)', () {
      final b = BrandInfo.fromJson({'accentColor': '#C9A84C', 'accent': '#D7263D', 'season': 'navidad'});
      expect(b.accent, '#D7263D');
    });
    test('accent null = dorado de la marca, aunque haya un acento viejo guardado', () {
      expect(BrandInfo.fromJson({'accentColor': null, 'accent': null}).accent, isNull);
    });
    test('un servidor viejo (sin `accent`) cae en el acento elegido a mano', () {
      expect(BrandInfo.fromJson({'accentColor': '#2E8B57'}).accent, '#2E8B57');
    });
  });

  group('AccentController', () {
    Future<ProviderContainer> container(Map<String, Object> saved) async {
      SharedPreferences.setMockInitialValues(saved);
      final prefs = await SharedPreferences.getInstance();
      final c = ProviderContainer(overrides: [sharedPrefsProvider.overrideWithValue(prefs)]);
      addTearDown(c.dispose);
      return c;
    }

    test('arranca con el color guardado en el teléfono', () async {
      final c = await container({'brand_accent': '#D7263D'});
      expect(c.read(accentProvider), const Color(0xFFD7263D));
      expect(Brand.gold, const Color(0xFFD7263D));
    });

    test('set() lo aplica y lo guarda; con null vuelve al dorado y lo borra', () async {
      final c = await container({});
      expect(c.read(accentProvider), isNull);
      await c.read(accentProvider.notifier).set('#2E8B57');
      expect(c.read(accentProvider), const Color(0xFF2E8B57));
      expect(Brand.gold, const Color(0xFF2E8B57));
      expect(c.read(sharedPrefsProvider).getString('brand_accent'), '#2E8B57');

      await c.read(accentProvider.notifier).set(null);
      expect(c.read(accentProvider), isNull);
      expect(Brand.gold, Brand.defaultGold);
      expect(c.read(sharedPrefsProvider).getString('brand_accent'), isNull);
    });
  });
}
