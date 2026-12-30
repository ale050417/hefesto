import { z } from "zod";

// Los 8 estados del pedido (mismo enum que la DB). Compartido: venta manual al
// crear/editar y validación de transiciones. Fuente única para no desincronizar.
export const orderStatusSchema = z.enum([
  "pending_payment",
  "confirmed",
  "in_production",
  "ready",
  "shipped",
  "delivered",
  "cancelled",
  "refunded",
]);

// Dirección de envío: snapshot que se guarda con el pedido (jsonb). Lo ARMA el
// servidor a partir de la entrega elegida (ver deliverySchema): la ciudad y la
// provincia de un pedido local salen de la configuración, no se escriben.
export const shippingAddressSchema = z.object({
  fullName: z.string().min(2, "Ingresá tu nombre y apellido."),
  phone: z.string().min(6, "Ingresá un teléfono de contacto."),
  street: z.string().min(3, "Ingresá la dirección."),
  city: z.string().min(2, "Ingresá la localidad."),
  province: z.string().min(2, "Ingresá la provincia."),
  postalCode: z.string().min(3, "Ingresá el código postal."),
  notes: z.string().max(500).optional(),
  /** Barrio elegido (solo envíos dentro de la ciudad del taller). */
  zone: z.string().max(120).optional(),
  /** Cómo recibe el pedido: retiro, envío local o envío al resto del país. */
  deliveryType: z.enum(["pickup", "local", "national"]).optional(),
});

/* ---------------- Entrega elegida en el checkout ----------------
 *
 * Tres caminos, y cada uno pide SOLO lo que hace falta. El formulario largo
 * (dirección + localidad + provincia + código postal) es un peaje que no tiene
 * sentido cobrarle a alguien de la misma ciudad que va a retirar en el local:
 * ahí alcanza con el nombre y el teléfono (pedido de Ale, 2026-08-03).
 *
 * `discriminatedUnion` por `type`: Zod valida el camino elegido y nada más, así
 * el vecino que retira no puede quedar trabado por un código postal que no
 * necesita.
 */
const nombre = shippingAddressSchema.shape.fullName;
const telefono = shippingAddressSchema.shape.phone;
const calle = shippingAddressSchema.shape.street;
const notas = shippingAddressSchema.shape.notes;

export const deliverySchema = z.discriminatedUnion("type", [
  // Retira en el taller: sin envío, sin dirección. Solo para la ciudad propia.
  z.object({
    type: z.literal("pickup"),
    fullName: nombre,
    phone: telefono,
    notes: notas,
  }),
  // Envío dentro de la ciudad del taller: el barrio define el precio.
  z.object({
    type: z.literal("local"),
    fullName: nombre,
    phone: telefono,
    zone: z.string().min(1, "Elegí tu barrio."),
    street: calle,
    notes: notas,
  }),
  // Resto del país: el envío se coordina aparte, a cargo del comprador.
  z.object({
    type: z.literal("national"),
    fullName: nombre,
    phone: telefono,
    street: calle,
    city: shippingAddressSchema.shape.city,
    province: shippingAddressSchema.shape.province,
    postalCode: shippingAddressSchema.shape.postalCode,
    notes: notas,
  }),
]);

export type Delivery = z.infer<typeof deliverySchema>;
export type DeliveryType = Delivery["type"];

// Una línea del carrito: SOLO datos confiables. El precio NO viaja desde el
// cliente; el servidor lo recalcula desde la base (Cap. 13).
export const checkoutLineSchema = z.object({
  productId: z.uuid(),
  slug: z.string().min(1),
  variantId: z.uuid().nullable(),
  // 300, no 60: en MULTICOLOR la línea manda TODOS los colores de la pieza
  // unidos ("Blanco + Celeste + Dorado + Marron + Negro + Piel + verde
  // kriptonita + Verde Manzana" = 84). Con el límite viejo, Zod rechazaba el
  // pedido ENTERO con "Revisá los datos del formulario" — un producto de 8
  // colores hacía imposible comprar (bug real, 2026-08-03). La columna
  // order_items.variant_label es TEXT, así que no había motivo para 60.
  color: z.string().max(300).nullable().optional(),
  // Chops con parches a elección: DÓNDE va cada parche (frente, izquierda,
  // derecha, abajo). El precio lo suma el servidor (2026-12-14).
  patches: z.array(z.string().max(20)).max(4).nullable().optional(),
  quantity: z.number().int().min(1).max(99),
});

export const checkoutSchema = z.object({
  items: z.array(checkoutLineSchema).min(1, "El carrito está vacío."),
  // "transfer" sigue aceptándose porque hay pedidos viejos con ese método y el
  // panel puede cargarlo a mano; la TIENDA ya no lo ofrece (Ale, 2026-08-03:
  // "es lo mismo que MercadoPago").
  paymentMethod: z.enum(["transfer", "mercadopago", "cash"]),
  delivery: deliverySchema,
  couponCode: z.string().trim().optional(),
});

export type CheckoutInput = z.infer<typeof checkoutSchema>;
export type CheckoutLine = z.infer<typeof checkoutLineSchema>;
export type ShippingAddress = z.infer<typeof shippingAddressSchema>;

// Venta manual / histórica (admin). Registro libre que NO usa el checkout:
// cliente por texto, total cargado a mano, estado a elección.
export const manualSaleSchema = z.object({
  saleDate: z.string().min(1, "Elegí la fecha."),
  customerName: z
    .string()
    .trim()
    .min(1, "Ingresá el nombre del cliente.")
    .max(120),
  detail: z.preprocess(
    (v) => (v === "" ? undefined : v),
    z.string().trim().max(300).optional(),
  ),
  // Categoria de la venta (para Reportes por categoria, combinado con tienda).
  category: z.preprocess(
    (v) => (v === "" ? undefined : v),
    z.string().trim().max(80).optional(),
  ),
  // Producto REAL de catálogo elegido en "Cargar desde un producto de la
  // tienda" (2026-08-09): sin esto la venta no suma al ranking de "Más
  // vendidos" del home, aunque haya salido de ahí.
  productId: z.preprocess(
    (v) => (v === "" ? undefined : v),
    z.uuid().optional(),
  ),
  // Cantidad de unidades (fix auditoría 2026-07: 80 unidades = un registro).
  // El total es de TODA la venta; la amortización se multiplica en el servidor.
  quantity: z.coerce
    .number()
    .int("La cantidad debe ser un número entero.")
    .min(1, "La cantidad mínima es 1.")
    .max(9999)
    .default(1),
  total: z.coerce.number().positive("Ingresá el total cobrado."),
  // Datos para calcular la amortización (costo) en el servidor. `filamentId`
  // identifica el filamento exacto (dos PLA pueden costar distinto);
  // `material` queda como fallback para cargas viejas.
  filamentId: z.preprocess(
    (v) => (v === "" ? undefined : v),
    z.uuid().optional(),
  ),
  material: z.preprocess(
    (v) => (v === "" ? undefined : v),
    z.string().trim().max(60).optional(),
  ),
  grams: z.coerce.number().min(0).optional(),
  printMinutes: z.coerce.number().min(0).optional(),
  // Multicolor: gramos por color/carrete. Se descuenta cada uno de su filamento;
  // si un color pide más de lo que hay, se registra igual y se avisa al panel.
  colorLines: z
    .array(z.object({ filamentId: z.uuid(), grams: z.coerce.number().min(0) }))
    .optional(),
  // LÍNEAS: varias combinaciones de colores en la MISMA venta (2026-08-09).
  // Ej. 10 Dumplings, cada uno de una combinación distinta, en una sola venta.
  // Cuando vienen líneas, el `total`, la `quantity` y los gramos a descontar se
  // recalculan en el SERVIDOR a partir de ellas (regla de dinero, Cap. 11/14):
  // lo que mande el cliente en esos campos se ignora.
  // Desde 2026-09-21 cada línea puede ser de un producto DISTINTO (7 porta
  // sahumerios + 2 llaveros en la misma venta): lleva su `productId` (para
  // que "más vendidos" sume a cada uno), el nombre como snapshot y los minutos
  // de impresión POR UNIDAD (cada producto tarda distinto).
  items: z
    .array(
      z.object({
        productId: z.preprocess(
          (v) => (v === "" || v == null ? undefined : v),
          z.uuid().optional(),
        ),
        productName: z.string().trim().max(160).nullish(),
        printMinutes: z.coerce.number().min(0).optional(),
        // Tamaño + parches ("1 Litro · Parches: Frente, Abajo"): por eso 200.
        variantLabel: z.string().trim().max(200).nullish(),
        color: z.string().trim().max(80).nullish(),
        quantity: z.coerce.number().int().min(1).max(9999),
        unitPrice: z.coerce.number().min(0),
        colorLines: z
          .array(
            z.object({
              filamentId: z.uuid(),
              grams: z.coerce.number().min(0),
            }),
          )
          .optional(),
      }),
    )
    .max(100, "Demasiadas combinaciones en una sola venta.")
    .optional(),
  // Insumos/agregados (argollas, vaso del chop, polímero, etc.): su costo
  // TOTAL (ya calculado en el cliente). Suma a la AMORTIZACIÓN (es un costo
  // real de la venta); que se cobre o no lo dice `chargedExtras`.
  extrasCost: z.coerce.number().min(0).optional(),
  // Parte de `extrasCost` que SÍ se le cobra al cliente, y por lo tanto está
  // incluida en `total`. Son los insumos cargados A MANO en el formulario: la
  // calculadora no tiene campo de insumos, así que su precio no los contempla
  // y sin cobrarlos los pagaba el negocio (bug 2026-09, las argollas de los
  // llaveros). El insumo que viene del CATÁLOGO no entra acá: el precio de
  // venta del producto ya lo incluye, y cobrarlo de nuevo sería duplicarlo.
  chargedExtras: z.coerce.number().min(0).optional(),
  // Costos resueltos en el servidor (no se confía en el cliente).
  amortization: z.coerce.number().min(0).optional(),
  profit: z.coerce.number().optional(),
  paymentMethod: z.enum(["transfer", "mercadopago", "cash"]),
  // Reparto de la ganancia de esta venta: [{nombre, pct}]. Opcional; si no viene,
  // se divide por los socios actuales (lo resuelve el panel de ganancias).
  profitSplit: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(120),
        pct: z.coerce.number().min(0).max(100),
      }),
    )
    .optional()
    // Regla de dinero → se valida en el SERVIDOR, no solo en la UI (Cap. 11/14).
    // Si viene un reparto, los % deben sumar 100 (tolerancia por decimales).
    .refine(
      (parts) => {
        if (!parts || parts.length === 0) return true;
        const sum = parts.reduce((acc, p) => acc + p.pct, 0);
        return Math.abs(sum - 100) < 0.01;
      },
      { message: "El reparto debe sumar 100%." },
    ),
  status: orderStatusSchema,
});

export type ManualSaleInput = z.infer<typeof manualSaleSchema>;

// Edición de una venta manual YA cargada (fix insumos retroactivo 2026-07): SOLO
// números + metadatos. NO toca stock/estado/filamento (esos tienen su propio
// flujo). El costo (amortización) es TOTAL e incluye material + insumos; la
// ganancia la recalcula el servidor = max(0, total − costo).
export const manualSaleEditSchema = z.object({
  saleDate: z.string().min(1, "Elegí la fecha."),
  customerName: z
    .string()
    .trim()
    .min(1, "Ingresá el nombre del cliente.")
    .max(120),
  detail: z.preprocess(
    (v) => (v === "" ? undefined : v),
    z.string().trim().max(300).optional(),
  ),
  category: z.preprocess(
    (v) => (v === "" ? undefined : v),
    z.string().trim().max(80).optional(),
  ),
  total: z.coerce.number().positive("Ingresá el total cobrado."),
  amortization: z.coerce.number().min(0, "El costo no puede ser negativo."),
  paymentMethod: z.enum(["transfer", "mercadopago", "cash"]),
});

export type ManualSaleEditInput = z.infer<typeof manualSaleEditSchema>;

// Mensaje del chat del pedido (solo texto; el chat a medida, que sí acepta
// foto, tiene SU schema en features/custom). Antes orders importaba el schema
// de custom — cross-feature innecesario (Cap. 5). Auditoría 2026-07.
export const orderMessageSchema = z.object({
  body: z.string().trim().min(1, "Escribí un mensaje.").max(2000),
});

export type OrderMessageInput = z.infer<typeof orderMessageSchema>;
