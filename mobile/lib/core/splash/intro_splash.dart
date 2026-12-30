import 'dart:math' as math;

import 'package:flutter/material.dart';

/// Entrada animada de la app (pedido de Ale, 2026-12-29: "algo copadísimo
/// cuando abren la app"). Un pico de impresora 3D va y viene dejando capas
/// de filamento desde abajo, el logo aparece con un destello y, al final,
/// las capas cubren la pantalla y se abren a la app.
///
/// Va ENCIMA de la app mientras esta carga por detrás, así que no demora
/// nada: dura [duration] y se puede saltear tocando. Se muestra una sola vez
/// por arranque. Con "reducir movimiento" del sistema, solo un fundido corto.
class IntroSplash extends StatefulWidget {
  const IntroSplash({
    super.key,
    required this.child,
    required this.accent,
    this.duration = const Duration(milliseconds: 3200),
    this.replayable = false,
  });

  final Widget child;

  /// Color de la marca (el acento de la tienda): de él salen las capas.
  final Color accent;
  final Duration duration;

  /// Solo para la vista previa: permite volver a verla ([IntroSplashState.replay]).
  final bool replayable;

  @override
  State<IntroSplash> createState() => IntroSplashState();
}

class IntroSplashState extends State<IntroSplash> with SingleTickerProviderStateMixin {
  /// Ya se mostró en este arranque (si el árbol se vuelve a armar, no se repite).
  static bool _shown = false;

  late final AnimationController _ctl = AnimationController(vsync: this, duration: widget.duration);
  late bool _visible = widget.replayable || !_shown;
  bool _started = false;

  @override
  void initState() {
    super.initState();
    _ctl.addStatusListener((s) {
      if (s == AnimationStatus.completed && mounted) setState(() => _visible = false);
    });
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_started || !_visible) return;
    _started = true;
    _shown = true;
    if (MediaQuery.disableAnimationsOf(context)) {
      // Sin animación: el logo un instante y un fundido corto.
      _ctl.duration = const Duration(milliseconds: 900);
      _ctl.forward(from: 0.78);
    } else {
      _ctl.forward();
    }
  }

  /// Vuelve a mostrarla desde el principio (vista previa).
  void replay() {
    setState(() => _visible = true);
    _ctl.duration = widget.duration;
    _ctl.forward(from: 0);
  }

  /// Tocar la saltea: va directo a la salida.
  void _skip() {
    if (_ctl.value < 0.8) _ctl.forward(from: 0.8);
  }

  @override
  void dispose() {
    _ctl.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return Stack(
      fit: StackFit.expand,
      children: [
        widget.child,
        if (_visible)
          GestureDetector(
            behavior: HitTestBehavior.opaque,
            onTap: _skip,
            child: AnimatedBuilder(
              animation: _ctl,
              builder: (context, _) => _SplashFrame(t: _ctl.value, seconds: _ctl.value * widget.duration.inMilliseconds / 1000, accent: widget.accent),
            ),
          ),
      ],
    );
  }
}

/// Tramo [from]–[to] de la animación llevado a 0–1 y suavizado.
double _span(double t, double from, double to, [Curve curve = Curves.easeOutCubic]) =>
    curve.transform(((t - from) / (to - from)).clamp(0.0, 1.0));

class _SplashFrame extends StatelessWidget {
  const _SplashFrame({required this.t, required this.seconds, required this.accent});

  /// Avance 0–1 de toda la entrada.
  final double t;

  /// Segundos transcurridos (mueve las ondas).
  final double seconds;
  final Color accent;

  @override
  Widget build(BuildContext context) {
    // Salida: las capas cubren todo y la entrada se funde con la app.
    final exit = _span(t, 0.82, 1, Curves.easeInOutCubic);
    final fade = 1 - _span(t, 0.9, 1, Curves.easeIn);
    final logoIn = _span(t, 0.1, 0.42, Curves.easeOutBack);
    final logoOpacity = _span(t, 0.1, 0.3) * (1 - _span(t, 0.8, 0.9));
    final sloganIn = _span(t, 0.36, 0.6);
    final shine = _span(t, 0.44, 0.74, Curves.easeInOut);
    final glow = 0.5 + 0.5 * math.sin(seconds * 2.4);
    final hsl = HSLColor.fromColor(accent);
    final bright = hsl.withLightness((hsl.lightness + 0.16).clamp(0.0, 0.9)).toColor();

    return Opacity(
      opacity: fade,
      child: DecoratedBox(
        decoration: const BoxDecoration(color: Color(0xFF08070A)),
        child: Stack(
          fit: StackFit.expand,
          children: [
            // Resplandor de la forja, detrás de todo.
            DecoratedBox(
              decoration: BoxDecoration(
                gradient: RadialGradient(
                  center: const Alignment(0, -0.28),
                  radius: 0.9 + 0.08 * glow,
                  colors: [accent.withValues(alpha: 0.20 * logoOpacity), accent.withValues(alpha: 0)],
                ),
              ),
            ),
            CustomPaint(
              painter: _PrintLayersPainter(
                // Imprime durante toda la entrada: rápido al principio y
                // después más lento, así el pico se sigue viendo trabajar.
                build: _span(t, 0, 0.82, Curves.easeOutQuad),
                flood: exit,
                accent: accent,
              ),
            ),
            SafeArea(
              child: Align(
                alignment: const Alignment(0, -0.42),
                child: Opacity(
                  opacity: logoOpacity.clamp(0.0, 1.0),
                  child: Transform.translate(
                    offset: Offset(0, 22 * (1 - logoIn) - 30 * exit),
                    child: Transform.scale(
                      scale: 0.82 + 0.18 * logoIn + 0.06 * exit,
                      child: Column(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          // Destello que cruza el logo una vez.
                          ShaderMask(
                            blendMode: BlendMode.srcATop,
                            shaderCallback: (rect) => LinearGradient(
                              begin: Alignment(-1.6 + 3.2 * shine, -0.6),
                              end: Alignment(-0.8 + 3.2 * shine, 0.6),
                              colors: [bright.withValues(alpha: 0), Colors.white.withValues(alpha: 0.85), bright.withValues(alpha: 0)],
                              stops: const [0.35, 0.5, 0.65],
                            ).createShader(rect),
                            child: Image.asset(
                              'assets/brand/logo.png',
                              width: 190,
                              color: accent,
                              colorBlendMode: BlendMode.srcIn,
                              filterQuality: FilterQuality.medium,
                            ),
                          ),
                          const SizedBox(height: 18),
                          Opacity(
                            opacity: sloganIn,
                            child: Text(
                              'FORJADO EN CAPAS',
                              textAlign: TextAlign.center,
                              style: TextStyle(
                                fontFamily: 'Orbitron',
                                fontSize: 12.5,
                                fontWeight: FontWeight.w700,
                                letterSpacing: 9 - 4.5 * sloganIn,
                                color: bright.withValues(alpha: 0.92),
                                decoration: TextDecoration.none,
                              ),
                            ),
                          ),
                        ],
                      ),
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

/// Capas de impresión 3D: un pico que va y viene dejando un cordón de
/// filamento por pasada, una capa arriba de la otra (pedido de Ale: "en vez
/// de agua, líneas tipo impresión 3D"). La capa recién salida brilla caliente
/// y se va enfriando al color de la marca.
class _PrintLayersPainter extends CustomPainter {
  _PrintLayersPainter({required this.build, required this.flood, required this.accent});

  /// 0–1: cuánto se imprimió de la pieza al entrar.
  final double build;

  /// 0–1: salida, las capas cubren la pantalla.
  final double flood;
  final Color accent;

  /// Alto de cada capa y separación entre cordones.
  static const _layer = 13.0;
  static const _gap = 2.5;

  @override
  void paint(Canvas canvas, Size size) {
    final hsl = HSLColor.fromColor(accent);
    // Capas que entran en la parte que se imprime y en toda la pantalla.
    final target = (size.height * 0.36 / _layer).floorToDouble();
    final all = (size.height / _layer).ceilToDouble() + 1;
    // En la salida se termina la capa en curso y se imprime el resto de golpe.
    final printed = flood > 0 ? target * build + (all - target * build) * flood : target * build;
    final full = printed.floor();
    final part = printed - full;
    final hot = Color.lerp(accent, Colors.white, 0.78)!;

    for (var i = 0; i <= full && i < all; i++) {
      final current = i == full;
      if (current && part <= 0) break;
      final y = size.height - (i + 1) * _layer + _gap / 2;
      // El pico va de izquierda a derecha en las capas pares y vuelve en las impares.
      final leftToRight = i.isEven;
      final length = current ? size.width * part : size.width;
      final x0 = leftToRight ? 0.0 : size.width - length;
      final rect = RRect.fromRectAndRadius(
        Rect.fromLTWH(x0 - (current ? 0 : 4), y, length + (current ? 0 : 8), _layer - _gap),
        const Radius.circular(_layer),
      );
      // Cuánto hace que salió: las últimas capas todavía están calientes.
      final age = ((printed - i) / 5).clamp(0.0, 1.0);
      final depth = (i / math.max(1, target)).clamp(0.0, 1.0);
      final cold = hsl
          .withSaturation((hsl.saturation * (0.85 + 0.15 * depth)).clamp(0.0, 1.0))
          .withLightness((0.20 + 0.26 * depth).clamp(0.0, 0.7))
          .toColor();
      final base = Color.lerp(hot, cold, Curves.easeOut.transform(age))!;
      canvas.drawRRect(
        rect,
        Paint()
          ..shader = LinearGradient(
            begin: Alignment.topCenter,
            end: Alignment.bottomCenter,
            colors: [Color.lerp(base, Colors.white, 0.22)!, base, Color.lerp(base, Colors.black, 0.35)!],
            stops: const [0, 0.45, 1],
          ).createShader(Rect.fromLTWH(0, y, size.width, _layer - _gap)),
      );

      if (current && flood == 0) {
        // El pico, en la punta del cordón que está saliendo.
        final tipX = leftToRight ? length : size.width - length;
        _nozzle(canvas, Offset(tipX, y), hot);
      }
    }
  }

  /// Pico de la impresora: bloque caliente, boquilla y el punto de filamento.
  void _nozzle(Canvas canvas, Offset tip, Color hot) {
    final metal = Paint()
      ..shader = const LinearGradient(
        colors: [Color(0xFFE9E3D6), Color(0xFF8E8778), Color(0xFFCFC8B8)],
      ).createShader(Rect.fromCenter(center: tip.translate(0, -24), width: 30, height: 44));
    // Resplandor del filamento saliendo.
    canvas.drawCircle(
      tip.translate(0, 3),
      16,
      Paint()
        ..color = hot.withValues(alpha: 0.55)
        ..maskFilter = const MaskFilter.blur(BlurStyle.normal, 12),
    );
    final nozzle = Path()
      ..moveTo(tip.dx - 3.5, tip.dy)
      ..lineTo(tip.dx + 3.5, tip.dy)
      ..lineTo(tip.dx + 9, tip.dy - 11)
      ..lineTo(tip.dx - 9, tip.dy - 11)
      ..close();
    canvas.drawPath(nozzle, Paint()..color = const Color(0xFFC9A24B));
    canvas.drawRRect(
      RRect.fromRectAndRadius(Rect.fromLTWH(tip.dx - 13, tip.dy - 29, 26, 18), const Radius.circular(3)),
      metal,
    );
    canvas.drawRRect(
      RRect.fromRectAndRadius(Rect.fromLTWH(tip.dx - 4, tip.dy - 46, 8, 18), const Radius.circular(2)),
      metal,
    );
    canvas.drawCircle(tip.translate(0, 1), 3.2, Paint()..color = Colors.white);
  }

  @override
  bool shouldRepaint(_PrintLayersPainter old) => old.build != build || old.flood != flood || old.accent != accent;
}
