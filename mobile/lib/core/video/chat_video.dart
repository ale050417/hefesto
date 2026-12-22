// Videos cortos del chat de la consulta (sugerencia de Agustín, 2026-12-12:
// "poder mandar los videos cortos que hago"; Ale: "30 segundos máximo").
// El video se sube directo al almacenamiento con una URL firmada que da el
// servidor (no pasa por Vercel, que corta a 4,5 MB) y después se manda el
// mensaje con su ruta.

import 'dart:io';

import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:image_picker/image_picker.dart';
import 'package:video_player/video_player.dart';

import '../share/share_video.dart';

/// Lo mismo que el servidor (`MAX_CHAT_VIDEO_SECONDS` / `MAX_CHAT_VIDEO_BYTES`).
const maxChatVideoSeconds = 30;
const maxChatVideoBytes = 50 * 1024 * 1024;

/// Un video elegido y revisado, listo para subir.
class PickedVideo {
  const PickedVideo({required this.path, required this.size, required this.contentType});
  final String path;
  final int size;
  final String contentType;
}

String videoContentType(String path) {
  final p = path.toLowerCase();
  if (p.endsWith('.mov')) return 'video/quicktime';
  if (p.endsWith('.webm')) return 'video/webm';
  if (p.endsWith('.3gp')) return 'video/3gpp';
  return 'video/mp4';
}

/// Abre la cámara ([camera]) o la galería y revisa duración y peso. Devuelve
/// el video, o el motivo por el que no se puede mandar.
Future<({PickedVideo? video, String? error})> pickChatVideo({required bool camera}) async {
  final XFile? f;
  try {
    f = await ImagePicker().pickVideo(
      source: camera ? ImageSource.camera : ImageSource.gallery,
      maxDuration: const Duration(seconds: maxChatVideoSeconds),
    );
  } catch (_) {
    return (
      video: null,
      error: camera
          ? 'No pudimos abrir la cámara. Revisá el permiso en los ajustes del teléfono.'
          : 'No pudimos abrir tus videos. Revisá el permiso en los ajustes del teléfono.',
    );
  }
  if (f == null) return (video: null, error: null);
  final size = await f.length();
  if (size > maxChatVideoBytes) {
    return (video: null, error: 'El video pesa más de 50 MB. Mandá uno más corto.');
  }
  // La galería no respeta el tope: se mide la duración.
  final controller = VideoPlayerController.file(File(f.path));
  try {
    await controller.initialize();
    final secs = controller.value.duration.inMilliseconds / 1000;
    if (secs > maxChatVideoSeconds + 0.5) {
      return (
        video: null,
        error: 'El video dura ${secs.round()} s. Se pueden mandar hasta $maxChatVideoSeconds segundos.',
      );
    }
  } catch (_) {
    // Si no se puede leer la duración, el peso ya está controlado.
  } finally {
    await controller.dispose();
  }
  return (video: PickedVideo(path: f.path, size: size, contentType: videoContentType(f.path)), error: null);
}

/// Sube el archivo a la URL firmada (PUT directo al almacenamiento).
Future<void> uploadToSignedUrl(String signedUrl, PickedVideo v, {void Function(double)? onProgress}) async {
  final dio = Dio(BaseOptions(
    sendTimeout: const Duration(minutes: 5),
    receiveTimeout: const Duration(minutes: 1),
  ));
  await dio.put<void>(
    signedUrl,
    data: File(v.path).openRead(),
    options: Options(headers: {
      Headers.contentTypeHeader: v.contentType,
      Headers.contentLengthHeader: v.size,
    }),
    onSendProgress: (sent, total) {
      if (onProgress != null && total > 0) onProgress(sent / total);
    },
  );
}

/// Ver un video del chat en pantalla completa.
class ChatVideoScreen extends StatefulWidget {
  const ChatVideoScreen({super.key, required this.url});
  final String url;

  @override
  State<ChatVideoScreen> createState() => _ChatVideoScreenState();
}

class _ChatVideoScreenState extends State<ChatVideoScreen> {
  late final VideoPlayerController _c;
  bool _failed = false;

  @override
  void initState() {
    super.initState();
    _c = VideoPlayerController.networkUrl(Uri.parse(widget.url));
    _c.initialize().then((_) {
      if (!mounted) return;
      setState(() {});
      _c.play();
    }).catchError((Object _) {
      if (mounted) setState(() => _failed = true);
    });
    _c.addListener(_tick);
  }

  void _tick() {
    if (mounted) setState(() {});
  }

  @override
  void dispose() {
    _c.removeListener(_tick);
    _c.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final ready = _c.value.isInitialized;
    return Scaffold(
      backgroundColor: Colors.black,
      appBar: AppBar(backgroundColor: Colors.black, foregroundColor: Colors.white, title: const Text('Video'), actions: [
        ShareVideoButton(url: widget.url, compact: true),
      ]),
      body: Center(
        child: _failed
            ? const Text('No se pudo reproducir el video.', style: TextStyle(color: Colors.white))
            : !ready
                ? const CircularProgressIndicator()
                : GestureDetector(
                    onTap: () => _c.value.isPlaying ? _c.pause() : _c.play(),
                    child: Stack(
                      alignment: Alignment.center,
                      children: [
                        AspectRatio(aspectRatio: _c.value.aspectRatio, child: VideoPlayer(_c)),
                        if (!_c.value.isPlaying)
                          const Icon(Icons.play_circle_fill_rounded, size: 72, color: Colors.white70),
                        Positioned(
                          left: 0,
                          right: 0,
                          bottom: 0,
                          child: VideoProgressIndicator(_c, allowScrubbing: true),
                        ),
                      ],
                    ),
                  ),
      ),
    );
  }
}

/// Recuadro del video dentro del globo: al tocarlo se abre.
class ChatVideoTile extends StatelessWidget {
  const ChatVideoTile({super.key, required this.url, this.size = 180});
  final String url;
  final double size;

  @override
  Widget build(BuildContext context) {
    return Semantics(
      button: true,
      label: 'Ver el video',
      child: GestureDetector(
        onTap: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => ChatVideoScreen(url: url))),
        child: Container(
          width: size,
          height: size * 0.62,
          decoration: BoxDecoration(color: Colors.black87, borderRadius: BorderRadius.circular(10)),
          child: const Column(
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              Icon(Icons.play_circle_fill_rounded, size: 46, color: Colors.white),
              SizedBox(height: 4),
              Text('Video', style: TextStyle(color: Colors.white70, fontSize: 12)),
            ],
          ),
        ),
      ),
    );
  }
}
