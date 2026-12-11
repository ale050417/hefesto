# Le pone un gorrito de Navidad al logo de los íconos (pedido de Ale,
# 2026-12-11): ícono de la app (Android / iPhone) e íconos de la web.
#
#   python scripts/iconos-navidad.py            → dibuja el gorrito
#   python scripts/iconos-navidad.py --quitar   → vuelve a los íconos de siempre
#
# Los originales quedan en `docs/iconos-sin-gorrito/` (se copian ahí la primera
# vez). Después de correrlo hay que regenerar los íconos de la app:
#   cd mobile && dart run flutter_launcher_icons
import os
import shutil
import sys

from PIL import Image, ImageDraw, ImageFilter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
KEEP = os.path.join(ROOT, "docs", "iconos-sin-gorrito")

RED = (215, 38, 61, 255)
RED_DARK = (168, 24, 44, 255)
WHITE = (250, 248, 242, 255)
SHADE = (214, 208, 196, 255)
INK = (10, 10, 15, 255)
SS = 4  # se dibuja 4 veces más grande y se achica: bordes suaves


def bezier(p0, p1, p2, steps=40):
    out = []
    for i in range(steps + 1):
        t = i / steps
        a = (1 - t) ** 2
        b = 2 * (1 - t) * t
        c = t**2
        out.append((a * p0[0] + b * p1[0] + c * p2[0], a * p0[1] + b * p1[1] + c * p2[1]))
    return out


def hat_layer(size, tf, outline):
    """El gorro en una capa transparente. `tf` lleva de las coordenadas del
    diseño (gorro que mira hacia la izquierda, apoyado en una vincha que va de
    L a R) a los píxeles de la imagen."""
    w, h = size
    layer = Image.new("RGBA", (w * SS, h * SS), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)

    def P(x, y):
        px, py = tf(x, y)
        return (px * SS, py * SS)

    def S(v):
        return tf.scale * v * SS

    # Diseño en un lienzo propio de 300 × 260: la vincha va de (40,205) a (260,205).
    right = bezier((262, 200), (250, 60), (150, 28))
    top = bezier((150, 28), (70, 10), (22, 92))
    back = bezier((22, 92), (80, 78), (104, 120))
    left = bezier((104, 120), (70, 150), (44, 200))
    body = [P(*p) for p in right + top + back + left]

    def blob(cx, cy, r, fill):
        x, y = P(cx, cy)
        rr = S(r)
        d.ellipse([x - rr, y - rr, x + rr, y + rr], fill=fill)

    def band(a, b, width, fill):
        d.line([P(*a), P(*b)], fill=fill, width=int(S(width)))
        blob(a[0], a[1], width / 2, fill)
        blob(b[0], b[1], width / 2, fill)

    o = outline
    if o > 0:
        d.polygon(body, fill=INK)
        d.line(body + [body[0]], fill=INK, width=int(S(o * 2)), joint="curve")
        band((40, 208), (262, 208), 50 + o * 2, INK)
        blob(20, 100, 30 + o, INK)
    d.polygon(body, fill=RED)
    # Sombra del pliegue: una franja más oscura del lado de atrás.
    fold = [P(*p) for p in bezier((150, 28), (95, 70), (104, 120)) + bezier((104, 120), (150, 90), (190, 40))]
    d.polygon(fold, fill=RED_DARK)
    # Vincha de piel blanca, con una sombra finita abajo.
    band((40, 214), (262, 214), 46, SHADE)
    band((40, 207), (262, 207), 44, WHITE)
    # Pompón.
    blob(22, 103, 29, SHADE)
    blob(20, 99, 28, WHITE)
    return layer.resize((w, h), Image.LANCZOS)


class Transform:
    """Escala, gira y ubica el gorro: `left` y `right` son los puntos de la
    imagen donde apoyan las puntas de la vincha."""

    def __init__(self, left, right):
        import math

        dx, dy = right[0] - left[0], right[1] - left[1]
        self.scale = math.hypot(dx, dy) / 222.0
        ang = math.atan2(dy, dx)
        self.cos, self.sin = math.cos(ang), math.sin(ang)
        self.left = left

    def __call__(self, x, y):
        x0, y0 = (x - 40) * self.scale, (y - 207) * self.scale
        return (
            self.left[0] + x0 * self.cos - y0 * self.sin,
            self.left[1] + x0 * self.sin + y0 * self.cos,
        )


def put_hat(path, left, right, outline=5.0, flatten=None):
    im = Image.open(path)
    mode = im.mode
    base = im.convert("RGBA")
    layer = hat_layer(base.size, Transform(left, right), outline)
    # Sombra suave para despegarlo del dibujo.
    shadow = Image.new("RGBA", base.size, (0, 0, 0, 0))
    shadow.putalpha(layer.getchannel("A").filter(ImageFilter.GaussianBlur(base.size[0] / 170)).point(lambda a: int(a * 0.35)))
    out = Image.alpha_composite(Image.alpha_composite(base, shadow), layer)
    if mode == "RGB":
        out = out.convert("RGB")
    if path.endswith(".ico"):
        out.save(path, sizes=[(48, 48), (32, 32), (16, 16)])
    else:
        out.save(path, optimize=True)


# archivo → dónde apoya la vincha (punta izquierda, punta derecha), en píxeles.
TARGETS = {
    # Logo de Hefesto: sobre la corona de laurel, con la misma inclinación.
    "mobile/assets/brand/icon.png": ((366, 250), (578, 196)),
    "mobile/assets/brand/icon_fg.png": ((397, 318), (556, 277)),
    # Isotipo "H" de la web: sobre el palo izquierdo de la H.
    "public/icon-512.png": ((108, 150), (236, 126)),
    "public/icon-192.png": ((40.5, 56.3), (88.5, 47.3)),
    "src/app/icon.png": ((108, 150), (236, 126)),
    "src/app/apple-icon.png": ((38, 52.7), (83, 44.3)),
    "src/app/favicon.ico": ((10.1, 14.1), (22.1, 11.8)),
}


def main():
    os.makedirs(KEEP, exist_ok=True)
    for rel, (left, right) in TARGETS.items():
        path = os.path.join(ROOT, rel)
        keep = os.path.join(KEEP, rel.replace("/", "__"))
        if not os.path.exists(keep):
            shutil.copyfile(path, keep)
        shutil.copyfile(keep, path)  # siempre se parte del original
        if "--quitar" in sys.argv:
            continue
        small = Image.open(path).size[0] < 100
        put_hat(path, left, right, outline=0 if small else 5.0)
        print("gorrito:", rel)
    if "--quitar" in sys.argv:
        print("Íconos de siempre restaurados.")


if __name__ == "__main__":
    main()
