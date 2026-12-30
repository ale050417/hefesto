import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/api/api_client.dart';
import '../../../core/providers.dart';
import '../../../core/widgets/photo_picker.dart';
import 'productos_models.dart';

// Sin reintentos automáticos: si falla, la pantalla muestra el error al
// instante con su botón "Reintentar" (en vez de quedar cargando con backoff).
Duration? _noRetry(int count, Object error) => null;

/// Tope de fotos por producto (el mismo de la web; el servidor lo verifica).
const maxProductImages = 5;

/// Llamadas a `/api/v1/admin/productos`. Cada una lanza [ApiException] con el
/// mensaje en castellano del servidor.
class ProductosRepo {
  ProductosRepo(this._api);
  final ApiClient _api;

  Future<AdminProductsPage> list(ProductsFilter f) async {
    final json = await _api.getJson('/admin/productos', query: {
      if (f.q.trim().isNotEmpty) 'q': f.q.trim(),
      if (f.status != 'all') 'status': f.status,
      'category': ?f.categoryId,
      if (f.featured) 'featured': 'true',
      if (f.onSale) 'onSale': 'true',
      if (f.noImages) 'noImages': 'true',
      'sort': f.sort,
      'page': 1,
      'pageSize': f.limit,
    });
    return AdminProductsPage.fromJson(json);
  }

  Future<AdminProductDetail> detail(String id) async {
    final json = await _api.getJson('/admin/productos/$id');
    return AdminProductDetail.fromJson(Map<String, dynamic>.from(json['product'] as Map));
  }

  Future<ProductOptions> options() async =>
      ProductOptions.fromJson(await _api.getJson('/admin/productos/opciones'));

  /// Alta básica: nace como borrador. Devuelve el id del producto nuevo.
  Future<String> create(Map<String, dynamic> body) async {
    final json = await _api.sendJson('POST', '/admin/productos', body: body);
    return '${json['id']}';
  }

  /// Edición parcial: solo se mandan los campos que cambiaron.
  Future<void> patch(String id, Map<String, dynamic> body) async {
    await _api.sendJson('PATCH', '/admin/productos/$id', body: body);
  }

  /// Reemplaza colores, tamaños y combinaciones (mismas reglas que la web).
  Future<void> saveVariants(String id, Map<String, dynamic> body) async {
    await _api.sendJson('PUT', '/admin/productos/$id/variantes', body: body);
  }

  /// Listas generales de precios de parches (`/admin/parches/listas`).
  Future<List<PatchList>> patchLists() async {
    final json = await _api.getJson('/admin/parches/listas');
    return [
      for (final m in (json['items'] as List? ?? const []).whereType<Map>())
        PatchList.fromJson(Map<String, dynamic>.from(m)),
    ];
  }

  /// Crea ([id] null) o cambia una lista. Devuelve a cuántos productos se les
  /// actualizó el precio de los parches.
  Future<int> savePatchList(String? id, String name, Map<String, double> prices) async {
    final body = {'name': name, 'prices': prices};
    final json = id == null
        ? await _api.sendJson('POST', '/admin/parches/listas', body: body)
        : await _api.sendJson('PATCH', '/admin/parches/listas/$id', body: body);
    final n = json['updatedProducts'];
    return n is num ? n.toInt() : 0;
  }

  Future<void> deletePatchList(String id) async {
    await _api.sendJson('DELETE', '/admin/parches/listas/$id');
  }

  Future<void> setFeatured(String id, bool value) => patch(id, {'isFeatured': value});

  /// Publicar (`published`) o archivar (`archived`).
  Future<void> setStatus(String id, ProductState status) async {
    await _api.sendJson('POST', '/admin/productos/$id/estado', body: {'status': status.api});
  }

  Future<void> delete(String id) async {
    await _api.sendJson('DELETE', '/admin/productos/$id');
  }

  Future<void> setPrimaryImage(String id, String imageId) async {
    await _api.sendJson('POST', '/admin/productos/$id/imagen-principal',
        body: {'imageId': imageId});
  }

  /// Sube UNA foto al producto (la primera queda como portada). [color]: a qué
  /// color corresponde, si corresponde a alguno. Devuelve el id de la foto.
  Future<String> addImage(String id, PickedPhoto photo, {String? color}) async {
    final json = await _api.uploadImage(
      '/admin/productos/$id/imagenes',
      bytes: photo.bytes,
      filename: photo.filename,
      fields: {if (color != null && color.trim().isNotEmpty) 'color': color.trim()},
    );
    return '${json['id'] ?? ''}';
  }

  /// Encuadre de una foto ("x% y%"): qué parte se ve cuando la tienda la recorta.
  Future<void> setImagePosition(String id, String imageId, String position) async {
    await _api.sendJson('PATCH', '/admin/productos/$id/imagenes/$imageId', body: {'position': position});
  }

  /// Orden de las fotos: [imageIds] con TODAS, en el orden en que se quieren ver.
  Future<void> reorderImages(String id, List<String> imageIds) async {
    await _api.sendJson('PUT', '/admin/productos/$id/imagenes/orden', body: {'ids': imageIds});
  }

  /// Borra una foto (si era la portada, pasa a serlo la siguiente).
  Future<void> deleteImage(String id, String imageId) async {
    await _api.sendJson('DELETE', '/admin/productos/$id/imagenes/$imageId');
  }
}

final productosRepoProvider =
    Provider<ProductosRepo>((ref) => ProductosRepo(ref.watch(apiClientProvider)));

final adminProductsProvider =
    FutureProvider.autoDispose.family<AdminProductsPage, ProductsFilter>(
  (ref, f) => ref.watch(productosRepoProvider).list(f),
  retry: _noRetry,
);

final adminProductProvider =
    FutureProvider.autoDispose.family<AdminProductDetail, String>(
  (ref, id) => ref.watch(productosRepoProvider).detail(id),
  retry: _noRetry,
);

/// Categorías (en orden de árbol) y materiales para los formularios.
final adminProductOptionsProvider = FutureProvider.autoDispose<ProductOptions>(
  (ref) => ref.watch(productosRepoProvider).options(),
  retry: _noRetry,
);

/// Tras crear, editar, publicar o borrar, todo lo que muestra productos queda
/// viejo (listado, ficha y la vidriera de la tienda): se vuelve a pedir.
void invalidateProducts(WidgetRef ref) {
  ref.invalidate(adminProductsProvider);
  ref.invalidate(adminProductProvider);
  ref.invalidate(homeProvider);
}

/// Listas generales de precios de parches (arreglo de Agustín, 2026-12-30).
final patchListsProvider = FutureProvider.autoDispose<List<PatchList>>(
  (ref) => ref.watch(productosRepoProvider).patchLists(),
  retry: _noRetry,
);
