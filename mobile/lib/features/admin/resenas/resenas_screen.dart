import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/api/api_client.dart';
import '../../../core/format.dart';
import '../../../core/providers.dart';
import '../../../core/theme/app_theme.dart';
import '../../../core/widgets/common.dart';
import '../admin_module.dart';
import '../admin_widgets.dart';
import '../productos/catalogo_ui.dart';

/// Una reseña de un cliente.
class Review {
  Review({
    required this.id,
    required this.productName,
    required this.authorName,
    required this.rating,
    required this.comment,
    required this.isApproved,
    required this.createdAt,
  });
  final String id;
  final String? productName;
  final String authorName;
  final int rating;
  final String? comment;
  final bool isApproved;
  final DateTime? createdAt;

  factory Review.fromJson(Map<String, dynamic> j) => Review(
    id: '${j['id']}',
    productName: j['productName'] as String?,
    authorName: (j['authorName'] as String?) ?? 'Cliente',
    rating: (j['rating'] as num?)?.toInt() ?? 0,
    comment: j['comment'] as String?,
    isApproved: j['isApproved'] == true,
    createdAt: DateTime.tryParse('${j['createdAt']}')?.toLocal(),
  );
}

final reviewsProvider = FutureProvider.autoDispose<List<Review>>((ref) async {
  final json = await ref.watch(apiClientProvider).getJson('/admin/resenas');
  return ((json['items'] as List?) ?? const [])
      .map((e) => Review.fromJson(Map<String, dynamic>.from(e as Map)))
      .toList();
});

/// Reseñas: aprobar, ocultar o eliminar lo que dejan los clientes (igual que
/// /admin/resenas en la web; pedido de Ale 2026-12-13).
class AdminResenasScreen extends ConsumerWidget {
  const AdminResenasScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final data = ref.watch(reviewsProvider);
    return AdminModuleScaffold(
      title: 'Reseñas',
      permission: 'resenas',
      what: 'las reseñas',
      actions: [
        IconButton(
          tooltip: 'Actualizar',
          icon: const Icon(Icons.refresh_rounded),
          onPressed: () => ref.invalidate(reviewsProvider),
        ),
      ],
      body: data.when(
        loading: () => const ListSkeleton(rows: 4, height: 120),
        error: (e, _) => ErrorView(
          message: '$e',
          onRetry: () => ref.invalidate(reviewsProvider),
        ),
        data: (items) => items.isEmpty
            ? const EmptyView(
                icon: Icons.reviews_outlined,
                title: 'Todavía no hay reseñas',
                subtitle:
                    'Cuando un cliente deje una, la aprobás acá y se ve en la ficha del producto.',
              )
            : RefreshIndicator(
                onRefresh: () async {
                  ref.invalidate(reviewsProvider);
                  try {
                    await ref.read(reviewsProvider.future);
                  } catch (_) {}
                },
                child: ListView(
                  padding: const EdgeInsets.fromLTRB(16, 8, 16, 32),
                  children: [
                    Padding(
                      padding: const EdgeInsets.only(bottom: 8),
                      child: Text(
                        '${items.where((r) => !r.isApproved).length} pendientes de aprobación',
                      ),
                    ),
                    for (final r in items) _ReviewCard(review: r),
                  ],
                ),
              ),
      ),
    );
  }
}

class _ReviewCard extends ConsumerStatefulWidget {
  const _ReviewCard({required this.review});
  final Review review;

  @override
  ConsumerState<_ReviewCard> createState() => _ReviewCardState();
}

class _ReviewCardState extends ConsumerState<_ReviewCard> {
  bool _busy = false;

  Future<void> _run(
    Future<void> Function(ApiClient api) call,
    String done,
  ) async {
    setState(() => _busy = true);
    try {
      await call(ref.read(apiClientProvider));
      ref.invalidate(reviewsProvider);
      if (mounted) showSnack(context, done);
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
    final r = widget.review;
    final me = ref.watch(meProvider).value;
    final canEdit = me?.can('resenas', 'editar') ?? false;
    final canDelete = me?.can('resenas', 'eliminar') ?? false;
    final c = context.hc;
    return Padding(
      padding: const EdgeInsets.only(bottom: 10),
      child: AdminCard(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Expanded(
                  child: Text(
                    r.authorName,
                    style: const TextStyle(fontWeight: FontWeight.w700),
                  ),
                ),
                for (var i = 0; i < 5; i++)
                  Icon(
                    i < r.rating
                        ? Icons.star_rounded
                        : Icons.star_outline_rounded,
                    size: 16,
                    color: Brand.gold,
                  ),
              ],
            ),
            const SizedBox(height: 2),
            Text(
              [
                r.productName ?? 'Producto borrado',
                if (r.createdAt != null) formatShortDate(r.createdAt!),
              ].join(' · '),
              style: TextStyle(fontSize: 12, color: c.textFaint),
            ),
            if (r.comment != null && r.comment!.trim().isNotEmpty) ...[
              const SizedBox(height: 8),
              Text(
                '"${r.comment!.trim()}"',
                style: TextStyle(color: c.textDim, height: 1.4),
              ),
            ],
            const SizedBox(height: 10),
            Wrap(
              spacing: 8,
              runSpacing: 6,
              crossAxisAlignment: WrapCrossAlignment.center,
              children: [
                InfoPill(
                  label: r.isApproved ? 'Publicada' : 'Pendiente',
                  color: r.isApproved ? Brand.success : Brand.warning,
                ),
                if (canEdit)
                  OutlinedButton(
                    onPressed: _busy
                        ? null
                        : () => _run(
                            (api) => api.sendJson(
                              'PATCH',
                              '/admin/resenas/${r.id}',
                              body: {'approved': !r.isApproved},
                            ),
                            r.isApproved ? 'Reseña oculta' : 'Reseña aprobada',
                          ),
                    child: Text(r.isApproved ? 'Ocultar' : 'Aprobar'),
                  ),
                if (canDelete)
                  TextButton(
                    style: TextButton.styleFrom(foregroundColor: Brand.danger),
                    onPressed: _busy
                        ? null
                        : () async {
                            final ok = await confirmDialog(
                              context,
                              title: '¿Eliminar la reseña de ${r.authorName}?',
                              message: 'No se puede deshacer.',
                              confirmLabel: 'Eliminar',
                              destructive: true,
                            );
                            if (ok) {
                              await _run(
                                (api) => api.sendJson(
                                  'DELETE',
                                  '/admin/resenas/${r.id}',
                                ),
                                'Reseña eliminada',
                              );
                            }
                          },
                    child: const Text('Eliminar'),
                  ),
              ],
            ),
          ],
        ),
      ),
    );
  }
}
