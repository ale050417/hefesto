import 'package:flutter_test/flutter_test.dart';
import 'package:hefesto/core/api/models.dart';
import 'package:hefesto/features/admin/productos/producto_patches_screen.dart';

void main() {
  test('cuerpo de parches', () {
    expect(buildPatchesBody('none', {}).body, {'patches': null});
    expect(buildPatchesBody('included', {}).body, {
      'patches': {'mode': 'included'},
    });
    expect(buildPatchesBody('choice', {'1': '', '2': '0'}).error, isNotNull);
    expect(buildPatchesBody('choice', {'1': '2000', '3': '4500,5'}).error, isNotNull);
    expect(buildPatchesBody('choice', {'1': '2000', '2': '4500,5'}).body, {
      'patches': {
        'mode': 'choice',
        'prices': {'1': 2000.0, '2': 4500.5},
      },
    });
  });

  test('modelo de parches', () {
    final p = ProductPatches.fromJson({
      'mode': 'choice',
      'prices': {'1': 2000, '2': 3500},
    })!;
    expect(p.maxCount, 2);
    expect(p.extraFor(0), 0);
    expect(p.extraFor(2), 3500);
    expect(p.extraFor(3), isNull);
    expect(ProductPatches.fromJson(null), isNull);
    expect(ProductPatches.fromJson({'mode': 'included'})!.isIncluded, isTrue);
  });
}
