"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getStaffUser } from "@/core/auth/session";
import { isAdmin } from "@/core/auth/permissions";
import { type ActionResult, toActionError } from "@/core/errors";
import { periodStartKey } from "./pricing";
import * as repo from "./repository";
import { deleteChatWithFiles } from "./service";

const NOT_ALLOWED = {
  ok: false as const,
  error: { code: "UNAUTHORIZED", message: "No autorizado" },
};
const INVALID = {
  ok: false as const,
  error: { code: "VALIDATION", message: "Revisá los datos." },
};

/** Borra una conversación propia (y sus archivos). Lo gastado queda. */
export async function deleteChatAction(id: string): Promise<ActionResult> {
  const staff = await getStaffUser();
  if (!staff) return NOT_ALLOWED;
  if (!z.uuid().safeParse(id).success) return INVALID;
  try {
    await deleteChatWithFiles(id, staff.id);
    revalidatePath("/admin/ia");
    return { ok: true };
  } catch (error) {
    return { ok: false, error: toActionError(error) };
  }
}

/* ---------- Saldos del equipo (SOLO el dueño) ---------- */

const budgetSchema = z.object({
  profileId: z.uuid(),
  limitUsd: z.number().min(0).max(1000),
  renewalDay: z.number().int().min(1).max(28),
});

/** Fija cuánto tiene una persona por mes y qué día se renueva. */
export async function saveBudgetAction(input: unknown): Promise<ActionResult> {
  if (!(await isAdmin())) return NOT_ALLOWED;
  const parsed = budgetSchema.safeParse(input);
  if (!parsed.success) return INVALID;
  try {
    await repo.upsertBudget(parsed.data.profileId, parsed.data);
    revalidatePath("/admin/ia");
    return { ok: true };
  } catch (error) {
    return { ok: false, error: toActionError(error) };
  }
}

const topupSchema = z.object({
  profileId: z.uuid(),
  amountUsd: z.number().positive().max(1000),
});

/** Suma saldo extra para lo que queda del mes en curso. */
export async function topupBudgetAction(input: unknown): Promise<ActionResult> {
  if (!(await isAdmin())) return NOT_ALLOWED;
  const parsed = topupSchema.safeParse(input);
  if (!parsed.success) return INVALID;
  try {
    const budget = await repo.findBudget(parsed.data.profileId);
    if (!budget) {
      return {
        ok: false,
        error: {
          code: "NOT_FOUND",
          message: "Primero asignale un saldo mensual.",
        },
      };
    }
    await repo.addTopup(
      parsed.data.profileId,
      parsed.data.amountUsd,
      periodStartKey(budget.renewalDay),
    );
    revalidatePath("/admin/ia");
    return { ok: true };
  } catch (error) {
    return { ok: false, error: toActionError(error) };
  }
}

/** Le saca el acceso al asistente (las conversaciones y el historial quedan). */
export async function removeBudgetAction(
  profileId: string,
): Promise<ActionResult> {
  if (!(await isAdmin())) return NOT_ALLOWED;
  if (!z.uuid().safeParse(profileId).success) return INVALID;
  try {
    await repo.deleteBudget(profileId);
    revalidatePath("/admin/ia");
    return { ok: true };
  } catch (error) {
    return { ok: false, error: toActionError(error) };
  }
}

const apiTotalSchema = z.object({
  totalUsd: z.number().min(0).max(100_000),
  renewalDay: z.number().int().min(1).max(28),
});

/** El total de API que el dueño tiene por mes y qué día se le renueva. */
export async function saveApiTotalAction(
  input: unknown,
): Promise<ActionResult> {
  if (!(await isAdmin())) return NOT_ALLOWED;
  const parsed = apiTotalSchema.safeParse(input);
  if (!parsed.success) return INVALID;
  try {
    await repo.saveApiTotal(parsed.data);
    revalidatePath("/admin/ia");
    return { ok: true };
  } catch (error) {
    return { ok: false, error: toActionError(error) };
  }
}
