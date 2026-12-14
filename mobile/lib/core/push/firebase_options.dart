// Configuración de Firebase (proyecto hefesto-3d-5a04c), sacada de
// google-services.json y GoogleService-Info.plist (2026-12-14). Son datos
// públicos del cliente, no secretos: solo identifican la app ante Firebase.
// Se usan para las notificaciones push (Firebase Cloud Messaging).
import 'package:firebase_core/firebase_core.dart';
import 'package:flutter/foundation.dart';

FirebaseOptions? get firebaseOptions {
  if (kIsWeb) return null;
  switch (defaultTargetPlatform) {
    case TargetPlatform.android:
      return const FirebaseOptions(
        apiKey: 'AIzaSyDO9y4rDO6lRXO2j6bF6clwqSP_bcDYpow',
        appId: '1:289329037925:android:cec06aa38b7e0b5751bc8c',
        messagingSenderId: '289329037925',
        projectId: 'hefesto-3d-5a04c',
        storageBucket: 'hefesto-3d-5a04c.firebasestorage.app',
      );
    case TargetPlatform.iOS:
      return const FirebaseOptions(
        apiKey: 'AIzaSyDeiW9j42k0wCFXUWdIlqlggtdAaKftSeY',
        appId: '1:289329037925:ios:4ec38cd1ba13c29251bc8c',
        messagingSenderId: '289329037925',
        projectId: 'hefesto-3d-5a04c',
        storageBucket: 'hefesto-3d-5a04c.firebasestorage.app',
        iosBundleId: 'ar.com.hefesto3d.hefesto',
      );
    default:
      return null;
  }
}
