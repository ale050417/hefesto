// Compartir una FOTO como imagen de verdad (pedido de Ale, 2026-12-06: "que
// cuando reenvío la imagen se reenvíe la imagen, no un link"). Mismo criterio
// que la web (src/lib/share-image.ts): la foto sale por la hoja de compartir
// del teléfono; ahí se elige WhatsApp y llega la foto con su comentario.
//
// Las fotos de la tienda están guardadas en WebP y WhatsApp no siempre lo toma
// como foto: se pasan a PNG con el motor de Flutter (sin sumar otro paquete).
// Lo que ya es JPG o PNG (lo que se sube desde el teléfono) va como está.

import 'dart:io';
import 'dart:math' as math;
import 'dart:typed_data';
import 'dart:ui' as ui;

import 'package:flutter/widgets.dart';
import 'package:flutter_cache_manager/flutter_cache_manager.dart';
import 'package:share_plus/share_plus.dart';

/// Lado mayor de la foto que sale (WhatsApp la vuelve a comprimir igual).
const int _maxSide = 1600;

/// Qué pasó al compartir una foto.
enum PhotoShare {
  /// Se abrió la hoja de compartir y se eligió a dónde mandarla.
  shared,

  /// La persona cerró la hoja sin mandar nada.
  dismissed,

  /// No se pudo preparar la foto (sin conexión, archivo que no es una imagen).
  failed,
}

/// Formato de una imagen, mirando sus primeros bytes (no la extensión).
enum PhotoFormat { jpeg, png, webp, other }

PhotoFormat sniffPhotoFormat(List<int> bytes) {
  bool at(int offset, List<int> signature) {
    if (bytes.length < offset + signature.length) return false;
    for (var i = 0; i < signature.length; i++) {
      if (bytes[offset + i] != signature[i]) return false;
    }
    return true;
  }

  if (at(0, const [0xFF, 0xD8, 0xFF])) return PhotoFormat.jpeg;
  if (at(0, const [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A])) return PhotoFormat.png;
  // "RIFF" …tamaño… "WEBP"
  if (at(0, const [0x52, 0x49, 0x46, 0x46]) && at(8, const [0x57, 0x45, 0x42, 0x50])) {
    return PhotoFormat.webp;
  }
  return PhotoFormat.other;
}

/// Nombre de archivo prolijo a partir de un texto, sin extensión:
/// "Llavero Ñandú — APL" → "llavero-nandu-apl". Es lo que ve quien recibe la
/// foto si la guarda.
String photoFileName(String base) {
  const accented = 'áàäâãéèëêíìïîóòöôõúùüûñç';
  const plain = 'aaaaaeeeeiiiiooooouuuunc';
  final out = StringBuffer();
  for (final rune in base.toLowerCase().runes) {
    final char = String.fromCharCode(rune);
    final i = accented.indexOf(char);
    out.write(i >= 0 ? plain[i] : char);
  }
  var slug = out.toString().replaceAll(RegExp(r'[^a-z0-9]+'), '-').replaceAll(RegExp(r'^-+|-+$'), '');
  if (slug.length > 60) slug = slug.substring(0, 60).replaceAll(RegExp(r'-+$'), '');
  return slug.isEmpty ? 'foto' : slug;
}

/// Lugar de un botón en la pantalla. En iPad la hoja de compartir sale "desde"
/// ahí; hay que pedirlo ANTES de cualquier espera (después el botón puede no
/// estar más).
Rect? shareOriginOf(BuildContext context) {
  final box = context.findRenderObject();
  if (box is! RenderBox || !box.hasSize) return null;
  return box.localToGlobal(Offset.zero) & box.size;
}

/// Pasa una imagen a PNG, achicándola si su lado mayor pasa de [_maxSide].
Future<Uint8List> _toPng(Uint8List bytes) async {
  final buffer = await ui.ImmutableBuffer.fromUint8List(bytes);
  try {
    final descriptor = await ui.ImageDescriptor.encoded(buffer);
    try {
      final longest = math.max(descriptor.width, descriptor.height);
      final scale = longest > _maxSide ? _maxSide / longest : 1.0;
      final codec = await descriptor.instantiateCodec(
        targetWidth: math.max(1, (descriptor.width * scale).round()),
        targetHeight: math.max(1, (descriptor.height * scale).round()),
      );
      try {
        final frame = await codec.getNextFrame();
        final image = frame.image;
        try {
          final data = await image.toByteData(format: ui.ImageByteFormat.png);
          if (data == null) throw StateError('No se pudo convertir la foto.');
          return data.buffer.asUint8List(data.offsetInBytes, data.lengthInBytes);
        } finally {
          image.dispose();
        }
      } finally {
        codec.dispose();
      }
    } finally {
      descriptor.dispose();
    }
  } finally {
    buffer.dispose();
  }
}

/// La foto de [url] lista para compartir: un archivo JPG o PNG en la carpeta
/// temporal de la app, con [name] de nombre. Usa la copia que la app ya bajó
/// para mostrarla (el mismo caché de las fotos), así sale al instante.
Future<File> preparePhotoFile(String url, {required String name}) async {
  final cached = await DefaultCacheManager().getSingleFile(url);
  final bytes = await cached.readAsBytes();
  final Uint8List out;
  final String extension;
  switch (sniffPhotoFormat(bytes)) {
    case PhotoFormat.jpeg:
      out = bytes;
      extension = 'jpg';
    case PhotoFormat.png:
      out = bytes;
      extension = 'png';
    case PhotoFormat.webp:
    case PhotoFormat.other:
      out = await _toPng(bytes);
      extension = 'png';
  }
  final dir = Directory('${Directory.systemTemp.path}${Platform.pathSeparator}compartir');
  await dir.create(recursive: true);
  // Lo compartido antes ya salió: no se junta basura en el teléfono.
  await for (final old in dir.list()) {
    if (old is File) await old.delete().catchError((_) => old);
  }
  final file = File('${dir.path}${Platform.pathSeparator}${photoFileName(name)}.$extension');
  await file.writeAsBytes(out, flush: true);
  return file;
}

/// Solo para los tests: reemplaza a la hoja de compartir del teléfono (en los
/// tests no hay teléfono ni red). Mismo criterio que `debugDisableNetworkImages`.
Future<PhotoShare> Function({required String url, required String name, String? text})? debugSharePhotoOverride;

/// Abre la hoja de compartir del teléfono con la foto de [url] y, si se pasa,
/// [text] como comentario. [name] es el nombre del archivo que recibe la otra
/// persona; [origin], el lugar del botón (ver [shareOriginOf]). Nunca lanza.
Future<PhotoShare> sharePhoto({
  required String url,
  required String name,
  String? text,
  Rect? origin,
}) async {
  final override = debugSharePhotoOverride;
  if (override != null) return override(url: url, name: name, text: text);
  try {
    final file = await preparePhotoFile(url, name: name);
    final result = await SharePlus.instance.share(
      ShareParams(
        files: [XFile(file.path, mimeType: file.path.endsWith('.png') ? 'image/png' : 'image/jpeg')],
        text: text,
        sharePositionOrigin: origin,
      ),
    );
    return result.status == ShareResultStatus.dismissed ? PhotoShare.dismissed : PhotoShare.shared;
  } catch (_) {
    return PhotoShare.failed;
  }
}
