// Guía de "Qué hay de nuevo" del panel (pedido de Ale, 2026-12-21: "lo nuevo
// que se agrega siempre deja una guía para que cuando abran por primera vez
// sepan qué se agregó"). Se abre sola una vez por persona y teléfono.
//
// CADA VEZ que sale una versión con algo que el equipo va a notar: sumar una
// entrada ARRIBA de todo, con un `id` nuevo, y la misma en la web
// (src/features/novedades/releases.ts).

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../../../core/api/models.dart';
import '../../../core/providers.dart';
import '../../../core/theme/app_theme.dart';
import '../../../core/widgets/common.dart';
import '../../../core/widgets/modals.dart';
import '../saludos/anio_nuevo.dart';

class NovedadStep {
  const NovedadStep(this.icon, this.title, this.body, {this.module, this.action = 'ver'});
  final IconData icon;
  final String title;

  /// Qué es y cómo se usa, en pocas palabras.
  final String body;

  /// Solo se le muestra a quien tiene este permiso (null = a todos).
  final String? module;
  final String action;
}

class NovedadRelease {
  const NovedadRelease(this.id, this.steps);
  final String id;
  final List<NovedadStep> steps;
}

/// De la más nueva a la más vieja.
const novedades = [
  NovedadRelease('2026-12-29', [
    NovedadStep(
      Icons.shopping_bag_outlined,
      'Pedido de catálogo',
      '¿El cliente quiere algo que ya está publicado? En Consultas tocá «Pedido de catálogo», elegí el '
          'producto y poné el nombre del cliente. Queda el pedido en pendiente de pago, sin abrir una consulta.',
      module: 'pedidos',
      action: 'crear',
    ),
    NovedadStep(
      Icons.sell_outlined,
      'Parches al cargar una venta',
      'Si el producto lleva parches a elección, al agregarlo a la venta marcás dónde van y el precio se suma solo.',
      module: 'pedidos',
      action: 'crear',
    ),
    NovedadStep(
      Icons.tune_rounded,
      'Listas de precios de parches',
      'En el producto, en «Parches», elegís una lista (Chop, Porta latas…) y hasta cuántos parches lleva. '
          'Con «Administrar listas» cambiás el precio en un solo lugar y se actualiza en todos los productos que la usan.',
      module: 'productos',
      action: 'editar',
    ),
    NovedadStep(
      Icons.straighten_rounded,
      'Elegí el tamaño en la cotización',
      'Al cargar la cotización desde un producto con varios tamaños, ahora los ves ahí mismo y cambiás '
          'entre 1 litro y 1/2 litro sin volver a buscarlo. El tamaño queda escrito en Medidas.',
      module: 'consultas',
      action: 'editar',
    ),
  ]),
  NovedadRelease('2026-12-25', [
    NovedadStep(
      Icons.request_quote_outlined,
      'Cada producto con sus datos en la cotización',
      'Al agregar otro producto, ahora cargás su demora, sus medidas y su precio por cantidad. '
          'En el mensaje, cada dato sale con el nombre de su producto.',
      module: 'consultas',
      action: 'editar',
    ),
  ]),
  NovedadRelease('2026-12-21', [
    NovedadStep(
      Icons.share_rounded,
      'Reenviá los videos por WhatsApp',
      'En el chat de una consulta, tocá "Reenviar" debajo del video y elegí WhatsApp. Llega el video, no un link.',
      module: 'consultas',
    ),
    NovedadStep(
      Icons.inventory_2_outlined,
      'Pedidos archivados',
      'Los pedidos con más de 30 días sin confirmar el pago salen de la lista y quedan en Ventas → "Archivados". '
          'No se borra nada: si el cliente paga, confirmalo y vuelve solo.',
      module: 'pedidos',
    ),
    NovedadStep(
      Icons.alarm_rounded,
      'Recordatorios de demora',
      'Una vez por día, quien cotiza recibe un aviso y un correo si hay presupuestos sin responder o pedidos pagados '
          'sin terminar hace más de un día. Un pedido deja de contar cuando lo pasás a "Listo".',
      module: 'consultas',
      action: 'editar',
    ),
    NovedadStep(
      Icons.playlist_add_rounded,
      'Varios productos en una cotización',
      'Si el cliente pide más de una cosa, tocá "Agregar otro producto" debajo del precio. Sale un solo mensaje con '
          'todos los precios y el total.',
      module: 'consultas',
      action: 'editar',
    ),
    NovedadStep(
      Icons.priority_high_rounded,
      'La aclaración ahora se ve primero',
      'En la cotización, las aclaraciones van antes del precio y con signos de exclamación, para que el cliente no '
          'las pase por alto.',
      module: 'consultas',
    ),
    NovedadStep(
      Icons.notifications_active_rounded,
      'La campana se actualiza sola',
      'Los avisos nuevos aparecen en el momento, sin salir y volver a entrar.',
    ),
  ]),
];

/// Pasos para mostrar: todo lo posterior a la última guía vista. Quien nunca
/// vio ninguna recibe solo la última, no la historia entera.
List<NovedadStep> pendingNovedades(List<NovedadRelease> all, String? seenId, MeInfo me) {
  final seen = all.indexWhere((r) => r.id == seenId);
  return [
    for (final r in all.take(seen == -1 ? 1 : seen))
      for (final s in r.steps)
        if (s.module == null || me.can(s.module!, s.action)) s,
  ];
}

/// Abre la última guía otra vez (Más → "Qué hay de nuevo").
Future<void> openNovedades(BuildContext context, MeInfo me) => _show(context, pendingNovedades(novedades, null, me));

Future<void> _show(BuildContext context, List<NovedadStep> steps) => showAppSheet<void>(
      context,
      builder: (_) => _NovedadesSheet(steps),
    );

/// Envuelve el panel y abre la guía la primera vez que esta persona entra
/// después de una novedad.
class NovedadesGate extends ConsumerStatefulWidget {
  const NovedadesGate({super.key, required this.me, required this.child});
  final MeInfo me;
  final Widget child;

  @override
  ConsumerState<NovedadesGate> createState() => _NovedadesGateState();
}

class _NovedadesGateState extends ConsumerState<NovedadesGate> {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _maybeShow());
  }

  Future<void> _maybeShow() async {
    if (!mounted) return;
    final SharedPreferences prefs;
    try {
      prefs = ref.read(sharedPrefsProvider);
    } catch (_) {
      return; // sin dónde recordarlo, mejor no abrirla cada vez
    }
    // El 1 de enero, primero el saludo de Año Nuevo (una sola vez).
    await maybeShowAnioNuevo(context, prefs: prefs, userId: widget.me.id, fullName: widget.me.fullName);
    if (!mounted) return;
    final key = 'novedades_${widget.me.id}';
    final steps = pendingNovedades(novedades, prefs.getString(key), widget.me);
    if (steps.isEmpty) return;
    // Se marca al abrir: si cierran la app en el medio no vuelve a aparecer (y
    // queda siempre a mano en "Más").
    await prefs.setString(key, novedades.first.id);
    if (mounted) await _show(context, steps);
  }

  @override
  Widget build(BuildContext context) => widget.child;
}

class _NovedadesSheet extends StatefulWidget {
  const _NovedadesSheet(this.steps);
  final List<NovedadStep> steps;

  @override
  State<_NovedadesSheet> createState() => _NovedadesSheetState();
}

class _NovedadesSheetState extends State<_NovedadesSheet> {
  int _i = 0;

  @override
  Widget build(BuildContext context) {
    final c = context.hc;
    final step = widget.steps[_i];
    final last = _i == widget.steps.length - 1;
    return SheetBody(
      title: 'Qué hay de nuevo',
      subtitle: '${_i + 1} de ${widget.steps.length}',
      footer: Row(
        children: [
          if (_i > 0) ...[
            TextButton(onPressed: () => setState(() => _i--), child: const Text('Anterior')),
            const SizedBox(width: 8),
          ],
          Expanded(
            child: GoldButton(
              label: last ? 'Entendido' : 'Siguiente',
              onPressed: () => last ? Navigator.of(context).pop() : setState(() => _i++),
            ),
          ),
        ],
      ),
      children: [
        Icon(step.icon, size: 34, color: Brand.gold),
        const SizedBox(height: 10),
        Text(step.title, style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w700)),
        const SizedBox(height: 8),
        Text(step.body, style: TextStyle(fontSize: 14, height: 1.45, color: c.textDim)),
      ],
    );
  }
}
