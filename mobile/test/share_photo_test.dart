// "Compartir" manda la FOTO, no un link (pedido de Ale, 2026-12-06). La hoja de
// compartir del teléfono no existe en los tests: se reemplaza con
// `debugSharePhotoOverride` y se comprueba qué se le pide.

import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:hefesto/core/share/share_photo.dart';
import 'package:hefesto/core/theme/app_theme.dart';
import 'package:hefesto/core/widgets/common.dart';
import 'package:hefesto/core/widgets/photo_gallery.dart';

typedef _Asked = ({String url, String name, String? text});

void main() {
  group('sniffPhotoFormat', () {
    test('reconoce JPG, PNG y WebP por sus primeros bytes', () {
      expect(sniffPhotoFormat(const [0xFF, 0xD8, 0xFF, 0xE0, 0x00]), PhotoFormat.jpeg);
      expect(sniffPhotoFormat(const [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0x00]), PhotoFormat.png);
      // "RIFF" + 4 bytes de tamaño + "WEBP"
      expect(
        sniffPhotoFormat(const [0x52, 0x49, 0x46, 0x46, 0x10, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50, 0x56]),
        PhotoFormat.webp,
      );
    });

    test('lo que no conoce (o viene cortado) no lo adivina', () {
      expect(sniffPhotoFormat(const []), PhotoFormat.other);
      expect(sniffPhotoFormat(const [0xFF, 0xD8]), PhotoFormat.other);
      // Un RIFF que no es WebP (un WAV).
      expect(
        sniffPhotoFormat(const [0x52, 0x49, 0x46, 0x46, 0x10, 0x00, 0x00, 0x00, 0x57, 0x41, 0x56, 0x45]),
        PhotoFormat.other,
      );
      expect(sniffPhotoFormat('<html>'.codeUnits), PhotoFormat.other);
    });
  });

  group('photoFileName', () {
    test('deja un nombre de archivo prolijo', () {
      expect(photoFileName('Llavero Ñandú — APL'), 'llavero-nandu-apl');
      expect(photoFileName('Pokemon Legendario | Groudon'), 'pokemon-legendario-groudon');
      expect(photoFileName('  ¡¡!!  '), 'foto');
      expect(photoFileName(''), 'foto');
    });

    test('corta los nombres largos sin dejar un guion al final', () {
      final name = photoFileName('Decoración de Torta Personalizada – Nombre Personalizable con relieve dorado');
      expect(name.length, lessThanOrEqualTo(60));
      expect(name.endsWith('-'), isFalse);
      expect(name.startsWith('decoracion-de-torta-personalizada'), isTrue);
    });
  });

  test('productShareText: nombre, precio y link (el mismo texto que la web)', () {
    const link = 'https://hefesto3d.com.ar/producto/huevo-dragon';
    expect(
      productShareText(name: 'Huevo de dragón', link: link, price: r'$8.500'),
      'Huevo de dragón — \$8.500\n$link',
    );
    expect(productShareText(name: 'Huevo de dragón', link: link), 'Huevo de dragón\n$link');
  });

  group('compartir con la foto', () {
    final asked = <_Asked>[];
    final launched = <String>[];
    var outcome = PhotoShare.shared;
    final theme = AppTheme.of(HefestoThemeMode.dark);
    const launcher = MethodChannel('plugins.flutter.io/url_launcher');

    setUp(() {
      asked.clear();
      launched.clear();
      outcome = PhotoShare.shared;
      // WhatsApp abre otra app: acá solo se anota la dirección.
      TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger.setMockMethodCallHandler(launcher, (call) async {
        if (call.method == 'launch') launched.add('${(call.arguments as Map)['url']}');
        return true;
      });
      debugDisableNetworkImages = true;
      debugSharePhotoOverride = ({required url, required name, text}) async {
        asked.add((url: url, name: name, text: text));
        return outcome;
      };
    });
    tearDown(() {
      TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger.setMockMethodCallHandler(launcher, null);
      debugSharePhotoOverride = null;
      debugDisableNetworkImages = false;
      debugDefaultTargetPlatformOverride = null;
    });

    Future<void> pumpShareButton(WidgetTester tester, {String? imageUrl}) async {
      await tester.pumpWidget(
        MaterialApp(
          theme: theme,
          home: Scaffold(
            body: Builder(
              builder: (context) => TextButton(
                onPressed: () => shareProductOnWhatsapp(
                  context,
                  name: 'Huevo de dragón',
                  link: 'https://hefesto3d.com.ar/producto/huevo-dragon',
                  price: r'$8.500',
                  imageUrl: imageUrl,
                ),
                child: const Text('Compartir'),
              ),
            ),
          ),
        ),
      );
    }

    testWidgets('un producto con foto manda la foto y, de comentario, el texto', (tester) async {
      await pumpShareButton(tester, imageUrl: 'https://fotos.test/huevo.webp');
      await tester.tap(find.text('Compartir'));
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 50));
      expect(asked, hasLength(1));
      expect(asked.single.url, 'https://fotos.test/huevo.webp');
      expect(asked.single.name, 'Huevo de dragón');
      expect(asked.single.text, 'Huevo de dragón — \$8.500\nhttps://hefesto3d.com.ar/producto/huevo-dragon');
      // Salió por la hoja de compartir: no se abre el WhatsApp con link.
      await tester.pump(const Duration(seconds: 1));
      expect(launched, isEmpty);
    });

    testWidgets('en iPhone además deja el texto copiado (WhatsApp lo descarta)', (tester) async {
      debugDefaultTargetPlatformOverride = TargetPlatform.iOS;
      String? copied;
      tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(SystemChannels.platform, (call) async {
        if (call.method == 'Clipboard.setData') copied = (call.arguments as Map)['text'] as String?;
        return null;
      });
      addTearDown(
        () => tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(SystemChannels.platform, null),
      );
      await pumpShareButton(tester, imageUrl: 'https://fotos.test/huevo.webp');
      await tester.tap(find.text('Compartir'));
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 50));
      await tester.pump(const Duration(milliseconds: 800));
      expect(copied, 'Huevo de dragón — \$8.500\nhttps://hefesto3d.com.ar/producto/huevo-dragon');
      expect(asked, hasLength(1));
      expect(find.text('Si la foto salió sin texto, pegalo: quedó copiado.'), findsOneWidget);
      debugDefaultTargetPlatformOverride = null;
    });

    testWidgets('si se cierra la hoja sin mandar, no hace nada más', (tester) async {
      outcome = PhotoShare.dismissed;
      await pumpShareButton(tester, imageUrl: 'https://fotos.test/huevo.webp');
      await tester.tap(find.text('Compartir'));
      await tester.pump();
      await tester.pump(const Duration(seconds: 1));
      expect(asked, hasLength(1));
      expect(launched, isEmpty);
    });

    testWidgets('sin foto (o si no se pudo preparar) cae al WhatsApp con texto', (tester) async {
      const text = 'Huevo de dragón — \$8.500\nhttps://hefesto3d.com.ar/producto/huevo-dragon';
      final whatsapp = 'https://wa.me/?text=${Uri.encodeComponent(text)}';
      // Sin foto ni se intenta la hoja: WhatsApp con el texto, como antes.
      await pumpShareButton(tester);
      await tester.tap(find.text('Compartir'));
      await tester.pump();
      await tester.pump(const Duration(seconds: 1));
      expect(asked, isEmpty);
      expect(launched, [whatsapp]);

      // Con foto que falla: se intentó la hoja y después el WhatsApp de siempre.
      launched.clear();
      outcome = PhotoShare.failed;
      await pumpShareButton(tester, imageUrl: 'https://fotos.test/rota.webp');
      await tester.tap(find.text('Compartir'));
      await tester.pump();
      await tester.pump(const Duration(seconds: 1));
      expect(asked, hasLength(1));
      expect(launched, [whatsapp]);
    });

    testWidgets('el visor de fotos comparte la foto que se está viendo', (tester) async {
      await tester.pumpWidget(
        MaterialApp(
          theme: theme,
          home: const PhotoViewerScreen(urls: ['https://fotos.test/uno.webp', 'https://fotos.test/dos.webp'], initial: 1),
        ),
      );
      expect(find.text('Foto 2 de 2'), findsOneWidget);
      await tester.tap(find.byTooltip('Compartir foto'));
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 50));
      expect(asked, hasLength(1));
      expect(asked.single.url, 'https://fotos.test/dos.webp');
      // La foto va sola: sin texto de comentario.
      expect(asked.single.text, isNull);
      expect(find.text('No se pudo compartir la foto.'), findsNothing);
    });

    testWidgets('el visor avisa si la foto no se pudo compartir', (tester) async {
      outcome = PhotoShare.failed;
      await tester.pumpWidget(
        MaterialApp(theme: theme, home: const PhotoViewerScreen(urls: ['https://fotos.test/uno.webp'])),
      );
      await tester.tap(find.byTooltip('Compartir foto'));
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 300));
      expect(find.text('No se pudo compartir la foto.'), findsOneWidget);
    });
  });
}
