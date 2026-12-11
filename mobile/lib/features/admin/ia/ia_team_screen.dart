import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/api/api_client.dart';
import '../../../core/theme/app_theme.dart';
import '../../../core/widgets/common.dart';
import '../../../core/widgets/modals.dart';
import '../admin_widgets.dart';
import '../filamentos/shared_widgets.dart';
import 'ia_api.dart';
import 'ia_models.dart';
import 'ia_widgets.dart';

/// Lo que dice el campo del día de renovación; null si no va del 1 al 28.
int? parseRenewalDay(String text) {
  final day = int.tryParse(text.trim());
  return day == null || day < 1 || day > 28 ? null : day;
}

/// Saldos del equipo en el Asistente IA (solo el dueño): el total de API del
/// mes, cuánto gastó cada persona y cuánto tiene asignado cada una. Lo mismo
/// que se ve debajo del chat en el panel web.
class IaTeamScreen extends ConsumerWidget {
  const IaTeamScreen({super.key});

  Future<void> _sheet(BuildContext context, Widget sheet) async {
    final container = ProviderScope.containerOf(context, listen: false);
    final messenger = ScaffoldMessenger.of(context);
    final notice = await showAppSheet<String>(context, builder: (_) => sheet);
    if (notice == null) return;
    container.invalidate(iaTeamProvider);
    invalidateIa(container); // si el dueño cambió su propio saldo
    messenger
      ..hideCurrentSnackBar()
      ..showSnackBar(SnackBar(content: Text(notice)));
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final team = ref.watch(iaTeamProvider);
    final data = team.value;
    final error = team.error;
    return Scaffold(
      appBar: AppBar(title: const Text('Saldos del equipo')),
      body: SafeArea(
        top: false,
        child: data != null
            ? RefreshIndicator(
                color: Brand.gold,
                onRefresh: () => ref.refresh(iaTeamProvider.future).then((_) {}, onError: (_) {}),
                child: _body(context, data),
              )
            : error != null
                ? (error is ApiException && error.code == 'forbidden'
                    ? const AccessDenied(what: 'los saldos del equipo')
                    : ErrorView(
                        message: error is ApiException ? error.message : 'No pudimos traer los saldos.',
                        onRetry: () => ref.invalidate(iaTeamProvider),
                      ))
                : const ListSkeleton(rows: 4, height: 84),
      ),
    );
  }

  Widget _body(BuildContext context, IaTeam team) {
    final c = context.hc;
    final api = team.api;
    return ListView(
      physics: const AlwaysScrollableScrollPhysics(),
      padding: const EdgeInsets.fromLTRB(16, 8, 16, 28),
      children: [
        AdminCard(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  const Expanded(
                    child: Text('Tu API este mes', style: TextStyle(fontWeight: FontWeight.w700, fontSize: 15)),
                  ),
                  if (api.renewsOn.isNotEmpty)
                    Text(
                      'Se renueva el ${dayMonth(api.renewsOn)}',
                      style: TextStyle(fontSize: 12, color: c.textDim),
                    ),
                ],
              ),
              const SizedBox(height: 10),
              Text(
                formatUsd(api.leftUsd),
                style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w800),
              ),
              const SizedBox(height: 2),
              Text(
                'te quedan de ${formatUsd(api.totalUsd)} · el equipo gastó ${formatUsd(api.spentUsd)} en el asistente',
                style: TextStyle(fontSize: 13, color: c.textDim, height: 1.35),
              ),
              const SizedBox(height: 10),
              IaSpendBar(
                ratio: api.spentRatio,
                label: 'API gastada este mes',
                danger: api.spentRatio >= 0.9,
                height: 8,
              ),
              if (api.byPerson.isNotEmpty) ...[
                const SizedBox(height: 12),
                for (final p in api.byPerson)
                  Padding(
                    padding: const EdgeInsets.symmetric(vertical: 2),
                    child: Row(
                      children: [
                        Expanded(
                          child: Text(
                            p.name,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: TextStyle(fontSize: 13, color: c.textDim),
                          ),
                        ),
                        const SizedBox(width: 12),
                        Text(formatUsd(p.spentUsd), style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w600)),
                      ],
                    ),
                  ),
              ],
              const SizedBox(height: 12),
              Text(
                'El total lo cargás vos; lo gastado es lo que midió el panel '
                '(la factura exacta está en la consola de Anthropic).',
                style: TextStyle(fontSize: 12, color: c.textFaint, height: 1.35),
              ),
              const SizedBox(height: 10),
              OutlinedButton.icon(
                onPressed: () => _sheet(context, IaApiTotalSheet(api: api)),
                icon: const Icon(Icons.edit_rounded, size: 18),
                label: const Text('Cambiar total o día'),
              ),
            ],
          ),
        ),
        const AdminSectionTitle('Saldo de cada persona'),
        if (team.staff.isEmpty)
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 4),
            child: Text('Todavía no hay nadie en el equipo.', style: TextStyle(fontSize: 13, color: c.textDim)),
          ),
        for (final row in team.staff) ...[
          _StaffCard(row: row, onTap: () => _sheet(context, IaBudgetSheet(row: row))),
          const SizedBox(height: 10),
        ],
      ],
    );
  }
}

class _StaffCard extends StatelessWidget {
  const _StaffCard({required this.row, required this.onTap});
  final IaStaffBudget row;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final c = context.hc;
    final s = row.status;
    return AdminCard(
      key: ValueKey('ia-staff-${row.id}'),
      padding: const EdgeInsets.fromLTRB(16, 14, 10, 14),
      onTap: onTap,
      child: Row(
        children: [
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  row.name,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 14.5),
                ),
                const SizedBox(height: 3),
                if (s == null)
                  Text('Sin saldo asignado', style: TextStyle(fontSize: 12.5, color: c.textDim))
                else ...[
                  Text(
                    'Le quedan ${formatUsd(s.availableUsd)} de ${formatUsd(s.totalUsd)} · gastó ${formatUsd(s.spentUsd)}',
                    style: TextStyle(fontSize: 12.5, color: c.textDim, height: 1.35),
                  ),
                  const SizedBox(height: 7),
                  IaSpendBar(ratio: s.spentRatio, label: 'Saldo gastado por ${row.name}', danger: s.isOut),
                  const SizedBox(height: 5),
                  Text(
                    [
                      'Se renueva el ${dayMonth(s.renewsOn)}',
                      if (s.topupUsd > 0) 'incluye ${formatUsd(s.topupUsd)} de recarga',
                    ].join(' · '),
                    style: TextStyle(fontSize: 11.5, color: c.textFaint),
                  ),
                ],
              ],
            ),
          ),
          const SizedBox(width: 6),
          Icon(Icons.chevron_right_rounded, color: c.textFaint),
        ],
      ),
    );
  }
}

InputDecoration _usdField(String label, {String? hint}) =>
    InputDecoration(labelText: label, hintText: hint, prefixText: 'US\$ ');

const _money = TextInputType.numberWithOptions(decimal: true);

/// Hoja del saldo de UNA persona: cuánto por mes y qué día renueva, recargar
/// lo que queda del mes, o sacarle el acceso. Al terminar se cierra devolviendo
/// el aviso para mostrar.
class IaBudgetSheet extends ConsumerStatefulWidget {
  const IaBudgetSheet({super.key, required this.row});
  final IaStaffBudget row;

  @override
  ConsumerState<IaBudgetSheet> createState() => _IaBudgetSheetState();
}

class _IaBudgetSheetState extends ConsumerState<IaBudgetSheet> {
  late final _limit = TextEditingController(
    text: widget.row.status == null ? '' : _plain(widget.row.status!.limitUsd),
  );
  late final _day = TextEditingController(text: '${widget.row.renewalDay ?? 1}');
  final _topup = TextEditingController();
  bool _busy = false;
  String? _error;

  IaStaffBudget get _row => widget.row;

  static String _plain(double n) => n == n.roundToDouble() ? '${n.round()}' : n.toStringAsFixed(2).replaceAll('.', ',');

  @override
  void dispose() {
    _limit.dispose();
    _day.dispose();
    _topup.dispose();
    super.dispose();
  }

  /// Corre [action]; si sale bien cierra la hoja con [notice], si no muestra
  /// el motivo acá mismo (un aviso flotante quedaría tapado por la hoja).
  Future<void> _run(Future<void> Function(IaApi api) action, String notice) async {
    if (_busy) return;
    FocusManager.instance.primaryFocus?.unfocus();
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await action(ref.read(iaApiProvider));
      if (mounted) popIfCurrent(context, notice);
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _busy = false;
        _error = e is ApiException ? e.message : 'No pudimos guardar el cambio. Probá de nuevo.';
      });
    }
  }

  void _save() {
    final limit = parseUsd(_limit.text);
    final day = parseRenewalDay(_day.text);
    if (limit == null || limit < 0 || limit > 1000) {
      setState(() => _error = 'Poné cuántos dólares por mes le das (hasta 1000).');
      return;
    }
    if (day == null) {
      setState(() => _error = 'El día de renovación va del 1 al 28.');
      return;
    }
    _run(
      (api) => api.saveBudget(_row.id, limitUsd: limit, renewalDay: day),
      'Saldo de ${_row.name} guardado.',
    );
  }

  void _recharge() {
    final amount = parseUsd(_topup.text);
    if (amount == null || amount <= 0 || amount > 1000) {
      setState(() => _error = 'Poné cuánto querés recargar (hasta 1000).');
      return;
    }
    _run((api) => api.topup(_row.id, amount), 'Le sumaste ${formatUsd(amount)} a ${_row.name}.');
  }

  Future<void> _remove() async {
    final ok = await confirmDialog(
      context,
      title: '¿Quitarle el acceso?',
      message: '${_row.name} no va a poder usar el asistente. Sus conversaciones y lo gastado quedan guardados.',
      confirmLabel: 'Quitar acceso',
      destructive: true,
    );
    if (!ok || !mounted) return;
    await _run((api) => api.removeBudget(_row.id), '${_row.name} ya no tiene acceso al asistente.');
  }

  @override
  Widget build(BuildContext context) {
    final c = context.hc;
    final has = _row.status != null;
    return SheetBody(
      title: _row.name,
      subtitle: has
          ? 'Le quedan ${formatUsd(_row.status!.availableUsd)} este mes.'
          : 'Todavía no tiene saldo: asignale uno para que pueda usar el asistente.',
      footer: GoldButton(
        label: has ? 'Guardar saldo' : 'Asignar saldo',
        loading: _busy,
        onPressed: _busy ? null : _save,
      ),
      children: [
        if (_error != null) ...[
          InlineError(_error!),
          const SizedBox(height: 12),
        ],
        Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Expanded(
              flex: 3,
              child: TextField(
                key: const Key('ia-budget-limit'),
                controller: _limit,
                enabled: !_busy,
                keyboardType: _money,
                decoration: _usdField('Saldo por mes', hint: '50'),
              ),
            ),
            const SizedBox(width: 10),
            Expanded(
              flex: 2,
              child: TextField(
                key: const Key('ia-budget-day'),
                controller: _day,
                enabled: !_busy,
                keyboardType: TextInputType.number,
                decoration: const InputDecoration(labelText: 'Día (1 a 28)', hintText: '1'),
              ),
            ),
          ],
        ),
        if (has) ...[
          const SizedBox(height: 20),
          const SectionLabel('Recargar este mes'),
          const SizedBox(height: 6),
          Text(
            'Suma saldo extra hasta la próxima renovación.',
            style: TextStyle(fontSize: 12.5, color: c.textDim),
          ),
          const SizedBox(height: 10),
          Row(
            crossAxisAlignment: CrossAxisAlignment.center,
            children: [
              Expanded(
                child: TextField(
                  key: const Key('ia-budget-topup'),
                  controller: _topup,
                  enabled: !_busy,
                  keyboardType: _money,
                  decoration: _usdField('Recarga', hint: '10'),
                ),
              ),
              const SizedBox(width: 10),
              OutlinedButton(onPressed: _busy ? null : _recharge, child: const Text('Recargar')),
            ],
          ),
          const SizedBox(height: 14),
          Align(
            alignment: Alignment.centerLeft,
            child: TextButton.icon(
              onPressed: _busy ? null : _remove,
              style: TextButton.styleFrom(foregroundColor: Brand.danger),
              icon: const Icon(Icons.block_rounded, size: 18),
              label: const Text('Quitar acceso'),
            ),
          ),
        ],
        const SizedBox(height: 4),
      ],
    );
  }
}

/// Hoja del total de API del dueño: cuántos dólares tiene por mes y qué día
/// se le renueva.
class IaApiTotalSheet extends ConsumerStatefulWidget {
  const IaApiTotalSheet({super.key, required this.api});
  final IaApiTotal api;

  @override
  ConsumerState<IaApiTotalSheet> createState() => _IaApiTotalSheetState();
}

class _IaApiTotalSheetState extends ConsumerState<IaApiTotalSheet> {
  late final _total = TextEditingController(text: _IaBudgetSheetState._plain(widget.api.totalUsd));
  late final _day = TextEditingController(text: '${widget.api.renewalDay}');
  bool _busy = false;
  String? _error;

  @override
  void dispose() {
    _total.dispose();
    _day.dispose();
    super.dispose();
  }

  Future<void> _save() async {
    if (_busy) return;
    final total = parseUsd(_total.text);
    final day = parseRenewalDay(_day.text);
    if (total == null || total < 0 || total > 100000) {
      setState(() => _error = 'Poné cuántos dólares de API tenés por mes.');
      return;
    }
    if (day == null) {
      setState(() => _error = 'El día de renovación va del 1 al 28.');
      return;
    }
    FocusManager.instance.primaryFocus?.unfocus();
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await ref.read(iaApiProvider).saveApiTotal(totalUsd: total, renewalDay: day);
      if (mounted) popIfCurrent(context, 'Total de API guardado.');
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _busy = false;
        _error = e is ApiException ? e.message : 'No pudimos guardar el cambio. Probá de nuevo.';
      });
    }
  }

  @override
  Widget build(BuildContext context) => SheetBody(
        title: 'Tu API del mes',
        subtitle: 'El total que tenés para repartir y el día en que se te renueva.',
        footer: GoldButton(label: 'Guardar', loading: _busy, onPressed: _busy ? null : _save),
        children: [
          if (_error != null) ...[
            InlineError(_error!),
            const SizedBox(height: 12),
          ],
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Expanded(
                flex: 3,
                child: TextField(
                  key: const Key('ia-api-total'),
                  controller: _total,
                  enabled: !_busy,
                  keyboardType: _money,
                  decoration: _usdField('Total por mes', hint: '100'),
                ),
              ),
              const SizedBox(width: 10),
              Expanded(
                flex: 2,
                child: TextField(
                  key: const Key('ia-api-day'),
                  controller: _day,
                  enabled: !_busy,
                  keyboardType: TextInputType.number,
                  decoration: const InputDecoration(labelText: 'Día (1 a 28)', hintText: '1'),
                ),
              ),
            ],
          ),
          const SizedBox(height: 4),
        ],
      );
}
