"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getStaffUser } from "@/core/auth/session";
import { isAdmin } from "@/core/auth/permissions";
import { type ActionResult, toActionError } from "@/core/errors";
import * as repo from "./repository";
import { apiTotalSchema, budgetSchema, topupSchema } from "./schemas";
import { deleteChatWithFiles } from "./service";
import { TOPUP_NEEDS_BUDGET, topupStaffBudget } from "./team";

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
    revalidatePath("/admin/ia/3d");
    return { ok: true };
  } catch (error) {
    return { ok: false, error: toActionError(error) };
  }
}

/* ---------- Saldos del equipo (SOLO el dueño) ---------- */

/** Fija cuánto tiene una persona por mes y qué día se renueva. */
export async function saveBudgetAction(input: unknown): Promise<ActionResult> {
  if (!(await isAdmin())) return NOT_ALLOWED;
  const parsed = budgetSchema.safeParse(input);
  if (!parsed.success) return INVALID;
  try {
    await repo.upsertBudget(parsed.data.profileId, {
      limitUsd: parsed.data.limitUsd,
      renewalDay: parsed.data.renewalDay,
    });
    revalidatePath("/admin/ia");
    return { ok: true };
  } catch (error) {
    return { ok: false, error: toActionError(error) };
  }
}

/** Suma saldo extra para lo que queda del mes en curso. */
export async function topupBudgetAction(input: unknown): Promise<ActionResult> {
  if (!(await isAdmin())) return NOT_ALLOWED;
  const parsed = topupSchema.safeParse(input);
  if (!parsed.success) return INVALID;
  try {
    const added = await topupStaffBudget(
      parsed.data.profileId,
      parsed.data.amountUsd,
    );
    if (!added) {
      return {
        ok: false,
        error: { code: "NOT_FOUND", message: TOPUP_NEEDS_BUDGET },
      };
    }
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
