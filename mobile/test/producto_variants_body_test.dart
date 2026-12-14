import 'package:flutter_test/flutter_test.dart';
import 'package:hefesto/features/admin/productos/producto_variants_screen.dart';

void main() {
  test('combinaciones: label con +, colores unidos y precio base mínimo', () {
    final r = buildVariantsBody(
      kind: ColorKind.combos,
      colors: const [],
      distinctPrice: false,
      colorValues: {},
      sizes: [
        VariantDraft(
          comboColors: ['Rojo', 'Azul'],
          price: 9000,
          perColor: {'Rojo': 20},
        ),
        VariantDraft(comboColors: ['Negro', 'Blanco'], price: 8000),
        VariantDraft(comboColors: ['Verde'], price: 1),
      ],
      sendExtras: false,
    );
    expect(r.error, isNull);
    expect(r.body!['colorMode'], 'multi');
    expect(r.body!['price'], 8000);
    expect((r.body!['variants'] as List).first['label'], 'Rojo + Azul');
    expect(r.body!['colors'], ['Rojo', 'Azul', 'Negro', 'Blanco']);
  });

  test('un color con precio distinto sin tamaños', () {
    final r = buildVariantsBody(
      kind: ColorKind.single,
      colors: ['Rojo', 'Oro'],
      distinctPrice: true,
      colorValues: {'Rojo': 5000, 'Oro': 6500, 'Viejo': 1},
      sizes: [],
      sendExtras: false,
    );
    expect(r.body!['colorPrices'], {'Rojo': 5000, 'Oro': 6500});
    expect(r.body!['price'], 5000);
  });

  test('sin colores avisa', () {
    final r = buildVariantsBody(
      kind: ColorKind.single,
      colors: const [],
      distinctPrice: false,
      colorValues: {},
      sizes: [],
      sendExtras: false,
    );
    expect(r.error, isNotNull);
  });
}
