import 'dart:convert';
import 'dart:typed_data';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/api/api_client.dart';
import '../../../core/providers.dart';
import '../../../core/widgets/common.dart';
import '../../../core/widgets/photo_picker.dart';
import '../admin_widgets.dart';
import 'catalogo_ui.dart';
import 'productos_models.dart';
import 'productos_providers.dart';

/// Data URL ("data:image/png;base64,…") → bytes y extensión. Null si no es una imagen.
({Uint8List bytes, String ext})? decodeDataUrl(String url) {
  final m = RegExp(
    r'^data:image/(png|jpeg|jpg|webp);base64,(.+)$',
  ).firstMatch(url);
  if (m == null) return null;
  try {
    final ext = m.group(1) == 'jpeg' ? 'jpg' : m.group(1)!;
    return (bytes: base64Decode(m.group(2)!), ext: ext);
  } catch (_) {
    return null;
  }
}

/// Foto de producto con IA desde la app (pedido de Ale 2026-12-13: la app y la
/// web de la mano). Mismo generador que "Generar con IA" de la web: se saca o
/// elige una foto de la pieza, se genera y, si gusta, se suma a las fotos.
class AdminProductAiPhotoScreen extends ConsumerStatefulWidget {
  const AdminProductAiPhotoScreen({super.key, required this.product});
  final AdminProductDetail product;

  @override
  ConsumerState<AdminProductAiPhotoScreen> createState() => _State();
}

class _State extends ConsumerState<AdminProductAiPhotoScreen> {
  PickedPhoto? _source;
  final _scene = TextEditingController();
  String? _engine;
  List<({String id, String label})> _engines = const [];
  ({Uint8List bytes, String ext})? _result;
  bool _busy = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    _loadEngines();
  }

  @override
  void dispose() {
    _scene.dispose();
    super.dispose();
  }

  Future<void> _loadEngines() async {
    try {
      final j = await ref
          .read(apiClientProvider)
          .getJson('/admin/productos/foto-ia');
      final list = ((j['engines'] as List?) ?? const [])
          .map((e) => Map<String, dynamic>.from(e as Map))
          .map((e) => (id: '${e['id']}', label: '${e['label'] ?? e['id']}'))
          .toList();
      if (!mounted) return;
      setState(() {
        _engines = list;
        _engine = j['defaultEngine'] as String?;
        if (list.isEmpty) {
          _error = 'La foto con IA no está configurada en el servidor.';
        }
      });
    } on ApiException catch (e) {
      if (mounted) setState(() => _error = e.message);
    } catch (_) {}
  }

  Future<void> _pick({required bool camera}) async {
    try {
      final src = ref.read(photoSourceProvider);
      final p = camera ? await src.fromCamera() : await src.oneFromGallery();
      if (p != null && mounted) {
        setState(() {
          _source = p;
          _result = null;
          _error = null;
        });
      }
    } catch (_) {
      if (mounted) {
        setState(
          () => _error =
              'No pudimos abrir la cámara o las fotos. Revisá el permiso en los ajustes.',
        );
      }
    }
  }

  Future<void> _generate() async {
    final src = _source;
    if (src == null || _busy) return;
    final p = widget.product;
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final lower = src.filename.toLowerCase();
      final type = lower.endsWith('.png')
          ? 'image/png'
          : (lower.endsWith('.webp') ? 'image/webp' : 'image/jpeg');
      final j = await ref
          .read(apiClientProvider)
          .uploadFile(
            '/admin/productos/foto-ia',
            bytes: src.bytes,
            filename: src.filename,
            contentType: type,
            field: 'image',
            fields: {
              'name': p.name,
              if (p.categoryName != null) 'category': p.categoryName!,
              'colors': jsonEncode(p.colors),
              if ((p.description ?? '').isNotEmpty)
                'description': p.description!,
              if (_scene.text.trim().isNotEmpty) 'scene': _scene.text.trim(),
              'engine': ?_engine,
            },
          );
      final img = decodeDataUrl('${j['image']}');
      if (!mounted) return;
      setState(() {
        _result = img;
        if (img == null) {
          _error = 'La foto generada llegó vacía. Probá de nuevo.';
        }
      });
    } on ApiException catch (e) {
      if (mounted) setState(() => _error = e.message);
    } catch (_) {
      if (mounted) {
        setState(() => _error = 'No pudimos generar la foto. Probá de nuevo.');
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _addToProduct() async {
    final r = _result;
    if (r == null || _busy) return;
    if (widget.product.images.length >= maxProductImages) {
      setState(
        () => _error =
            'El producto ya tiene $maxProductImages fotos. Borrá una para sumar esta.',
      );
      return;
    }
    setState(() => _busy = true);
    try {
      await ref
          .read(productosRepoProvider)
          .addImage(
            widget.product.id,
            PickedPhoto(bytes: r.bytes, filename: 'foto-ia.${r.ext}'),
          );
      ref.invalidate(adminProductProvider(widget.product.id));
      ref.invalidate(adminProductsProvider);
      if (!mounted) return;
      showSnack(context, 'Foto agregada al producto');
      Navigator.of(context).pop();
    } on ApiException catch (e) {
      if (mounted) setState(() => _error = e.message);
    } catch (_) {
      if (mounted) {
        setState(() => _error = 'No pudimos subir la foto. Probá de nuevo.');
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final src = _source;
    final res = _result;
    return Scaffold(
      appBar: AppBar(title: const Text('Foto con IA')),
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.fromLTRB(16, 8, 16, 24),
          children: [
            const Text(
              'Sacá o elegí una foto de la pieza y la IA arma una foto de producto con fondo y escena.',
            ),
            const SizedBox(height: 12),
            Wrap(
              spacing: 8,
              runSpacing: 8,
              children: [
                OutlinedButton.icon(
                  onPressed: _busy ? null : () => _pick(camera: false),
                  icon: const Icon(Icons.photo_library_outlined, size: 18),
                  label: const Text('Elegir foto'),
                ),
                OutlinedButton.icon(
                  onPressed: _busy ? null : () => _pick(camera: true),
                  icon: const Icon(Icons.photo_camera_outlined, size: 18),
                  label: const Text('Sacar foto'),
                ),
              ],
            ),
            if (src != null) ...[
              const SizedBox(height: 12),
              ClipRRect(
                borderRadius: BorderRadius.circular(12),
                child: Image.memory(
                  src.bytes,
                  height: 180,
                  fit: BoxFit.contain,
                ),
              ),
            ],
            const SizedBox(height: 12),
            TextField(
              controller: _scene,
              maxLength: 200,
              decoration: const InputDecoration(
                labelText: 'Escena (opcional)',
                hintText: 'Ej: sobre un escritorio de madera',
              ),
            ),
            if (_engines.length > 1) ...[
              const AdminSectionTitle('Motor'),
              Wrap(
                spacing: 8,
                children: [
                  for (final e in _engines)
                    ChoiceChip(
                      label: Text(e.label),
                      selected: _engine == e.id,
                      onSelected: (_) => setState(() => _engine = e.id),
                    ),
                ],
              ),
            ],
            const SizedBox(height: 16),
            GoldButton(
              label: res == null ? 'Generar foto' : 'Generar otra',
              icon: Icons.auto_awesome_rounded,
              loading: _busy && res == null,
              onPressed: src == null || _busy || _engines.isEmpty
                  ? null
                  : _generate,
            ),
            if (_busy && res == null)
              const Padding(
                padding: EdgeInsets.only(top: 8),
                child: Text(
                  'Puede tardar hasta un minuto…',
                  textAlign: TextAlign.center,
                ),
              ),
            if (_error != null) ...[
              const SizedBox(height: 12),
              Text(
                _error!,
                style: TextStyle(color: Theme.of(context).colorScheme.error),
              ),
            ],
            if (res != null) ...[
              const AdminSectionTitle('Resultado'),
              ClipRRect(
                borderRadius: BorderRadius.circular(12),
                child: Image.memory(res.bytes, fit: BoxFit.contain),
              ),
              const SizedBox(height: 12),
              GoldButton(
                label: 'Agregar a las fotos del producto',
                icon: Icons.add_photo_alternate_outlined,
                loading: _busy,
                onPressed: _busy ? null : _addToProduct,
              ),
            ],
          ],
        ),
      ),
    );
  }
}
