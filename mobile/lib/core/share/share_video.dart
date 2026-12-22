// Reenviar un VIDEO del chat (pedido de Ale, 2026-12-21: "que los videos que
// manda Agus se puedan reenviar a un chat de WhatsApp"). Mismo criterio que las
// fotos (share_photo.dart): sale el archivo por la hoja de compartir del
// teléfono, no un link. Se baja directo del almacenamiento.

import 'dart:io';

import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:share_plus/share_plus.dart';

import '../video/chat_video.dart' show videoContentType;
import 'share_photo.dart' show shareOriginOf;

/// Nombre del archivo: el que tiene en el almacenamiento, o "video.mp4".
String videoFileName(String url) {
  final segments = Uri.parse(url).pathSegments;
  final name = segments.isEmpty ? '' : segments.last.replaceAll(RegExp(r'[^\w.\-]+'), '');
  return RegExp(r'\.(mp4|mov|webm|3gp)$', caseSensitive: false).hasMatch(name) ? name : 'video.mp4';
}

/// Baja el video a la carpeta temporal (si ya estaba, usa ese).
Future<File> _prepareVideoFile(String url) async {
  final sep = Platform.pathSeparator;
  final dir = Directory('${Directory.systemTemp.path}${sep}compartir-video');
  await dir.create(recursive: true);
  final file = File('${dir.path}$sep${videoFileName(url)}');
  if (await file.exists()) return file;
  // Pesan hasta 50 MB: se guarda solo el último.
  await for (final old in dir.list()) {
    if (old is File) await old.delete().catchError((_) => old);
  }
  // Con otro nombre hasta terminar: una descarga cortada no se comparte.
  final part = '${file.path}.part';
  await Dio(BaseOptions(
    connectTimeout: const Duration(seconds: 20),
    receiveTimeout: const Duration(minutes: 1),
  )).download(url, part);
  return File(part).rename(file.path);
}

/// Solo para los tests: reemplaza la descarga y la hoja de compartir.
Future<bool> Function(String url)? debugShareVideoOverride;

/// Abre la hoja de compartir con el video. `false` si no se pudo (cerrarla sin
/// elegir nada no es una falla). Nunca lanza.
Future<bool> shareVideo(String url, {Rect? origin}) async {
  final override = debugShareVideoOverride;
  if (override != null) return override(url);
  try {
    final file = await _prepareVideoFile(url);
    await SharePlus.instance.share(
      ShareParams(
        files: [XFile(file.path, mimeType: videoContentType(file.path))],
        sharePositionOrigin: origin,
      ),
    );
    return true;
  } catch (_) {
    return false;
  }
}

/// Botón para reenviar un video: con texto debajo del video en el chat, o solo
/// el ícono ([compact]) en la barra de la pantalla completa.
class ShareVideoButton extends StatefulWidget {
  const ShareVideoButton({super.key, required this.url, this.compact = false});
  final String url;
  final bool compact;

  @override
  State<ShareVideoButton> createState() => _ShareVideoButtonState();
}

class _ShareVideoButtonState extends State<ShareVideoButton> {
  bool _busy = false;

  Future<void> _share() async {
    final messenger = ScaffoldMessenger.of(context);
    final origin = shareOriginOf(context);
    setState(() => _busy = true);
    final ok = await shareVideo(widget.url, origin: origin);
    if (mounted) setState(() => _busy = false);
    if (!ok) {
      messenger
        ..hideCurrentSnackBar()
        ..showSnackBar(const SnackBar(content: Text('No se pudo compartir el video.')));
    }
  }

  @override
  Widget build(BuildContext context) {
    final icon = _busy
        ? const SizedBox.square(dimension: 18, child: CircularProgressIndicator(strokeWidth: 2.5))
        : const Icon(Icons.share_rounded, size: 20);
    final onPressed = _busy ? null : _share;
    if (widget.compact) {
      return IconButton(tooltip: 'Reenviar video', onPressed: onPressed, icon: icon);
    }
    return TextButton.icon(
      onPressed: onPressed,
      icon: icon,
      label: Text(_busy ? 'Preparando…' : 'Reenviar'),
    );
  }
}
