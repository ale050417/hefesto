// Comprobante en PDF desde la app (pedido de Ale, 2026-12-13: la app y la web
// de la mano). Se baja de /api/v1 con la sesión de la app (antes se abría la
// página web y pedía iniciar sesión otra vez) y sale por la hoja de compartir:
// desde ahí se manda por WhatsApp, se guarda o se imprime.

import 'dart:io';
import 'dart:typed_data';

import 'package:flutter/widgets.dart';
import 'package:share_plus/share_plus.dart';

/// Guarda [bytes] como `<name>.pdf` en la carpeta temporal y abre la hoja de
/// compartir. Devuelve `false` si la persona la cerró sin elegir nada.
Future<bool> sharePdf(
  Uint8List bytes, {
  required String name,
  Rect? origin,
}) async {
  final dir = Directory(
    '${Directory.systemTemp.path}${Platform.pathSeparator}comprobantes',
  );
  await dir.create(recursive: true);
  final safe = name.replaceAll(RegExp(r'[^\w\- ]+'), '').trim();
  final file = File(
    '${dir.path}${Platform.pathSeparator}${safe.isEmpty ? 'Comprobante' : safe}.pdf',
  );
  await file.writeAsBytes(bytes, flush: true);
  final r = await SharePlus.instance.share(
    ShareParams(
      files: [XFile(file.path, mimeType: 'application/pdf')],
      sharePositionOrigin: origin,
    ),
  );
  return r.status != ShareResultStatus.dismissed;
}
