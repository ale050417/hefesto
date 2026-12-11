import 'dart:io';
import 'dart:typed_data';
import 'dart:ui' show Rect;

import 'package:file_picker/file_picker.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:share_plus/share_plus.dart';

import '../../../core/api/api_client.dart';
import '../../../core/providers.dart';
import '../../../core/widgets/file_attach.dart' show PickedAttachment;
import 'ia_models.dart';

/// Llamadas a `/api/v1/admin/ia/*`. Lanzan `ApiException` con el mensaje en
/// castellano del servidor.
class IaApi {
  IaApi(this._api);
  final ApiClient _api;

  Future<IaStatus> status() async => IaStatus.fromJson(await _api.getJson('/admin/ia'));

  Future<IaChatDetail> chat(String id) async =>
      IaChatDetail.fromJson(await _api.getJson('/admin/ia/chats/$id'));

  /// Borra la conversación con sus archivos (lo gastado no cambia).
  Future<void> deleteChat(String id) async {
    await _api.sendJson('DELETE', '/admin/ia/chats/$id');
  }

  /// Manda un mensaje y devuelve los eventos de la respuesta a medida que
  /// llegan. Termina con un [IaDoneEvent] o un [IaErrorEvent]; si el flujo se
  /// corta antes, lanza `ApiException`.
  Stream<IaEvent> send({
    required String? chatId,
    required String text,
    required String model,
    required String effort,
    List<IaFileRef> files = const [],
  }) async* {
    final lines = _api.postNdjson('/admin/ia/chat', body: {
      'chatId': chatId,
      'text': text,
      'model': model,
      'effort': effort,
      'files': [for (final f in files) f.toJson()],
    });
    await for (final json in lines) {
      final event = IaEvent.fromJson(json);
      if (event != null) yield event;
    }
  }

  /// Sube UN archivo para adjuntar al próximo mensaje (hasta 4 MB).
  Future<IaFileRef> upload(PickedAttachment file) async => IaFileRef.fromJson(
        await _api.uploadFile(
          '/admin/ia/files',
          bytes: file.bytes,
          filename: file.filename,
          contentType: file.contentType,
        ),
      );

  /// Los bytes de un archivo que generó Claude.
  Future<Uint8List> download(String fileId) => _api.getBytes('/admin/ia/files/$fileId');

  // --- Saldos del equipo (solo el dueño) ---

  Future<IaTeam> team() async => IaTeam.fromJson(await _api.getJson('/admin/ia/team'));

  Future<void> saveBudget(String profileId, {required double limitUsd, required int renewalDay}) async {
    await _api.sendJson('PUT', '/admin/ia/team/$profileId', body: {'limitUsd': limitUsd, 'renewalDay': renewalDay});
  }

  Future<void> topup(String profileId, double amountUsd) async {
    await _api.sendJson('POST', '/admin/ia/team/$profileId/topup', body: {'amountUsd': amountUsd});
  }

  /// Le saca el acceso (las conversaciones y el historial quedan).
  Future<void> removeBudget(String profileId) async {
    await _api.sendJson('DELETE', '/admin/ia/team/$profileId');
  }

  Future<void> saveApiTotal({required double totalUsd, required int renewalDay}) async {
    await _api.sendJson('PUT', '/admin/ia/api-total', body: {'totalUsd': totalUsd, 'renewalDay': renewalDay});
  }
}

final iaApiProvider = Provider<IaApi>((ref) => IaApi(ref.watch(apiClientProvider)));

Duration? _noRetry(int count, Object error) => null;

/// Saldo, opciones y conversaciones de quien entró.
final iaStatusProvider = FutureProvider.autoDispose<IaStatus>(
  (ref) => ref.watch(iaApiProvider).status(),
  retry: _noRetry,
);

/// Saldos del equipo (solo el dueño).
final iaTeamProvider = FutureProvider.autoDispose<IaTeam>(
  (ref) => ref.watch(iaApiProvider).team(),
  retry: _noRetry,
);

/// Tras mandar un mensaje o borrar una conversación: el saldo y la lista
/// cambiaron. (Con el contenedor: la pantalla puede haberse cerrado.)
void invalidateIa(ProviderContainer container) {
  container.invalidate(iaStatusProvider);
}

/// De dónde salen los archivos para adjuntar y a dónde van los que genera
/// Claude. En la app es el teléfono ([DeviceIaFiles]); los tests ponen uno de
/// mentira con [iaFilesProvider].
abstract class IaFiles {
  /// Uno o varios archivos de cualquier tipo (vacío si se canceló).
  Future<List<PickedAttachment>> pick();

  /// Abre la hoja de compartir del teléfono con el archivo (ahí se guarda o se
  /// abre con otra app). `false` si no se pudo.
  Future<bool> open(Uint8List bytes, String name, {Rect? origin});
}

/// Nombre de archivo sin barras ni caracteres que el sistema rechaza.
String safeFileName(String name) {
  final clean = name.replaceAll(RegExp(r'[\\/:*?"<>|\x00-\x1F]'), '_').trim();
  return clean.isEmpty ? 'archivo' : clean;
}

class DeviceIaFiles implements IaFiles {
  @override
  Future<List<PickedAttachment>> pick() async {
    final result = await FilePicker.pickFiles(type: FileType.any, allowMultiple: true, withData: true);
    if (result == null) return const [];
    return [
      for (final f in result.files)
        if (f.bytes != null)
          PickedAttachment(bytes: f.bytes!, filename: f.name, contentType: mimeOfFilename(f.name)),
    ];
  }

  @override
  Future<bool> open(Uint8List bytes, String name, {Rect? origin}) async {
    try {
      final dir = Directory('${Directory.systemTemp.path}${Platform.pathSeparator}asistente');
      await dir.create(recursive: true);
      // Lo que se abrió antes ya salió: no se junta basura en el teléfono.
      await for (final old in dir.list()) {
        if (old is File) await old.delete().catchError((_) => old);
      }
      final file = File('${dir.path}${Platform.pathSeparator}${safeFileName(name)}');
      await file.writeAsBytes(bytes, flush: true);
      await SharePlus.instance.share(
        ShareParams(files: [XFile(file.path, mimeType: mimeOfFilename(name))], sharePositionOrigin: origin),
      );
      return true;
    } catch (_) {
      return false;
    }
  }
}

final iaFilesProvider = Provider<IaFiles>((ref) => DeviceIaFiles());
