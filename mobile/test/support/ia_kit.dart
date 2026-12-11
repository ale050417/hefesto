// Apoyo para los tests del Asistente IA: respuestas de mentira con la forma
// real de `/api/v1/admin/ia/*`. Nunca toca la red ni la API de Claude.

import 'dart:async';
import 'dart:typed_data';
import 'dart:ui' show Rect;

import 'package:flutter_riverpod/misc.dart' show Override;
import 'package:hefesto/core/api/api_client.dart';
import 'package:hefesto/core/widgets/file_attach.dart' show PickedAttachment;
import 'package:hefesto/features/admin/ia/ia_api.dart';
import 'package:hefesto/features/admin/ia/ia_models.dart';

Map<String, dynamic> budgetJson({
  double limit = 50,
  double topup = 0,
  double spent = 12.4,
  String renewsOn = '2027-01-01',
}) {
  final available = limit + topup - spent;
  return {
    'limitUsd': limit,
    'topupUsd': topup,
    'spentUsd': spent,
    'availableUsd': available < 0 ? 0 : available,
    'periodStart': '2026-12-01',
    'renewsOn': renewsOn,
  };
}

Map<String, dynamic> chatSummaryJson(String id, String title, {String updatedAt = '2026-12-10T18:30:00.000Z'}) =>
    {'id': id, 'title': title, 'updatedAt': updatedAt};

/// JSON con la forma real de `GET /api/v1/admin/ia`.
Map<String, dynamic> statusJson({
  bool configured = true,
  bool isOwner = false,
  Map<String, dynamic>? budget,
  bool noBudget = false,
  List<Map<String, dynamic>>? chats,
}) =>
    {
      'configured': configured,
      'isOwner': isOwner,
      'budget': noBudget ? null : (budget ?? budgetJson()),
      'models': [
        {'id': 'claude-sonnet-5-5', 'label': 'Sonnet 5.5', 'hint': 'Rápido y barato. Para casi todo.'},
        {'id': 'claude-opus-5-5', 'label': 'Opus 5.5', 'hint': 'El más capaz. Cuesta el doble.'},
      ],
      'efforts': [
        {'id': 'low', 'label': 'Bajo'},
        {'id': 'medium', 'label': 'Medio'},
        {'id': 'high', 'label': 'Alto'},
        {'id': 'xhigh', 'label': 'Muy alto'},
        {'id': 'max', 'label': 'Máximo'},
      ],
      'defaults': {'model': 'claude-sonnet-5-5', 'effort': 'medium'},
      'limits': {'fileBytes': 4 * 1024 * 1024, 'files': 5, 'text': 60000},
      'chats': chats ??
          [
            chatSummaryJson('c1', 'Planilla de costos de filamento'),
            chatSummaryJson('c2', 'Texto para la publicación de Instagram', updatedAt: '2026-12-08T12:00:00.000Z'),
          ],
    };

Map<String, dynamic> messageJson(
  String role,
  String body, {
  List<Map<String, dynamic>> files = const [],
  double? costUsd,
  String? model,
  String? effort,
}) =>
    {'role': role, 'body': body, 'files': files, 'costUsd': costUsd, 'model': model, 'effort': effort};

/// Una conversación guardada: pregunta con adjunto y respuesta con formato,
/// una tabla y un archivo generado.
Map<String, dynamic> chatJson({String id = 'c1', String title = 'Planilla de costos de filamento'}) => {
      'id': id,
      'title': title,
      'model': 'claude-opus-5-5',
      'effort': 'high',
      'messages': [
        messageJson('user', 'Armame una planilla con estos costos', files: [
          {'id': 'file_in1', 'name': 'costos.csv'},
        ]),
        messageJson(
          'assistant',
          '## Planilla lista\n\nTe armé el **Excel** con los costos:\n\n'
              '- PLA: `\$ 18.000` el kilo\n- PETG: `\$ 22.000` el kilo\n\n'
              '| Material | Precio |\n|---|---|\n| PLA | 18000 |\n| PETG | 22000 |\n\n'
              'Más info en [la guía](https://hefesto3d.com.ar/guia).',
          files: [
            {'id': 'file_out1', 'name': 'costos-filamento.xlsx'},
          ],
          costUsd: 0.0123,
          model: 'claude-opus-5-5',
          effort: 'high',
        ),
      ],
    };

/// JSON con la forma real de `GET /api/v1/admin/ia/team`.
Map<String, dynamic> teamJson() => {
      'staff': [
        {'id': 'p1', 'name': 'Agustín', 'renewalDay': 1, 'status': budgetJson()},
        {'id': 'p2', 'name': 'Ale', 'renewalDay': 5, 'status': budgetJson(limit: 30, topup: 10, spent: 40)},
        {'id': 'p3', 'name': 'Antonella', 'status': null},
      ],
      'api': {
        'totalUsd': 100,
        'renewalDay': 1,
        'spentUsd': 52.4,
        'byPerson': [
          {'name': 'Ale', 'spentUsd': 40},
          {'name': 'Agustín', 'spentUsd': 12.4},
        ],
        'renewsOn': '2027-01-01',
      },
    };

/// Lo que la app mandó en un mensaje.
typedef SentTurn = ({String? chatId, String text, String model, String effort, List<IaFileRef> files});

/// API de mentira: guarda lo que la app le manda y contesta como el servidor.
/// La respuesta del chat la maneja el test con [emit] y [finish].
class FakeIaApi extends IaApi {
  FakeIaApi({Map<String, dynamic>? status, Map<String, dynamic>? team})
      : statusData = status ?? statusJson(),
        teamData = team ?? teamJson(),
        super(ApiClient());

  Map<String, dynamic> statusData;
  Map<String, dynamic> teamData;
  Map<String, dynamic> Function(String id) chatData = (id) => chatJson(id: id);

  /// Fallas a pedido (un `ApiException` o cualquier otro error).
  Object? failStatus;
  Object? failChat;
  Object? failSend;
  Object? failUpload;
  Object? failDownload;
  Object? failDelete;
  Object? failTeam;
  Object? failSave;

  int statusCalls = 0;
  final sent = <SentTurn>[];
  final uploaded = <PickedAttachment>[];
  final downloaded = <String>[];
  final deleted = <String>[];

  /// "save p1 50 1", "topup p1 10", "remove p1", "api 100 1".
  final teamCalls = <String>[];

  StreamController<IaEvent>? _turn;

  /// ¿Hay una respuesta en curso que alguien está escuchando?
  bool get listening => _turn?.hasListener ?? false;

  @override
  Future<IaStatus> status() async {
    statusCalls++;
    if (failStatus != null) throw failStatus!;
    return IaStatus.fromJson(statusData);
  }

  @override
  Future<IaChatDetail> chat(String id) async {
    if (failChat != null) throw failChat!;
    return IaChatDetail.fromJson(chatData(id));
  }

  @override
  Future<void> deleteChat(String id) async {
    if (failDelete != null) throw failDelete!;
    deleted.add(id);
    statusData = {
      ...statusData,
      'chats': [
        for (final c in (statusData['chats'] as List).cast<Map<String, dynamic>>())
          if (c['id'] != id) c,
      ],
    };
  }

  @override
  Stream<IaEvent> send({
    required String? chatId,
    required String text,
    required String model,
    required String effort,
    List<IaFileRef> files = const [],
  }) {
    sent.add((chatId: chatId, text: text, model: model, effort: effort, files: files));
    if (failSend != null) return Stream.error(failSend!);
    final turn = StreamController<IaEvent>();
    _turn = turn;
    return turn.stream;
  }

  /// Llega un evento de la respuesta en curso.
  void emit(IaEvent event) => _turn!.add(event);

  /// Llega una línea tal como la manda el servidor.
  void emitJson(Map<String, dynamic> json) => emit(IaEvent.fromJson(json)!);

  /// La conexión se cierra (bien, o con [error]).
  Future<void> finish([Object? error]) async {
    final turn = _turn!;
    if (error != null) turn.addError(error);
    await turn.close();
  }

  @override
  Future<IaFileRef> upload(PickedAttachment file) async {
    if (failUpload != null) throw failUpload!;
    uploaded.add(file);
    return IaFileRef(id: 'file_up${uploaded.length}', name: file.filename, mime: file.contentType);
  }

  @override
  Future<Uint8List> download(String fileId) async {
    if (failDownload != null) throw failDownload!;
    downloaded.add(fileId);
    return Uint8List.fromList([1, 2, 3]);
  }

  @override
  Future<IaTeam> team() async {
    if (failTeam != null) throw failTeam!;
    return IaTeam.fromJson(teamData);
  }

  String _n(double n) => n == n.roundToDouble() ? '${n.round()}' : '$n';

  @override
  Future<void> saveBudget(String profileId, {required double limitUsd, required int renewalDay}) async {
    if (failSave != null) throw failSave!;
    teamCalls.add('save $profileId ${_n(limitUsd)} $renewalDay');
  }

  @override
  Future<void> topup(String profileId, double amountUsd) async {
    if (failSave != null) throw failSave!;
    teamCalls.add('topup $profileId ${_n(amountUsd)}');
  }

  @override
  Future<void> removeBudget(String profileId) async {
    if (failSave != null) throw failSave!;
    teamCalls.add('remove $profileId');
  }

  @override
  Future<void> saveApiTotal({required double totalUsd, required int renewalDay}) async {
    if (failSave != null) throw failSave!;
    teamCalls.add('api ${_n(totalUsd)} $renewalDay');
  }
}

/// Archivos del teléfono, de mentira.
class FakeIaFiles implements IaFiles {
  FakeIaFiles({this.picks = const [], this.failPick, this.openOk = true});

  List<PickedAttachment> picks;
  Object? failPick;
  bool openOk;
  int pickCalls = 0;

  /// Nombre de cada archivo que se mandó a abrir.
  final opened = <String>[];

  @override
  Future<List<PickedAttachment>> pick() async {
    pickCalls++;
    if (failPick != null) throw failPick!;
    return picks;
  }

  @override
  Future<bool> open(Uint8List bytes, String name, {Rect? origin}) async {
    opened.add(name);
    return openOk;
  }
}

PickedAttachment fakeFile(String name, {int bytes = 1200}) =>
    PickedAttachment(bytes: Uint8List(bytes), filename: name, contentType: mimeOfFilename(name));

List<Override> iaOverrides(FakeIaApi api, {FakeIaFiles? files}) => [
      iaApiProvider.overrideWithValue(api),
      iaFilesProvider.overrideWithValue(files ?? FakeIaFiles()),
    ];
