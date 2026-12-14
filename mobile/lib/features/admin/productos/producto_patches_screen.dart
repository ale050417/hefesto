import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../core/api/api_client.dart';
import '../../../core/providers.dart';
import '../admin_widgets.dart';
import 'catalogo_ui.dart';
import 'productos_models.dart';
import 'productos_providers.dart';

/// Cuerpo del PUT de parches (puro, con test). `mode`: none | included | choice.
/// Devuelve el error a mostrar si falta algo.
({Map<String, dynamic>? body, String? error}) buildPatchesBody(
  String mode,
  Map<String, String> prices,
) {
  if (mode == 'none') return (body: {'patches': null}, error: null);
  if (mode == 'included') {
    return (body: {'patches': {'mode': 'included'}}, error: null);
  }
  final clean = <String, double>{};
  for (final e in prices.entries) {
    final n = double.tryParse(e.value.trim().replaceAll(',', '.'));
    if (n != null && n > 0) clean[e.key] = n;
  }
  if (clean.isEmpty) {
    return (body: null, error: 'Poné el precio de al menos una cantidad de parches.');
  }
  // Seguidas desde 1: así el cliente nunca marca una cantidad sin precio.
  for (var n = 1; n <= clean.length; n++) {
    if (!clean.containsKey('$n')) {
      return (
        body: null,
        error: 'Las cantidades tienen que ir seguidas desde 1 (por ejemplo 1, 2 y 3; no 1 y 3).',
      );
    }
  }
  return (
    body: {
      'patches': {'mode': 'choice', 'prices': clean},
    },
    error: null,
  );
}

/// Parches de un chop (sugerencia de Agustín, 2026-12-12): igual que en el
/// panel web. El precio de los parches se SUMA al del chop.
class AdminProductPatchesScreen extends ConsumerStatefulWidget {
  const AdminProductPatchesScreen({super.key, required this.product});

  final AdminProductDetail product;

  @override
  ConsumerState<AdminProductPatchesScreen> createState() => _State();
}

class _State extends ConsumerState<AdminProductPatchesScreen> {
  late String _mode;
  late final Map<String, TextEditingController> _prices;
  bool _busy = false;

  @override
  void initState() {
    super.initState();
    final p = widget.product.patches;
    _mode = p == null ? 'none' : p.mode;
    _prices = {
      for (var n = 1; n <= 4; n++)
        '$n': TextEditingController(
          text: (p?.prices['$n'] ?? 0) > 0
              ? p!.prices['$n']!.toStringAsFixed(0)
              : '',
        ),
    };
  }

  @override
  void dispose() {
    for (final c in _prices.values) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _save() async {
    final r = buildPatchesBody(
      _mode,
      {for (final e in _prices.entries) e.key: e.value.text},
    );
    if (r.error != null) {
      showSnack(context, r.error!, error: true);
      return;
    }
    setState(() => _busy = true);
    try {
      await ref
          .read(productosRepoProvider)
          .saveVariants(widget.product.id, r.body!);
      ref.invalidate(adminProductProvider(widget.product.id));
      ref.invalidate(adminProductsProvider);
      ref.invalidate(homeProvider);
      if (!mounted) return;
      showSnack(context, 'Parches guardados');
      Navigator.of(context).pop();
    } on ApiException catch (e) {
      if (mounted) showSnack(context, e.message, error: true);
    } catch (_) {
      if (mounted) {
        showSnack(context, 'Ocurrió un error inesperado. Probá de nuevo.',
            error: true);
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Parches')),
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.fromLTRB(16, 8, 16, 24),
          children: [
            RadioGroup<String>(
              groupValue: _mode,
              onChanged: (v) => setState(() => _mode = v!),
              child: const Column(
                children: [
                  RadioListTile<String>(
                    value: 'none',
                    title: Text('No lleva parches'),
                    contentPadding: EdgeInsets.zero,
                  ),
                  RadioListTile<String>(
                    value: 'included',
                    title: Text('El diseño ya trae parches'),
                    subtitle: Text(
                        'Precio fijo. Para sumar o sacar alguno, el cliente consulta por WhatsApp.'),
                    contentPadding: EdgeInsets.zero,
                  ),
                  RadioListTile<String>(
                    value: 'choice',
                    title: Text('Parches a elección'),
                    subtitle: Text(
                        'El cliente elige dónde: frente, izquierda, derecha o abajo.'),
                    contentPadding: EdgeInsets.zero,
                  ),
                ],
              ),
            ),
            if (_mode == 'choice') ...[
              const AdminSectionTitle('Cuánto se suma al precio'),
              const Text('Cargalas seguidas desde 1: el cliente marca hasta la última que tenga precio.'),
              const SizedBox(height: 8),
              for (var n = 1; n <= 4; n++)
                Padding(
                  padding: const EdgeInsets.only(bottom: 8),
                  child: TextField(
                    key: ValueKey('parches-$n'),
                    controller: _prices['$n'],
                    keyboardType:
                        const TextInputType.numberWithOptions(decimal: true),
                    decoration: InputDecoration(
                      labelText: '$n ${n == 1 ? 'parche' : 'parches'}',
                      prefixText: r'+ $ ',
                    ),
                  ),
                ),
            ],
            const SizedBox(height: 16),
            FilledButton(
              onPressed: _busy ? null : _save,
              child: Text(_busy ? 'Guardando…' : 'Guardar'),
            ),
          ],
        ),
      ),
    );
  }
}
