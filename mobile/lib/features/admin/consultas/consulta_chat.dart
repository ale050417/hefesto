import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:supabase_flutter/supabase_flutter.dart' show RealtimeChannel, RealtimeSubscribeStatus, Supabase;

import '../../../core/api/api_client.dart';
import '../../../core/audio/voice.dart';
import '../../../core/realtime/topics.dart';
import '../../../core/widgets/photo_picker.dart';
import 'consultas_api.dart';
import 'consultas_models.dart';

/// Un mensaje que se está mandando (o que no salió): se dibuja al final del
/// chat con "enviando…" o con el aviso y "Reintentar".
class OutgoingMessage {
  const OutgoingMessage({
    required this.localId,
    required this.body,
    this.photo,
    this.audio,
    this.failed = false,
    this.error,
  });

  final String localId;
  final String body;
  final PickedPhoto? photo;

  /// Audio grabado para este mensaje.
  final RecordedAudio? audio;

  /// No salió: queda a la vista para reintentar o descartar.
  final bool failed;

  /// Motivo del servidor (o de la conexión) cuando falló.
  final String? error;

  OutgoingMessage copyWith({required bool failed, String? error}) =>
      OutgoingMessage(localId: localId, body: body, photo: photo, audio: audio, failed: failed, error: error);
}

/// Estado del chat de UNA consulta.
class ConsultaChatState {
  const ConsultaChatState({
    this.loading = true,
    this.loadError,
    this.messages = const [],
    this.outbox = const [],
    this.maxLength = defaultChatMaxLength,
  });

  /// Primera carga en curso.
  final bool loading;

  /// La primera carga falló (sin conexión, sin permiso): se ofrece reintentar.
  final String? loadError;

  /// Mensajes ya guardados en el servidor, el más viejo primero.
  final List<ChatMessage> messages;

  /// Lo que se está mandando o no salió, en el orden en que se escribió.
  final List<OutgoingMessage> outbox;
  final int maxLength;

  bool get isEmpty => messages.isEmpty && outbox.isEmpty;

  ConsultaChatState copyWith({
    bool? loading,
    String? Function()? loadError,
    List<ChatMessage>? messages,
    List<OutgoingMessage>? outbox,
    int? maxLength,
  }) =>
      ConsultaChatState(
        loading: loading ?? this.loading,
        loadError: loadError == null ? this.loadError : loadError(),
        messages: messages ?? this.messages,
        outbox: outbox ?? this.outbox,
        maxLength: maxLength ?? this.maxLength,
      );
}

/// Chat en vivo de una consulta (pedido de Ale, 2026-11-25): carga la
/// conversación, trae las novedades mientras la pantalla está abierta y la app
/// al frente, y manda los mensajes mostrando "enviando…" hasta que el servidor
/// responde.
///
/// Las novedades llegan por aviso en vivo (2026-12-18: antes se pedían cada
/// 4 s y era lo que más gastaba del servidor). Si el aviso no conecta, se
/// pregunta cada [pollWithoutLive]; con el aviso andando, igual cada
/// [pollWithLive] por si alguno se perdió.
class ConsultaChatController extends Notifier<ConsultaChatState> {
  ConsultaChatController(this.inquiryId);
  final String inquiryId;

  static const pollWithoutLive = Duration(seconds: 10);
  static const pollWithLive = Duration(seconds: 60);

  Timer? _timer;
  RealtimeChannel? _channel;
  bool _live = false;
  bool _fetching = false;
  // Un aviso que llega mientras se está pidiendo no se pierde: al terminar se
  // vuelve a pedir.
  bool _again = false;
  bool _loaded = false;
  int _nextLocalId = 0;

  /// Fecha del último mensaje que llegó POR EL LISTADO (`after` del próximo
  /// pedido). No avanza con lo que devuelve el envío propio: si lo hiciera, un
  /// mensaje de otra persona guardado un instante antes quedaría sin llegar.
  DateTime? _cursor;

  @override
  ConsultaChatState build() {
    ref.onDispose(_stop);
    _start();
    // La primera carga, apenas termine de armarse el provider.
    Future.microtask(refresh);
    return const ConsultaChatState();
  }

  ConsultasApi get _api => ref.read(consultasApiProvider);

  void _start() {
    _listen();
    _timer ??= Timer.periodic(_live ? pollWithLive : pollWithoutLive, (_) => refresh());
  }

  /// Escucha el aviso en vivo de esta consulta.
  void _listen() {
    if (_channel != null) return;
    try {
      _channel = Supabase.instance.client
          .channel(consultaTopic(inquiryId))
          .onBroadcast(event: pingEvent, callback: (_) => refresh())
          .subscribe((status, [error]) {
        final live = status == RealtimeSubscribeStatus.subscribed;
        if (live == _live) return;
        _live = live;
        // Cambia el ritmo del respaldo: lento con aviso, más seguido sin él.
        if (_timer != null) {
          _timer!.cancel();
          _timer = null;
          _start();
        }
        // Recién conectado: ponerse al día por si llegó algo en el medio.
        if (live) refresh();
      });
    } catch (_) {
      // Sin aviso en vivo: el respaldo pregunta solo cada [pollWithoutLive].
      _channel = null;
    }
  }

  void _stop() {
    _timer?.cancel();
    _timer = null;
    final channel = _channel;
    _channel = null;
    _live = false;
    if (channel != null) Supabase.instance.client.removeChannel(channel);
  }

  /// La app pasó a segundo plano: se dejan de pedir novedades.
  void pause() => _stop();

  /// La app volvió al frente: novedades ya mismo y de nuevo en vivo.
  void resume() {
    if (!ref.mounted) return;
    // Si la primera carga falló, se retoma solo con "Reintentar".
    if (state.loadError != null) return;
    _start();
    refresh();
  }

  /// "Reintentar" de la primera carga.
  void retry() {
    if (!ref.mounted) return;
    state = state.copyWith(loading: true, loadError: () => null);
    _start();
    refresh();
  }

  /// Pide la conversación entera (la primera vez) o solo lo nuevo.
  Future<void> refresh() async {
    if (!ref.mounted) return;
    if (_fetching) {
      _again = true;
      return;
    }
    _fetching = true;
    final first = !_loaded;
    try {
      final page = await _api.messages(inquiryId, after: first ? null : _cursor);
      if (!ref.mounted) return;
      _loaded = true;
      for (final m in page.items) {
        final at = m.createdAt;
        if (at != null && (_cursor == null || at.isAfter(_cursor!))) _cursor = at;
      }
      state = state.copyWith(
        loading: false,
        loadError: () => null,
        messages: mergeChatMessages(state.messages, page.items),
        maxLength: page.maxLength,
      );
    } catch (e) {
      if (!ref.mounted) return;
      // Un pedido de novedades que falla (se cortó la señal) no tapa el chat:
      // se vuelve a intentar en el próximo. La primera carga sí se avisa.
      if (first) {
        _stop();
        state = state.copyWith(
          loading: false,
          loadError: () => e is ApiException ? e.message : 'No pudimos cargar el chat. Probá de nuevo.',
        );
      }
    } finally {
      _fetching = false;
      if (_again && ref.mounted && _loaded) {
        _again = false;
        refresh();
      }
    }
  }

  /// Manda texto, una foto, un audio o texto con una de las dos. Aparece
  /// enseguida al final del chat como "enviando…".
  void send(String body, {PickedPhoto? photo, RecordedAudio? audio}) {
    final text = body.trim();
    if (text.isEmpty && photo == null && audio == null) return;
    final out = OutgoingMessage(localId: 'local-${_nextLocalId++}', body: text, photo: photo, audio: audio);
    state = state.copyWith(outbox: [...state.outbox, out]);
    _deliver(out);
  }

  /// Suma un mensaje que ya llegó al servidor (el video se sube aparte).
  void addSent(ChatMessage sent) {
    state = state.copyWith(messages: mergeChatMessages(state.messages, [sent]));
  }

  /// Vuelve a intentar un mensaje que no salió.
  void retrySend(String localId) {
    final out = state.outbox.where((o) => o.localId == localId && o.failed).firstOrNull;
    if (out == null) return;
    final again = out.copyWith(failed: false);
    _replace(again);
    _deliver(again);
  }

  /// Saca de la lista un mensaje que no salió.
  void discard(String localId) {
    state = state.copyWith(outbox: [
      for (final o in state.outbox)
        if (o.localId != localId) o,
    ]);
  }

  void _replace(OutgoingMessage out) {
    state = state.copyWith(outbox: [
      for (final o in state.outbox) o.localId == out.localId ? out : o,
    ]);
  }

  Future<void> _deliver(OutgoingMessage out) async {
    try {
      final sent = await _api.sendMessage(inquiryId, body: out.body, photo: out.photo, audio: out.audio);
      if (!ref.mounted) return;
      state = state.copyWith(
        messages: mergeChatMessages(state.messages, [sent]),
        outbox: [
          for (final o in state.outbox)
            if (o.localId != out.localId) o,
        ],
      );
    } catch (e) {
      if (!ref.mounted) return;
      _replace(out.copyWith(
        failed: true,
        error: e is ApiException ? e.message : 'No se pudo enviar. Revisá tu conexión.',
      ));
    }
  }
}

/// Chat de una consulta, por su id. Vive mientras la pantalla está abierta.
final consultaChatProvider = NotifierProvider.autoDispose
    .family<ConsultaChatController, ConsultaChatState, String>(ConsultaChatController.new);
