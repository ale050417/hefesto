import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  json,
  numeric,
  pgTable,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
import { profiles } from "./profiles";

// Asistente IA con saldo (pedido de Ale, 2026-12-05): cada persona del equipo
// tiene un saldo en dólares para usar Claude desde el panel. El saldo y el
// gasto son de la app; del lado de Anthropic se usa una key aparte.

/**
 * Saldo de cada persona. `limitUsd` es lo que tiene por mes; el mes arranca el
 * día `renewalDay` (el día que el dueño recarga la API). `topupUsd` es saldo
 * extra que el dueño suma a mano y vale solo para el mes en que se cargó
 * (`topupPeriod`, "AAAA-MM-DD" del inicio de ese mes). Lo gastado sale de
 * `ai_usage`.
 */
export const aiBudgets = pgTable(
  "ai_budgets",
  {
    profileId: uuid("profile_id")
      .primaryKey()
      .references(() => profiles.id, { onDelete: "cascade" }),
    limitUsd: numeric("limit_usd", { precision: 10, scale: 2 })
      .notNull()
      .default("0"),
    renewalDay: integer("renewal_day").notNull().default(1),
    topupUsd: numeric("topup_usd", { precision: 10, scale: 2 })
      .notNull()
      .default("0"),
    topupPeriod: text("topup_period"),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    check(
      "ai_budgets_renewal_day_valid",
      sql`${t.renewalDay} BETWEEN 1 AND 28`,
    ),
  ],
);

export const aiChats = pgTable(
  "ai_chats",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    title: text("title").notNull().default("Conversación nueva"),
    // 'chat' = asistente de siempre; 'design3d' = sección Diseño 3D.
    kind: text("kind").notNull().default("chat"),
    // Lo último que eligió en esta conversación (se recuerda al reabrirla).
    model: text("model").notNull(),
    effort: text("effort").notNull(),
    // Entorno donde Claude ejecuta código y arma archivos. Se reusa mientras
    // viva, así los archivos de un mensaje siguen estando en el siguiente.
    containerId: text("container_id"),
    containerExpiresAt: timestamp("container_expires_at", {
      withTimezone: true,
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("ai_chats_owner_idx").on(t.ownerId, t.updatedAt),
    check("ai_chats_kind_valid", sql`${t.kind} IN ('chat', 'design3d')`),
  ],
);

/** Un archivo que subió la persona o que generó Claude. */
export type AiFileRef = { id: string; name: string };

export const aiMessages = pgTable(
  "ai_messages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    chatId: uuid("chat_id")
      .notNull()
      .references(() => aiChats.id, { onDelete: "cascade" }),
    role: text("role").notNull(),
    // Lo que se le manda a la API tal cual al seguir la conversación. `json` y
    // no `jsonb`: los bloques de razonamiento vuelven sin tocar.
    content: json("content").$type<unknown[]>().notNull(),
    // Texto plano para mostrar en pantalla.
    body: text("body").notNull().default(""),
    files: json("files").$type<AiFileRef[]>().notNull().default([]),
    model: text("model"),
    effort: text("effort"),
    costUsd: numeric("cost_usd", { precision: 12, scale: 6 }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    check("ai_messages_role_valid", sql`${t.role} IN ('user', 'assistant')`),
    index("ai_messages_chat_idx").on(t.chatId, t.createdAt),
  ],
);

/**
 * Libro de gasto: una fila por respuesta de la API. Va aparte de los mensajes
 * para que borrar una conversación no borre lo que costó.
 */
export const aiUsage = pgTable(
  "ai_usage",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    profileId: uuid("profile_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    chatId: uuid("chat_id").references(() => aiChats.id, {
      onDelete: "set null",
    }),
    model: text("model").notNull(),
    effort: text("effort").notNull(),
    inputTokens: integer("input_tokens").notNull().default(0),
    outputTokens: integer("output_tokens").notNull().default(0),
    cacheWriteTokens: integer("cache_write_tokens").notNull().default(0),
    cacheReadTokens: integer("cache_read_tokens").notNull().default(0),
    webSearches: integer("web_searches").notNull().default(0),
    costUsd: numeric("cost_usd", { precision: 12, scale: 6 }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [index("ai_usage_profile_idx").on(t.profileId, t.createdAt)],
);

/**
 * Lo que el dueño tiene de API por mes en total (fila única, id = 1). Es un
 * dato que carga él para comparar contra lo gastado: la app no lo lee de
 * Anthropic.
 */
export const aiSettings = pgTable(
  "ai_settings",
  {
    id: integer("id").primaryKey().default(1),
    totalUsd: numeric("total_usd", { precision: 10, scale: 2 })
      .notNull()
      .default("100"),
    renewalDay: integer("renewal_day").notNull().default(1),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    check("ai_settings_single_row", sql`${t.id} = 1`),
    check(
      "ai_settings_renewal_day_valid",
      sql`${t.renewalDay} BETWEEN 1 AND 28`,
    ),
  ],
);
