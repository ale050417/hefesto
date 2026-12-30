"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { recordAudit } from "@/core/audit";
import { can } from "@/core/auth/permissions";
import { getStaffUser } from "@/core/auth/session";
import { revalidarTienda } from "@/core/cache/tienda";
import { toActionError } from "@/core/errors";
import {
  deletePatchList,
  listPatchLists,
  savePatchList,
  type PatchList,
} from "./patch-lists";
import { patchListSchema } from "./patches";

/**
 * Listas generales de precios de parches desde el panel web (arreglo de
 * Agustín, 2026-12-30). Las maneja quien puede editar productos. Cambiar una
 * lista reescribe el precio de los parches de todos los productos que la
 * usan, así que vence la caché de la tienda.
 */
type Result<T> =
  | { ok: true; data: T }
  | { ok: false; error: { code: string; message: string } };

const UNAUTHORIZED = {
  ok: false as const,
  error: { code: "UNAUTHORIZED", message: "No autorizado" },
};

function refreshStore() {
  revalidatePath("/admin/productos");
  revalidatePath("/producto/[slug]", "page");
  revalidarTienda();
}

export async function savePatchListAction(
  id: string | null,
  input: unknown,
): Promise<Result<{ list: PatchList; updatedProducts: number }>> {
  if (!(await can("productos", "editar"))) return UNAUTHORIZED;
  const listId = id == null ? null : z.uuid().safeParse(id);
  const parsed = patchListSchema.safeParse(input);
  if ((listId && !listId.success) || !parsed.success) {
    return {
      ok: false,
      error: {
        code: "VALIDATION",
        message:
          (!parsed.success && parsed.error.issues[0]?.message) ||
          "Revisá los datos de la lista.",
      },
    };
  }
  try {
    const user = await getStaffUser();
    const data = await savePatchList(listId ? listId.data : null, parsed.data);
    await recordAudit({
      actorId: user?.id ?? null,
      action: id ? "patch_list.updated" : "patch_list.created",
      entityType: "patch_list",
      entityId: data.list.id,
      metadata: {
        name: data.list.name,
        prices: data.list.prices,
        products: data.updatedProducts,
      },
    });
    refreshStore();
    return { ok: true, data };
  } catch (error) {
    return { ok: false, error: toActionError(error) };
  }
}

export async function deletePatchListAction(
  id: string,
): Promise<Result<undefined>> {
  if (!(await can("productos", "editar"))) return UNAUTHORIZED;
  const listId = z.uuid().safeParse(id);
  if (!listId.success) {
    return {
      ok: false,
      error: { code: "VALIDATION", message: "Lista inválida." },
    };
  }
  try {
    const user = await getStaffUser();
    await deletePatchList(listId.data);
    await recordAudit({
      actorId: user?.id ?? null,
      action: "patch_list.deleted",
      entityType: "patch_list",
      entityId: listId.data,
    });
    refreshStore();
    return { ok: true, data: undefined };
  } catch (error) {
    return { ok: false, error: toActionError(error) };
  }
}

/** Las listas, para el selector del formulario de producto. */
export async function listPatchListsAction(): Promise<Result<PatchList[]>> {
  if (!(await can("productos", "ver"))) return UNAUTHORIZED;
  try {
    return { ok: true, data: await listPatchLists() };
  } catch (error) {
    return { ok: false, error: toActionError(error) };
  }
}
