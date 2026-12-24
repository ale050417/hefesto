import { z } from "zod";
import { IA_EFFORT_IDS, IA_KINDS, IA_MODEL_IDS } from "./pricing";

/**
 * Lo que aceptan el panel web y la API de la app para el asistente IA: los
 * dos caminos validan con lo mismo.
 */

/** Tope de un archivo adjunto: Vercel corta los pedidos de más de 4,5 MB. */
export const IA_MAX_FILE_BYTES = 4 * 1024 * 1024;
/** Archivos por mensaje. */
export const IA_MAX_FILES = 5;
/** Largo máximo de un mensaje. */
export const IA_MAX_TEXT = 60_000;

/** Id de un archivo en la API de Anthropic. */
export const IA_FILE_ID = /^file_[A-Za-z0-9]+$/;

export const turnSchema = z.object({
  chatId: z.uuid().nullable(),
  /** Qué sección lo manda. En una conversación que ya existe manda la suya. */
  kind: z.enum(IA_KINDS).default("chat"),
  text: z.string().max(IA_MAX_TEXT),
  model: z.enum(IA_MODEL_IDS),
  effort: z.enum(IA_EFFORT_IDS),
  files: z
    .array(
      z.object({
        id: z.string().regex(IA_FILE_ID),
        name: z.string().min(1).max(200),
        mime: z.string().min(1).max(120),
      }),
    )
    .max(IA_MAX_FILES),
});
export type TurnInput = z.infer<typeof turnSchema>;

/** Cuánto tiene una persona por mes y qué día se renueva. */
export const budgetValuesSchema = z.object({
  limitUsd: z.number().min(0).max(1000),
  renewalDay: z.number().int().min(1).max(28),
});
export const budgetSchema = budgetValuesSchema.extend({
  profileId: z.uuid(),
});

export const topupAmountSchema = z.object({
  amountUsd: z.number().positive().max(1000),
});
export const topupSchema = topupAmountSchema.extend({ profileId: z.uuid() });

/** El total de API del dueño y qué día se le renueva. */
export const apiTotalSchema = z.object({
  totalUsd: z.number().min(0).max(100_000),
  renewalDay: z.number().int().min(1).max(28),
});
