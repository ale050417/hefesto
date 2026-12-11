// Asistente IA: lectura de la API, textos, Markdown de las respuestas y el
// flujo NDJSON del chat. Todo puro, sin pantalla ni red.

import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:hefesto/core/api/api_client.dart' show ndjsonObjects;
import 'package:hefesto/features/admin/admin_modules.dart';
import 'package:hefesto/features/admin/ia/ia_api.dart' show safeFileName;
import 'package:hefesto/features/admin/ia/ia_markdown.dart';
import 'package:hefesto/features/admin/ia/ia_models.dart';
import 'package:hefesto/features/admin/ia/ia_team_screen.dart' show parseRenewalDay;
import 'package:hefesto/features/admin/ia/ia_widgets.dart' show iaBlockedNotice;

import 'support/ia_kit.dart';

void main() {
  group('textos', () {
    test('dólares con coma y miles con punto', () {
      expect(formatUsd(12.4), 'US\$ 12,40');
      expect(formatUsd(1234.5), 'US\$ 1.234,50');
      expect(formatUsd(0), 'US\$ 0,00');
    });

    test('una respuesta de centavos muestra cuatro decimales', () {
      expect(formatUsdSmall(0.0123), 'US\$ 0,0123');
      expect(formatUsdSmall(0.25), 'US\$ 0,25');
    });

    test('día y mes de la renovación', () {
      expect(dayMonth('2027-01-01'), '1/1');
      expect(dayMonth('2026-12-28'), '28/12');
      expect(dayMonth('pronto'), 'pronto');
    });

    test('lo que se escribe en un campo de dólares', () {
      expect(parseUsd('12,5'), 12.5);
      expect(parseUsd(' 50 '), 50);
      expect(parseUsd('12.5'), 12.5);
      expect(parseUsd(''), isNull);
      expect(parseUsd('mucho'), isNull);
    });

    test('el día de renovación va del 1 al 28', () {
      expect(parseRenewalDay('1'), 1);
      expect(parseRenewalDay(' 28 '), 28);
      expect(parseRenewalDay('0'), isNull);
      expect(parseRenewalDay('29'), isNull);
      expect(parseRenewalDay('x'), isNull);
    });

    test('tipo de contenido por extensión; lo desconocido va como archivo genérico', () {
      expect(mimeOfFilename('Foto.JPG'), 'image/jpeg');
      expect(mimeOfFilename('ventas.xlsx'), contains('spreadsheetml'));
      expect(mimeOfFilename('pieza.gcode'), 'application/octet-stream');
      expect(mimeOfFilename('sin_extension'), 'application/octet-stream');
    });

    test('nombre de archivo sin barras ni caracteres prohibidos', () {
      expect(safeFileName('../../etc/passwd'), '.._.._etc_passwd');
      expect(safeFileName('ventas: dic?.xlsx'), 'ventas_ dic_.xlsx');
      expect(safeFileName('   '), 'archivo');
    });
  });

  group('estado del asistente', () {
    test('lee saldo, opciones, topes y conversaciones', () {
      final s = IaStatus.fromJson(statusJson());
      expect(s.configured, isTrue);
      expect(s.isOwner, isFalse);
      expect(s.budget!.availableUsd, closeTo(37.6, 0.001));
      expect(s.budget!.totalUsd, 50);
      expect(s.budget!.isOut, isFalse);
      expect(s.models.map((m) => m.label), ['Sonnet 5.5', 'Opus 5.5']);
      expect(s.efforts.length, 5);
      expect(s.defaultModel, 'claude-sonnet-5-5');
      expect(s.defaultEffort, 'medium');
      expect(s.maxFiles, 5);
      expect(s.chats.map((c) => c.id), ['c1', 'c2']);
      expect(optionLabel(s.models, 'claude-opus-5-5'), 'Opus 5.5');
      expect(optionLabel(s.models, 'otro'), 'otro');
    });

    test('sin saldo asignado: budget en null', () {
      expect(IaStatus.fromJson(statusJson(noBudget: true)).budget, isNull);
    });

    test('un servidor que manda cualquier cosa no rompe', () {
      final s = IaStatus.fromJson({'models': 'x', 'chats': [3, null], 'limits': null});
      expect(s.configured, isFalse);
      expect(s.models, isEmpty);
      expect(s.chats, isEmpty);
      expect(s.maxFiles, 5);
    });

    test('el modelo por defecto que no está en la lista cae al primero', () {
      final json = statusJson()..['defaults'] = {'model': 'retirado', 'effort': 'medium'};
      expect(IaStatus.fromJson(json).defaultModel, 'claude-sonnet-5-5');
    });

    test('saldo agotado y proporción gastada', () {
      final out = IaBudget.fromJson(budgetJson(limit: 30, topup: 10, spent: 40))!;
      expect(out.isOut, isTrue);
      expect(out.spentRatio, 1);
      expect(IaBudget.fromJson(budgetJson(limit: 0, spent: 0))!.spentRatio, 0);
    });

    test('por qué no se puede escribir', () {
      final ok = IaBudget.fromJson(budgetJson());
      final out = IaBudget.fromJson(budgetJson(spent: 50));
      expect(iaBlockedNotice(configured: true, budget: ok), isNull);
      expect(iaBlockedNotice(configured: false, budget: ok), contains('no está configurado'));
      expect(iaBlockedNotice(configured: true, budget: null), contains('saldo asignado'));
      expect(iaBlockedNotice(configured: true, budget: out), contains('Se renueva el 1/1'));
    });
  });

  group('conversación', () {
    test('lee los mensajes con sus archivos y el costo', () {
      final chat = IaChatDetail.fromJson(chatJson());
      expect(chat.model, 'claude-opus-5-5');
      expect(chat.messages.length, 2);
      expect(chat.messages[0].mine, isTrue);
      expect(chat.messages[0].files.single.name, 'costos.csv');
      expect(chat.messages[0].costUsd, isNull);
      expect(chat.messages[1].mine, isFalse);
      expect(chat.messages[1].costUsd, closeTo(0.0123, 1e-9));
      expect(chat.messages[1].files.single.id, 'file_out1');
    });

    test('eventos del chat', () {
      expect((IaEvent.fromJson({'type': 'text', 'delta': 'Ho'}) as IaTextEvent).delta, 'Ho');
      expect((IaEvent.fromJson({'type': 'status', 'text': 'Buscando en la web…'}) as IaStatusEvent).text,
          'Buscando en la web…');
      final done = IaEvent.fromJson({
        'type': 'done',
        'chatId': 'c9',
        'title': 'Hola',
        'costUsd': 0.02,
        'files': [
          {'id': 'file_1', 'name': 'a.pdf'},
        ],
        'budget': budgetJson(),
        'note': 'Quedó cortada.',
      }) as IaDoneEvent;
      expect(done.chatId, 'c9');
      expect(done.files.single.name, 'a.pdf');
      expect(done.budget!.limitUsd, 50);
      expect(done.note, 'Quedó cortada.');
      final error = IaEvent.fromJson({'type': 'error', 'message': 'Sin saldo', 'budget': null}) as IaErrorEvent;
      expect(error.message, 'Sin saldo');
      expect(error.budget, isNull);
      // Un tipo que la app no conoce se ignora.
      expect(IaEvent.fromJson({'type': 'ping'}), isNull);
    });

    test('un archivo recién subido se manda con su tipo', () {
      expect(const IaFileRef(id: 'file_1', name: 'a.pdf', mime: 'application/pdf').toJson(),
          {'id': 'file_1', 'name': 'a.pdf', 'mime': 'application/pdf'});
      expect(const IaFileRef(id: 'file_1', name: 'a').toJson()['mime'], 'application/octet-stream');
    });
  });

  group('saldos del equipo', () {
    test('lee al equipo y el total de API', () {
      final team = IaTeam.fromJson(teamJson());
      expect(team.staff.map((s) => s.name), ['Agustín', 'Ale', 'Antonella']);
      expect(team.staff[0].renewalDay, 1);
      expect(team.staff[2].status, isNull);
      expect(team.staff[2].renewalDay, isNull);
      expect(team.api.leftUsd, closeTo(47.6, 0.001));
      expect(team.api.byPerson.first, (name: 'Ale', spentUsd: 40.0));
    });

    test('gastar de más no deja el resto en negativo', () {
      final api = IaApiTotal.fromJson({'totalUsd': 10, 'spentUsd': 25, 'renewalDay': 1});
      expect(api.leftUsd, 0);
      expect(api.spentRatio, 1);
    });
  });

  group('módulo en "Más"', () {
    test('el Asistente IA no depende de un permiso y va antes de Configuración', () {
      final keys = adminModules.map((m) => m.key).toList();
      expect(keys.indexOf('ia'), keys.indexOf('configuracion') - 1);
      final ia = adminModules.firstWhere((m) => m.key == 'ia');
      expect(ia.group, 'Sistema');
      expect(ia.permission, isNull);
      // Alguien sin ningún permiso igual lo ve; los demás módulos, no.
      bool nada(String module, String action) => false;
      expect(moduleVisible(ia, nada), isTrue);
      expect(adminModules.where((m) => moduleVisible(m, nada)).map((m) => m.key), ['ia']);
    });
  });

  group('flujo NDJSON', () {
    Future<List<Map<String, dynamic>>> read(List<List<int>> chunks) =>
        ndjsonObjects(Stream.fromIterable(chunks)).toList();

    test('una línea por evento', () async {
      final out = await read([
        utf8.encode('{"type":"text","delta":"Hola"}\n{"type":"status","text":"Pensando…"}\n'),
      ]);
      expect(out.map((e) => e['type']), ['text', 'status']);
    });

    test('una línea cortada entre dos pedazos se arma', () async {
      final bytes = utf8.encode('{"type":"text","delta":"Camión ñandú"}\n{"type":"done"}\n');
      // Corta en el medio de la "ó" (dos bytes en UTF-8).
      final cut = bytes.indexOf(0xC3) + 1;
      final out = await read([bytes.sublist(0, cut), bytes.sublist(cut)]);
      expect(out.first['delta'], 'Camión ñandú');
      expect(out.last['type'], 'done');
    });

    test('saltea líneas vacías y basura; la última sin salto de línea también cuenta', () async {
      final out = await read([utf8.encode('\n  \nno es json\n[1,2]\n{"type":"done"}')]);
      expect(out, [
        {'type': 'done'},
      ]);
    });
  });

  group('Markdown', () {
    test('bloques: título, párrafo, listas, código, cita, tabla y línea', () {
      final blocks = parseMarkdown('''
# Título

Un párrafo
de dos renglones.

- uno
  - adentro
1. primero
2) segundo

```dart
final x = 1;
```

> una cita
> que sigue

| A | B |
|---|:-:|
| 1 | 2 |
| 3 |

---
''');
      expect(blocks.map((b) => b.runtimeType).toList(), [
        MdHeading,
        MdParagraph,
        MdListItem,
        MdListItem,
        MdListItem,
        MdListItem,
        MdCode,
        MdQuote,
        MdTable,
        MdRule,
      ]);
      expect((blocks[0] as MdHeading).level, 1);
      expect((blocks[1] as MdParagraph).text, 'Un párrafo\nde dos renglones.');
      expect((blocks[2] as MdListItem).marker, '•');
      expect((blocks[3] as MdListItem).depth, 1);
      expect((blocks[4] as MdListItem).marker, '1.');
      expect((blocks[5] as MdListItem).marker, '2.');
      expect((blocks[6] as MdCode).code, 'final x = 1;');
      expect((blocks[7] as MdQuote).text, 'una cita\nque sigue');
      final table = blocks[8] as MdTable;
      expect(table.header, ['A', 'B']);
      expect(table.rows, [
        ['1', '2'],
        ['3'],
      ]);
    });

    test('un bloque de código sin cerrar (respuesta a medio escribir) llega hasta el final', () {
      final blocks = parseMarkdown('Mirá:\n```python\nprint(1)\nprint(2)');
      expect(blocks.length, 2);
      expect((blocks[1] as MdCode).code, 'print(1)\nprint(2)');
    });

    test('dentro de un bloque de código no se lee formato', () {
      final blocks = parseMarkdown('```\n# no es título\n- ni lista\n```');
      expect(blocks.single, isA<MdCode>());
    });

    test('texto vacío no da bloques', () {
      expect(parseMarkdown(''), isEmpty);
      expect(parseMarkdown('\n\n  \n'), isEmpty);
    });

    test('formato dentro del renglón', () {
      expect(parseInline('Hola **mundo** y *chau* con `x = 1`'), const [
        MdSpan('Hola '),
        MdSpan('mundo', bold: true),
        MdSpan(' y '),
        MdSpan('chau', italic: true),
        MdSpan(' con '),
        MdSpan('x = 1', code: true),
      ]);
    });

    test('links con texto y links sueltos (sin el punto final)', () {
      expect(parseInline('Ver [la guía](https://a.com/x) o https://b.com/y.'), const [
        MdSpan('Ver '),
        MdSpan('la guía', link: 'https://a.com/x'),
        MdSpan(' o '),
        MdSpan('https://b.com/y', link: 'https://b.com/y'),
        MdSpan('.'),
      ]);
    });

    test('un asterisco suelto o una cuenta no se toman como cursiva', () {
      expect(parseInline('2 * 3 = 6'), const [MdSpan('2 * 3 = 6')]);
      expect(parseInline('precio* final'), const [MdSpan('precio* final')]);
    });

    test('el código gana: adentro no se lee negrita', () {
      expect(parseInline('`**no**`'), const [MdSpan('**no**', code: true)]);
    });
  });
}
