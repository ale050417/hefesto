import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/api/api_client.dart';
import '../../../core/providers.dart';
import '../../../core/theme/app_theme.dart';
import '../../../core/widgets/common.dart';
import '../admin_widgets.dart';
import 'catalogo_ui.dart';
import 'productos_models.dart';
import 'productos_providers.dart';

/// Cómo elige el cliente el color.
enum ColorKind {
  /// El cliente elige UN color.
  single('Un color a elección'),

  /// La pieza lleva varios colores fijos (una sola combinación).
  multi('Varios colores (una combinación)'),

  /// Varias combinaciones de colores, cada una con su precio.
  combos('Varias combinaciones');

  const ColorKind(this.label);
  final String label;
}

/// Un tamaño (o una combinación) que se está editando.
class VariantDraft {
  VariantDraft({
    this.label = '',
    this.price,
    this.weightGrams,
    Map<String, double>? perColor,
    List<String>? comboColors,
    this.extrasCost,
  }) : perColor = perColor ?? {},
       comboColors = comboColors ?? [];

  String label;
  double? price;
  double? weightGrams;

  /// Color único con precio distinto: precio por color. Multicolor: gramos por color.
  Map<String, double> perColor;

  /// Solo en combinaciones: los colores que la forman.
  List<String> comboColors;

  /// Se manda tal cual vino (solo lo ve quien tiene permiso de Ganancias).
  final double? extrasCost;
}

/// Arma el body de `PUT /admin/productos/:id/variantes` igual que el
/// formulario de la web (`product-form.tsx` → onSubmit). Devuelve el mensaje
/// de error si falta algo.
({Map<String, dynamic>? body, String? error}) buildVariantsBody({
  required ColorKind kind,
  required List<String> colors,
  required bool distinctPrice,
  required Map<String, double> colorValues,
  required List<VariantDraft> sizes,
  required bool sendExtras,
}) {
  Map<String, dynamic> extras(VariantDraft v) =>
      sendExtras && v.extrasCost != null ? {'extrasCost': v.extrasCost} : {};

  if (kind == ColorKind.combos) {
    final combos = sizes.where((v) => v.comboColors.length >= 2).toList();
    if (combos.isEmpty) {
      return (
        body: null,
        error: 'Agregá al menos una combinación (2 o más colores).',
      );
    }
    final prices = combos.map((v) => v.price ?? 0).where((n) => n > 0).toList();
    if (prices.isEmpty) {
      return (body: null, error: 'Poné el precio de al menos una combinación.');
    }
    return (
      body: {
        'colorMode': 'multi',
        'colors': {for (final v in combos) ...v.comboColors}.toList(),
        'colorPrices': <String, double>{},
        'price': prices.reduce((a, b) => a < b ? a : b),
        'variants': [
          for (final v in combos)
            {
              'label': v.comboColors.join(' + '),
              'price': v.price,
              'colorGrams': {
                for (final c in v.comboColors)
                  if ((v.perColor[c] ?? 0) > 0) c: v.perColor[c],
              },
              'colorPrices': <String, double>{},
              ...extras(v),
            },
        ],
      },
      error: null,
    );
  }

  if (colors.isEmpty) return (body: null, error: 'Elegí al menos un color.');
  final multi = kind == ColorKind.multi;
  final named = sizes.where((v) => v.label.trim().isNotEmpty).toList();
  final hasSizes = named.isNotEmpty;
  final isDistinct = !multi && distinctPrice;
  double? base;

  if (hasSizes) {
    final prices = <double>[
      for (final v in named) ...[
        if ((v.price ?? 0) > 0) v.price!,
        if (isDistinct)
          ...v.perColor.entries
              .where((e) => colors.contains(e.key) && e.value > 0)
              .map((e) => e.value),
      ],
    ];
    if (prices.isEmpty) {
      return (
        body: null,
        error: isDistinct
            ? 'Poné el precio de los colores de al menos un tamaño.'
            : 'Poné el precio de al menos un tamaño.',
      );
    }
    base = prices.reduce((a, b) => a < b ? a : b);
  } else if (isDistinct) {
    final prices = colors
        .map((c) => colorValues[c] ?? 0)
        .where((n) => n > 0)
        .toList();
    if (prices.isEmpty) {
      return (body: null, error: 'Poné el precio de al menos un color.');
    }
    base = prices.reduce((a, b) => a < b ? a : b);
  }

  Map<String, double> only(Map<String, double> m) => {
    for (final c in colors)
      if ((m[c] ?? 0) > 0) c: m[c]!,
  };

  return (
    body: {
      'colorMode': multi ? 'multi' : 'single',
      'colors': colors,
      // Sin tamaños: multicolor = GRAMOS por color; color único con precio
      // distinto = PRECIO por color. Con tamaños va por tamaño.
      'colorPrices': !hasSizes && (multi || isDistinct)
          ? only(colorValues)
          : <String, double>{},
      'price': ?base,
      'variants': [
        for (final v in named)
          {
            'label': v.label.trim(),
            'price': v.price,
            'weightGrams': multi ? null : v.weightGrams,
            'colorGrams': multi ? only(v.perColor) : <String, double>{},
            'colorPrices': isDistinct ? only(v.perColor) : <String, double>{},
            ...extras(v),
          },
      ],
    },
    error: null,
  );
}

/// Colores, tamaños y combinaciones de un producto (antes solo desde la web;
/// pedido de Ale 2026-12-13: la app tiene que poder hacer lo mismo).
class AdminProductVariantsScreen extends ConsumerStatefulWidget {
  const AdminProductVariantsScreen({super.key, required this.product});
  final AdminProductDetail product;

  @override
  ConsumerState<AdminProductVariantsScreen> createState() => _State();
}

class _State extends ConsumerState<AdminProductVariantsScreen> {
  late ColorKind _kind;
  late List<String> _colors;
  late bool _distinct;
  late Map<String, double> _colorValues;
  late List<VariantDraft> _sizes;
  bool _busy = false;

  @override
  void initState() {
    super.initState();
    final p = widget.product;
    final combos =
        p.isMulti &&
        p.variants.isNotEmpty &&
        p.variants.every((v) => v.label.contains(' + '));
    _kind = combos
        ? ColorKind.combos
        : (p.isMulti ? ColorKind.multi : ColorKind.single);
    _colors = [...p.colors];
    _colorValues = {...p.colorPrices};
    _distinct =
        !p.isMulti &&
        (p.colorPrices.isNotEmpty ||
            p.variants.any((v) => v.colorPrices.isNotEmpty));
    _sizes = [
      for (final v in p.variants)
        VariantDraft(
          label: v.label,
          price: v.price,
          weightGrams: v.weightGrams,
          perColor: {...(p.isMulti ? v.colorGrams : v.colorPrices)},
          comboColors: combos
              ? v.label.split(' + ').map((s) => s.trim()).toList()
              : null,
          extrasCost: v.extrasCost,
        ),
    ];
  }

  Future<void> _save() async {
    final r = buildVariantsBody(
      kind: _kind,
      colors: _colors,
      distinctPrice: _distinct,
      colorValues: _colorValues,
      sizes: _sizes,
      sendExtras: widget.product.costs != null,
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
      showSnack(context, 'Colores y tamaños guardados');
      Navigator.of(context).pop();
    } on ApiException catch (e) {
      if (mounted) showSnack(context, e.message, error: true);
    } catch (_) {
      if (mounted) {
        showSnack(
          context,
          'Ocurrió un error inesperado. Probá de nuevo.',
          error: true,
        );
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final options = ref.watch(adminProductOptionsProvider).value;
    final catalog = options?.colors ?? const <ColorOption>[];
    // Los colores ya elegidos que hoy no tienen filamento se muestran igual
    // (para poder sacarlos), como en la web.
    final palette = [
      ...catalog,
      for (final n in {..._colors, for (final v in _sizes) ...v.comboColors})
        if (!catalog.any((c) => c.name == n)) ColorOption(name: n),
    ];
    final multi = _kind == ColorKind.multi;
    final perColorLabel = multi ? 'g' : r'$';

    return Scaffold(
      appBar: AppBar(title: const Text('Colores y tamaños')),
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.fromLTRB(16, 8, 16, 24),
          children: [
            const AdminSectionTitle('¿Cómo es el color?'),
            RadioGroup<ColorKind>(
              groupValue: _kind,
              onChanged: (v) => setState(() {
                _kind = v!;
                if (_kind == ColorKind.combos &&
                    _sizes.every((s) => s.comboColors.isEmpty)) {
                  _sizes = [VariantDraft()];
                }
              }),
              child: Column(
                children: [
                  for (final k in ColorKind.values)
                    RadioListTile<ColorKind>(
                      value: k,
                      title: Text(k.label),
                      contentPadding: EdgeInsets.zero,
                    ),
                ],
              ),
            ),
            if (_kind != ColorKind.combos) ...[
              const AdminSectionTitle('Colores'),
              Row(
                children: [
                  TextButton(
                    onPressed: () => setState(
                      () => _colors = [for (final c in catalog) c.name],
                    ),
                    child: const Text('Elegir todos'),
                  ),
                  TextButton(
                    onPressed: _colors.isEmpty
                        ? null
                        : () => setState(() => _colors = []),
                    child: const Text('Ninguno'),
                  ),
                ],
              ),
              _ColorChips(
                palette: palette,
                selected: _colors,
                onToggle: (n) => setState(
                  () =>
                      _colors.contains(n) ? _colors.remove(n) : _colors.add(n),
                ),
              ),
              if (_kind == ColorKind.single)
                SwitchListTile(
                  contentPadding: EdgeInsets.zero,
                  title: const Text('Precio distinto por color'),
                  value: _distinct,
                  onChanged: (v) => setState(() => _distinct = v),
                ),
              if (_sizes.isEmpty &&
                  (multi || _distinct) &&
                  _colors.isNotEmpty) ...[
                AdminSectionTitle(
                  multi ? 'Gramos por color' : 'Precio por color',
                ),
                _PerColorFields(
                  colors: _colors,
                  values: _colorValues,
                  suffix: perColorLabel,
                  onChanged: () => setState(() {}),
                ),
              ],
              AdminSectionTitle('Tamaños (${_sizes.length})'),
              for (var i = 0; i < _sizes.length; i++)
                _SizeCard(
                  key: ObjectKey(_sizes[i]),
                  draft: _sizes[i],
                  colors: (multi || _distinct) ? _colors : const [],
                  perColorSuffix: perColorLabel,
                  showWeight: !multi,
                  onRemove: () => setState(() => _sizes.removeAt(i)),
                ),
              OutlinedButton.icon(
                onPressed: () => setState(() => _sizes.add(VariantDraft())),
                icon: const Icon(Icons.add_rounded),
                label: const Text('Agregar tamaño'),
              ),
            ] else ...[
              AdminSectionTitle('Combinaciones (${_sizes.length})'),
              for (var i = 0; i < _sizes.length; i++)
                _ComboCard(
                  key: ObjectKey(_sizes[i]),
                  draft: _sizes[i],
                  palette: palette,
                  onChanged: () => setState(() {}),
                  onRemove: () => setState(() => _sizes.removeAt(i)),
                ),
              OutlinedButton.icon(
                onPressed: () => setState(() => _sizes.add(VariantDraft())),
                icon: const Icon(Icons.add_rounded),
                label: const Text('Agregar combinación'),
              ),
            ],
            const SizedBox(height: 20),
            GoldButton(
              label: 'Guardar',
              icon: Icons.check_rounded,
              loading: _busy,
              onPressed: _busy ? null : _save,
            ),
          ],
        ),
      ),
    );
  }
}

Color? _hex(String? h) {
  if (h == null || h.length != 7) return null;
  final v = int.tryParse(h.substring(1), radix: 16);
  return v == null ? null : Color(0xFF000000 | v);
}

class _ColorChips extends StatelessWidget {
  const _ColorChips({
    required this.palette,
    required this.selected,
    required this.onToggle,
  });
  final List<ColorOption> palette;
  final List<String> selected;
  final ValueChanged<String> onToggle;

  @override
  Widget build(BuildContext context) {
    return Wrap(
      spacing: 6,
      runSpacing: 6,
      children: [
        for (final c in palette)
          FilterChip(
            avatar: CircleAvatar(
              backgroundColor: _hex(c.hex) ?? Colors.grey,
              radius: 8,
            ),
            label: Text(c.name),
            selected: selected.contains(c.name),
            onSelected: (_) => onToggle(c.name),
          ),
      ],
    );
  }
}

/// Campo numérico que acepta coma o punto. Vacío = null.
class _NumField extends StatelessWidget {
  const _NumField({
    super.key,
    required this.label,
    required this.initial,
    required this.onChanged,
    this.suffix,
  });
  final String label;
  final double? initial;
  final ValueChanged<double?> onChanged;
  final String? suffix;

  @override
  Widget build(BuildContext context) {
    final init = initial == null
        ? ''
        : (initial == initial!.roundToDouble()
              ? '${initial!.round()}'
              : '$initial');
    return TextFormField(
      initialValue: init,
      keyboardType: const TextInputType.numberWithOptions(decimal: true),
      decoration: InputDecoration(
        labelText: label,
        suffixText: suffix,
        isDense: true,
      ),
      onChanged: (t) =>
          onChanged(double.tryParse(t.trim().replaceAll(',', '.'))),
    );
  }
}

class _PerColorFields extends StatelessWidget {
  const _PerColorFields({
    required this.colors,
    required this.values,
    required this.suffix,
    required this.onChanged,
  });
  final List<String> colors;
  final Map<String, double> values;
  final String suffix;
  final VoidCallback onChanged;

  @override
  Widget build(BuildContext context) {
    return Column(
      children: [
        for (final c in colors)
          Padding(
            padding: const EdgeInsets.only(bottom: 8),
            child: _NumField(
              key: ValueKey('pc-$c'),
              label: c,
              initial: values[c],
              suffix: suffix,
              onChanged: (v) {
                if (v == null || v <= 0) {
                  values.remove(c);
                } else {
                  values[c] = v;
                }
                onChanged();
              },
            ),
          ),
      ],
    );
  }
}

class _SizeCard extends StatelessWidget {
  const _SizeCard({
    super.key,
    required this.draft,
    required this.colors,
    required this.perColorSuffix,
    required this.showWeight,
    required this.onRemove,
  });
  final VariantDraft draft;
  final List<String> colors;
  final String perColorSuffix;
  final bool showWeight;
  final VoidCallback onRemove;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 8),
      child: AdminCard(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Expanded(
                  child: TextFormField(
                    initialValue: draft.label,
                    decoration: const InputDecoration(
                      labelText: 'Tamaño (ej: 15 cm)',
                      isDense: true,
                    ),
                    onChanged: (t) => draft.label = t,
                  ),
                ),
                IconButton(
                  tooltip: 'Quitar',
                  icon: const Icon(
                    Icons.delete_outline_rounded,
                    color: Brand.danger,
                  ),
                  onPressed: onRemove,
                ),
              ],
            ),
            const SizedBox(height: 8),
            _NumField(
              label: 'Precio',
              initial: draft.price,
              suffix: r'$',
              onChanged: (v) => draft.price = v,
            ),
            if (showWeight) ...[
              const SizedBox(height: 8),
              _NumField(
                label: 'Peso (opcional)',
                initial: draft.weightGrams,
                suffix: 'g',
                onChanged: (v) => draft.weightGrams = v,
              ),
            ],
            if (colors.isNotEmpty) ...[
              const SizedBox(height: 10),
              Text(
                perColorSuffix == 'g'
                    ? 'Gramos por color'
                    : 'Precio por color (vacío = el del tamaño)',
                style: const TextStyle(
                  fontSize: 12.5,
                  fontWeight: FontWeight.w600,
                ),
              ),
              const SizedBox(height: 6),
              _PerColorFields(
                colors: colors,
                values: draft.perColor,
                suffix: perColorSuffix,
                onChanged: () {},
              ),
            ],
          ],
        ),
      ),
    );
  }
}

class _ComboCard extends StatelessWidget {
  const _ComboCard({
    super.key,
    required this.draft,
    required this.palette,
    required this.onChanged,
    required this.onRemove,
  });
  final VariantDraft draft;
  final List<ColorOption> palette;
  final VoidCallback onChanged;
  final VoidCallback onRemove;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 8),
      child: AdminCard(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Expanded(
                  child: Text(
                    draft.comboColors.isEmpty
                        ? 'Elegí 2 o más colores'
                        : draft.comboColors.join(' + '),
                    style: const TextStyle(fontWeight: FontWeight.w600),
                  ),
                ),
                IconButton(
                  tooltip: 'Quitar',
                  icon: const Icon(
                    Icons.delete_outline_rounded,
                    color: Brand.danger,
                  ),
                  onPressed: onRemove,
                ),
              ],
            ),
            _ColorChips(
              palette: palette,
              selected: draft.comboColors,
              onToggle: (n) {
                draft.comboColors.contains(n)
                    ? draft.comboColors.remove(n)
                    : draft.comboColors.add(n);
                onChanged();
              },
            ),
            const SizedBox(height: 10),
            _NumField(
              label: 'Precio',
              initial: draft.price,
              suffix: r'$',
              onChanged: (v) => draft.price = v,
            ),
            if (draft.comboColors.isNotEmpty) ...[
              const SizedBox(height: 10),
              const Text(
                'Gramos por color (opcional, para el stock)',
                style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w600),
              ),
              const SizedBox(height: 6),
              _PerColorFields(
                colors: draft.comboColors,
                values: draft.perColor,
                suffix: 'g',
                onChanged: () {},
              ),
            ],
          ],
        ),
      ),
    );
  }
}
