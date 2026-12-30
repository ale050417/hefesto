import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:shared_preferences/shared_preferences.dart';

/// Saludo de Año Nuevo de Ale al equipo (pedido de Ale, 2026-12-29): "que
/// salga cuando abran la página o la app el 1 de enero, una sola vez nomás".
/// Mismos textos que la web (src/features/saludos/anio-nuevo.ts).
const anioNuevoYear = '2027';
const anioNuevoLines = [
  'Gracias por ser parte del equipo. Hefesto es lo que es por todo lo que hacemos juntos, cada día.',
  'Los quiero mucho. Este año vamos a seguir mejorando, como siempre: juntos.',
];
const anioNuevoSign = 'Ale';

/// ¿Es 1 de enero de 2027 en Argentina (UTC−3, sin horario de verano)?
bool esAnioNuevo(DateTime now) {
  final ar = now.toUtc().subtract(const Duration(hours: 3));
  return ar.year == 2027 && ar.month == 1 && ar.day == 1;
}

/// "agustin perez" → "Agustin" ('' si no hay nombre, o si es un correo).
String primerNombre(String? fullName) {
  final parts = (fullName ?? '').trim().split(RegExp(r'\s+'));
  final first = parts.isEmpty ? '' : parts.first;
  if (first.isEmpty || first.contains('@')) return '';
  return first[0].toUpperCase() + first.substring(1);
}

/// Muestra el saludo si hoy es 1 de enero y esta persona todavía no lo vio en
/// este teléfono. Devuelve cuando lo cierran (o enseguida si no corresponde).
Future<void> maybeShowAnioNuevo(
  BuildContext context, {
  required SharedPreferences prefs,
  required String userId,
  required String? fullName,
  DateTime? now,
}) async {
  if (!esAnioNuevo(now ?? DateTime.now())) return;
  final key = 'anio_nuevo_${anioNuevoYear}_$userId';
  if (prefs.getBool(key) ?? false) return;
  // Se marca al abrir: si cierran la app en el medio, no se repite.
  await prefs.setBool(key, true);
  if (!context.mounted) return;
  await showGeneralDialog<void>(
    context: context,
    barrierDismissible: false,
    barrierColor: Colors.black,
    transitionDuration: const Duration(milliseconds: 500),
    transitionBuilder: (_, anim, _, child) => FadeTransition(opacity: anim, child: child),
    pageBuilder: (_, _, _) => AnioNuevoScreen(name: primerNombre(fullName)),
  );
}

/// La pantalla: el año en dorado, el saludo y chispas que suben.
class AnioNuevoScreen extends StatefulWidget {
  const AnioNuevoScreen({super.key, required this.name});
  final String name;

  @override
  State<AnioNuevoScreen> createState() => _AnioNuevoScreenState();
}

class _AnioNuevoScreenState extends State<AnioNuevoScreen> with SingleTickerProviderStateMixin {
  static const _gold = Color(0xFFFFC454);
  late final AnimationController _ctl = AnimationController(vsync: this, duration: const Duration(seconds: 8));

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    // Con "reducir movimiento" no hay chispas.
    if (MediaQuery.disableAnimationsOf(context)) {
      _ctl.stop();
    } else if (!_ctl.isAnimating) {
      _ctl.repeat();
    }
  }

  @override
  void dispose() {
    _ctl.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    const text = Color(0xFFF6F1E7);
    return Material(
      color: Colors.transparent,
      child: DecoratedBox(
        decoration: const BoxDecoration(
          gradient: RadialGradient(
            center: Alignment(0, -1),
            radius: 1.4,
            colors: [Color(0xFF2A1C06), Color(0xFF0B0B10), Color(0xFF050507)],
            stops: [0, 0.55, 1],
          ),
        ),
        child: Stack(
          fit: StackFit.expand,
          children: [
            if (!MediaQuery.disableAnimationsOf(context))
              IgnorePointer(
                child: AnimatedBuilder(
                  animation: _ctl,
                  builder: (_, _) => CustomPaint(painter: _SparksPainter(_ctl.value)),
                ),
              ),
            SafeArea(
              child: Center(
                child: SingleChildScrollView(
                  padding: const EdgeInsets.symmetric(horizontal: 28, vertical: 24),
                  child: ConstrainedBox(
                    constraints: const BoxConstraints(maxWidth: 460),
                    child: Column(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        const FittedBox(
                          fit: BoxFit.scaleDown,
                          child: Text(
                            anioNuevoYear,
                            style: TextStyle(
                              fontFamily: 'Orbitron',
                              fontSize: 96,
                              fontWeight: FontWeight.w800,
                              letterSpacing: 2,
                              height: 1,
                              color: _gold,
                              shadows: [Shadow(color: Color(0x99FFC454), blurRadius: 36)],
                            ),
                          ),
                        ),
                        const SizedBox(height: 18),
                        Text(
                          widget.name.isEmpty ? '¡Feliz Año Nuevo!' : '¡Feliz Año Nuevo, ${widget.name}!',
                          textAlign: TextAlign.center,
                          style: const TextStyle(fontSize: 27, fontWeight: FontWeight.w700, color: text),
                        ),
                        for (final line in anioNuevoLines) ...[
                          const SizedBox(height: 16),
                          Text(
                            line,
                            textAlign: TextAlign.center,
                            style: TextStyle(fontSize: 16, height: 1.55, color: text.withValues(alpha: 0.86)),
                          ),
                        ],
                        const SizedBox(height: 22),
                        const Text(
                          '— $anioNuevoSign',
                          style: TextStyle(fontSize: 18, fontWeight: FontWeight.w600, color: _gold),
                        ),
                        const SizedBox(height: 30),
                        FilledButton(
                          key: const ValueKey('anio-nuevo-cerrar'),
                          style: FilledButton.styleFrom(
                            backgroundColor: _gold,
                            foregroundColor: const Color(0xFF1A1204),
                            padding: const EdgeInsets.symmetric(horizontal: 30, vertical: 14),
                            shape: const StadiumBorder(),
                          ),
                          onPressed: () => Navigator.of(context).pop(),
                          // El estilo va en el texto (no en el botón) para
                          // que conserve la letra de la app.
                          child: const Text('¡Feliz año!', style: TextStyle(fontSize: 15, fontWeight: FontWeight.w700)),
                        ),
                      ],
                    ),
                  ),
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// Chispas doradas que suben. Las posiciones salen del índice (no del azar),
/// así cada cuadro dibuja las mismas chispas un poco más arriba.
class _SparksPainter extends CustomPainter {
  _SparksPainter(this.t);
  final double t;

  @override
  void paint(Canvas canvas, Size size) {
    const count = 32;
    for (var i = 0; i < count; i++) {
      final speed = 1 + (i % 3);
      final phase = (t * speed + i * 0.137) % 1.0;
      final x = ((i * 37 + 11) % 100) / 100 * size.width + math.sin((phase + i) * math.pi * 2) * 8;
      final y = size.height * (1.05 - phase * 1.15);
      // Aparecen abajo y se apagan arriba.
      final fade = phase < 0.15 ? phase / 0.15 : (1 - phase);
      final radius = 1.5 + (i * 7 % 5) * 0.5;
      final color = (i % 3 == 0 ? const Color(0xFFFFF4D6) : const Color(0xFFFFC454))
          .withValues(alpha: (fade * 0.9).clamp(0.0, 1.0));
      canvas.drawCircle(
        Offset(x, y),
        radius * 2.4,
        Paint()
          ..color = color.withValues(alpha: color.a * 0.25)
          ..maskFilter = const MaskFilter.blur(BlurStyle.normal, 4),
      );
      canvas.drawCircle(Offset(x, y), radius, Paint()..color = color);
    }
  }

  @override
  bool shouldRepaint(_SparksPainter old) => old.t != t;
}
