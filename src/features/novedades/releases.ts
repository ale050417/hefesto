/**
 * Guía de "Qué hay de nuevo" del panel (pedido de Ale, 2026-12-21: "lo nuevo
 * que se agrega siempre deja una guía para que cuando abran por primera vez
 * sepan qué se agregó"). Se abre sola una vez por persona y dispositivo.
 *
 * CADA VEZ que se sube algo que el equipo va a notar: sumar una entrada ARRIBA
 * de todo, con un `id` nuevo, y la misma en la app
 * (mobile/lib/features/admin/novedades/novedades.dart).
 */
export type NovedadStep = {
  title: string;
  /** Qué es y cómo se usa, en pocas palabras. */
  body: string;
  /** Pantalla donde se ve. */
  href?: string;
  /** Solo se le muestra a quien tiene este permiso. */
  perm?: [module: string, action: "ver" | "crear" | "editar" | "eliminar"];
};

export type Release = { id: string; steps: NovedadStep[] };

/** De la más nueva a la más vieja. */
export const RELEASES: Release[] = [
  {
    id: "2026-12-29",
    steps: [
      {
        title: "Pedido de catálogo",
        body: "¿El cliente quiere algo que ya está publicado? En Consultas tocá «Pedido de catálogo», elegí el producto (tamaño, color, parches y cantidad) y poné el nombre del cliente. Queda el pedido en pendiente de pago, al precio de la tienda, sin abrir una consulta.",
        href: "/admin/consultas",
        perm: ["pedidos", "crear"],
      },
      {
        title: "Parches al cargar una venta",
        body: "Si el producto lleva parches a elección, al cargar la venta marcás dónde van (frente, izquierda, derecha, abajo) y el precio se suma solo.",
        href: "/admin/pedidos",
        perm: ["pedidos", "crear"],
      },
      {
        title: "Listas de precios de parches",
        body: "En el producto, en «Parches», elegís una lista (Chop, Porta latas, Porta celular…) y hasta cuántos parches lleva la pieza. Con «Administrar listas» cambiás el precio en un solo lugar y se actualiza en todos los productos que la usan. También está al cargar un producto nuevo.",
        href: "/admin/productos",
        perm: ["productos", "editar"],
      },
      {
        title: "El tamaño queda en la cotización",
        body: "Al cargar la cotización desde un producto con varios tamaños, el tamaño elegido queda escrito en Medidas y lo podés cambiar ahí mismo.",
        href: "/admin/consultas",
        perm: ["consultas", "editar"],
      },
    ],
  },
  {
    id: "2026-12-25",
    steps: [
      {
        title: "Cada producto con sus datos en la cotización",
        body: "Al agregar otro producto, ahora cargás su demora, sus medidas y su precio por cantidad. En el mensaje, cada dato sale con el nombre de su producto.",
        href: "/admin/consultas",
        perm: ["consultas", "editar"],
      },
      {
        title: "Fotos y videos desde la cotización",
        body: "Mientras armás la cotización podés tocar «Adjuntar fotos o videos». Quedan en la consulta, listos para mandárselos al cliente.",
        href: "/admin/consultas",
        perm: ["consultas", "editar"],
      },
    ],
  },
  {
    id: "2026-12-24",
    steps: [
      {
        title: "Diseño 3D: ahora hace figuras",
        body: "Pedile un personaje, un animal o un muñeco, con texto o con una foto. Salen con estilo de juguete de diseño, pensados para imprimir sin soportes. No es un retrato fiel ni una escultura con detalle fino.",
        href: "/admin/ia/3d",
      },
      {
        title: "Diseño 3D: cada parte con su color",
        body: "La pieza sale separada por colores, tomados de la foto o de lo que le pidas, usando los filamentos cargados en el taller. Debajo de la vista 3D tocás una parte y le cambiás el color. «Descargar con colores (3MF)» baja un solo archivo para el laminador; también hay un STL por color.",
        href: "/admin/ia/3d",
      },
    ],
  },
  {
    id: "2026-12-23",
    steps: [
      {
        title: "Diseño 3D con Opus",
        body: "Sección nueva en el menú. Describí una pieza con sus medidas o subí una foto, y Opus 5.6 la modela: la girás en 3D, pedís cambios y bajás el STL. Gasta del mismo saldo que el Asistente IA.",
        href: "/admin/ia/3d",
      },
    ],
  },
  {
    id: "2026-12-21",
    steps: [
      {
        title: "Reenviá los videos por WhatsApp",
        body: "En el chat de una consulta, cada video tiene su botón. En el celular, «Reenviar video» abre el menú para elegir WhatsApp. En la compu, «Descargar video» lo baja y lo arrastrás al chat.",
        href: "/admin/consultas",
        perm: ["consultas", "ver"],
      },
      {
        title: "Pedidos archivados",
        body: "Los pedidos con más de 30 días sin confirmar el pago salen de la lista y quedan en «Archivados». No se borra nada: si el cliente paga, confirmalo ahí y vuelve solo.",
        href: "/admin/pedidos",
        perm: ["pedidos", "ver"],
      },
      {
        title: "Recordatorios de demora",
        body: "Una vez por día, quien cotiza recibe un aviso y un correo si hay presupuestos sin responder o pedidos pagados sin terminar hace más de un día. Un pedido deja de contar cuando lo pasás a «Listo».",
        href: "/admin/produccion",
        perm: ["consultas", "editar"],
      },
      {
        title: "Varios productos en una cotización",
        body: "Si el cliente pide más de una cosa, tocá «+ Agregar otro producto» debajo del precio. Sale un solo mensaje con todos los precios y el total.",
        href: "/admin/consultas",
        perm: ["consultas", "editar"],
      },
      {
        title: "La aclaración ahora se ve primero",
        body: "En la cotización, las aclaraciones van antes del precio y con signos de exclamación, para que el cliente no las pase por alto.",
        href: "/admin/consultas",
        perm: ["consultas", "ver"],
      },
    ],
  },
];

/**
 * Pasos para mostrar: todo lo posterior a la última guía vista. Quien nunca vio
 * ninguna recibe solo la última, no la historia entera.
 */
export function pendingSteps(
  releases: Release[],
  seenId: string | null,
  can: (module: string, action: string) => boolean,
): NovedadStep[] {
  const seen = releases.findIndex((r) => r.id === seenId);
  const fresh = seen === -1 ? releases.slice(0, 1) : releases.slice(0, seen);
  return fresh
    .flatMap((r) => r.steps)
    .filter((s) => !s.perm || can(s.perm[0], s.perm[1]));
}
