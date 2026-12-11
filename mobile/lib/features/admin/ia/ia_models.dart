// Asistente IA con saldo (pedido de Agustín, 2026-12-11: tenerlo también en la
// app). Formas de `/api/v1/admin/ia/*` y los textos que se arman con ellas.

import 'package:intl/intl.dart';

import '../filamentos/parse_util.dart';

final NumberFormat _usd2 = NumberFormat('#,##0.00', 'es_AR');
final NumberFormat _usd4 = NumberFormat('#,##0.0000', 'es_AR');

/// "US$ 12,40"
String formatUsd(num n) => 'US\$ ${_usd2.format(n)}';

/// Una respuesta suele costar centavos: por debajo de 10 centavos se muestran
/// cuatro decimales ("US$ 0,0123").
String formatUsdSmall(num n) => n < 0.1 ? 'US\$ ${_usd4.format(n)}' : formatUsd(n);

/// "2027-01-01" → "1/1". Si no se entiende, vuelve lo que vino.
String dayMonth(String key) {
  final parts = key.split('-');
  if (parts.length != 3) return key;
  final m = int.tryParse(parts[1]);
  final d = int.tryParse(parts[2]);
  return m == null || d == null ? key : '$d/$m';
}

/// Lo que escribe la persona en un campo de dólares ("12,5" o "12.5"); null
/// si no es un número.
double? parseUsd(String text) {
  final t = text.trim().replaceAll(',', '.');
  if (t.isEmpty) return null;
  final n = double.tryParse(t);
  return n == null || !n.isFinite ? null : n;
}

/// Saldo del mes de una persona.
class IaBudget {
  const IaBudget({
    required this.limitUsd,
    required this.topupUsd,
    required this.spentUsd,
    required this.availableUsd,
    required this.renewsOn,
  });

  /// Lo fijo del mes.
  final double limitUsd;

  /// Lo que el dueño sumó a mano este mes.
  final double topupUsd;
  final double spentUsd;
  final double availableUsd;

  /// "AAAA-MM-DD"
  final String renewsOn;

  double get totalUsd => limitUsd + topupUsd;

  /// Menos de un centavo: no alcanza para una respuesta.
  bool get isOut => availableUsd < 0.01;

  /// 0–1: cuánto del saldo ya se gastó.
  double get spentRatio => totalUsd > 0 ? (spentUsd / totalUsd).clamp(0, 1).toDouble() : 0;

  static IaBudget? fromJson(Object? j) {
    if (j is! Map) return null;
    return IaBudget(
      limitUsd: numOf(j['limitUsd']),
      topupUsd: numOf(j['topupUsd']),
      spentUsd: numOf(j['spentUsd']),
      availableUsd: numOf(j['availableUsd']),
      renewsOn: strOf(j['renewsOn']),
    );
  }
}

/// Un modelo o un nivel de esfuerzo para elegir.
class IaOption {
  const IaOption({required this.id, required this.label, this.hint});
  final String id;
  final String label;
  final String? hint;

  factory IaOption.fromJson(Map<String, dynamic> j) =>
      IaOption(id: strOf(j['id']), label: strOf(j['label'], strOf(j['id'])), hint: strOrNull(j['hint']));
}

/// Nombre para mostrar de un modelo o esfuerzo ([id] si no está en la lista).
String optionLabel(List<IaOption> options, String? id) {
  if (id == null) return '';
  for (final o in options) {
    if (o.id == id) return o.label;
  }
  return id;
}

class IaChatSummary {
  const IaChatSummary({required this.id, required this.title, this.updatedAt});
  final String id;
  final String title;
  final DateTime? updatedAt;

  factory IaChatSummary.fromJson(Map<String, dynamic> j) => IaChatSummary(
        id: strOf(j['id']),
        title: strOf(j['title'], 'Sin título'),
        updatedAt: dateOf(j['updatedAt']),
      );
}

/// Un archivo de la conversación (subido por la persona o generado por Claude).
class IaFileRef {
  const IaFileRef({required this.id, required this.name, this.mime});
  final String id;
  final String name;

  /// Solo en los recién subidos (hace falta para mandar el mensaje).
  final String? mime;

  factory IaFileRef.fromJson(Map<String, dynamic> j) =>
      IaFileRef(id: strOf(j['id']), name: strOf(j['name'], 'archivo'), mime: strOrNull(j['mime']));

  Map<String, dynamic> toJson() => {'id': id, 'name': name, 'mime': mime ?? 'application/octet-stream'};
}

List<IaFileRef> _filesOf(Object? v) => [
      for (final f in mapsOf(v))
        if (strOf(f['id']).isNotEmpty) IaFileRef.fromJson(f),
    ];

class IaMessage {
  const IaMessage({
    required this.mine,
    required this.body,
    this.files = const [],
    this.costUsd,
    this.model,
    this.effort,
    this.note,
  });

  /// Lo escribió la persona (si no, es la respuesta de Claude).
  final bool mine;
  final String body;
  final List<IaFileRef> files;

  /// Lo que costó la respuesta (null en los mensajes de la persona).
  final double? costUsd;
  final String? model;
  final String? effort;

  /// Aviso de una respuesta que quedó cortada.
  final String? note;

  factory IaMessage.fromJson(Map<String, dynamic> j) => IaMessage(
        mine: j['role'] != 'assistant',
        body: '${j['body'] ?? ''}',
        files: _filesOf(j['files']),
        costUsd: j['costUsd'] == null ? null : numOf(j['costUsd']),
        model: strOrNull(j['model']),
        effort: strOrNull(j['effort']),
      );
}

/// `GET /admin/ia`: lo que hace falta para abrir el asistente.
class IaStatus {
  const IaStatus({
    this.configured = false,
    this.isOwner = false,
    this.budget,
    this.models = const [],
    this.efforts = const [],
    this.defaultModel = '',
    this.defaultEffort = '',
    this.maxFileBytes = 4 * 1024 * 1024,
    this.maxFiles = 5,
    this.maxText = 60000,
    this.chats = const [],
  });

  /// false = al servidor le falta la key de la API.
  final bool configured;

  /// El dueño: además ve y maneja los saldos del equipo.
  final bool isOwner;

  /// null = todavía no le asignaron saldo.
  final IaBudget? budget;
  final List<IaOption> models;
  final List<IaOption> efforts;
  final String defaultModel;
  final String defaultEffort;
  final int maxFileBytes;
  final int maxFiles;
  final int maxText;

  /// Conversaciones guardadas, la más nueva primero.
  final List<IaChatSummary> chats;

  factory IaStatus.fromJson(Map<String, dynamic> j) {
    final models = mapsOf(j['models']).map(IaOption.fromJson).where((o) => o.id.isNotEmpty).toList();
    final efforts = mapsOf(j['efforts']).map(IaOption.fromJson).where((o) => o.id.isNotEmpty).toList();
    final defaults = j['defaults'] is Map ? j['defaults'] as Map : const {};
    final limits = j['limits'] is Map ? j['limits'] as Map : const {};
    String pick(List<IaOption> options, Object? wanted) {
      final id = strOf(wanted);
      if (options.any((o) => o.id == id)) return id;
      return options.isEmpty ? id : options.first.id;
    }

    return IaStatus(
      configured: boolOf(j['configured']),
      isOwner: boolOf(j['isOwner']),
      budget: IaBudget.fromJson(j['budget']),
      models: models,
      efforts: efforts,
      defaultModel: pick(models, defaults['model']),
      defaultEffort: pick(efforts, defaults['effort']),
      maxFileBytes: intOf(limits['fileBytes'], 4 * 1024 * 1024),
      maxFiles: intOf(limits['files'], 5),
      maxText: intOf(limits['text'], 60000),
      chats: mapsOf(j['chats']).map(IaChatSummary.fromJson).where((c) => c.id.isNotEmpty).toList(),
    );
  }
}

/// `GET /admin/ia/chats/:id`.
class IaChatDetail {
  const IaChatDetail({
    required this.id,
    required this.title,
    required this.model,
    required this.effort,
    required this.messages,
  });
  final String id;
  final String title;
  final String model;
  final String effort;
  final List<IaMessage> messages;

  factory IaChatDetail.fromJson(Map<String, dynamic> j) => IaChatDetail(
        id: strOf(j['id']),
        title: strOf(j['title'], 'Sin título'),
        model: strOf(j['model']),
        effort: strOf(j['effort']),
        messages: mapsOf(j['messages']).map(IaMessage.fromJson).toList(),
      );
}

/// Un evento del chat en streaming (una línea de `POST /admin/ia/chat`).
sealed class IaEvent {
  const IaEvent();

  /// Null si la línea no es un evento conocido (un servidor más nuevo puede
  /// sumar tipos: se ignoran).
  static IaEvent? fromJson(Map<String, dynamic> j) => switch (j['type']) {
        'text' => IaTextEvent('${j['delta'] ?? ''}'),
        'status' => IaStatusEvent(strOf(j['text'])),
        'done' => IaDoneEvent(
            chatId: strOf(j['chatId']),
            title: strOf(j['title'], 'Sin título'),
            costUsd: numOf(j['costUsd']),
            files: _filesOf(j['files']),
            budget: IaBudget.fromJson(j['budget']),
            note: strOrNull(j['note']),
          ),
        'error' => IaErrorEvent(
            strOf(j['message'], 'El asistente no pudo responder.'),
            budget: IaBudget.fromJson(j['budget']),
          ),
        _ => null,
      };
}

/// Un pedazo más de la respuesta.
class IaTextEvent extends IaEvent {
  const IaTextEvent(this.delta);
  final String delta;
}

/// Qué está haciendo ("Pensando…", "Buscando en la web…").
class IaStatusEvent extends IaEvent {
  const IaStatusEvent(this.text);
  final String text;
}

/// La respuesta terminó y quedó guardada.
class IaDoneEvent extends IaEvent {
  const IaDoneEvent({
    required this.chatId,
    required this.title,
    required this.costUsd,
    this.files = const [],
    this.budget,
    this.note,
  });
  final String chatId;
  final String title;
  final double costUsd;
  final List<IaFileRef> files;
  final IaBudget? budget;
  final String? note;
}

/// El turno falló: no quedó guardado (lo gastado hasta ahí sí se cobra).
class IaErrorEvent extends IaEvent {
  const IaErrorEvent(this.message, {this.budget});
  final String message;
  final IaBudget? budget;
}

/// Una persona del equipo con su saldo (vista del dueño).
class IaStaffBudget {
  const IaStaffBudget({required this.id, required this.name, this.renewalDay, this.status});
  final String id;
  final String name;
  final int? renewalDay;

  /// null = todavía no tiene saldo asignado.
  final IaBudget? status;

  factory IaStaffBudget.fromJson(Map<String, dynamic> j) => IaStaffBudget(
        id: strOf(j['id']),
        name: strOf(j['name'], 'Sin nombre'),
        renewalDay: j['renewalDay'] == null ? null : intOf(j['renewalDay'], 1),
        status: IaBudget.fromJson(j['status']),
      );
}

/// El total de API del dueño contra lo que gastó el equipo este mes.
class IaApiTotal {
  const IaApiTotal({
    this.totalUsd = 0,
    this.renewalDay = 1,
    this.spentUsd = 0,
    this.byPerson = const [],
    this.renewsOn = '',
  });
  final double totalUsd;
  final int renewalDay;
  final double spentUsd;
  final List<({String name, double spentUsd})> byPerson;
  final String renewsOn;

  double get leftUsd => totalUsd > spentUsd ? totalUsd - spentUsd : 0;
  double get spentRatio => totalUsd > 0 ? (spentUsd / totalUsd).clamp(0, 1).toDouble() : 0;

  factory IaApiTotal.fromJson(Map<String, dynamic> j) => IaApiTotal(
        totalUsd: numOf(j['totalUsd']),
        renewalDay: intOf(j['renewalDay'], 1),
        spentUsd: numOf(j['spentUsd']),
        byPerson: [
          for (final p in mapsOf(j['byPerson']))
            (name: strOf(p['name'], 'Sin nombre'), spentUsd: numOf(p['spentUsd'])),
        ],
        renewsOn: strOf(j['renewsOn']),
      );
}

/// `GET /admin/ia/team`.
class IaTeam {
  const IaTeam({this.staff = const [], this.api = const IaApiTotal()});
  final List<IaStaffBudget> staff;
  final IaApiTotal api;

  factory IaTeam.fromJson(Map<String, dynamic> j) => IaTeam(
        staff: mapsOf(j['staff']).map(IaStaffBudget.fromJson).where((s) => s.id.isNotEmpty).toList(),
        api: j['api'] is Map ? IaApiTotal.fromJson(Map<String, dynamic>.from(j['api'] as Map)) : const IaApiTotal(),
      );
}

/// Tipo de contenido de un archivo cualquiera según su extensión, para
/// adjuntarlo al asistente (que acepta todo: lo que no conoce va como
/// archivo genérico y Claude lo abre con código).
String mimeOfFilename(String filename) {
  final dot = filename.lastIndexOf('.');
  final ext = dot < 0 ? '' : filename.substring(dot + 1).toLowerCase();
  return _mimes[ext] ?? 'application/octet-stream';
}

const _mimes = <String, String>{
  'jpg': 'image/jpeg',
  'jpeg': 'image/jpeg',
  'png': 'image/png',
  'gif': 'image/gif',
  'webp': 'image/webp',
  'pdf': 'application/pdf',
  'txt': 'text/plain',
  'csv': 'text/csv',
  'md': 'text/markdown',
  'json': 'application/json',
  'xml': 'application/xml',
  'html': 'text/html',
  'xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'xls': 'application/vnd.ms-excel',
  'docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'doc': 'application/msword',
  'pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'zip': 'application/zip',
  'stl': 'model/stl',
  '3mf': 'model/3mf',
};
