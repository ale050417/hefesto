// Markdown de las respuestas del Asistente IA: títulos, negrita, cursiva,
// código, listas, citas, tablas y links. Alcanza para lo que escribe Claude y
// no suma un paquete a la app. La lectura ([parseMarkdown], [parseInline]) es
// pura; el dibujo va con los colores del tema.

import 'package:flutter/gestures.dart';
import 'package:flutter/material.dart';

import '../../../core/theme/app_theme.dart';
import '../../../core/widgets/common.dart' show openUrl;

/// Un bloque del texto.
sealed class MdBlock {
  const MdBlock();
}

class MdHeading extends MdBlock {
  const MdHeading(this.level, this.text);
  final int level;
  final String text;
}

class MdParagraph extends MdBlock {
  const MdParagraph(this.text);
  final String text;
}

class MdListItem extends MdBlock {
  const MdListItem(this.text, {required this.marker, this.depth = 0});
  final String text;

  /// "•" o "3."
  final String marker;

  /// 0 = primer nivel; cada sangría suma uno.
  final int depth;
}

class MdCode extends MdBlock {
  const MdCode(this.code);
  final String code;
}

class MdQuote extends MdBlock {
  const MdQuote(this.text);
  final String text;
}

class MdTable extends MdBlock {
  const MdTable(this.header, this.rows);
  final List<String> header;
  final List<List<String>> rows;
}

class MdRule extends MdBlock {
  const MdRule();
}

final _heading = RegExp(r'^(#{1,6})\s+(.*?)\s*#*\s*$');
final _bullet = RegExp(r'^(\s*)[-*+]\s+(.*)$');
final _ordered = RegExp(r'^(\s*)(\d{1,9})[.)]\s+(.*)$');
final _rule = RegExp(r'^\s*([-*_])(\s*\1){2,}\s*$');
final _fence = RegExp(r'^\s*(```|~~~)');
final _tableDivider = RegExp(r'^\s*\|?\s*:?-{1,}:?\s*(\|\s*:?-{1,}:?\s*)*\|?\s*$');

List<String> _cells(String line) {
  var t = line.trim();
  if (t.startsWith('|')) t = t.substring(1);
  if (t.endsWith('|')) t = t.substring(0, t.length - 1);
  return [for (final c in t.split('|')) c.trim()];
}

/// Parte el texto en bloques. Nunca lanza: lo que no reconoce queda como
/// párrafo. Un bloque de código sin cerrar (la respuesta todavía se está
/// escribiendo) llega hasta el final.
List<MdBlock> parseMarkdown(String source) {
  final lines = source.replaceAll('\r\n', '\n').split('\n');
  final blocks = <MdBlock>[];
  final paragraph = <String>[];

  void flush() {
    if (paragraph.isEmpty) return;
    blocks.add(MdParagraph(paragraph.join('\n')));
    paragraph.clear();
  }

  var i = 0;
  while (i < lines.length) {
    final line = lines[i];

    if (_fence.hasMatch(line)) {
      flush();
      final marker = _fence.firstMatch(line)!.group(1)!;
      final code = <String>[];
      i++;
      while (i < lines.length && !lines[i].trimLeft().startsWith(marker)) {
        code.add(lines[i]);
        i++;
      }
      i++; // la línea que cierra (o el final)
      blocks.add(MdCode(code.join('\n')));
      continue;
    }

    if (line.trim().isEmpty) {
      flush();
      i++;
      continue;
    }

    final heading = _heading.firstMatch(line);
    if (heading != null) {
      flush();
      blocks.add(MdHeading(heading.group(1)!.length, heading.group(2)!));
      i++;
      continue;
    }

    if (_rule.hasMatch(line)) {
      flush();
      blocks.add(const MdRule());
      i++;
      continue;
    }

    // Tabla: una fila con "|" seguida de la línea de guiones.
    if (line.contains('|') && i + 1 < lines.length && lines[i + 1].contains('-') && _tableDivider.hasMatch(lines[i + 1])) {
      flush();
      final header = _cells(line);
      final rows = <List<String>>[];
      i += 2;
      while (i < lines.length && lines[i].contains('|') && lines[i].trim().isNotEmpty) {
        rows.add(_cells(lines[i]));
        i++;
      }
      blocks.add(MdTable(header, rows));
      continue;
    }

    final bullet = _bullet.firstMatch(line);
    if (bullet != null) {
      flush();
      blocks.add(MdListItem(bullet.group(2)!, marker: '•', depth: bullet.group(1)!.length ~/ 2));
      i++;
      continue;
    }
    final ordered = _ordered.firstMatch(line);
    if (ordered != null) {
      flush();
      blocks.add(MdListItem(ordered.group(3)!, marker: '${ordered.group(2)}.', depth: ordered.group(1)!.length ~/ 2));
      i++;
      continue;
    }

    if (line.trimLeft().startsWith('>')) {
      flush();
      final quote = <String>[];
      while (i < lines.length && lines[i].trimLeft().startsWith('>')) {
        quote.add(lines[i].trimLeft().substring(1).trimLeft());
        i++;
      }
      blocks.add(MdQuote(quote.join('\n')));
      continue;
    }

    paragraph.add(line.trimRight());
    i++;
  }
  flush();
  return blocks;
}

/// Un tramo de texto dentro de un renglón.
class MdSpan {
  const MdSpan(this.text, {this.bold = false, this.italic = false, this.code = false, this.link});
  final String text;
  final bool bold;
  final bool italic;
  final bool code;

  /// Dirección a abrir al tocarlo.
  final String? link;

  @override
  bool operator ==(Object other) =>
      other is MdSpan &&
      other.text == text &&
      other.bold == bold &&
      other.italic == italic &&
      other.code == code &&
      other.link == link;

  @override
  int get hashCode => Object.hash(text, bold, italic, code, link);

  @override
  String toString() =>
      'MdSpan("$text"${bold ? ', bold' : ''}${italic ? ', italic' : ''}${code ? ', code' : ''}${link == null ? '' : ', $link'})';
}

final _inline = RegExp(
  r'(`[^`\n]+`)' // código
  r'|(\*\*\*[^*\n]+?\*\*\*)' // negrita + cursiva
  r'|(\*\*[^\n]+?\*\*)' // negrita
  r'|(__[^_\n]+?__)' // negrita
  r'|(\[[^\]\n]+\]\((?:https?://|mailto:)[^)\s]+\))' // [texto](link)
  r'|(\*[^*\s](?:[^*\n]*[^*\s])?\*)' // cursiva
  r'|(https?://[^\s<>)\]]+)', // link suelto
);

/// Parte un renglón en tramos con su formato.
List<MdSpan> parseInline(String text) {
  final out = <MdSpan>[];
  var last = 0;
  for (final m in _inline.allMatches(text)) {
    if (m.start > last) out.add(MdSpan(text.substring(last, m.start)));
    final s = m.group(0)!;
    if (m.group(1) != null) {
      out.add(MdSpan(s.substring(1, s.length - 1), code: true));
    } else if (m.group(2) != null) {
      out.add(MdSpan(s.substring(3, s.length - 3), bold: true, italic: true));
    } else if (m.group(3) != null || m.group(4) != null) {
      out.add(MdSpan(s.substring(2, s.length - 2), bold: true));
    } else if (m.group(5) != null) {
      final close = s.indexOf('](');
      out.add(MdSpan(s.substring(1, close), link: s.substring(close + 2, s.length - 1)));
    } else if (m.group(6) != null) {
      out.add(MdSpan(s.substring(1, s.length - 1), italic: true));
    } else {
      // Un punto o una coma pegados al final no son parte de la dirección.
      final url = s.replaceFirst(RegExp(r'[.,;:!?]+$'), '');
      out.add(MdSpan(url, link: url));
      if (url.length < s.length) out.add(MdSpan(s.substring(url.length)));
    }
    last = m.end;
  }
  if (last < text.length) out.add(MdSpan(text.substring(last)));
  return out;
}

/// Dibuja Markdown con los colores del tema. Los links se abren fuera de la app.
class MarkdownText extends StatefulWidget {
  const MarkdownText(this.source, {super.key});
  final String source;

  @override
  State<MarkdownText> createState() => _MarkdownTextState();
}

class _MarkdownTextState extends State<MarkdownText> {
  final _recognizers = <TapGestureRecognizer>[];

  void _disposeRecognizers() {
    for (final r in _recognizers) {
      r.dispose();
    }
    _recognizers.clear();
  }

  @override
  void dispose() {
    _disposeRecognizers();
    super.dispose();
  }

  TextSpan _spans(String text, TextStyle base, HefestoColors c) => TextSpan(
        style: base,
        children: [
          for (final s in parseInline(text))
            TextSpan(
              text: s.text,
              style: TextStyle(
                fontWeight: s.bold ? FontWeight.w700 : null,
                fontStyle: s.italic ? FontStyle.italic : null,
                fontFamily: s.code ? 'monospace' : null,
                backgroundColor: s.code ? c.surface3 : null,
                color: s.link != null ? Brand.gold : null,
                decoration: s.link != null ? TextDecoration.underline : null,
                decorationColor: s.link != null ? Brand.gold : null,
              ),
              recognizer: s.link == null ? null : _tap(s.link!),
            ),
        ],
      );

  TapGestureRecognizer _tap(String url) {
    final r = TapGestureRecognizer()..onTap = () => openUrl(url);
    _recognizers.add(r);
    return r;
  }

  @override
  Widget build(BuildContext context) {
    _disposeRecognizers();
    final c = context.hc;
    final body = TextStyle(fontSize: 14, color: c.text, height: 1.45);
    final blocks = parseMarkdown(widget.source);
    final children = <Widget>[];
    for (final (i, b) in blocks.indexed) {
      final gap = i == 0
          ? 0.0
          : b is MdListItem && blocks[i - 1] is MdListItem
              ? 4.0
              : 10.0;
      if (gap > 0) children.add(SizedBox(height: gap));
      children.add(switch (b) {
        MdHeading() => Text.rich(
            _spans(
              b.text,
              body.copyWith(
                fontSize: b.level <= 1 ? 18 : (b.level == 2 ? 16.5 : 15),
                fontWeight: FontWeight.w700,
                height: 1.3,
              ),
              c,
            ),
          ),
        MdParagraph() => Text.rich(_spans(b.text, body, c)),
        MdListItem() => Padding(
            padding: EdgeInsets.only(left: 4.0 + 16.0 * b.depth.clamp(0, 4)),
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text('${b.marker} ', style: body.copyWith(color: c.textDim)),
                Expanded(child: Text.rich(_spans(b.text, body, c))),
              ],
            ),
          ),
        MdCode() => Container(
            width: double.infinity,
            padding: const EdgeInsets.all(10),
            decoration: BoxDecoration(
              color: c.surface3,
              borderRadius: BorderRadius.circular(10),
              border: Border.all(color: c.border),
            ),
            // El código no se parte en renglones: se desplaza de costado.
            child: SingleChildScrollView(
              scrollDirection: Axis.horizontal,
              child: Text(
                b.code,
                style: TextStyle(fontFamily: 'monospace', fontSize: 12.5, color: c.text, height: 1.4),
              ),
            ),
          ),
        MdQuote() => Container(
            padding: const EdgeInsets.only(left: 10),
            decoration: BoxDecoration(border: Border(left: BorderSide(color: c.borderStrong, width: 3))),
            child: Text.rich(_spans(b.text, body.copyWith(color: c.textDim), c)),
          ),
        MdTable() => SingleChildScrollView(
            scrollDirection: Axis.horizontal,
            child: Table(
              defaultColumnWidth: const IntrinsicColumnWidth(),
              border: TableBorder.all(color: c.border, borderRadius: BorderRadius.circular(6)),
              children: [
                TableRow(
                  decoration: BoxDecoration(color: c.surface3),
                  children: [
                    for (final cell in b.header) _cell(cell, body.copyWith(fontWeight: FontWeight.w700, fontSize: 13), c),
                  ],
                ),
                for (final row in b.rows)
                  TableRow(
                    children: [
                      // Una fila con celdas de menos (o de más) se empareja con el encabezado.
                      for (var k = 0; k < b.header.length; k++)
                        _cell(k < row.length ? row[k] : '', body.copyWith(fontSize: 13), c),
                    ],
                  ),
              ],
            ),
          ),
        MdRule() => Divider(height: 1, color: c.border),
      });
    }
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      mainAxisSize: MainAxisSize.min,
      children: children,
    );
  }

  Widget _cell(String text, TextStyle style, HefestoColors c) => ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: 220),
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 6),
          child: Text.rich(_spans(text, style, c)),
        ),
      );
}
