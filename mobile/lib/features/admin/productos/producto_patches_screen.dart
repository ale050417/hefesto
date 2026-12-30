import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../core/api/api_client.dart';
import '../../../core/providers.dart';
import '../admin_widgets.dart';
import 'catalogo_ui.dart';
import 'productos_models.dart';
import 'patch_lists_screen.dart';
import 'productos_providers.dart';

/// Cuerpo del PUT de parches (puro, con test). `mode`: none | included | choice.
/// Devuelve el error a mostrar si falta algo.
///
/// Con [list] los precios salen de esa lista general, recortados a [max] (el
/// servidor los vuelve a poner desde la lista: lo que viaja es `listId`).
({Map<String, dynamic>? body, String? error}) buildPatchesBody(
  String mode,
  Map<String, String> prices, {
  PatchList? list,
  int? max,
}) {
  if (mode == 'none') return (body: {'patches': null}, error: null);
  if (mode == 'included') {
    return (body: {'patches': {'mode': 'included'}}, error: null);
  }
  if (list != null) {
    final fromList = list.pricesUpTo(max);
    if (fromList.isEmpty) {
      return (body: null, error: 'La lista «${list.name}» no tiene precios cargados.');
    }
    return (
      body: {
        'patches': {
          'mode': 'choice',
          'prices': fromList,
          'listId': list.id,
          'max': fromList.length,
        },
      },
      error: null,
    );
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

/// Parches de un producto (sugerencia de Agustín, 2026-12-12): igual que en el
/// panel web. El precio de los parches se SUMA al del producto. Desde
/// 2026-12-30 se puede elegir una lista general de precios y hasta cuántos
/// parches lleva la pieza.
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

  /// Lista general elegida (null = precios propios) y tope de parches.
  String? _listId;
  int? _max;

  @override
  void initState() {
    super.initState();
    final p = widget.product.patches;
    _mode = p == null ? 'none' : p.mode;
    _listId = p?.listId;
    _max = p?.max;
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

  PatchList? _listOf(List<PatchList> lists) {
    for (final l in lists) {
      if (l.id == _listId) return l;
    }
    return null;
  }

  Future<void> _manageLists() async {
    await Navigator.of(context).push(
      MaterialPageRoute<void>(builder: (_) => const PatchListsScreen()),
    );
    ref.invalidate(patchListsProvider);
  }

  Future<void> _save() async {
    final lists = ref.read(patchListsProvider).value ?? const <PatchList>[];
    final list = _mode == 'choice' ? _listOf(lists) : null;
    if (_mode == 'choice' && _listId != null && list == null) {
      showSnack(context, 'No pudimos traer la lista de precios. Probá de nuevo.', error: true);
      return;
    }
    final r = buildPatchesBody(
      _mode,
      {for (final e in _prices.entries) e.key: e.value.text},
      list: list,
      max: _max,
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
    final listsAsync = ref.watch(patchListsProvider);
    final lists = listsAsync.value ?? const <PatchList>[];
    final list = _listOf(lists);
    final top = list == null ? 0 : list.counts;
    final max = list == null ? 0 : ((_max == null || _max! > top) ? top : _max!);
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
              const AdminSectionTitle('Lista de precios'),
              DropdownButtonFormField<String?>(
                key: ValueKey('lista-parches-${_listId ?? 'propios'}-${lists.length}'),
                initialValue: list?.id,
                isExpanded: true,
                decoration: const InputDecoration(labelText: 'De dónde salen los precios'),
                items: [
                  const DropdownMenuItem<String?>(
                    value: null,
                    child: Text('Precios propios de este producto', overflow: TextOverflow.ellipsis),
                  ),
                  for (final l in lists)
                    DropdownMenuItem<String?>(
                      value: l.id,
                      child: Text(l.name, overflow: TextOverflow.ellipsis),
                    ),
                ],
                onChanged: _busy
                    ? null
                    : (v) => setState(() {
                          _listId = v;
                          _max = null;
                        }),
              ),
              Align(
                alignment: Alignment.centerLeft,
                child: TextButton.icon(
                  key: const ValueKey('administrar-listas'),
                  onPressed: _busy ? null : _manageLists,
                  icon: const Icon(Icons.tune_rounded, size: 18),
                  label: const Text('Administrar listas'),
                ),
              ),
              if (listsAsync.hasError)
                const Text('No pudimos traer las listas. Podés cargar precios propios.'),
            ],
            if (_mode == 'choice' && list != null) ...[
              const AdminSectionTitle('¿Hasta cuántos parches lleva?'),
              Wrap(
                spacing: 8,
                children: [
                  for (var n = 1; n <= top; n++)
                    ChoiceChip(
                      key: ValueKey('tope-parches-$n'),
                      label: Text('$n'),
                      selected: max == n,
                      onSelected: _busy ? null : (_) => setState(() => _max = n),
                    ),
                ],
              ),
              const SizedBox(height: 10),
              Text(
                [
                  for (final e in list.pricesUpTo(max).entries)
                    '${e.key} ${e.key == '1' ? 'parche' : 'parches'}: +\$${e.value.toStringAsFixed(0)}',
                ].join(' · '),
              ),
              const SizedBox(height: 6),
              Text('Si cambiás la lista «${list.name}», este producto se actualiza solo.'),
            ],
            if (_mode == 'choice' && list == null) ...[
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
