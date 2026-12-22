import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../core/providers.dart';
import '../../core/theme/app_theme.dart';
import 'admin_modules.dart';
import 'admin_widgets.dart';
import 'notificaciones/notifications_api.dart';
import 'novedades/novedades.dart';

/// "Más": todos los módulos del panel, agrupados como en el menú de la web y
/// filtrados por los permisos de quien entró.
class AdminMoreScreen extends ConsumerWidget {
  const AdminMoreScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final c = context.hc;
    final me = ref.watch(meProvider).value;
    final unread = ref.watch(notificationsProvider.select((s) => s.unread));
    final visible = adminModules
        .where((m) => me == null || moduleVisible(m, me.can))
        .toList();
    final groups = <String>[];
    for (final m in visible) {
      if (!groups.contains(m.group)) groups.add(m.group);
    }

    return Scaffold(
      appBar: const AdminAppBar(title: 'Más'),
      body: ListView(
        padding: const EdgeInsets.fromLTRB(16, 0, 16, 28),
        children: [
          for (final g in groups) ...[
            AdminSectionTitle(g),
            AdminCard(
              padding: EdgeInsets.zero,
              child: Column(
                children: [
                  for (final (i, m) in visible.where((m) => m.group == g).indexed) ...[
                    if (i > 0) Divider(height: 1, indent: 66, color: c.border),
                    _ModuleTile(m),
                  ],
                ],
              ),
            ),
          ],
          if (visible.isEmpty)
            const Padding(
              padding: EdgeInsets.only(top: 40),
              child: AccessDenied(what: 'los módulos del panel'),
            ),
          const SizedBox(height: 22),
          // Para todo el equipo (no depende de un permiso): avisos y qué recibir.
          AdminCard(
            padding: EdgeInsets.zero,
            child: ListTile(
              leading: Icon(Icons.notifications_rounded, color: Brand.gold),
              title: const Text('Notificaciones', style: TextStyle(fontWeight: FontWeight.w600)),
              subtitle: Text(
                unread > 0 ? '$unread sin ver' : 'Avisos del panel y qué recibir',
                style: TextStyle(color: c.textDim, fontSize: 12),
              ),
              trailing: Icon(Icons.chevron_right_rounded, color: c.textFaint),
              onTap: () => context.push(notificationsRoute),
            ),
          ),
          if (me != null) ...[
            const SizedBox(height: 10),
            AdminCard(
              padding: EdgeInsets.zero,
              child: ListTile(
                leading: Icon(Icons.auto_awesome_rounded, color: Brand.gold),
                title: const Text('Qué hay de nuevo', style: TextStyle(fontWeight: FontWeight.w600)),
                subtitle: Text(
                  'Lo último que se agregó y cómo se usa',
                  style: TextStyle(color: c.textDim, fontSize: 12),
                ),
                trailing: Icon(Icons.chevron_right_rounded, color: c.textFaint),
                onTap: () => openNovedades(context, me),
              ),
            ),
          ],
          const SizedBox(height: 10),
          AdminCard(
            padding: EdgeInsets.zero,
            child: ListTile(
              leading: Icon(Icons.storefront_rounded, color: Brand.gold),
              title: const Text('Volver a la tienda', style: TextStyle(fontWeight: FontWeight.w600)),
              trailing: Icon(Icons.chevron_right_rounded, color: c.textFaint),
              onTap: () => context.go('/cuenta'),
            ),
          ),
        ],
      ),
    );
  }
}

class _ModuleTile extends StatelessWidget {
  const _ModuleTile(this.m);
  final AdminModuleInfo m;

  @override
  Widget build(BuildContext context) {
    final c = context.hc;
    return InkWell(
      // `go` si el módulo es una pestaña del panel (la cola), `push` si es una pantalla.
      onTap: () => m.route.startsWith('/admin/m/') ? context.push(m.route) : context.go(m.route),
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 13),
        child: Row(
          children: [
            Container(
              width: 38,
              height: 38,
              decoration: BoxDecoration(
                color: Brand.gold.withValues(alpha: 0.14),
                borderRadius: BorderRadius.circular(11),
              ),
              child: Icon(m.icon, size: 20, color: Brand.gold),
            ),
            const SizedBox(width: 14),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(m.title, style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 14.5)),
                  Text(m.subtitle, style: TextStyle(color: c.textDim, fontSize: 12)),
                ],
              ),
            ),
            Icon(Icons.chevron_right_rounded, color: c.textFaint),
          ],
        ),
      ),
    );
  }
}
