import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../../../core/widgets/common.dart';
import '../analisis/ar_number.dart';
import '../calculadora/price_estimator_sheet.dart';
import '../filamentos/shared_widgets.dart';
import 'consulta_product_picker.dart';
import 'consultas_models.dart';

/// Otro producto de la cotización (arreglo de Agustín, 2026-12-12: "solo puedo
/// cotizar un solo producto… me pasó con el chop y con los pokemones"). Igual
/// que el principal: se elige de la tienda o se calcula con la calculadora,
/// así queda el costo de su pedido. Vuelve con el producto listo.
class ConsultaExtraItemScreen extends StatefulWidget {
  const ConsultaExtraItemScreen({super.key, this.initial});
  final ConsultaExtraItem? initial;

  @override
  State<ConsultaExtraItemScreen> createState() => _State();
}

class _State extends State<ConsultaExtraItemScreen> {
  late final TextEditingController _title;
  late final TextEditingController _qty;
  late final TextEditingController _price;
  late final TextEditingController _delivery;
  late final TextEditingController _dimensions;
  late final TextEditingController _bulkPrice;
  late final TextEditingController _bulkFrom;
  RespuestaCalc? _calc;
  double? _unitCost;
  String? _error;

  @override
  void initState() {
    super.initState();
    final i = widget.initial;
    _title = TextEditingController(text: i?.title ?? '');
    _qty = TextEditingController(text: '${i?.quantity ?? 1}');
    _price = TextEditingController(text: i == null ? '' : arEditText(i.unitPrice));
    _delivery = TextEditingController(text: i?.deliveryTime ?? '');
    _dimensions = TextEditingController(text: i?.dimensions ?? '');
    _bulkPrice = TextEditingController(text: i?.bulkPrice == null ? '' : arEditText(i!.bulkPrice!));
    _bulkFrom = TextEditingController(text: i?.bulkFrom?.toString() ?? '');
    _calc = i?.calc;
    _unitCost = i?.unitCost;
  }

  @override
  void dispose() {
    for (final c in [_title, _qty, _price, _delivery, _dimensions, _bulkPrice, _bulkFrom]) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _fromStore() async {
    FocusManager.instance.primaryFocus?.unfocus();
    final pick = await Navigator.of(context).push<ConsultaProductPick>(
      MaterialPageRoute(builder: (_) => const ConsultaProductPickerScreen()),
    );
    if (pick == null || !mounted) return;
    setState(() {
      _title.text = pick.option.label == null ? pick.product.name : '${pick.product.name} (${pick.option.label})';
      _price.text = arEditText(pick.option.unitPrice);
      _calc = pick.product.calcFor(pick.option);
      // Lo cargado antes era de otra pieza: vale la ficha nueva.
      String cut(String? s, int max) => s == null ? '' : (s.length > max ? s.substring(0, max) : s);
      _dimensions.text = cut(pick.product.dimensions, 300);
      _delivery.text = cut(pick.product.deliveryTime, 120);
      _bulkPrice.clear();
      _bulkFrom.clear();
      _unitCost = null;
      _error = null;
    });
  }

  Future<void> _calculate() async {
    FocusManager.instance.primaryFocus?.unfocus();
    final c = _calc;
    final r = await showPriceEstimator(
      context,
      initial: c == null
          ? null
          : EstimatorInitial(filamentId: c.filamentId, material: c.material, grams: c.grams, printMinutes: c.printMinutes),
    );
    if (r == null || !mounted) return;
    setState(() {
      _price.text = arEditText(r.price);
      _calc = RespuestaCalc(filamentId: r.filamentId, material: r.material, grams: r.grams, printMinutes: r.printMinutes);
      _error = null;
    });
  }

  void _done() {
    final title = _title.text.trim();
    final qty = int.tryParse(_qty.text.trim()) ?? 0;
    final price = parseArNumber(_price.text);
    final bulkPrice = parseArNumber(_bulkPrice.text);
    final bulkFrom = int.tryParse(_bulkFrom.text.trim());
    final hasBulk = _bulkPrice.text.trim().isNotEmpty || _bulkFrom.text.trim().isNotEmpty;
    final item = ConsultaExtraItem(
      title: title,
      quantity: qty,
      unitPrice: price ?? 0,
      calc: _calc,
      unitCost: _unitCost,
      bulkPrice: hasBulk ? bulkPrice : null,
      bulkFrom: hasBulk ? bulkFrom : null,
      dimensions: _dimensions.text.trim(),
      deliveryTime: _delivery.text.trim(),
    );
    final error = title.isEmpty
        ? 'Poné qué es el producto.'
        : title.length > 160
            ? 'El nombre es muy largo (hasta 160 letras).'
            : qty < 1 || qty > 9999
                ? 'La cantidad tiene que ser entre 1 y 9999.'
                : price == null || price <= 0
                    ? 'Poné el precio por unidad.'
                    : !item.hasCost
                        ? 'Elegilo de la tienda o calculá el precio: así queda el costo del pedido.'
                        : hasBulk && (bulkPrice == null || bulkPrice <= 0 || bulkFrom == null || bulkFrom < 2)
                            ? 'Para el precio por cantidad poné el precio y desde cuántas unidades (2 o más).'
                            : null;
    if (error != null) {
      setState(() => _error = error);
      return;
    }
    Navigator.of(context).pop(item);
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: Text(widget.initial == null ? 'Otro producto' : 'Editar producto')),
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.fromLTRB(16, 8, 16, 24),
          children: [
            OutlinedButton.icon(
              onPressed: _fromStore,
              icon: const Icon(Icons.storefront_outlined, size: 18),
              label: const Text('Elegir de la tienda'),
            ),
            const SizedBox(height: 14),
            TextField(
              controller: _title,
              maxLength: 160,
              decoration: const InputDecoration(labelText: 'Qué es', hintText: 'Ej: Pokémon de 8 cm'),
            ),
            const SizedBox(height: 8),
            TextField(
              controller: _qty,
              keyboardType: TextInputType.number,
              inputFormatters: [FilteringTextInputFormatter.digitsOnly, LengthLimitingTextInputFormatter(4)],
              decoration: const InputDecoration(labelText: 'Cantidad', suffixText: 'u.'),
            ),
            const SizedBox(height: 14),
            TextField(
              controller: _price,
              keyboardType: const TextInputType.numberWithOptions(decimal: true),
              decoration: const InputDecoration(labelText: r'Precio por unidad ($)'),
            ),
            const SizedBox(height: 10),
            Align(
              alignment: Alignment.centerLeft,
              child: OutlinedButton.icon(
                onPressed: _calculate,
                icon: const Icon(Icons.calculate_outlined, size: 18),
                label: Text(_calc != null ? 'Volver a calcular' : 'Calcular precio'),
              ),
            ),
            const SizedBox(height: 18),
            TextField(
              controller: _delivery,
              inputFormatters: [LengthLimitingTextInputFormatter(120)],
              textCapitalization: TextCapitalization.sentences,
              decoration: const InputDecoration(labelText: 'Demora', hintText: 'Ej: 5 días hábiles'),
            ),
            const SizedBox(height: 14),
            TextField(
              controller: _dimensions,
              inputFormatters: [LengthLimitingTextInputFormatter(300)],
              textCapitalization: TextCapitalization.sentences,
              decoration: const InputDecoration(labelText: 'Medidas', hintText: 'Ej: 12 × 8 × 5 cm'),
            ),
            const SizedBox(height: 18),
            const SectionLabel('Precio por cantidad (opcional)'),
            const SizedBox(height: 10),
            TextField(
              controller: _bulkPrice,
              keyboardType: const TextInputType.numberWithOptions(decimal: true),
              inputFormatters: [ArNumberInputFormatter()],
              decoration: const InputDecoration(labelText: 'Precio por unidad comprando más'),
            ),
            const SizedBox(height: 14),
            TextField(
              controller: _bulkFrom,
              keyboardType: TextInputType.number,
              inputFormatters: [FilteringTextInputFormatter.digitsOnly, LengthLimitingTextInputFormatter(4)],
              decoration: const InputDecoration(labelText: 'A partir de cuántas unidades', suffixText: 'u.'),
            ),
            if (_error != null) ...[
              const SizedBox(height: 12),
              Text(_error!, style: TextStyle(color: Theme.of(context).colorScheme.error)),
            ],
            const SizedBox(height: 20),
            GoldButton(label: 'Listo', icon: Icons.check_rounded, onPressed: _done),
          ],
        ),
      ),
    );
  }
}
