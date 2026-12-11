import 'package:flutter/material.dart';

import '../../../core/theme/app_theme.dart';
import '../../../core/widgets/modals.dart';
import 'ia_models.dart';

/// Barra de avance del saldo: dorada, y roja cuando ya casi no queda.
class IaSpendBar extends StatelessWidget {
  const IaSpendBar({super.key, required this.ratio, required this.label, this.danger = false, this.height = 6});

  /// 0–1: cuánto se gastó.
  final double ratio;

  /// Cómo lo lee un lector de pantalla ("Saldo gastado").
  final String label;
  final bool danger;
  final double height;

  @override
  Widget build(BuildContext context) {
    final c = context.hc;
    return Semantics(
      label: label,
      value: '${(ratio * 100).round()}%',
      child: ClipRRect(
        borderRadius: BorderRadius.circular(999),
        child: LinearProgressIndicator(
          value: ratio,
          minHeight: height,
          backgroundColor: c.surface3,
          color: danger ? Brand.danger : Brand.gold,
        ),
      ),
    );
  }
}

/// Qué decirle a quien no puede escribir (null si puede).
String? iaBlockedNotice({required bool configured, required IaBudget? budget}) {
  if (!configured) return 'El asistente todavía no está configurado en el servidor. Avisale a Ale.';
  if (budget == null) return 'Todavía no tenés saldo asignado para el asistente. Pedíselo a Ale.';
  if (budget.isOut) {
    return 'Te quedaste sin saldo. Se renueva el ${dayMonth(budget.renewsOn)}, o pedile a Ale que te recargue.';
  }
  return null;
}

/// El saldo en tres renglones: cuánto queda, la barra y cuándo renueva.
class IaBudgetSummary extends StatelessWidget {
  const IaBudgetSummary({super.key, required this.budget, this.big = false});
  final IaBudget budget;

  /// En la portada del asistente el número va grande.
  final bool big;

  @override
  Widget build(BuildContext context) {
    final c = context.hc;
    final b = budget;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      mainAxisSize: MainAxisSize.min,
      children: [
        Text.rich(
          TextSpan(
            style: TextStyle(fontSize: 13, color: c.textDim, height: 1.3),
            children: [
              const TextSpan(text: 'Te quedan '),
              TextSpan(
                text: formatUsd(b.availableUsd),
                style: TextStyle(fontSize: big ? 20 : 13, fontWeight: FontWeight.w800, color: c.text),
              ),
              TextSpan(text: ' · gastaste ${formatUsd(b.spentUsd)} de ${formatUsd(b.totalUsd)}'),
            ],
          ),
        ),
        SizedBox(height: big ? 10 : 7),
        IaSpendBar(ratio: b.spentRatio, label: 'Saldo gastado', danger: b.isOut, height: big ? 8 : 6),
        SizedBox(height: big ? 8 : 5),
        Text(
          b.isOut ? 'Sin saldo · se renueva el ${dayMonth(b.renewsOn)}' : 'Se renueva el ${dayMonth(b.renewsOn)}',
          style: TextStyle(fontSize: 11.5, color: b.isOut ? Brand.danger : c.textFaint),
        ),
      ],
    );
  }
}

/// Franja de arriba del chat: el saldo, o por qué no se puede escribir.
class IaBudgetStrip extends StatelessWidget {
  const IaBudgetStrip({super.key, required this.configured, required this.budget});
  final bool configured;
  final IaBudget? budget;

  @override
  Widget build(BuildContext context) {
    final c = context.hc;
    final b = budget;
    return Container(
      width: double.infinity,
      padding: const EdgeInsets.fromLTRB(14, 10, 14, 10),
      decoration: BoxDecoration(
        color: c.surface1,
        border: Border(bottom: BorderSide(color: c.border)),
      ),
      child: b == null || !configured
          ? Text(
              iaBlockedNotice(configured: configured, budget: b) ?? '',
              style: TextStyle(fontSize: 13, color: c.textDim, height: 1.35),
            )
          : IaBudgetSummary(budget: b),
    );
  }
}

/// Hoja "Modelo y esfuerzo". Devuelve lo elegido al tocar "Listo".
class IaSettingsSheet extends StatefulWidget {
  const IaSettingsSheet({super.key, required this.status, required this.model, required this.effort});
  final IaStatus status;
  final String model;
  final String effort;

  @override
  State<IaSettingsSheet> createState() => _IaSettingsSheetState();
}

class _IaSettingsSheetState extends State<IaSettingsSheet> {
  late String _model = widget.model;
  late String _effort = widget.effort;

  @override
  Widget build(BuildContext context) {
    final c = context.hc;
    final s = widget.status;
    return SheetBody(
      title: 'Modelo y esfuerzo',
      subtitle: 'Más esfuerzo piensa mejor, tarda más y gasta más saldo.',
      padding: const EdgeInsets.symmetric(horizontal: 16),
      footer: FilledButton(
        onPressed: () => Navigator.of(context).pop((model: _model, effort: _effort)),
        child: const Text('Listo'),
      ),
      children: [
        for (final m in s.models)
          ListTile(
            key: ValueKey('ia-model-${m.id}'),
            contentPadding: const EdgeInsets.symmetric(horizontal: 4),
            selected: m.id == _model,
            title: Text(m.label, style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 14.5)),
            subtitle: m.hint == null ? null : Text(m.hint!, style: TextStyle(fontSize: 12.5, color: c.textDim)),
            trailing: Icon(
              m.id == _model ? Icons.radio_button_checked_rounded : Icons.radio_button_off_rounded,
              color: m.id == _model ? Brand.gold : c.textFaint,
            ),
            onTap: () => setState(() => _model = m.id),
          ),
        const SizedBox(height: 10),
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: 4),
          child: Text('Esfuerzo', style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w700, color: c.textDim)),
        ),
        const SizedBox(height: 6),
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: 4),
          child: Wrap(
            spacing: 8,
            runSpacing: 4,
            children: [
              for (final e in s.efforts)
                ChoiceChip(
                  key: ValueKey('ia-effort-${e.id}'),
                  label: Text(e.label),
                  selected: e.id == _effort,
                  onSelected: (_) => setState(() => _effort = e.id),
                ),
            ],
          ),
        ),
        const SizedBox(height: 8),
      ],
    );
  }
}
