import 'package:flutter_test/flutter_test.dart';
import 'package:hefesto/core/api/models.dart';
import 'package:hefesto/features/admin/productos/patch_lists_screen.dart';
import 'package:hefesto/features/admin/productos/producto_patches_screen.dart';
import 'package:hefesto/features/admin/productos/productos_models.dart';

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
  test('parches con lista general: viajan la lista y el tope', () {
    const lista = PatchList(id: 'l1', name: 'Chop', prices: {'1': 2500, '2': 5000, '3': 7000});
    expect(lista.counts, 3);
    expect(lista.pricesUpTo(2), {'1': 2500.0, '2': 5000.0});
    expect(lista.pricesUpTo(null), {'1': 2500.0, '2': 5000.0, '3': 7000.0});
    // Lo tipeado en los campos no cuenta: manda la lista.
    expect(buildPatchesBody('choice', {'1': '999'}, list: lista, max: 2).body, {
      'patches': {
        'mode': 'choice',
        'prices': {'1': 2500.0, '2': 5000.0},
        'listId': 'l1',
        'max': 2,
      },
    });
    final p = ProductPatches.fromJson({
      'mode': 'choice',
      'prices': {'1': 2500},
      'listId': 'l1',
      'max': 1,
    })!;
    expect(p.listId, 'l1');
    expect(p.max, 1);
    expect(p.toJson()['listId'], 'l1');
  });

  test('alta de una lista: nombre y cantidades seguidas', () {
    expect(parsePatchListPrices('', {'1': '2500'}).error, isNotNull);
    expect(parsePatchListPrices('Chop', {'1': '', '2': ''}).error, isNotNull);
    expect(parsePatchListPrices('Chop', {'1': '2500', '3': '7000'}).error, isNotNull);
    expect(parsePatchListPrices('Chop', {'1': '2500', '2': '5000,5'}).prices, {'1': 2500.0, '2': 5000.5});
  });
}
