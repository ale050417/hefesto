import 'dart:async';

import 'package:firebase_core/firebase_core.dart';
import 'package:firebase_messaging/firebase_messaging.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../features/admin/notificaciones/notifications_api.dart';
import '../../features/admin/notificaciones/notifications_models.dart';
import '../providers.dart';
import 'firebase_options.dart';

/// Avisos push NATIVOS del panel (Firebase Cloud Messaging, OK de Ale el
/// 2026-12-14). Solo para el equipo: cuando entra alguien del staff, la app
/// pide permiso, registra el teléfono en el servidor
/// (`PUT /admin/notifications/device`) y los avisos le llegan aunque la app
/// esté cerrada. Tocar el aviso abre la misma pantalla que en la campana.
///
/// Todo es best-effort: si Firebase no arranca (sin Google Play, emulador
/// raro) la app sigue igual, con la campana como siempre.
class NativePush {
  NativePush._();

  static bool _ready = false;
  static String? _registeredFor;
  static StreamSubscription<String>? _refreshSub;

  /// Arranca Firebase. Se llama una vez en `main`, antes de `runApp`.
  static Future<void> init() async {
    final options = firebaseOptions;
    if (options == null) return;
    try {
      await Firebase.initializeApp(options: options);
      // iPhone: con la app abierta, mostrar igual el aviso arriba.
      await FirebaseMessaging.instance
          .setForegroundNotificationPresentationOptions(
        alert: true,
        badge: true,
        sound: true,
      );
      _ready = true;
    } catch (e) {
      debugPrint('[push] Firebase no arrancó: $e');
    }
  }

  /// Engancha avisos y registro del teléfono. Se llama desde la app ya
  /// montada (necesita el router y los providers).
  static void attach(WidgetRef ref, GoRouter router) {
    if (!_ready) return;
    void open(RemoteMessage m) {
      final target = notificationTarget(m.data['link'] as String?);
      if (target == null) {
        router.push(notificationsRoute);
      } else if (target.tab) {
        router.go(target.route);
      } else {
        router.push(target.route);
      }
    }

    FirebaseMessaging.onMessageOpenedApp.listen(open);
    FirebaseMessaging.instance.getInitialMessage().then((m) {
      if (m != null) open(m);
    });
    // Con la app abierta: la campana se actualiza al instante.
    FirebaseMessaging.onMessage.listen((_) {
      ref.invalidate(notificationsProvider);
    });
  }

  /// Registra el teléfono para [userId] (staff). Idempotente.
  static Future<void> register(WidgetRef ref, String userId) async {
    if (!_ready || _registeredFor == userId) return;
    try {
      final fm = FirebaseMessaging.instance;
      final perm = await fm.requestPermission();
      if (perm.authorizationStatus == AuthorizationStatus.denied) return;
      final api = ref.read(apiClientProvider);
      Future<void> send(String token) => api.sendJson(
            'PUT',
            '/admin/notifications/device',
            body: {
              'token': token,
              'platform':
                  defaultTargetPlatform == TargetPlatform.iOS ? 'ios' : 'android',
            },
          );
      // getToken/onTokenRefresh/deleteToken: el token clásico es el que acepta
      // `messages:send` del servidor (el nuevo FID todavía no).
      // ignore: deprecated_member_use
      final token = await fm.getToken();
      if (token == null) return;
      await send(token);
      _registeredFor = userId;
      await _refreshSub?.cancel();
      // ignore: deprecated_member_use
      _refreshSub = fm.onTokenRefresh.listen((t) => send(t).catchError((_) {}));
    } catch (e) {
      debugPrint('[push] no se pudo registrar el teléfono: $e');
    }
  }

  /// Al cerrar sesión: el teléfono deja de recibir avisos (el servidor borra
  /// el token viejo la próxima vez que Firebase lo rechace).
  static Future<void> unregister() async {
    if (!_ready || _registeredFor == null) return;
    _registeredFor = null;
    await _refreshSub?.cancel();
    _refreshSub = null;
    try {
      // ignore: deprecated_member_use
      await FirebaseMessaging.instance.deleteToken();
    } catch (_) {}
  }
}
