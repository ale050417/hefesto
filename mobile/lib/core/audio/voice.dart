// Audios de voz en el chat de una consulta (sugerencia de Agustín,
// 2026-12-10: "así envío un audio en vez de escribir un testamento"): grabar
// con el micrófono del teléfono y escuchar los que mandó el resto.
//
// El micrófono y el parlante van detrás de dos interfaces chicas
// ([VoiceRecorder], [VoiceEngine]) para poder probar las pantallas sin ellos.

import 'dart:async';
import 'dart:io';
import 'dart:typed_data';

import 'package:audioplayers/audioplayers.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:record/record.dart';

import '../theme/app_theme.dart';

/// Tope de una grabación. A 32 kbps son ~1,2 MB: lejos de los 4 MB que acepta
/// el servidor.
const maxVoiceLength = Duration(minutes: 5);

/// "1:05"
String voiceClock(Duration d) {
  final s = d.inSeconds < 0 ? 0 : d.inSeconds;
  return '${s ~/ 60}:${(s % 60).toString().padLeft(2, '0')}';
}

/// Un audio recién grabado, listo para mandar.
class RecordedAudio {
  const RecordedAudio({
    required this.bytes,
    required this.filename,
    required this.contentType,
    required this.length,
    this.path,
  });

  final Uint8List bytes;
  final String filename;

  /// "audio/mp4" (M4A/AAC, lo que graban Android y iPhone).
  final String contentType;
  final Duration length;

  /// Dónde quedó en el teléfono (para escucharlo antes de mandarlo).
  final String? path;

  RecordedAudio withLength(Duration length) => RecordedAudio(
        bytes: bytes,
        filename: filename,
        contentType: contentType,
        length: length,
        path: path,
      );
}

/// El micrófono. Los errores vuelven como texto para mostrar, nunca lanza.
abstract class VoiceRecorder {
  /// Empieza a grabar. Devuelve por qué no se pudo, o null si ya está grabando.
  Future<String?> start();

  /// Corta y devuelve lo grabado (null si no había nada o falló).
  Future<RecordedAudio?> stop();

  /// Corta y tira lo grabado.
  Future<void> cancel();

  void dispose();
}

class DeviceVoiceRecorder implements VoiceRecorder {
  AudioRecorder? _recorder;
  String? _path;
  DateTime? _startedAt;

  @override
  Future<String?> start() async {
    try {
      final recorder = _recorder ??= AudioRecorder();
      if (!await recorder.hasPermission()) {
        return 'La app no tiene permiso para usar el micrófono. Dáselo desde los ajustes del teléfono.';
      }
      final path =
          '${Directory.systemTemp.path}${Platform.pathSeparator}hefesto-audio-${DateTime.now().microsecondsSinceEpoch}.m4a';
      await recorder.start(
        const RecordConfig(encoder: AudioEncoder.aacLc, bitRate: 32000, sampleRate: 22050, numChannels: 1),
        path: path,
      );
      _path = path;
      _startedAt = DateTime.now();
      return null;
    } catch (_) {
      return 'No se pudo empezar a grabar. Probá de nuevo.';
    }
  }

  @override
  Future<RecordedAudio?> stop() async {
    final started = _startedAt;
    _startedAt = null;
    try {
      final path = await _recorder?.stop() ?? _path;
      _path = null;
      if (path == null) return null;
      final file = File(path);
      if (!await file.exists()) return null;
      final bytes = await file.readAsBytes();
      if (bytes.isEmpty) return null;
      return RecordedAudio(
        bytes: bytes,
        filename: 'audio.m4a',
        contentType: 'audio/mp4',
        length: started == null ? Duration.zero : DateTime.now().difference(started),
        path: path,
      );
    } catch (_) {
      return null;
    }
  }

  @override
  Future<void> cancel() async {
    _startedAt = null;
    _path = null;
    try {
      await _recorder?.cancel();
    } catch (_) {}
  }

  @override
  void dispose() {
    final recorder = _recorder;
    _recorder = null;
    if (recorder != null) unawaited(recorder.dispose().catchError((_) {}));
  }
}

/// Un micrófono por pantalla: se suelta al cerrarla.
final voiceRecorderProvider = Provider.autoDispose<VoiceRecorder>((ref) {
  final recorder = DeviceVoiceRecorder();
  ref.onDispose(recorder.dispose);
  return recorder;
});

/// El parlante: reproduce UN audio a la vez.
abstract class VoiceEngine {
  Stream<Duration> get positions;
  Stream<Duration> get durations;
  Stream<void> get completions;

  /// [source] es una dirección web o, con [isFile], un archivo del teléfono.
  Future<void> play(String source, {required bool isFile});
  Future<void> pause();
  Future<void> resume();
  Future<void> stop();
  void dispose();
}

class DeviceVoiceEngine implements VoiceEngine {
  // Se crea recién al tocar "reproducir": armarlo ya habla con el teléfono.
  AudioPlayer? _player;
  final _positions = StreamController<Duration>.broadcast();
  final _durations = StreamController<Duration>.broadcast();
  final _completions = StreamController<void>.broadcast();

  AudioPlayer get _ready {
    final existing = _player;
    if (existing != null) return existing;
    final player = AudioPlayer();
    player.onPositionChanged.listen(_positions.add);
    player.onDurationChanged.listen(_durations.add);
    player.onPlayerComplete.listen(_completions.add);
    return _player = player;
  }

  @override
  Stream<Duration> get positions => _positions.stream;
  @override
  Stream<Duration> get durations => _durations.stream;
  @override
  Stream<void> get completions => _completions.stream;

  @override
  Future<void> play(String source, {required bool isFile}) =>
      _ready.play(isFile ? DeviceFileSource(source) : UrlSource(source));
  @override
  Future<void> pause() async => _player?.pause();
  @override
  Future<void> resume() async => _player?.resume();
  @override
  Future<void> stop() async => _player?.stop();

  @override
  void dispose() {
    final player = _player;
    _player = null;
    if (player != null) unawaited(player.dispose().catchError((_) {}));
    _positions.close();
    _durations.close();
    _completions.close();
  }
}

final voiceEngineProvider = Provider<VoiceEngine>((ref) {
  final engine = DeviceVoiceEngine();
  ref.onDispose(engine.dispose);
  return engine;
});

/// Qué audio está sonando y por dónde va.
class VoicePlaybackState {
  const VoicePlaybackState({
    this.source,
    this.playing = false,
    this.position = Duration.zero,
    this.duration,
    this.failed,
  });

  /// El audio cargado (sonando o en pausa), o null.
  final String? source;
  final bool playing;
  final Duration position;
  final Duration? duration;

  /// El audio que no se pudo reproducir (se avisa en su globo).
  final String? failed;
}

class VoicePlayback extends Notifier<VoicePlaybackState> {
  @override
  VoicePlaybackState build() {
    final engine = ref.watch(voiceEngineProvider);
    final subs = [
      engine.positions.listen((p) {
        if (state.source != null) state = _with(position: p);
      }),
      engine.durations.listen((d) {
        if (state.source != null && d > Duration.zero) state = _with(duration: d);
      }),
      engine.completions.listen((_) => state = const VoicePlaybackState()),
    ];
    ref.onDispose(() {
      for (final s in subs) {
        s.cancel();
      }
    });
    return const VoicePlaybackState();
  }

  VoicePlaybackState _with({bool? playing, Duration? position, Duration? duration}) => VoicePlaybackState(
        source: state.source,
        playing: playing ?? state.playing,
        position: position ?? state.position,
        duration: duration ?? state.duration,
      );

  /// Reproduce [source]; si ya es el que suena, lo pausa o lo retoma.
  Future<void> toggle(String source, {bool isFile = false}) async {
    final engine = ref.read(voiceEngineProvider);
    try {
      if (state.source == source) {
        if (state.playing) {
          state = _with(playing: false);
          await engine.pause();
        } else {
          state = _with(playing: true);
          await engine.resume();
        }
        return;
      }
      state = VoicePlaybackState(source: source, playing: true);
      await engine.play(source, isFile: isFile);
    } catch (_) {
      if (ref.mounted) state = VoicePlaybackState(failed: source);
    }
  }

  /// Corta lo que esté sonando (al salir del chat o al quitar el audio).
  Future<void> stop() async {
    if (!ref.mounted || state.source == null) return;
    state = const VoicePlaybackState();
    try {
      await ref.read(voiceEngineProvider).stop();
    } catch (_) {}
  }
}

final voicePlaybackProvider = NotifierProvider<VoicePlayback, VoicePlaybackState>(VoicePlayback.new);

/// Un audio para escuchar: botón de reproducir / pausar, barra y tiempo.
class VoiceClip extends ConsumerWidget {
  const VoiceClip({super.key, required this.source, this.isFile = false, this.length, this.width = 210});

  final String source;
  final bool isFile;

  /// Duración conocida de antemano (lo recién grabado).
  final Duration? length;
  final double width;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final c = context.hc;
    final playback = ref.watch(voicePlaybackProvider);
    final current = playback.source == source;
    final playing = current && playback.playing;
    final total = (current ? playback.duration : null) ?? length;
    final position = current ? playback.position : Duration.zero;
    final progress = total == null || total.inMilliseconds <= 0
        ? 0.0
        : (position.inMilliseconds / total.inMilliseconds).clamp(0.0, 1.0);
    final failed = playback.failed == source;
    return SizedBox(
      width: width,
      child: Row(
        children: [
          IconButton(
            tooltip: playing ? 'Pausar el audio' : 'Escuchar el audio',
            visualDensity: VisualDensity.compact,
            icon: Icon(playing ? Icons.pause_circle_filled_rounded : Icons.play_circle_fill_rounded, size: 34),
            onPressed: () => ref.read(voicePlaybackProvider.notifier).toggle(source, isFile: isFile),
          ),
          const SizedBox(width: 4),
          Expanded(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                ClipRRect(
                  borderRadius: BorderRadius.circular(999),
                  child: LinearProgressIndicator(value: progress, minHeight: 4),
                ),
                const SizedBox(height: 5),
                Text(
                  failed
                      ? 'No se pudo reproducir'
                      : current
                          ? '${voiceClock(position)}${total == null ? '' : ' / ${voiceClock(total)}'}'
                          : total == null
                              ? 'Audio'
                              : 'Audio · ${voiceClock(total)}',
                  style: TextStyle(fontSize: 11.5, color: failed ? Brand.danger : c.textDim),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}
