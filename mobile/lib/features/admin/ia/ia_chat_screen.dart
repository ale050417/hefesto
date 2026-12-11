import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/api/api_client.dart';
import '../../../core/share/share_photo.dart' show shareOriginOf;
import '../../../core/theme/app_theme.dart';
import '../../../core/widgets/common.dart';
import '../../../core/widgets/file_attach.dart';
import '../../../core/widgets/modals.dart';
import '../../../core/widgets/photo_picker.dart';
import '../filamentos/shared_widgets.dart';
import 'ia_api.dart';
import 'ia_markdown.dart';
import 'ia_models.dart';
import 'ia_widgets.dart';

/// Chat del Asistente IA (pedido de Agustín, 2026-12-11: el mismo de la web,
/// en la app). La persona elige modelo y esfuerzo, adjunta fotos o archivos,
/// ve la respuesta mientras se escribe, lo que costó y cuánto saldo le queda.
class IaChatScreen extends ConsumerStatefulWidget {
  const IaChatScreen({super.key, required this.status, this.chatId, this.title});

  /// Saldo, opciones y topes con los que se abrió el asistente.
  final IaStatus status;

  /// Null = conversación nueva.
  final String? chatId;
  final String? title;

  @override
  ConsumerState<IaChatScreen> createState() => _IaChatScreenState();
}

class _IaChatScreenState extends ConsumerState<IaChatScreen> {
  static const _cutMessage = 'Se cortó la conexión antes de terminar. Volvé a abrir la conversación: '
      'si la respuesta llegó a guardarse, va a estar.';

  final _text = TextEditingController();
  final _scroll = ScrollController();
  StreamSubscription<IaEvent>? _turn;

  String? _chatId;
  String? _title;
  var _messages = <IaMessage>[];

  /// Trayendo una conversación guardada (o por qué no se pudo).
  bool _loading = false;
  String? _loadError;

  late String _model = widget.status.defaultModel;
  late String _effort = widget.status.defaultEffort;

  /// El saldo más nuevo que mandó el servidor (después de cada respuesta).
  late IaBudget? _budget = widget.status.budget;

  /// Archivos ya subidos, para el próximo mensaje.
  var _attached = <IaFileRef>[];
  bool _uploading = false;

  /// Esperando la respuesta: lo que va llegando y qué está haciendo.
  bool _busy = false;
  String _streaming = '';
  String? _status;
  String? _error;

  IaStatus get _s => widget.status;
  IaApi get _api => ref.read(iaApiProvider);

  /// Hay con qué escribir: servidor configurado y saldo.
  bool get _allowed => _s.configured && _budget != null && !_budget!.isOut;

  bool get _canWrite => _allowed && !_busy && !_uploading && !_loading && _loadError == null;

  @override
  void initState() {
    super.initState();
    _chatId = widget.chatId;
    _title = widget.title;
    _text.addListener(_onTyped);
    if (_chatId != null) _load();
  }

  @override
  void dispose() {
    // El servidor termina y guarda el turno aunque la pantalla se cierre.
    _turn?.cancel();
    _text.dispose();
    _scroll.dispose();
    super.dispose();
  }

  // El botón de enviar se prende y se apaga según haya algo escrito.
  void _onTyped() => setState(() {});

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _loadError = null;
    });
    try {
      final chat = await _api.chat(_chatId!);
      if (!mounted) return;
      setState(() {
        _loading = false;
        _title = chat.title;
        _messages = chat.messages;
        if (_s.models.any((m) => m.id == chat.model)) _model = chat.model;
        if (_s.efforts.any((e) => e.id == chat.effort)) _effort = chat.effort;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _loading = false;
        _loadError = e is ApiException ? e.message : 'No pudimos traer la conversación.';
      });
    }
  }

  // --- Adjuntos ---

  Future<void> _attach() async {
    if (!_canWrite) return;
    final room = _s.maxFiles - _attached.length;
    if (room <= 0) return;
    FocusManager.instance.primaryFocus?.unfocus();
    final kind = await showAppSheet<_AttachKind>(context, builder: (_) => const _AttachSheet());
    if (kind == null || !mounted) return;

    var picked = <PickedAttachment>[];
    try {
      switch (kind) {
        case _AttachKind.gallery:
        case _AttachKind.camera:
          final source = ref.read(photoSourceProvider);
          final photo = kind == _AttachKind.camera ? await source.fromCamera() : await source.oneFromGallery();
          if (photo != null) {
            picked = [
              PickedAttachment(
                bytes: photo.bytes,
                filename: photo.filename,
                contentType: mimeOfFilename(photo.filename),
              ),
            ];
          }
        case _AttachKind.file:
          picked = await ref.read(iaFilesProvider).pick();
      }
    } catch (_) {
      if (mounted) {
        setState(() => _error = kind == _AttachKind.camera
            ? 'No pudimos abrir la cámara. Revisá el permiso en los ajustes del teléfono.'
            : 'No pudimos abrir tus archivos. Revisá el permiso en los ajustes del teléfono.');
      }
      return;
    }
    if (!mounted || picked.isEmpty) return;

    final notes = <String>[];
    if (picked.length > room) {
      notes.add('Entran hasta ${_s.maxFiles} archivos por mensaje.');
      picked = picked.take(room).toList();
    }
    setState(() {
      _uploading = true;
      _error = null;
    });
    for (final file in picked) {
      if (file.bytes.length > _s.maxFileBytes) {
        notes.add('"${file.filename}" pesa más de ${formatFileSize(_s.maxFileBytes)}.');
        continue;
      }
      try {
        final uploaded = await _api.upload(file);
        if (!mounted) return;
        setState(() => _attached = [..._attached, uploaded]);
      } catch (e) {
        notes.add(e is ApiException ? '"${file.filename}": ${e.message}' : 'No se pudo subir "${file.filename}".');
      }
    }
    if (!mounted) return;
    setState(() {
      _uploading = false;
      _error = notes.isEmpty ? null : notes.join(' ');
    });
    if (notes.isNotEmpty) _toBottom();
  }

  // --- Mandar ---

  void _send() {
    final text = _text.text.trim();
    if ((text.isEmpty && _attached.isEmpty) || !_canWrite) return;
    final files = _attached;
    final before = _messages;
    final container = ProviderScope.containerOf(context, listen: false);
    var answer = '';
    var finished = false;

    // El turno falló: la pregunta sale de la lista y vuelve al cuadro de texto
    // para reintentar (en el servidor tampoco quedó guardada).
    void rollback(String message, {IaBudget? budget}) {
      finished = true;
      invalidateIa(container);
      if (!mounted) return;
      setState(() {
        _messages = before;
        _attached = files;
        _busy = false;
        _streaming = '';
        _status = null;
        _error = message;
        if (budget != null) _budget = budget;
      });
      _text.text = text;
    }

    setState(() {
      _error = null;
      _attached = [];
      _busy = true;
      _streaming = '';
      _status = 'Pensando…';
      _messages = [...before, IaMessage(mine: true, body: text, files: files)];
    });
    _text.clear();
    _toBottom();

    _turn = _api.send(chatId: _chatId, text: text, model: _model, effort: _effort, files: files).listen(
      (event) {
        if (!mounted || finished) return;
        switch (event) {
          case IaTextEvent():
            answer += event.delta;
            setState(() {
              _streaming = answer;
              _status = null;
            });
          case IaStatusEvent():
            setState(() => _status = event.text);
          case IaDoneEvent():
            finished = true;
            setState(() {
              _busy = false;
              _streaming = '';
              _status = null;
              if (event.budget != null) _budget = event.budget;
              if (event.chatId.isNotEmpty) _chatId = event.chatId;
              _title ??= event.title;
              _messages = [
                ..._messages,
                IaMessage(
                  mine: false,
                  body: answer.trim(),
                  files: event.files,
                  costUsd: event.costUsd,
                  model: _model,
                  effort: _effort,
                  note: event.note,
                ),
              ];
            });
            invalidateIa(container);
          case IaErrorEvent():
            rollback(event.message, budget: event.budget);
        }
      },
      onError: (Object e) {
        if (finished) return;
        // Un rechazo antes de empezar trae su motivo; si se cortó a mitad, la
        // respuesta puede haber quedado guardada igual.
        final rejected = e is ApiException && e.code != 'offline' && answer.isEmpty;
        rollback(rejected ? e.message : _cutMessage);
      },
      onDone: () {
        if (!finished) rollback(_cutMessage);
      },
      cancelOnError: true,
    );
  }

  void _toBottom() {
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted && _scroll.hasClients) _scroll.jumpTo(0);
    });
  }

  // --- Otras acciones ---

  Future<void> _settings() async {
    FocusManager.instance.primaryFocus?.unfocus();
    final picked = await showAppSheet<({String model, String effort})>(
      context,
      builder: (_) => IaSettingsSheet(status: _s, model: _model, effort: _effort),
    );
    if (picked != null && mounted) {
      setState(() {
        _model = picked.model;
        _effort = picked.effort;
      });
    }
  }

  Future<void> _delete() async {
    final id = _chatId;
    if (id == null || _busy) return;
    final container = ProviderScope.containerOf(context, listen: false);
    final navigator = Navigator.of(context);
    final ok = await confirmDialog(
      context,
      title: '¿Eliminar la conversación?',
      message: 'Se borra con sus archivos y no se puede recuperar. Lo que ya gastaste no cambia.',
      confirmLabel: 'Eliminar',
      destructive: true,
    );
    if (!ok || !mounted) return;
    try {
      await _api.deleteChat(id);
      invalidateIa(container);
      navigator.pop();
    } catch (e) {
      if (mounted) showToast(context, e is ApiException ? e.message : 'No pudimos eliminarla. Probá de nuevo.');
    }
  }

  Future<void> _openFile(BuildContext buttonContext, IaFileRef file) async {
    // El lugar del botón se pide antes de esperar nada (ver shareOriginOf).
    final origin = shareOriginOf(buttonContext);
    showToast(context, 'Bajando ${file.name}…');
    try {
      final bytes = await _api.download(file.id);
      final ok = await ref.read(iaFilesProvider).open(bytes, file.name, origin: origin);
      if (!ok && mounted) showToast(context, 'No pudimos abrir el archivo.');
    } catch (e) {
      if (mounted) showToast(context, e is ApiException ? e.message : 'No pudimos bajar el archivo.');
    }
  }

  @override
  Widget build(BuildContext context) {
    final keyboardOpen = MediaQuery.viewInsetsOf(context).bottom > 0;
    final canSend = _canWrite && (_text.text.trim().isNotEmpty || _attached.isNotEmpty);
    final budget = _budget;
    return Scaffold(
      appBar: AppBar(
        title: Text(_title ?? 'Conversación nueva', maxLines: 1, overflow: TextOverflow.ellipsis),
        actions: [
          if (_chatId != null)
            IconButton(
              tooltip: 'Eliminar la conversación',
              icon: const Icon(Icons.delete_outline_rounded),
              onPressed: _busy ? null : _delete,
            ),
          const SizedBox(width: 4),
        ],
      ),
      body: SafeArea(
        child: Column(
          children: [
            // Con el teclado abierto el lugar es para la conversación.
            if (!keyboardOpen) IaBudgetStrip(configured: _s.configured, budget: budget),
            Expanded(child: _conversation()),
            _Composer(
              controller: _text,
              maxLength: _s.maxText,
              hint: !_s.configured
                  ? 'El asistente todavía no está configurado.'
                  : budget == null
                      ? 'Todavía no tenés saldo asignado.'
                      : budget.isOut
                          ? 'Te quedaste sin saldo. Se renueva el ${dayMonth(budget.renewsOn)}.'
                          : 'Escribí tu mensaje…',
              enabled: _allowed && _loadError == null,
              attached: _attached,
              uploading: _uploading,
              settingsLabel:
                  '${optionLabel(_s.models, _model)} · Esfuerzo ${optionLabel(_s.efforts, _effort).toLowerCase()}',
              onRemoveFile:
                  _busy ? null : (f) => setState(() => _attached = _attached.where((x) => x.id != f.id).toList()),
              onAttach: _canWrite && _attached.length < _s.maxFiles ? _attach : null,
              onSettings: _busy ? null : _settings,
              onSend: canSend ? _send : null,
              busy: _busy,
            ),
          ],
        ),
      ),
    );
  }

  Widget _conversation() {
    if (_loading) return const Center(child: SizedBox.square(dimension: 26, child: AppSpinner()));
    if (_loadError != null) return ErrorView(message: _loadError!, onRetry: _load);
    if (_messages.isEmpty && !_busy && _error == null) {
      return const EmptyView(
        icon: Icons.auto_awesome_rounded,
        title: 'Preguntá lo que quieras',
        subtitle: 'Podés pedir un Excel, un PDF o un documento, adjuntar una foto o un archivo, '
            'o pedir que busque algo en la web.',
      );
    }

    final c = context.hc;
    final entries = <Widget>[
      for (final m in _messages)
        m.mine
            ? _UserBubble(message: m)
            : _AnswerBlock(message: m, models: _s.models, efforts: _s.efforts, onOpenFile: _openFile),
      if (_busy)
        Padding(
          padding: const EdgeInsets.symmetric(vertical: 6),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              if (_streaming.isNotEmpty) ...[
                MarkdownText(_streaming),
                const SizedBox(height: 6),
              ],
              Semantics(
                liveRegion: true,
                child: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    const SizedBox.square(dimension: 13, child: AppSpinner(strokeWidth: 2)),
                    const SizedBox(width: 8),
                    Flexible(
                      child: Text(
                        _status ?? 'Escribiendo…',
                        key: const Key('ia-status'),
                        style: TextStyle(fontSize: 13, color: c.textDim),
                      ),
                    ),
                  ],
                ),
              ),
            ],
          ),
        ),
      if (_error != null)
        Padding(
          padding: const EdgeInsets.symmetric(vertical: 6),
          child: InlineError(_error!, key: const Key('ia-error')),
        ),
    ];

    // Al revés (lo último abajo, pegado a la barra de escribir: la respuesta
    // que se va escribiendo queda siempre a la vista) y, si la conversación es
    // corta, arrancando desde arriba.
    return Align(
      alignment: Alignment.topCenter,
      child: ListView.builder(
        controller: _scroll,
        reverse: true,
        shrinkWrap: true,
        padding: const EdgeInsets.fromLTRB(14, 10, 14, 10),
        itemCount: entries.length,
        itemBuilder: (_, i) => entries[entries.length - 1 - i],
      ),
    );
  }
}

/// Lo que escribió la persona: a la derecha, con sus adjuntos.
class _UserBubble extends StatelessWidget {
  const _UserBubble({required this.message});
  final IaMessage message;

  @override
  Widget build(BuildContext context) {
    final c = context.hc;
    final m = message;
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 6),
      child: Align(
        alignment: Alignment.centerRight,
        child: ConstrainedBox(
          constraints: BoxConstraints(maxWidth: MediaQuery.sizeOf(context).width * 0.85),
          child: Container(
            padding: const EdgeInsets.fromLTRB(12, 8, 12, 8),
            decoration: BoxDecoration(
              color: Brand.gold.withValues(alpha: 0.16),
              border: Border.all(color: Brand.gold.withValues(alpha: 0.38)),
              borderRadius: const BorderRadius.only(
                topLeft: Radius.circular(16),
                topRight: Radius.circular(16),
                bottomLeft: Radius.circular(16),
                bottomRight: Radius.circular(4),
              ),
            ),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                if (m.body.isNotEmpty) Text(m.body, style: TextStyle(fontSize: 14, color: c.text, height: 1.4)),
                if (m.files.isNotEmpty) ...[
                  if (m.body.isNotEmpty) const SizedBox(height: 4),
                  Text(
                    'Adjunto: ${m.files.map((f) => f.name).join(', ')}',
                    style: TextStyle(fontSize: 12, color: c.textDim, height: 1.3),
                  ),
                ],
              ],
            ),
          ),
        ),
      ),
    );
  }
}

/// La respuesta de Claude: texto con formato, archivos para bajar, y abajo lo
/// que costó. Mantener apretado copia el texto.
class _AnswerBlock extends StatelessWidget {
  const _AnswerBlock({
    required this.message,
    required this.models,
    required this.efforts,
    required this.onOpenFile,
  });
  final IaMessage message;
  final List<IaOption> models;
  final List<IaOption> efforts;
  final void Function(BuildContext buttonContext, IaFileRef file) onOpenFile;

  @override
  Widget build(BuildContext context) {
    final c = context.hc;
    final m = message;
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 6),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          if (m.body.isNotEmpty)
            GestureDetector(
              onLongPress: () async {
                await Clipboard.setData(ClipboardData(text: m.body));
                if (context.mounted) showToast(context, 'Respuesta copiada');
              },
              child: MarkdownText(m.body),
            ),
          for (final f in m.files) ...[
            const SizedBox(height: 8),
            Builder(
              builder: (buttonContext) => AttachmentRow(
                key: ValueKey('ia-file-${f.id}'),
                icon: attachmentIcon(mimeOfFilename(f.name)),
                name: f.name,
                detail: 'Tocá para guardarlo o abrirlo',
                trailing: Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 10),
                  child: Icon(Icons.download_rounded, size: 20, color: c.textFaint),
                ),
                onTap: () => onOpenFile(buttonContext, f),
              ),
            ),
          ],
          if (m.note != null) ...[
            const SizedBox(height: 6),
            Text(m.note!, style: TextStyle(fontSize: 12, color: c.textDim, height: 1.3)),
          ],
          if (m.costUsd != null) ...[
            const SizedBox(height: 6),
            Text(
              [
                formatUsdSmall(m.costUsd!),
                if (m.model != null) optionLabel(models, m.model),
                if (m.effort != null) 'esfuerzo ${optionLabel(efforts, m.effort).toLowerCase()}',
              ].join(' · '),
              style: TextStyle(fontSize: 11.5, color: c.textFaint),
            ),
          ],
        ],
      ),
    );
  }
}

enum _AttachKind { gallery, camera, file }

class _AttachSheet extends StatelessWidget {
  const _AttachSheet();

  @override
  Widget build(BuildContext context) {
    ListTile option(_AttachKind kind, IconData icon, String title, String subtitle) => ListTile(
          contentPadding: EdgeInsets.zero,
          leading: Icon(icon),
          title: Text(title),
          subtitle: Text(subtitle),
          onTap: () => Navigator.of(context).pop(kind),
        );
    return SheetBody(
      title: 'Adjuntar',
      subtitle: 'Hasta 4 MB cada archivo.',
      children: [
        option(_AttachKind.gallery, Icons.photo_library_outlined, 'Foto de la galería', 'Una imagen para que la mire'),
        option(_AttachKind.camera, Icons.photo_camera_outlined, 'Sacar una foto', 'Con la cámara del teléfono'),
        option(_AttachKind.file, Icons.attach_file_rounded, 'Archivo', 'PDF, Excel, Word, CSV o lo que necesites'),
      ],
    );
  }
}

/// Barra de escribir: adjuntos listos, el modelo y esfuerzo elegidos, el texto
/// y enviar.
class _Composer extends StatelessWidget {
  const _Composer({
    required this.controller,
    required this.maxLength,
    required this.hint,
    required this.enabled,
    required this.attached,
    required this.uploading,
    required this.settingsLabel,
    required this.onRemoveFile,
    required this.onAttach,
    required this.onSettings,
    required this.onSend,
    required this.busy,
  });

  final TextEditingController controller;
  final int maxLength;
  final String hint;
  final bool enabled;
  final List<IaFileRef> attached;
  final bool uploading;
  final String settingsLabel;
  final ValueChanged<IaFileRef>? onRemoveFile;
  final VoidCallback? onAttach;
  final VoidCallback? onSettings;
  final VoidCallback? onSend;
  final bool busy;

  @override
  Widget build(BuildContext context) {
    final c = context.hc;
    return Container(
      decoration: BoxDecoration(
        color: c.surface1,
        border: Border(top: BorderSide(color: c.border)),
      ),
      padding: const EdgeInsets.fromLTRB(4, 4, 6, 6),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          if (attached.isNotEmpty || uploading)
            Padding(
              padding: const EdgeInsets.fromLTRB(8, 4, 4, 2),
              child: Wrap(
                spacing: 6,
                runSpacing: 2,
                crossAxisAlignment: WrapCrossAlignment.center,
                children: [
                  for (final f in attached)
                    InputChip(
                      key: ValueKey('ia-attached-${f.id}'),
                      label: ConstrainedBox(
                        constraints: const BoxConstraints(maxWidth: 170),
                        child: Text(f.name, maxLines: 1, overflow: TextOverflow.ellipsis),
                      ),
                      onDeleted: onRemoveFile == null ? null : () => onRemoveFile!(f),
                      deleteButtonTooltipMessage: 'Quitar ${f.name}',
                    ),
                  if (uploading)
                    Padding(
                      padding: const EdgeInsets.symmetric(vertical: 8),
                      child: Text('Subiendo…', style: TextStyle(fontSize: 12.5, color: c.textDim)),
                    ),
                ],
              ),
            ),
          // Modelo y esfuerzo: un renglón que se toca para cambiarlos.
          InkWell(
            key: const Key('ia-settings'),
            onTap: onSettings,
            borderRadius: BorderRadius.circular(8),
            child: Padding(
              padding: const EdgeInsets.fromLTRB(10, 6, 8, 6),
              child: Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Icon(Icons.tune_rounded, size: 15, color: c.textDim),
                  const SizedBox(width: 6),
                  Flexible(
                    child: Text(
                      settingsLabel,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w600, color: c.textDim),
                    ),
                  ),
                  Icon(Icons.expand_more_rounded, size: 18, color: c.textFaint),
                ],
              ),
            ),
          ),
          Row(
            crossAxisAlignment: CrossAxisAlignment.end,
            children: [
              IconButton(
                tooltip: 'Adjuntar',
                icon: const Icon(Icons.attach_file_rounded),
                onPressed: onAttach,
              ),
              Expanded(
                child: TextField(
                  key: const Key('ia-input'),
                  controller: controller,
                  enabled: enabled,
                  minLines: 1,
                  maxLines: 5,
                  keyboardType: TextInputType.multiline,
                  textCapitalization: TextCapitalization.sentences,
                  inputFormatters: [LengthLimitingTextInputFormatter(maxLength)],
                  decoration: InputDecoration(hintText: hint, hintMaxLines: 2, isDense: true),
                ),
              ),
              const SizedBox(width: 4),
              IconButton.filled(
                tooltip: busy ? 'Respondiendo…' : 'Enviar',
                icon: const Icon(Icons.send_rounded),
                onPressed: onSend,
              ),
            ],
          ),
        ],
      ),
    );
  }
}
