import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:intl/date_symbol_data_local.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

import 'core/app_frame.dart';
import 'core/config.dart';
import 'core/providers.dart';
import 'core/push/native_push.dart';
import 'core/splash/intro_splash.dart';
import 'core/theme/app_theme.dart';
import 'router.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  // Las pantallas están diseñadas para el teléfono en vertical: acostado, los
  // formularios y las hojas del panel no entran (2026-11-14).
  await SystemChrome.setPreferredOrientations([DeviceOrientation.portraitUp]);
  // De borde a borde en Android (obligatorio desde Android 15): la app dibuja
  // detrás de las barras del sistema y cada pantalla respeta sus márgenes.
  await SystemChrome.setEnabledSystemUIMode(SystemUiMode.edgeToEdge);
  await initializeDateFormatting('es_AR');
  await Supabase.initialize(
    url: AppConfig.supabaseUrl,
    publishableKey: AppConfig.supabaseAnonKey,
  );
  // Avisos push del panel (Firebase). Si no arranca, la app sigue igual.
  await NativePush.init();
  final prefs = await SharedPreferences.getInstance();

  runApp(
    ProviderScope(
      overrides: [sharedPrefsProvider.overrideWithValue(prefs)],
      child: const HefestoApp(),
    ),
  );
}

class HefestoApp extends ConsumerStatefulWidget {
  const HefestoApp({super.key});

  @override
  ConsumerState<HefestoApp> createState() => _HefestoAppState();
}

class _HefestoAppState extends ConsumerState<HefestoApp> {
  @override
  void initState() {
    super.initState();
    NativePush.attach(ref, ref.read(routerProvider));
    // Staff logueado → este teléfono recibe los avisos del panel.
    ref.listenManual(meProvider, (prev, next) {
      final me = next.value;
      if (me != null && me.isStaff) {
        NativePush.register(ref, me.id);
      } else if (next.hasValue && me == null) {
        NativePush.unregister();
      }
    }, fireImmediately: true);
  }

  @override
  Widget build(BuildContext context) {
    final mode = ref.watch(themeModeProvider);
    // El acento de la tienda: al cambiar, toda la app se vuelve a pintar.
    final accent = ref.watch(accentProvider);
    final router = ref.watch(routerProvider);

    // Cada vez que llega la vidriera se toma su color (lo cambió alguien en la
    // web o en otro teléfono).
    ref.listen(homeProvider, (prev, next) {
      final brand = next.value?.brand;
      if (brand != null) ref.read(accentProvider.notifier).set(brand.accent);
    });

    // El link del correo de "recuperar contraseña" vuelve a la app con una
    // sesión abierta solo para eso: se lleva directo a elegir la contraseña
    // nueva, esté donde esté la persona.
    ref.listen(authStateProvider, (prev, next) {
      if (next.value?.event == AuthChangeEvent.passwordRecovery) {
        router.go('/nueva-clave');
      }
    });

    return MaterialApp.router(
      title: 'Hefesto 3D',
      debugShowCheckedModeBanner: false,
      theme: AppTheme.of(mode),
      locale: appLocale,
      supportedLocales: appSupportedLocales,
      localizationsDelegates: appLocalizationsDelegates,
      routerConfig: router,
      // Íconos del sistema (hora, batería, barra de gestos) legibles en cada
      // modo, también en las pantallas sin barra superior (inicio, catálogo,
      // producto) y con un modal abierto.
      builder: (context, child) => AnnotatedRegion<SystemUiOverlayStyle>(
        value: AppTheme.overlayOf(mode),
        // Entrada animada al abrir la app: va encima mientras la app carga
        // por detrás. Queda FUERA de la llave del acento, así no se repite
        // cuando llega el color de la tienda.
        child: IntroSplash(
          accent: Brand.gold,
          // La llave hace que lo que usa el acento sin pasar por el tema
          // también se vuelva a dibujar cuando cambia.
          child: KeyedSubtree(
            key: ValueKey('accent-${accent?.toARGB32() ?? 0}'),
            child: appFrameBuilder(context, child),
          ),
        ),
      ),
    );
  }
}
