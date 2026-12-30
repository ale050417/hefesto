import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/api/api_client.dart';
import '../../../core/providers.dart';
import '../../../core/widgets/common.dart';
import '../admin_widgets.dart';
import 'catalogo_ui.dart';
import 'productos_models.dart';
import 'productos_providers.dart';

/// Precios de una lista tal como se tipearon → números, o el error a mostrar
/// (puro, con test). Mismas reglas que `patchListSchema` del servidor.
({Map<String, double>? prices, String? error}) parsePatchListPrices(
  String name,
  Map<String, String> typed,
) {
  if (name.trim().length < 2) {
    return (prices: null, error: 'Poné el nombre de la lista (por ejemplo: Chop).');
  }
  final clean = <String, double>{};
  for (final e in typed.entries) {
    final n = double.tryParse(e.value.trim().replaceAll(',', '.'));
    if (n != null && n > 0) clean[e.key] = n;
  }
  if (clean.isEmpty) {
    return (prices: null, error: 'Poné el precio de al menos una cantidad de parches.');
  }
  for (var n = 1; n <= clean.length; n++) {
    if (!clean.containsKey('$n')) {
      return (
        prices: null,
        error: 'Las cantidades tienen que ir seguidas desde 1 (por ejemplo 1, 2 y 3; no 1 y 3).',
      );
    }
  }
  return (prices: clean, error: null);
}

/// Listas generales de precios de parches (arreglo de Agustín, 2026-12-30):
/// una por cada cosa que lleva parches (Chop, Porta latas, Porta celular…).
/// Se cambia el precio acá y se actualiza en todos los productos que la usan.
class PatchListsScreen extends ConsumerWidget {
  const PatchListsScreen({super.key});

  Future<void> _edit(BuildContext context, WidgetRef ref, [PatchList? list]) async {
    final notice = await Navigator.of(context).push<String>(
      MaterialPageRoute(builder: (_) => _PatchListFormScreen(list: list)),
    );
    if (notice == null) return;
    ref.invalidate(patchListsProvider);
    if (context.mounted) showSnack(context, notice);
  }

  Future<void> _delete(BuildContext context, WidgetRef ref, PatchList list) async {
    final ok = await confirmDialog(
      context,
      title: '¿Borrar la lista «${list.name}»?',
      message: list.productCount > 0
          ? 'La ${list.productCount == 1 ? 'usa 1 producto' : 'usan ${list.productCount} productos'}. '
              'No pierden sus parches: se quedan con los precios que tenían, como propios.'
          : 'Ningún producto la usa.',
      confirmLabel: 'Borrar',
      destructive: true,
    );
    if (!ok || !context.mounted) return;
    try {
      await ref.read(productosRepoProvider).deletePatchList(list.id);
      ref.invalidate(patchListsProvider);
      ref.invalidate(adminProductsProvider);
      if (context.mounted) showSnack(context, 'Lista borrada');
    } on ApiException catch (e) {
      if (context.mounted) showSnack(context, e.message, error: true);
    } catch (_) {
      if (context.mounted) showSnack(context, 'No pudimos borrar la lista. Probá de nuevo.', error: true);
    }
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final canEdit = ref.watch(meProvider).value?.can('productos', 'editar') ?? false;
    final data = ref.watch(patchListsProvider);
    return Scaffold(
      appBar: AppBar(title: const Text('Listas de parches')),
      floatingActionButton: canEdit
          ? FloatingActionButton.extended(
              heroTag: 'nueva-lista-parches',
              onPressed: () => _edit(context, ref),
              icon: const Icon(Icons.add_rounded),
              label: const Text('Nueva lista'),
            )
          : null,
      body: data.when(
        loading: () => const ListSkeleton(rows: 3, height: 84),
        error: (e, _) => ErrorView(message: '$e', onRetry: () => ref.invalidate(patchListsProvider)),
        data: (lists) => ListView(
          padding: const EdgeInsets.fromLTRB(16, 8, 16, 96),
          children: [
            const Text(
              'Una lista por cada cosa que lleva parches (Chop, Porta latas, Porta celular…). '
              'Cambiás el precio acá y se actualiza en todos los productos que usan esa lista.',
            ),
            const SizedBox(height: 12),
            if (lists.isEmpty) const Text('Todavía no hay listas cargadas.'),
            for (final l in lists)
              Padding(
                padding: const EdgeInsets.only(bottom: 10),
                child: AdminCard(
                  onTap: canEdit ? () => _edit(context, ref, l) : null,
                  padding: const EdgeInsets.fromLTRB(16, 12, 4, 12),
                  child: Row(
                    children: [
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(l.name, style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 14.5)),
                            const SizedBox(height: 4),
                            Text(
                              [
                                for (final e in l.pricesUpTo(null).entries)
                                  '${e.key}: +\$${e.value.toStringAsFixed(0)}',
                              ].join(' · '),
                              style: const TextStyle(fontSize: 12.5),
                            ),
                            const SizedBox(height: 2),
                            Text(
                              l.productCount == 0
                                  ? 'Ningún producto la usa'
                                  : l.productCount == 1
                                      ? 'La usa 1 producto'
                                      : 'La usan ${l.productCount} productos',
                              style: const TextStyle(fontSize: 12),
                            ),
                          ],
                        ),
                      ),
                      if (canEdit)
                        IconButton(
                          tooltip: 'Borrar',
                          icon: const Icon(Icons.delete_outline_rounded),
                          onPressed: () => _delete(context, ref, l),
                        ),
                    ],
                  ),
                ),
              ),
          ],
        ),
      ),
    );
  }
}

/// Alta o cambio de una lista. Se cierra devolviendo el aviso a mostrar.
class _PatchListFormScreen extends ConsumerStatefulWidget {
  const _PatchListFormScreen({this.list});
  final PatchList? list;

  @override
  ConsumerState<_PatchListFormScreen> createState() => _PatchListFormScreenState();
}

class _PatchListFormScreenState extends ConsumerState<_PatchListFormScreen> {
  late final TextEditingController _name = TextEditingController(text: widget.list?.name ?? '');
  late final Map<String, TextEditingController> _prices = {
    for (var n = 1; n <= 4; n++)
      '$n': TextEditingController(
        text: (widget.list?.prices['$n'] ?? 0) > 0 ? widget.list!.prices['$n']!.toStringAsFixed(0) : '',
      ),
  };
  bool _busy = false;

  @override
  void dispose() {
    _name.dispose();
    for (final c in _prices.values) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _save() async {
    final r = parsePatchListPrices(_name.text, {for (final e in _prices.entries) e.key: e.value.text});
    if (r.error != null) {
      showSnack(context, r.error!, error: true);
      return;
    }
    setState(() => _busy = true);
    try {
      final updated =
          await ref.read(productosRepoProvider).savePatchList(widget.list?.id, _name.text.trim(), r.prices!);
      // Cambió el precio de los parches de esos productos.
      if (updated > 0) {
        ref.invalidate(adminProductsProvider);
        ref.invalidate(homeProvider);
      }
      if (!mounted) return;
      Navigator.of(context).pop(
        updated > 0
            ? 'Lista guardada. Se actualizó el precio en $updated ${updated == 1 ? 'producto' : 'productos'}.'
            : 'Lista guardada',
      );
    } on ApiException catch (e) {
      if (mounted) showSnack(context, e.message, error: true);
    } catch (_) {
      if (mounted) showSnack(context, 'No pudimos guardar la lista. Probá de nuevo.', error: true);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: Text(widget.list == null ? 'Nueva lista' : 'Cambiar lista')),
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.fromLTRB(16, 8, 16, 24),
          children: [
            TextField(
              key: const ValueKey('lista-nombre'),
              controller: _name,
              maxLength: 60,
              textCapitalization: TextCapitalization.sentences,
              decoration: const InputDecoration(
                labelText: 'Nombre de la lista',
                hintText: 'Ej: Chop',
                counterText: '',
              ),
            ),
            const AdminSectionTitle('Cuánto se suma al precio'),
            const Text(
              'Es el precio TOTAL que se suma por esa cantidad (no por cada parche). Cargalas seguidas desde 1.',
            ),
            const SizedBox(height: 8),
            for (var n = 1; n <= 4; n++)
              Padding(
                padding: const EdgeInsets.only(bottom: 8),
                child: TextField(
                  key: ValueKey('lista-precio-$n'),
                  controller: _prices['$n'],
                  keyboardType: const TextInputType.numberWithOptions(decimal: true),
                  decoration: InputDecoration(
                    labelText: '$n ${n == 1 ? 'parche' : 'parches'}',
                    prefixText: r'+ $ ',
                  ),
                ),
              ),
            const SizedBox(height: 16),
            FilledButton(
              onPressed: _busy ? null : _save,
              child: Text(_busy ? 'Guardando…' : 'Guardar lista'),
            ),
          ],
        ),
      ),
    );
  }
}
