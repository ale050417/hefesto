// Pruebas "teléfono real" del Asistente IA (pedido de Agustín, 2026-12-11:
// tenerlo también en la app): la portada con el saldo y las conversaciones, el
// chat (respuesta que se va escribiendo, estados, adjuntos, modelo y esfuerzo,
// archivos generados, errores) y los saldos del equipo del dueño.
//
// Cada pantalla y hoja se dibuja en el teléfono más chico (360×640 con barra
// de tres botones) y en un iPhone con notch, y lo que lleva campos también con
// el teclado abierto y con letra grande. Con SHOT_DIR=carpeta guarda capturas.
// Todo con una API de mentira: nunca se llama a Claude.

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/misc.dart' show Override;
import 'package:flutter_test/flutter_test.dart';
import 'package:hefesto/core/api/api_client.dart';
import 'package:hefesto/core/api/models.dart';
import 'package:hefesto/core/widgets/photo_picker.dart';
import 'package:hefesto/features/admin/admin_widgets.dart';
import 'package:hefesto/features/admin/ia/ia_chat_screen.dart';
import 'package:hefesto/features/admin/ia/ia_models.dart';
import 'package:hefesto/features/admin/ia/ia_screen.dart';
import 'package:hefesto/features/admin/ia/ia_team_screen.dart';

import 'support/device_kit.dart';
import 'support/ia_kit.dart';
import 'support/photo_kit.dart' show FakePhotoSource, fakePhoto;

class _Case {
  const _Case(this.phone, [this.scale = 1]);
  final Phone phone;
  final double scale;

  String get tag => scale == 1 ? '' : '_grande';
  String get label => '${phone.name}${scale == 1 ? '' : ' con letra 1,3×'}';
}

/// Lo obligatorio: el más chico, el iPhone con notch y el chico con letra grande.
const _cases = [_Case(Phone.small), _Case(Phone.iphone), _Case(Phone.small, 1.3)];

final MeInfo _operador = staffWith(const [], role: 'operator');

final _input = find.byKey(const Key('ia-input'));
final _sendButton = find.widgetWithIcon(IconButton, Icons.send_rounded);
final _attachButton = find.widgetWithIcon(IconButton, Icons.attach_file_rounded);

bool _enabled(WidgetTester tester, Finder button) => tester.widget<IconButton>(button).onPressed != null;

Future<void> _tap(WidgetTester tester, Finder finder) async {
  await tester.ensureVisible(finder);
  await tester.pump();
  await tester.tap(finder);
  await settle(tester);
}

Future<void> _type(WidgetTester tester, String text) async {
  await tester.enterText(_input, text);
  await tester.pump();
}

Future<void> _show(
  WidgetTester tester,
  Widget screen,
  FakeIaApi api, {
  _Case on = const _Case(Phone.small),
  FakeIaFiles? files,
  List<Override> more = const [],
}) =>
    pumpPhone(
      tester,
      screen,
      phone: on.phone,
      textScale: on.scale,
      me: _operador,
      overrides: [...iaOverrides(api, files: files), ...more],
    );

Future<FakeIaApi> _openChat(
  WidgetTester tester, {
  _Case on = const _Case(Phone.small),
  FakeIaApi? api,
  Map<String, dynamic>? status,
  String? chatId,
  FakeIaFiles? files,
  List<Override> more = const [],
}) async {
  final fake = api ?? FakeIaApi(status: status);
  await _show(
    tester,
    IaChatScreen(status: IaStatus.fromJson(fake.statusData), chatId: chatId),
    fake,
    on: on,
    files: files,
    more: more,
  );
  return fake;
}

/// Sube por la conversación (lo viejo queda arriba y se dibuja recién al
/// llegar) hasta que [finder] esté a la vista.
Future<void> _scrollUpTo(WidgetTester tester, Finder finder) async {
  await tester.dragUntilVisible(finder, find.byType(ListView), const Offset(0, 200));
  await settle(tester, 3);
}

/// Lo que dice el aviso rojo del chat.
String _errorText(WidgetTester tester) => tester
    .widgetList<Text>(find.descendant(of: find.byKey(const Key('ia-error')), matching: find.byType(Text)))
    .map((t) => t.data ?? '')
    .join(' ');

void main() {
  final copied = <String>[];

  setUpAll(() async {
    await setUpDeviceKit();
    TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
        .setMockMethodCallHandler(SystemChannels.platform, (call) async {
      if (call.method == 'Clipboard.setData') copied.add('${(call.arguments as Map)['text']}');
      return null;
    });
  });

  setUp(copied.clear);

  // =========================================================================
  group('Portada', () {
    for (final on in _cases) {
      testWidgets('saldo, conversación nueva y las guardadas en ${on.label}', (tester) async {
        final api = FakeIaApi();
        await _show(tester, const AdminIaScreen(), api, on: on);
        expect(find.text('Asistente IA'), findsOneWidget);
        expect(find.textContaining('US\$ 37,60', findRichText: true), findsOneWidget);
        expect(find.text('Se renueva el 1/1'), findsOneWidget);
        expect(find.text('Conversación nueva'), findsOneWidget);
        expect(find.text('Planilla de costos de filamento'), findsOneWidget);
        // Quien no es el dueño no ve los saldos del equipo.
        expect(find.text('Saldos del equipo'), findsNothing);
        await shoot(tester, 'ia_portada${on.tag}');
        await scrollToEnd(tester);
        expectReachable(tester, find.text('Texto para la publicación de Instagram'), what: 'la última conversación');
      });
    }

    testWidgets('sin saldo asignado: el aviso, y se puede entrar igual a mirar', (tester) async {
      await _show(tester, const AdminIaScreen(), FakeIaApi(status: statusJson(noBudget: true, chats: [])));
      expect(find.textContaining('Todavía no tenés saldo asignado'), findsOneWidget);
      expect(find.text('Tus conversaciones van a quedar guardadas acá.'), findsOneWidget);
      await shoot(tester, 'ia_portada_sin_saldo');
    });

    testWidgets('servidor sin configurar: lo dice', (tester) async {
      await _show(tester, const AdminIaScreen(), FakeIaApi(status: statusJson(configured: false)));
      expect(find.textContaining('no está configurado en el servidor'), findsOneWidget);
    });

    testWidgets('saldo agotado: en rojo y con la fecha', (tester) async {
      await _show(
        tester,
        const AdminIaScreen(),
        FakeIaApi(status: statusJson(budget: budgetJson(spent: 50))),
      );
      expect(find.text('Sin saldo · se renueva el 1/1'), findsOneWidget);
    });

    testWidgets('no se pudo traer: aviso con Reintentar que vuelve a pedir', (tester) async {
      final api = FakeIaApi()..failStatus = ApiException('offline', 'No pudimos conectarnos.');
      await _show(tester, const AdminIaScreen(), api);
      expect(find.text('No pudimos conectarnos.'), findsOneWidget);
      api.failStatus = null;
      await _tap(tester, find.text('Reintentar'));
      expect(find.text('Conversación nueva'), findsOneWidget);
    });

    testWidgets('una cuenta que no es del equipo no entra', (tester) async {
      await pumpPhone(
        tester,
        const AdminIaScreen(),
        phone: Phone.small,
        me: MeInfo.fromJson({'id': 'u9', 'role': 'customer', 'isStaff': false}),
        overrides: iaOverrides(FakeIaApi()),
      );
      expect(find.byType(AccessDenied), findsOneWidget);
    });

    testWidgets('eliminar una conversación pide confirmar y la saca de la lista', (tester) async {
      final api = FakeIaApi();
      await _show(tester, const AdminIaScreen(), api);
      await _tap(tester, find.byTooltip('Eliminar "Planilla de costos de filamento"'));
      expect(find.text('¿Eliminar la conversación?'), findsOneWidget);
      await shoot(tester, 'ia_portada_eliminar');
      await _tap(tester, find.text('Eliminar'));
      expect(api.deleted, ['c1']);
      expect(find.text('Planilla de costos de filamento'), findsNothing);
      expect(find.text('Conversación eliminada'), findsOneWidget);
    });

    testWidgets('cancelar no borra nada', (tester) async {
      final api = FakeIaApi();
      await _show(tester, const AdminIaScreen(), api);
      await _tap(tester, find.byTooltip('Eliminar "Planilla de costos de filamento"'));
      await _tap(tester, find.text('Cancelar'));
      expect(api.deleted, isEmpty);
      expect(find.text('Planilla de costos de filamento'), findsOneWidget);
    });

    testWidgets('tocar una conversación la abre; al volver se pide el saldo de nuevo', (tester) async {
      final api = FakeIaApi();
      await _show(tester, const AdminIaScreen(), api);
      final before = api.statusCalls;
      await _tap(tester, find.text('Planilla de costos de filamento'));
      expect(find.byType(IaChatScreen), findsOneWidget);
      expect(find.text('US\$ 0,0123 · Opus 5.5 · esfuerzo alto'), findsOneWidget);
      await _tap(tester, find.byTooltip('Atrás'));
      expect(find.byType(IaChatScreen), findsNothing);
      expect(api.statusCalls, greaterThan(before));
    });

    testWidgets('el dueño ve "Saldos del equipo" y entra', (tester) async {
      final api = FakeIaApi(status: statusJson(isOwner: true));
      await _show(tester, const AdminIaScreen(), api, on: const _Case(Phone.iphone));
      await _tap(tester, find.text('Saldos del equipo'));
      expect(find.byType(IaTeamScreen), findsOneWidget);
      expect(find.text('Tu API este mes'), findsOneWidget);
    });
  });

  // =========================================================================
  group('Chat', () {
    for (final on in _cases) {
      testWidgets('conversación nueva: escribir con el teclado abierto en ${on.label}', (tester) async {
        await _openChat(tester, on: on);
        expect(find.text('Conversación nueva'), findsOneWidget);
        expect(find.text('Preguntá lo que quieras'), findsOneWidget);
        expect(find.text('Sonnet 5.5 · Esfuerzo medio'), findsOneWidget);
        expect(_enabled(tester, _sendButton), isFalse, reason: 'sin texto no se manda nada');
        await shoot(tester, 'ia_chat_vacio${on.tag}');

        await openKeyboard(tester, _input);
        await _type(tester, 'Hola, ¿me armás un presupuesto?');
        expectFocusedFieldVisible(tester);
        expectReachable(tester, _sendButton, what: 'el botón de enviar');
        expect(_enabled(tester, _sendButton), isTrue);
        await shoot(tester, 'ia_chat_teclado${on.tag}');
      });

      testWidgets('la respuesta se va escribiendo, con sus estados, en ${on.label}', (tester) async {
        final api = await _openChat(tester, on: on);
        await _type(tester, 'Buscame el precio del PLA');
        await _tap(tester, _sendButton);

        final turn = api.sent.single;
        expect(turn.chatId, isNull);
        expect(turn.text, 'Buscame el precio del PLA');
        expect(turn.model, 'claude-sonnet-5-5');
        expect(turn.effort, 'medium');
        expect(turn.files, isEmpty);
        expect(find.text('Buscame el precio del PLA'), findsOneWidget, reason: 'la pregunta queda en la lista');
        expect(tester.widget<TextField>(_input).controller!.text, isEmpty);
        expect(find.text('Pensando…'), findsOneWidget);
        expect(_enabled(tester, _sendButton), isFalse, reason: 'mientras responde no se manda otro');

        api.emit(const IaStatusEvent('Buscando en la web…'));
        await settle(tester, 2);
        expect(find.text('Buscando en la web…'), findsOneWidget);
        await shoot(tester, 'ia_chat_estado${on.tag}');

        api.emit(const IaTextEvent('El **PLA** está a '));
        await settle(tester, 2);
        expect(find.textContaining('El PLA está a', findRichText: true), findsOneWidget);
        expect(find.text('Escribiendo…'), findsOneWidget);
        api.emit(const IaTextEvent('\$ 18.000 el kilo.'));
        await settle(tester, 2);
        expect(find.textContaining('18.000 el kilo', findRichText: true), findsOneWidget);
        await shoot(tester, 'ia_chat_escribiendo${on.tag}');

        api.emitJson({
          'type': 'done',
          'chatId': 'c9',
          'title': 'Buscame el precio del PLA',
          'costUsd': 0.0345,
          'files': [
            {'id': 'file_g1', 'name': 'precios.xlsx'},
          ],
          'budget': budgetJson(spent: 12.43),
        });
        await api.finish();
        await settle(tester);

        expect(find.byKey(const Key('ia-status')), findsNothing);
        expect(find.text('US\$ 0,0345 · Sonnet 5.5 · esfuerzo medio'), findsOneWidget);
        expect(find.text('precios.xlsx'), findsOneWidget);
        expect(find.textContaining('US\$ 37,57', findRichText: true), findsOneWidget, reason: 'el saldo se actualiza');
        expect(find.text('Buscame el precio del PLA'), findsNWidgets(2), reason: 'el título pasa a la barra');
        expect(find.byTooltip('Eliminar la conversación'), findsOneWidget);
        expectNoLayoutErrors(tester, 'al terminar la respuesta');
        await shoot(tester, 'ia_chat_respuesta${on.tag}');

        // El mensaje siguiente va a la conversación que se acaba de crear.
        await _type(tester, '¿Y el PETG?');
        await _tap(tester, _sendButton);
        expect(api.sent.last.chatId, 'c9');
      });
    }

    testWidgets('si el asistente avisa un error, la pregunta vuelve al cuadro para reintentar', (tester) async {
      final api = await _openChat(tester);
      await _type(tester, 'Hola');
      await _tap(tester, _sendButton);
      api.emit(const IaTextEvent('Empecé a…'));
      await settle(tester, 2);
      api.emitJson({
        'type': 'error',
        'message': 'La API está con mucho uso. Probá en un rato.',
        'budget': budgetJson(spent: 13),
      });
      await api.finish();
      await settle(tester);

      expect(_errorText(tester), 'La API está con mucho uso. Probá en un rato.');
      expect(tester.widget<TextField>(_input).controller!.text, 'Hola');
      expect(find.textContaining('Empecé a', findRichText: true), findsNothing);
      expect(find.textContaining('US\$ 37,00', findRichText: true), findsOneWidget, reason: 'lo gastado igual se cobra');
      expect(_enabled(tester, _sendButton), isTrue);
      await shoot(tester, 'ia_chat_error');
    });

    testWidgets('un rechazo antes de empezar muestra su motivo', (tester) async {
      final api = FakeIaApi()
        ..failSend = ApiException('rate_limited', 'Demasiados mensajes seguidos. Esperá un minuto.', status: 429);
      await _openChat(tester, api: api);
      await _type(tester, 'Hola');
      await _tap(tester, _sendButton);
      expect(_errorText(tester), 'Demasiados mensajes seguidos. Esperá un minuto.');
      expect(tester.widget<TextField>(_input).controller!.text, 'Hola');
    });

    testWidgets('si la conexión se corta a mitad, avisa que puede haberse guardado', (tester) async {
      final api = await _openChat(tester);
      await _type(tester, 'Hola');
      await _tap(tester, _sendButton);
      api.emit(const IaTextEvent('Una parte'));
      await settle(tester, 2);
      await api.finish(); // se cierra sin "done"
      await settle(tester);
      expect(_errorText(tester), contains('Se cortó la conexión'));
      expect(find.byKey(const Key('ia-status')), findsNothing);
    });

    testWidgets('sin conexión a mitad de la respuesta: mismo aviso', (tester) async {
      final api = await _openChat(tester);
      await _type(tester, 'Hola');
      await _tap(tester, _sendButton);
      api.emit(const IaTextEvent('Una parte'));
      await settle(tester, 2);
      await api.finish(ApiException('offline', 'Se cortó la conexión antes de terminar.'));
      await settle(tester);
      expect(_errorText(tester), contains('si la respuesta llegó a guardarse'));
    });

    testWidgets('salir del chat mientras responde deja de escuchar sin romper', (tester) async {
      final api = FakeIaApi();
      await _show(tester, const AdminIaScreen(), api);
      await _tap(tester, find.text('Conversación nueva'));
      await _type(tester, 'Hola');
      await _tap(tester, _sendButton);
      expect(api.listening, isTrue);
      await _tap(tester, find.byTooltip('Atrás'));
      expect(api.listening, isFalse);
      expectNoLayoutErrors(tester, 'al salir del chat');
    });

    for (final on in _cases) {
      testWidgets('una conversación guardada: formato, tabla, archivo y costo en ${on.label}', (tester) async {
        final files = FakeIaFiles();
        final api = await _openChat(tester, on: on, chatId: 'c1', files: files);
        expect(find.text('Planilla de costos de filamento'), findsOneWidget);
        // Abre en lo último: el final de la respuesta, con su costo.
        expect(find.text('US\$ 0,0123 · Opus 5.5 · esfuerzo alto'), findsOneWidget);
        expect(find.byType(Table), findsOneWidget);
        // Sigue con el modelo y el esfuerzo que venía usando.
        expect(find.text('Opus 5.5 · Esfuerzo alto'), findsOneWidget);
        await shoot(tester, 'ia_chat_guardada${on.tag}');
        await _scrollUpTo(tester, find.text('Adjunto: costos.csv'));
        expect(find.textContaining('Planilla lista', findRichText: true), findsOneWidget);
        expectNoLayoutErrors(tester, 'al subir por la conversación');
        await shoot(tester, 'ia_chat_guardada_arriba${on.tag}');

        await _tap(tester, find.text('costos-filamento.xlsx'));
        expect(api.downloaded, ['file_out1']);
        expect(files.opened, ['costos-filamento.xlsx']);
      });
    }

    testWidgets('mantener apretada una respuesta la copia', (tester) async {
      await _openChat(tester, chatId: 'c1', on: const _Case(Phone.iphone));
      await tester.longPress(find.textContaining('Planilla lista', findRichText: true));
      await settle(tester);
      expect(copied.single, startsWith('## Planilla lista'));
      expect(find.text('Respuesta copiada'), findsOneWidget);
    });

    testWidgets('si el archivo ya no está, lo avisa', (tester) async {
      final api = FakeIaApi()..failDownload = ApiException('not_found', 'El archivo ya no está disponible.');
      await _openChat(tester, api: api, chatId: 'c1', on: const _Case(Phone.iphone));
      await _tap(tester, find.text('costos-filamento.xlsx'));
      expect(find.text('El archivo ya no está disponible.'), findsOneWidget);
    });

    testWidgets('la conversación ya no existe: aviso con Reintentar', (tester) async {
      final api = FakeIaApi()..failChat = ApiException('not_found', 'Esa conversación ya no existe.');
      await _openChat(tester, api: api, chatId: 'c1');
      expect(find.text('Esa conversación ya no existe.'), findsOneWidget);
      expect(find.text('Reintentar'), findsOneWidget);
      expect(_enabled(tester, _sendButton), isFalse);
    });

    testWidgets('eliminar desde el chat pide confirmar y vuelve', (tester) async {
      final api = FakeIaApi();
      await _show(tester, const AdminIaScreen(), api);
      await _tap(tester, find.text('Planilla de costos de filamento'));
      await _tap(tester, find.byTooltip('Eliminar la conversación'));
      await _tap(tester, find.text('Eliminar'));
      expect(api.deleted, ['c1']);
      expect(find.byType(IaChatScreen), findsNothing);
      expect(find.text('Planilla de costos de filamento'), findsNothing);
    });

    for (final on in _cases) {
      testWidgets('modelo y esfuerzo se eligen en una hoja en ${on.label}', (tester) async {
        final api = await _openChat(tester, on: on);
        await _tap(tester, find.byKey(const Key('ia-settings')));
        expect(find.text('Modelo y esfuerzo'), findsOneWidget);
        expectReachable(tester, find.text('Listo'), what: 'el botón Listo');
        await shoot(tester, 'ia_chat_modelo${on.tag}');
        await _tap(tester, find.byKey(const ValueKey('ia-model-claude-opus-5-5')));
        await _tap(tester, find.byKey(const ValueKey('ia-effort-max')));
        await _tap(tester, find.text('Listo'));
        expect(find.text('Opus 5.5 · Esfuerzo máximo'), findsOneWidget);

        await _type(tester, 'Pensalo bien');
        await _tap(tester, _sendButton);
        expect(api.sent.single.model, 'claude-opus-5-5');
        expect(api.sent.single.effort, 'max');
      });
    }

    testWidgets('cerrar la hoja sin tocar "Listo" no cambia nada', (tester) async {
      await _openChat(tester);
      await _tap(tester, find.byKey(const Key('ia-settings')));
      await _tap(tester, find.byKey(const ValueKey('ia-model-claude-opus-5-5')));
      await tester.tapAt(const Offset(180, 40)); // afuera de la hoja
      await settle(tester);
      expect(find.text('Sonnet 5.5 · Esfuerzo medio'), findsOneWidget);
    });

    for (final on in _cases) {
      testWidgets('adjuntar un archivo: se sube, queda listo y va con el mensaje en ${on.label}', (tester) async {
        final files = FakeIaFiles(picks: [fakeFile('ventas de diciembre con un nombre bien largo.xlsx')]);
        final api = await _openChat(tester, on: on, files: files);
        await _tap(tester, _attachButton);
        expect(find.text('Hasta 4 MB cada archivo.'), findsOneWidget);
        await shoot(tester, 'ia_chat_adjuntar${on.tag}');
        await _tap(tester, find.text('Archivo'));
        expect(api.uploaded.single.filename, 'ventas de diciembre con un nombre bien largo.xlsx');
        expect(api.uploaded.single.contentType, contains('spreadsheetml'));
        expect(find.byKey(const ValueKey('ia-attached-file_up1')), findsOneWidget);
        expect(_enabled(tester, _sendButton), isTrue, reason: 'un archivo solo ya se puede mandar');
        expectNoLayoutErrors(tester, 'con un adjunto de nombre largo');
        await shoot(tester, 'ia_chat_adjunto${on.tag}');

        await _tap(tester, _sendButton);
        expect(api.sent.single.text, isEmpty);
        expect(api.sent.single.files.single.toJson(), {
          'id': 'file_up1',
          'name': 'ventas de diciembre con un nombre bien largo.xlsx',
          'mime': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        });
        expect(find.byKey(const ValueKey('ia-attached-file_up1')), findsNothing);
        expect(find.textContaining('Adjunto: ventas de diciembre'), findsOneWidget);
      });
    }

    testWidgets('una foto de la galería también se adjunta', (tester) async {
      final photos = FakePhotoSource(gallery: [fakePhoto('pieza.jpg')]);
      final api = await _openChat(tester, more: [photoSourceProvider.overrideWithValue(photos)]);
      await _tap(tester, _attachButton);
      await _tap(tester, find.text('Foto de la galería'));
      expect(api.uploaded.single.filename, 'pieza.jpg');
      expect(api.uploaded.single.contentType, 'image/jpeg');
    });

    testWidgets('un archivo de más de 4 MB no se sube y lo dice', (tester) async {
      final files = FakeIaFiles(picks: [fakeFile('video.mp4', bytes: 4 * 1024 * 1024 + 1), fakeFile('ok.pdf')]);
      final api = await _openChat(tester, files: files);
      await _tap(tester, _attachButton);
      await _tap(tester, find.text('Archivo'));
      expect(api.uploaded.map((f) => f.filename), ['ok.pdf']);
      expect(_errorText(tester), contains('"video.mp4" pesa más de'));
    });

    testWidgets('si el servidor rechaza el archivo, muestra el motivo', (tester) async {
      final api = FakeIaApi()..failUpload = ApiException('forbidden', 'Todavía no tenés saldo asignado.');
      await _openChat(tester, api: api, files: FakeIaFiles(picks: [fakeFile('a.pdf')]));
      await _tap(tester, _attachButton);
      await _tap(tester, find.text('Archivo'));
      expect(_errorText(tester), '"a.pdf": Todavía no tenés saldo asignado.');
      expect(find.byType(InputChip), findsNothing);
    });

    testWidgets('entran hasta 5 archivos; con 5 no se puede adjuntar más; la cruz saca uno', (tester) async {
      final files = FakeIaFiles(picks: [for (var i = 1; i <= 7; i++) fakeFile('a$i.pdf')]);
      final api = await _openChat(tester, files: files, on: const _Case(Phone.iphone));
      await _tap(tester, _attachButton);
      await _tap(tester, find.text('Archivo'));
      expect(api.uploaded.length, 5);
      expect(_errorText(tester), contains('hasta 5 archivos'));
      expect(_enabled(tester, _attachButton), isFalse);
      expectNoLayoutErrors(tester, 'con cinco adjuntos');
      await shoot(tester, 'ia_chat_cinco_adjuntos');

      await _tap(tester, find.byTooltip('Quitar a1.pdf'));
      expect(find.byKey(const ValueKey('ia-attached-file_up1')), findsNothing);
      expect(_enabled(tester, _attachButton), isTrue);
    });

    testWidgets('permiso de archivos negado: aviso claro', (tester) async {
      await _openChat(tester, files: FakeIaFiles(failPick: Exception('denegado')));
      await _tap(tester, _attachButton);
      await _tap(tester, find.text('Archivo'));
      expect(_errorText(tester), contains('No pudimos abrir tus archivos'));
    });

    testWidgets('sin saldo asignado no se puede escribir ni adjuntar', (tester) async {
      await _openChat(tester, status: statusJson(noBudget: true));
      expect(find.textContaining('Pedíselo a Ale'), findsOneWidget);
      expect(tester.widget<TextField>(_input).enabled, isFalse);
      expect(_enabled(tester, _attachButton), isFalse);
      expect(_enabled(tester, _sendButton), isFalse);
      await shoot(tester, 'ia_chat_sin_saldo');
    });

    testWidgets('saldo agotado: dice cuándo se renueva y no deja escribir', (tester) async {
      await _openChat(tester, status: statusJson(budget: budgetJson(spent: 50)));
      expect(find.text('Sin saldo · se renueva el 1/1'), findsOneWidget);
      expect(tester.widget<TextField>(_input).enabled, isFalse);
    });

    testWidgets('servidor sin configurar: no deja escribir', (tester) async {
      await _openChat(tester, status: statusJson(configured: false));
      expect(find.textContaining('no está configurado en el servidor'), findsOneWidget);
      expect(tester.widget<TextField>(_input).enabled, isFalse);
    });

    testWidgets('una respuesta larguísima con código ancho no desborda', (tester) async {
      final api = await _openChat(tester, on: const _Case(Phone.small, 1.3));
      await _type(tester, 'Código');
      await _tap(tester, _sendButton);
      api.emit(IaTextEvent(
        '# Un título bastante largo para que tenga que partirse en dos renglones\n\n'
        '${'Un párrafo con mucho texto. ' * 30}\n\n'
        '```python\n${'x' * 300}\n```\n\n'
        '| ${List.filled(8, 'Columna').join(' | ')} |\n|${List.filled(8, '---').join('|')}|\n'
        '| ${List.filled(8, 'un valor largo').join(' | ')} |\n\n'
        '1. uno\n2. dos\n   - adentro\n\n> una cita\n\n---\n'
        'https://un-link-larguisimo.example.com/${'a' * 120}',
      ));
      await settle(tester, 3);
      expectNoLayoutErrors(tester, 'con una respuesta larga');
      await shoot(tester, 'ia_chat_larga');
    });
  });

  // =========================================================================
  group('Saldos del equipo', () {
    for (final on in _cases) {
      testWidgets('total de API y cada persona en ${on.label}', (tester) async {
        await _show(tester, const IaTeamScreen(), FakeIaApi(), on: on);
        expect(find.text('Tu API este mes'), findsOneWidget);
        expect(find.text('US\$ 47,60'), findsOneWidget);
        expect(find.textContaining('el equipo gastó US\$ 52,40'), findsOneWidget);
        await shoot(tester, 'ia_equipo${on.tag}');
        await scrollToEnd(tester);
        expect(find.text('Sin saldo asignado'), findsOneWidget);
        expectReachable(tester, find.text('Antonella'), what: 'la última persona');
        expect(find.textContaining('incluye US\$ 10,00 de recarga'), findsOneWidget);
        await shoot(tester, 'ia_equipo_fin${on.tag}');
      });

      testWidgets('cambiar el saldo de una persona con el teclado abierto en ${on.label}', (tester) async {
        final api = FakeIaApi();
        await _show(tester, const IaTeamScreen(), api, on: on);
        await _tap(tester, find.byKey(const ValueKey('ia-staff-p1')));
        expect(find.text('Le quedan US\$ 37,60 este mes.'), findsOneWidget);
        final limit = find.byKey(const Key('ia-budget-limit'));
        expect(tester.widget<TextField>(limit).controller!.text, '50');
        await shoot(tester, 'ia_equipo_saldo${on.tag}');

        await openKeyboard(tester, limit);
        await tester.enterText(limit, '75,5');
        await tester.pump();
        expectFocusedFieldVisible(tester);
        expectReachable(tester, find.text('Guardar saldo'), what: 'el botón de guardar');
        await shoot(tester, 'ia_equipo_saldo_teclado${on.tag}');

        await _tap(tester, find.text('Guardar saldo'));
        expect(api.teamCalls, ['save p1 75.5 1']);
        expect(find.text('Guardar saldo'), findsNothing, reason: 'la hoja se cierra');
        expect(find.text('Saldo de Agustín guardado.'), findsOneWidget);
      });
    }

    testWidgets('asignar saldo a quien no tiene: sin recarga ni quitar acceso', (tester) async {
      final api = FakeIaApi();
      await _show(tester, const IaTeamScreen(), api, on: const _Case(Phone.iphone));
      await _tap(tester, find.byKey(const ValueKey('ia-staff-p3')));
      expect(find.text('Asignar saldo'), findsOneWidget);
      expect(find.text('Recargar'), findsNothing);
      expect(find.text('Quitar acceso'), findsNothing);
      await tester.enterText(find.byKey(const Key('ia-budget-limit')), '20');
      await tester.enterText(find.byKey(const Key('ia-budget-day')), '10');
      await _tap(tester, find.text('Asignar saldo'));
      expect(api.teamCalls, ['save p3 20 10']);
    });

    testWidgets('datos mal cargados: lo dice en la hoja y no manda nada', (tester) async {
      final api = FakeIaApi();
      await _show(tester, const IaTeamScreen(), api, on: const _Case(Phone.iphone));
      await _tap(tester, find.byKey(const ValueKey('ia-staff-p1')));
      await tester.enterText(find.byKey(const Key('ia-budget-limit')), 'mucho');
      await _tap(tester, find.text('Guardar saldo'));
      expect(find.textContaining('cuántos dólares por mes'), findsOneWidget);
      await tester.enterText(find.byKey(const Key('ia-budget-limit')), '50');
      await tester.enterText(find.byKey(const Key('ia-budget-day')), '31');
      await _tap(tester, find.text('Guardar saldo'));
      expect(find.text('El día de renovación va del 1 al 28.'), findsOneWidget);
      expect(api.teamCalls, isEmpty);
    });

    testWidgets('recargar suma saldo extra', (tester) async {
      final api = FakeIaApi();
      await _show(tester, const IaTeamScreen(), api, on: const _Case(Phone.iphone));
      await _tap(tester, find.byKey(const ValueKey('ia-staff-p1')));
      await _tap(tester, find.text('Recargar'));
      expect(find.textContaining('cuánto querés recargar'), findsOneWidget);
      await tester.enterText(find.byKey(const Key('ia-budget-topup')), '10');
      await _tap(tester, find.text('Recargar'));
      expect(api.teamCalls, ['topup p1 10']);
      expect(find.text('Le sumaste US\$ 10,00 a Agustín.'), findsOneWidget);
    });

    testWidgets('quitar acceso pide confirmar', (tester) async {
      final api = FakeIaApi();
      await _show(tester, const IaTeamScreen(), api);
      await _tap(tester, find.byKey(const ValueKey('ia-staff-p1')));
      await _tap(tester, find.text('Quitar acceso'));
      expect(find.text('¿Quitarle el acceso?'), findsOneWidget);
      await shoot(tester, 'ia_equipo_quitar');
      await _tap(tester, find.widgetWithText(TextButton, 'Quitar acceso').last);
      expect(api.teamCalls, ['remove p1']);
      expect(find.text('Agustín ya no tiene acceso al asistente.'), findsOneWidget);
    });

    testWidgets('si el servidor rechaza el cambio, el motivo queda en la hoja', (tester) async {
      final api = FakeIaApi()..failSave = ApiException('forbidden', 'No tenés permiso para hacer esto.');
      await _show(tester, const IaTeamScreen(), api, on: const _Case(Phone.iphone));
      await _tap(tester, find.byKey(const ValueKey('ia-staff-p1')));
      await _tap(tester, find.text('Guardar saldo'));
      expect(find.text('No tenés permiso para hacer esto.'), findsOneWidget);
      expect(find.text('Guardar saldo'), findsOneWidget, reason: 'la hoja sigue abierta para corregir');
    });

    for (final on in _cases) {
      testWidgets('cambiar el total de API en ${on.label}', (tester) async {
        final api = FakeIaApi();
        await _show(tester, const IaTeamScreen(), api, on: on);
        await _tap(tester, find.text('Cambiar total o día'));
        final total = find.byKey(const Key('ia-api-total'));
        expect(tester.widget<TextField>(total).controller!.text, '100');
        await openKeyboard(tester, total);
        await tester.enterText(total, '150');
        await tester.pump();
        expectFocusedFieldVisible(tester);
        expectReachable(tester, find.text('Guardar'), what: 'el botón de guardar');
        await shoot(tester, 'ia_equipo_total${on.tag}');
        await _tap(tester, find.text('Guardar'));
        expect(api.teamCalls, ['api 150 1']);
        expect(find.text('Total de API guardado.'), findsOneWidget);
      });
    }

    testWidgets('quien no es el dueño ve "Sin acceso"', (tester) async {
      final api = FakeIaApi()..failTeam = ApiException('forbidden', 'No tenés permiso para hacer esto.');
      await _show(tester, const IaTeamScreen(), api);
      expect(find.byType(AccessDenied), findsOneWidget);
    });

    testWidgets('no se pudo traer: Reintentar', (tester) async {
      final api = FakeIaApi()..failTeam = ApiException('offline', 'No pudimos conectarnos.');
      await _show(tester, const IaTeamScreen(), api);
      expect(find.text('No pudimos conectarnos.'), findsOneWidget);
      api.failTeam = null;
      await _tap(tester, find.text('Reintentar'));
      expect(find.text('Tu API este mes'), findsOneWidget);
    });
  });
}
