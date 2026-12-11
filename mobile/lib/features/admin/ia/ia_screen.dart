import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/api/api_client.dart';
import '../../../core/providers.dart';
import '../../../core/theme/app_theme.dart';
import '../../../core/widgets/common.dart';
import '../admin_widgets.dart';
import '../filamentos/shared_widgets.dart';
import 'ia_api.dart';
import 'ia_chat_screen.dart';
import 'ia_models.dart';
import 'ia_team_screen.dart';
import 'ia_widgets.dart';

/// Asistente IA (pedido de Agustín, 2026-12-11: "agregar el asistente de IA en
/// móvil"): el mismo Claude con saldo del panel web. Acá se ve el saldo, se
/// arranca una conversación y quedan las guardadas. No depende de un permiso:
/// lo ve todo el equipo, y quien no tiene saldo asignado ve el aviso.
class AdminIaScreen extends ConsumerWidget {
  const AdminIaScreen({super.key});

  Future<void> _openChat(BuildContext context, IaStatus status, {IaChatSummary? chat}) async {
    final container = ProviderScope.containerOf(context, listen: false);
    await Navigator.of(context).push<void>(
      MaterialPageRoute(
        builder: (_) => IaChatScreen(status: status, chatId: chat?.id, title: chat?.title),
      ),
    );
    // Al volver: el saldo bajó y puede haber una conversación nueva.
    invalidateIa(container);
  }

  Future<void> _delete(BuildContext context, WidgetRef ref, IaChatSummary chat) async {
    final container = ProviderScope.containerOf(context, listen: false);
    final messenger = ScaffoldMessenger.of(context);
    final api = ref.read(iaApiProvider);
    final ok = await confirmDialog(
      context,
      title: '¿Eliminar la conversación?',
      message: '"${chat.title}" se borra con sus archivos y no se puede recuperar. Lo que ya gastaste no cambia.',
      confirmLabel: 'Eliminar',
      destructive: true,
    );
    if (!ok) return;
    String message;
    try {
      await api.deleteChat(chat.id);
      message = 'Conversación eliminada';
    } catch (e) {
      message = e is ApiException ? e.message : 'No pudimos eliminarla. Probá de nuevo.';
    }
    invalidateIa(container);
    messenger
      ..hideCurrentSnackBar()
      ..showSnackBar(SnackBar(content: Text(message)));
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final me = ref.watch(meProvider).value;
    if (me != null && !me.isStaff) {
      return Scaffold(
        appBar: AppBar(title: const Text('Asistente IA')),
        body: const AccessDenied(what: 'el asistente'),
      );
    }
    final status = ref.watch(iaStatusProvider);
    final data = status.value;
    return Scaffold(
      appBar: AppBar(title: const Text('Asistente IA')),
      body: SafeArea(
        top: false,
        child: data != null
            ? RefreshIndicator(
                color: Brand.gold,
                onRefresh: () => ref.refresh(iaStatusProvider.future).then((_) {}, onError: (_) {}),
                child: _body(context, ref, data),
              )
            : status.hasError
                ? ErrorView(
                    message: status.error is ApiException
                        ? (status.error as ApiException).message
                        : 'No pudimos abrir el asistente.',
                    onRetry: () => ref.invalidate(iaStatusProvider),
                  )
                : const ListSkeleton(rows: 5, height: 72),
      ),
    );
  }

  Widget _body(BuildContext context, WidgetRef ref, IaStatus s) {
    final c = context.hc;
    final blocked = iaBlockedNotice(configured: s.configured, budget: s.budget);
    return ListView(
      physics: const AlwaysScrollableScrollPhysics(),
      padding: const EdgeInsets.fromLTRB(16, 8, 16, 28),
      children: [
        AdminCard(
          accent: blocked == null ? null : (s.budget?.isOut ?? false ? Brand.danger : Brand.warning),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              if (s.budget != null && s.configured) IaBudgetSummary(budget: s.budget!, big: true),
              if (blocked != null && (s.budget == null || !s.configured))
                Text(blocked, style: TextStyle(fontSize: 13.5, color: c.text, height: 1.4)),
            ],
          ),
        ),
        const SizedBox(height: 14),
        GoldButton(
          label: 'Conversación nueva',
          icon: Icons.add_comment_rounded,
          onPressed: () => _openChat(context, s),
        ),
        const SizedBox(height: 6),
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: 4),
          child: Text(
            'Preguntale lo que quieras, pedile archivos o que busque en la web.',
            style: TextStyle(fontSize: 12.5, color: c.textDim, height: 1.35),
          ),
        ),
        if (s.isOwner) ...[
          const SizedBox(height: 14),
          AdminCard(
            padding: EdgeInsets.zero,
            child: ListTile(
              leading: Icon(Icons.account_balance_wallet_rounded, color: Brand.gold),
              title: const Text('Saldos del equipo', style: TextStyle(fontWeight: FontWeight.w600)),
              subtitle: Text(
                'Cuánto tiene cada persona y tu total de API',
                style: TextStyle(color: c.textDim, fontSize: 12),
              ),
              trailing: Icon(Icons.chevron_right_rounded, color: c.textFaint),
              onTap: () => Navigator.of(context).push<void>(
                MaterialPageRoute(builder: (_) => const IaTeamScreen()),
              ),
            ),
          ),
        ],
        const AdminSectionTitle('Tus conversaciones'),
        if (s.chats.isEmpty)
          Padding(
            padding: const EdgeInsets.fromLTRB(4, 4, 4, 0),
            child: Text(
              'Tus conversaciones van a quedar guardadas acá.',
              style: TextStyle(fontSize: 13, color: c.textDim),
            ),
          )
        else
          AdminCard(
            padding: EdgeInsets.zero,
            child: Column(
              children: [
                for (final (i, chat) in s.chats.indexed) ...[
                  if (i > 0) Divider(height: 1, indent: 16, color: c.border),
                  ListTile(
                    key: ValueKey('ia-chat-${chat.id}'),
                    contentPadding: const EdgeInsets.only(left: 16, right: 4),
                    title: Text(
                      chat.title,
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                      style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 14),
                    ),
                    subtitle: chat.updatedAt == null
                        ? null
                        : Text(
                            formatDateTime(chat.updatedAt!),
                            style: TextStyle(fontSize: 12, color: c.textFaint),
                          ),
                    trailing: IconButton(
                      tooltip: 'Eliminar "${chat.title}"',
                      icon: Icon(Icons.delete_outline_rounded, color: c.textDim),
                      onPressed: () => _delete(context, ref, chat),
                    ),
                    onTap: () => _openChat(context, s, chat: chat),
                  ),
                ],
              ],
            ),
          ),
      ],
    );
  }
}
