import 'package:flutter_test/flutter_test.dart';
import 'package:hefesto/features/admin/consultas/consultas_models.dart';

void main() {
  test('la respuesta manda los otros productos y el total los suma', () {
    const calc = RespuestaCalc(filamentId: null, material: 'PLA', grams: 30, printMinutes: 60);
    const chop = ConsultaExtraItem(title: 'Pokémon', quantity: 3, unitPrice: 2000, calc: calc);
    final json = const RespuestaDraft(unitPrice: 10000, calc: calc, extraItems: [chop]).toJson();
    expect((json['extraItems'] as List).single, {
      'title': 'Pokémon',
      'quantity': 3,
      'unitPrice': 2000.0,
      'unitCost': null,
      'filamentId': null,
      'material': 'PLA',
      'grams': 30.0,
      'printMinutes': 60,
    });
    final q = Consulta.fromJson({
      'id': 'c1',
      'customerName': 'Hugo',
      'title': 'Chop',
      'quantity': 1,
      'status': 'answered',
      'unitPrice': 10000,
      'extraItems': [
        {'title': 'Pokémon', 'quantity': 3, 'unitPrice': 2000, 'material': 'PLA', 'grams': 30, 'printMinutes': 60, 'saleId': 'v2'},
      ],
    });
    expect(q.orderTotal, 16000);
    expect(q.extraItems.single.hasCost, isTrue);
  });
}
