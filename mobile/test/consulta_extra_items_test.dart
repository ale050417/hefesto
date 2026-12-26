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
      'bulkPrice': null,
      'bulkFrom': null,
      'dimensions': '',
      'deliveryTime': '',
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

  test('cada producto guarda su demora, sus medidas y su precio por mayor', () {
    final e = ConsultaExtraItem.fromJson(const {
      'title': 'Figura',
      'quantity': 1,
      'unitPrice': 9000,
      'unitCost': 100,
      'bulkPrice': 7000,
      'bulkFrom': 5,
      'dimensions': '15 cm',
      'deliveryTime': '7 días',
    });
    // Editar la cotización no puede perder lo que ya estaba cargado.
    expect(e.toJson(), containsPair('bulkPrice', 7000.0));
    expect(e.toJson(), containsPair('bulkFrom', 5));
    expect(e.toJson(), containsPair('dimensions', '15 cm'));
    expect(e.toJson(), containsPair('deliveryTime', '7 días'));
  });
}
