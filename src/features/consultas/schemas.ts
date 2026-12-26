import { z } from "zod";

/** Máximo de fotos de referencia por consulta. */
export const MAX_INQUIRY_IMAGES = 6;

export const INQUIRY_STATUSES = [
  "pending",
  "answered",
  "confirmed",
  "cancelled",
] as const;
export type InquiryStatus = (typeof INQUIRY_STATUSES)[number];

export const INQUIRY_STATUS_LABEL: Record<InquiryStatus, string> = {
  pending: "Sin cotizar",
  // Con la cotización se crea el pedido en "pendiente de pago" (2026-11-25).
  answered: "Cotizada · espera seña",
  confirmed: "Confirmada",
  cancelled: "No se hizo",
};

export const PAYMENT_METHODS = ["transfer", "mercadopago", "cash"] as const;
export const PAYMENT_METHOD_LABEL: Record<
  (typeof PAYMENT_METHODS)[number],
  string
> = {
  transfer: "Transferencia",
  mercadopago: "MercadoPago",
  cash: "Efectivo",
};

/**
 * Audio grabado en el chat de la consulta. El navegador graba en WebM/Opus
 * (Chrome, Firefox) o MP4/AAC (Safari); la app, en M4A. Devuelve la extensión
 * con la que se guarda, o null si el tipo no es un audio.
 */
export const MAX_CHAT_AUDIO_BYTES = 4 * 1024 * 1024;
export function chatAudioExt(type: string): string | null {
  const mime = type.split(";")[0]!.trim().toLowerCase();
  // Chrome a veces etiqueta "video/webm" una grabación que es solo audio.
  if (mime === "audio/webm" || mime === "video/webm") return "webm";
  if (mime === "audio/ogg" || mime === "audio/opus") return "ogg";
  if (mime === "audio/mp4" || mime === "audio/m4a" || mime === "audio/x-m4a")
    return "m4a";
  if (mime === "audio/aac") return "aac";
  if (mime === "audio/mpeg" || mime === "audio/mp3") return "mp3";
  if (mime === "audio/wav" || mime === "audio/x-wav") return "wav";
  return null;
}
/** Tipo con el que se sirve cada extensión (sin "codecs=…"). */
export const CHAT_AUDIO_MIME: Record<string, string> = {
  webm: "audio/webm",
  ogg: "audio/ogg",
  m4a: "audio/mp4",
  aac: "audio/aac",
  mp3: "audio/mpeg",
  wav: "audio/wav",
};

/**
 * Video del chat (sugerencia de Agustín, 2026-12-12; Ale: "30 segundos
 * máximo"). Se sube directo al bucket con una URL firmada: no pasa por Vercel.
 */
export const MAX_CHAT_VIDEO_SECONDS = 30;
export const MAX_CHAT_VIDEO_BYTES = 50 * 1024 * 1024;
export function chatVideoExt(type: string): string | null {
  const mime = type.split(";")[0]!.trim().toLowerCase();
  if (mime === "video/mp4") return "mp4";
  if (mime === "video/quicktime") return "mov";
  if (mime === "video/webm") return "webm";
  if (mime === "video/3gpp") return "3gp";
  return null;
}
export const CHAT_VIDEO_MIME: Record<string, string> = {
  mp4: "video/mp4",
  mov: "video/quicktime",
  webm: "video/webm",
  "3gp": "video/3gpp",
};

/** Adjuntos que no son fotos (audios, PDF, video corto). */
export const MAX_INQUIRY_FILES = 8;
/** Vercel corta los pedidos de más de 4,5 MB: el tope real es este. */
export const MAX_INQUIRY_FILE_BYTES = 4 * 1024 * 1024;
export function isAllowedInquiryFile(type: string): boolean {
  return (
    type.startsWith("audio/") ||
    type.startsWith("video/") ||
    type === "application/pdf"
  );
}

const optText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Máximo ${max} caracteres.`)
    .nullish()
    .transform((v) => (v ? v : null));

const optMoney = z.preprocess(
  (v) => (v === "" || v == null ? null : v),
  z.coerce.number().positive("El precio tiene que ser mayor a 0.").nullable(),
);

/** Número opcional ≥ 0 (gramos, minutos). */
const optAmount = z.preprocess(
  (v) => (v === "" || v == null ? null : v),
  z.coerce.number().min(0).max(1_000_000).nullable(),
);

/** "A partir de cuántas unidades" vale el precio por cantidad. */
const optBulkFrom = z.preprocess(
  (v) => (v === "" || v == null ? null : v),
  z.coerce.number().int().min(2, "Mínimo 2 unidades.").max(9999).nullable(),
);

/** Lo que carga atención al cliente. */
export const inquiryCreateSchema = z.object({
  customerName: z
    .string()
    .trim()
    .min(1, "Poné el nombre del cliente.")
    .max(120, "Máximo 120 caracteres."),
  customerPhone: optText(40),
  title: z
    .string()
    .trim()
    .min(3, "Poné qué pide el cliente.")
    .max(160, "Máximo 160 caracteres."),
  description: z
    .string()
    .trim()
    .max(4000, "Máximo 4000 caracteres.")
    .default(""),
  quantity: z.coerce
    .number()
    .int("La cantidad debe ser un número entero.")
    .min(1, "La cantidad mínima es 1.")
    .max(9999)
    .default(1),
});
export type InquiryCreateInput = z.infer<typeof inquiryCreateSchema>;

/** Otro producto de la misma cotización (arreglo de Agustín, 2026-12-12). */
export const inquiryExtraItemSchema = z
  .object({
    title: z
      .string()
      .trim()
      .min(1, "Poné qué es el otro producto.")
      .max(160, "Máximo 160 caracteres."),
    quantity: z.coerce
      .number()
      .int("La cantidad debe ser un número entero.")
      .min(1, "La cantidad mínima es 1.")
      .max(9999)
      .default(1),
    unitPrice: z.coerce
      .number("Poné el precio del otro producto.")
      .positive("Poné el precio del otro producto."),
    unitCost: optMoney,
    filamentId: z.preprocess(
      (v) => (v === "" || v == null ? null : v),
      z.uuid().nullable(),
    ),
    material: optText(60),
    grams: optAmount,
    printMinutes: optAmount,
    // Opcionales: la app de antes de la 1.4.2 no los manda.
    bulkPrice: optMoney.optional().transform((v) => v ?? null),
    bulkFrom: optBulkFrom.optional().transform((v) => v ?? null),
    dimensions: optText(300),
    deliveryTime: optText(120),
  })
  .refine(
    (v) =>
      v.unitCost != null ||
      ((v.filamentId != null || v.material != null) &&
        ((v.grams ?? 0) > 0 || (v.printMinutes ?? 0) > 0)),
    {
      path: ["calc"],
      message:
        "A cada producto calculale el precio con la calculadora (o elegilo de los cargados).",
    },
  )
  .refine((v) => (v.bulkPrice == null) === (v.bulkFrom == null), {
    path: ["bulkFrom"],
    message: "Para el precio por cantidad poné el precio y desde cuántas.",
  });
export type InquiryExtraItemInput = z.infer<typeof inquiryExtraItemSchema>;

/** Lo que responde el operador. */
export const inquiryAnswerSchema = z
  .object({
    unitPrice: z.coerce
      .number("Poné el precio por unidad.")
      .positive("Poné el precio por unidad."),
    /**
     * Costo del pedido. Lo normal es que venga de la CALCULADORA (filamento +
     * gramos + minutos por unidad): el operador no ve el costo ni el margen.
     * `unitCost` queda para quien lo carga a mano (la app, o el dueño).
     */
    unitCost: optMoney,
    filamentId: z.preprocess(
      (v) => (v === "" || v == null ? null : v),
      z.uuid().nullable(),
    ),
    material: optText(60),
    grams: optAmount,
    printMinutes: optAmount,
    bulkPrice: optMoney,
    bulkFrom: optBulkFrom,
    dimensions: optText(300),
    colors: optText(300),
    deliveryTime: optText(120),
    note: optText(1000),
    /** Mensaje final. Vacío = se arma solo con los datos de arriba. */
    message: optText(6000),
    /** Otros productos de la misma cotización. */
    extraItems: z
      .array(inquiryExtraItemSchema)
      .max(20, "Hasta 20 productos por cotización.")
      .default([]),
  })
  .refine(
    (v) =>
      v.unitCost != null ||
      ((v.filamentId != null || v.material != null) &&
        ((v.grams ?? 0) > 0 || (v.printMinutes ?? 0) > 0)),
    {
      path: ["calc"],
      message:
        "Calculá el precio con la calculadora: así queda guardado el costo del pedido.",
    },
  )
  .refine((v) => (v.bulkPrice == null) === (v.bulkFrom == null), {
    path: ["bulkFrom"],
    message: "Para el precio por cantidad poné el precio y desde cuántas.",
  });
export type InquiryAnswerInput = z.infer<typeof inquiryAnswerSchema>;

/** Cambios de estado que hace atención al cliente. */
export const inquiryStatusSchema = z.object({
  to: z.enum(["confirmed", "cancelled", "reopen"]),
  /** Cómo paga el cliente: hace falta para crear el pedido al confirmar. */
  paymentMethod: z.enum(PAYMENT_METHODS).default("transfer"),
});
export type InquiryStatusChange = z.infer<typeof inquiryStatusSchema>["to"];
export type InquiryPaymentMethod = (typeof PAYMENT_METHODS)[number];

/** Chat de la consulta: largo máximo de un mensaje. */
export const MAX_CHAT_BODY = 2000;

export const chatMessageSchema = z.object({
  body: z
    .string()
    .trim()
    .max(MAX_CHAT_BODY, `Máximo ${MAX_CHAT_BODY} caracteres.`)
    .default(""),
});
