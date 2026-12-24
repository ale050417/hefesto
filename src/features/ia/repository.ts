import { and, asc, desc, eq, gte, inArray, sql } from "drizzle-orm";
import { db } from "@/core/db";
import {
  aiBudgets,
  aiChats,
  aiMessages,
  aiSettings,
  aiUsage,
  profiles,
  type AiFileRef,
} from "@/core/db/schema";
import type { IaKind, UsageTotals } from "./pricing";

export type AiChat = typeof aiChats.$inferSelect;
export type AiMessage = typeof aiMessages.$inferSelect;

export type BudgetRow = {
  limitUsd: number;
  renewalDay: number;
  topupUsd: number;
  topupPeriod: string | null;
};

/* ---------- Saldo ---------- */

export async function findBudget(profileId: string): Promise<BudgetRow | null> {
  const [row] = await db
    .select()
    .from(aiBudgets)
    .where(eq(aiBudgets.profileId, profileId))
    .limit(1);
  if (!row) return null;
  return {
    limitUsd: Number(row.limitUsd),
    renewalDay: row.renewalDay,
    topupUsd: Number(row.topupUsd),
    topupPeriod: row.topupPeriod,
  };
}

export async function sumSpentSince(
  profileId: string,
  since: Date,
): Promise<number> {
  const [row] = await db
    .select({ total: sql<string>`coalesce(sum(${aiUsage.costUsd}), 0)` })
    .from(aiUsage)
    .where(
      and(eq(aiUsage.profileId, profileId), gte(aiUsage.createdAt, since)),
    );
  return Number(row?.total ?? 0);
}

export async function upsertBudget(
  profileId: string,
  values: { limitUsd: number; renewalDay: number },
): Promise<void> {
  const set = {
    limitUsd: values.limitUsd.toFixed(2),
    renewalDay: values.renewalDay,
    updatedAt: new Date(),
  };
  await db
    .insert(aiBudgets)
    .values({ profileId, ...set })
    .onConflictDoUpdate({ target: aiBudgets.profileId, set });
}

/**
 * Suma saldo extra al mes en curso. Si lo que había cargado era de un mes
 * anterior, arranca de cero. Devuelve false si la persona no tiene saldo
 * asignado todavía.
 */
export async function addTopup(
  profileId: string,
  amountUsd: number,
  periodKey: string,
): Promise<boolean> {
  const rows = await db
    .update(aiBudgets)
    .set({
      topupUsd: sql`CASE WHEN ${aiBudgets.topupPeriod} = ${periodKey}
        THEN ${aiBudgets.topupUsd} ELSE 0 END + ${amountUsd.toFixed(2)}::numeric`,
      topupPeriod: periodKey,
      updatedAt: new Date(),
    })
    .where(eq(aiBudgets.profileId, profileId))
    .returning({ id: aiBudgets.profileId });
  return rows.length > 0;
}

export async function deleteBudget(profileId: string): Promise<void> {
  await db.delete(aiBudgets).where(eq(aiBudgets.profileId, profileId));
}

/** El equipo (admin y operadores) con su saldo, para la vista del dueño. */
export async function listStaffWithBudgets(): Promise<
  Array<{ id: string; name: string | null; role: string } & Partial<BudgetRow>>
> {
  const rows = await db
    .select({
      id: profiles.id,
      name: profiles.fullName,
      role: profiles.role,
      limitUsd: aiBudgets.limitUsd,
      renewalDay: aiBudgets.renewalDay,
      topupUsd: aiBudgets.topupUsd,
      topupPeriod: aiBudgets.topupPeriod,
    })
    .from(profiles)
    .leftJoin(aiBudgets, eq(aiBudgets.profileId, profiles.id))
    .where(inArray(profiles.role, ["admin", "operator"]))
    .orderBy(asc(profiles.fullName));
  return rows.map((r) =>
    r.limitUsd === null
      ? { id: r.id, name: r.name, role: r.role }
      : {
          id: r.id,
          name: r.name,
          role: r.role,
          limitUsd: Number(r.limitUsd),
          renewalDay: r.renewalDay ?? 1,
          topupUsd: Number(r.topupUsd ?? 0),
          topupPeriod: r.topupPeriod,
        },
  );
}

export async function insertUsage(values: {
  profileId: string;
  chatId: string | null;
  model: string;
  effort: string;
  usage: UsageTotals;
}): Promise<void> {
  const u = values.usage;
  await db.insert(aiUsage).values({
    profileId: values.profileId,
    chatId: values.chatId,
    model: values.model,
    effort: values.effort,
    inputTokens: u.inputTokens,
    outputTokens: u.outputTokens,
    cacheWriteTokens: u.cacheWriteTokens,
    cacheReadTokens: u.cacheReadTokens,
    webSearches: u.webSearches,
    costUsd: u.costUsd.toFixed(6),
  });
}

/* ---------- Total de API del dueño ---------- */

export type ApiTotal = { totalUsd: number; renewalDay: number };

/** El total mensual que cargó el dueño (USD 100 y día 1 si nunca lo tocó). */
export async function getApiTotal(): Promise<ApiTotal> {
  const [row] = await db.select().from(aiSettings).limit(1);
  return row
    ? { totalUsd: Number(row.totalUsd), renewalDay: row.renewalDay }
    : { totalUsd: 100, renewalDay: 1 };
}

export async function saveApiTotal(values: ApiTotal): Promise<void> {
  const set = {
    totalUsd: values.totalUsd.toFixed(2),
    renewalDay: values.renewalDay,
    updatedAt: new Date(),
  };
  await db
    .insert(aiSettings)
    .values({ id: 1, ...set })
    .onConflictDoUpdate({ target: aiSettings.id, set });
}

/** Lo que gastó cada persona en el asistente desde una fecha. */
export async function sumSpentByPersonSince(
  since: Date,
): Promise<
  Array<{ profileId: string; name: string | null; spentUsd: number }>
> {
  const rows = await db
    .select({
      profileId: aiUsage.profileId,
      name: profiles.fullName,
      total: sql<string>`sum(${aiUsage.costUsd})`,
    })
    .from(aiUsage)
    .innerJoin(profiles, eq(profiles.id, aiUsage.profileId))
    .where(gte(aiUsage.createdAt, since))
    .groupBy(aiUsage.profileId, profiles.fullName);
  return rows.map((r) => ({
    profileId: r.profileId,
    name: r.name,
    spentUsd: Number(r.total),
  }));
}

/* ---------- Conversaciones ---------- */

export async function listChats(
  ownerId: string,
  kind: IaKind = "chat",
  limit = 100,
) {
  return db
    .select({
      id: aiChats.id,
      title: aiChats.title,
      updatedAt: aiChats.updatedAt,
    })
    .from(aiChats)
    .where(and(eq(aiChats.ownerId, ownerId), eq(aiChats.kind, kind)))
    .orderBy(desc(aiChats.updatedAt))
    .limit(limit);
}

/** La conversación, solo si es de esa persona. */
export async function findChat(
  id: string,
  ownerId: string,
): Promise<AiChat | null> {
  const [row] = await db
    .select()
    .from(aiChats)
    .where(and(eq(aiChats.id, id), eq(aiChats.ownerId, ownerId)))
    .limit(1);
  return row ?? null;
}

export async function listMessages(chatId: string): Promise<AiMessage[]> {
  return db
    .select()
    .from(aiMessages)
    .where(eq(aiMessages.chatId, chatId))
    .orderBy(asc(aiMessages.createdAt));
}

export async function insertChat(values: {
  ownerId: string;
  title: string;
  kind: IaKind;
  model: string;
  effort: string;
}): Promise<AiChat> {
  const [row] = await db.insert(aiChats).values(values).returning();
  return row!;
}

export async function updateChat(
  id: string,
  values: Partial<
    Pick<AiChat, "model" | "effort" | "containerId" | "containerExpiresAt">
  >,
): Promise<void> {
  await db
    .update(aiChats)
    .set({ ...values, updatedAt: new Date() })
    .where(eq(aiChats.id, id));
}

/** Guarda la pregunta y la respuesta juntas (o ninguna). */
export async function insertTurn(
  chatId: string,
  user: { content: unknown[]; body: string; files: AiFileRef[] },
  assistant: {
    content: unknown[];
    body: string;
    files: AiFileRef[];
    model: string;
    effort: string;
    costUsd: number;
  },
): Promise<void> {
  const now = Date.now();
  await db.insert(aiMessages).values([
    { chatId, role: "user", ...user, createdAt: new Date(now) },
    {
      chatId,
      role: "assistant",
      ...assistant,
      costUsd: assistant.costUsd.toFixed(6),
      // Un milisegundo después: el orden de lectura es por fecha.
      createdAt: new Date(now + 1),
    },
  ]);
}

export async function deleteChat(
  id: string,
  ownerId: string,
): Promise<boolean> {
  const rows = await db
    .delete(aiChats)
    .where(and(eq(aiChats.id, id), eq(aiChats.ownerId, ownerId)))
    .returning({ id: aiChats.id });
  return rows.length > 0;
}

/** Los archivos (subidos y generados) de una conversación. */
export async function listChatFiles(chatId: string): Promise<AiFileRef[]> {
  const rows = await db
    .select({ files: aiMessages.files })
    .from(aiMessages)
    .where(eq(aiMessages.chatId, chatId));
  return rows.flatMap((r) => r.files);
}

/**
 * El archivo generado por Claude, solo si está en una conversación de esa
 * persona (así nadie baja archivos de otro adivinando el id).
 */
export async function findOwnedGeneratedFile(
  fileId: string,
  ownerId: string,
): Promise<AiFileRef | null> {
  const rows = await db
    .select({ files: aiMessages.files })
    .from(aiMessages)
    .innerJoin(aiChats, eq(aiChats.id, aiMessages.chatId))
    .where(
      and(
        eq(aiChats.ownerId, ownerId),
        eq(aiMessages.role, "assistant"),
        sql`${aiMessages.files}::jsonb @> ${JSON.stringify([{ id: fileId }])}::jsonb`,
      ),
    )
    .limit(1);
  return rows[0]?.files.find((f) => f.id === fileId) ?? null;
}
