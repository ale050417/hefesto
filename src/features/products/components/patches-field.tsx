"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { cn } from "@/lib/utils";
import {
  deletePatchListAction,
  listPatchListsAction,
  savePatchListAction,
} from "../patch-list-actions";
import type { PatchList } from "../patch-lists";
import { pricesFromList, type ProductPatches } from "../patches";

const COUNTS = ["1", "2", "3", "4"] as const;
const money = (n: number) => `$${n.toLocaleString("es-AR")}`;

/** Parches de un producto tal como se editan (los precios, como texto). */
export type PatchesValue = {
  mode: "none" | "included" | "choice";
  prices: Record<string, string>;
  /** Lista general de la que salen los precios ("" = precios propios). */
  listId: string;
  /** Hasta cuántos parches lleva la pieza (solo con lista). */
  max: number | null;
};

const asText = (prices: Record<string, number>) =>
  Object.fromEntries(Object.entries(prices).map(([k, v]) => [k, String(v)]));

export function patchesValueFrom(
  p: ProductPatches | null | undefined,
): PatchesValue {
  if (!p) return { mode: "none", prices: {}, listId: "", max: null };
  if (p.mode === "included") {
    return { mode: "included", prices: {}, listId: "", max: null };
  }
  return {
    mode: "choice",
    prices: asText(p.prices),
    listId: p.listId ?? "",
    max: p.max ?? null,
  };
}

/** Lo que viaja al servidor (que valida y, con lista, pone sus precios). */
export function patchesPayload(v: PatchesValue): ProductPatches | null {
  if (v.mode === "none") return null;
  if (v.mode === "included") return { mode: "included" };
  const prices = Object.fromEntries(
    Object.entries(v.prices)
      .map(([k, t]) => [k, Number(t.replace(",", "."))] as const)
      .filter(([, n]) => Number.isFinite(n) && n > 0),
  );
  return {
    mode: "choice",
    prices,
    ...(v.listId ? { listId: v.listId, ...(v.max ? { max: v.max } : {}) } : {}),
  };
}

/**
 * Parches de un producto (chops, porta latas, porta celulares…). Arreglo de
 * Agustín, 2026-12-30: se elige si lleva parches, con qué LISTA de precios y
 * hasta cuántos; las listas son generales y se cambian en un solo lugar
 * («Administrar listas»). También se pueden poner precios propios.
 */
export function PatchesField({
  value,
  onChange,
}: {
  value: PatchesValue;
  onChange: (next: PatchesValue) => void;
}) {
  const [lists, setLists] = useState<PatchList[] | null>(null);
  const [managing, setManaging] = useState(false);

  useEffect(() => {
    let alive = true;
    void listPatchListsAction()
      .then((res) => {
        if (alive) setLists(res.ok ? res.data : []);
      })
      .catch(() => {
        if (alive) setLists([]);
      });
    return () => {
      alive = false;
    };
  }, []);

  const list = lists?.find((l) => l.id === value.listId) ?? null;
  const listCounts = list
    ? Object.keys(pricesFromList(list.prices, 4)).length
    : 0;
  const max = list ? Math.min(value.max ?? listCounts, listCounts) : null;

  function applyList(next: PatchList | null, nextMax?: number | null) {
    if (!next) {
      onChange({ ...value, listId: "", max: null });
      return;
    }
    const top = Object.keys(pricesFromList(next.prices, 4)).length;
    const m = Math.min(nextMax ?? top, top);
    onChange({
      ...value,
      listId: next.id,
      max: m,
      prices: asText(pricesFromList(next.prices, m)),
    });
  }

  /** Las listas cambiaron: se refresca la copia de precios de este producto. */
  function onListsChanged(next: PatchList[]) {
    setLists(next);
    if (!value.listId) return;
    const mine = next.find((l) => l.id === value.listId);
    if (mine) applyList(mine, value.max);
    else onChange({ ...value, listId: "", max: null });
  }

  return (
    <div className="field mb-3.5">
      <label>Parches</label>
      <div className="flex flex-wrap gap-2">
        {(
          [
            ["none", "No lleva"],
            ["included", "El diseño ya trae parches"],
            ["choice", "Parches a elección"],
          ] as const
        ).map(([m, label]) => (
          <button
            key={m}
            type="button"
            className={cn("chip", value.mode === m && "active")}
            aria-pressed={value.mode === m}
            onClick={() => onChange({ ...value, mode: m })}
          >
            {label}
          </button>
        ))}
      </div>
      {value.mode === "included" ? (
        <p className="text-faint mt-1.5 text-xs">
          Precio fijo. En la tienda dice que viene con sus parches y que, para
          sumar o sacar alguno, consulten por WhatsApp.
        </p>
      ) : null}
      {value.mode === "choice" ? (
        <div className="mt-2 flex flex-col gap-2.5">
          <p className="text-faint text-xs">
            El cliente elige dónde (frente, izquierda, derecha, abajo) y el
            precio de esa cantidad se SUMA al del producto.
          </p>
          <div className="flex flex-wrap items-end gap-2">
            <div className="min-w-[200px] flex-1">
              <label htmlFor="patch-list" className="text-dim text-xs">
                Lista de precios
              </label>
              <select
                id="patch-list"
                className="select"
                value={value.listId}
                disabled={lists == null}
                onChange={(e) =>
                  applyList(lists?.find((l) => l.id === e.target.value) ?? null)
                }
              >
                <option value="">Precios propios de este producto</option>
                {(lists ?? []).map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </select>
            </div>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => setManaging(true)}
            >
              Administrar listas
            </button>
          </div>

          {list && max != null ? (
            <>
              <div>
                <div className="text-dim mb-1.5 text-xs">
                  ¿Hasta cuántos parches lleva esta pieza?
                </div>
                <div className="flex flex-wrap gap-2">
                  {COUNTS.slice(0, listCounts).map((n) => (
                    <button
                      key={n}
                      type="button"
                      aria-pressed={max === Number(n)}
                      className={cn("chip", max === Number(n) && "active")}
                      onClick={() => applyList(list, Number(n))}
                    >
                      {n}
                    </button>
                  ))}
                </div>
              </div>
              <p className="text-faint text-xs">
                Con la lista «{list.name}»:{" "}
                {Object.entries(pricesFromList(list.prices, max))
                  .map(
                    ([n, price]) =>
                      `${n} ${n === "1" ? "parche" : "parches"} +${money(price)}`,
                  )
                  .join(" · ")}
                . Si cambiás la lista, este producto se actualiza solo.
              </p>
            </>
          ) : (
            <>
              <p className="text-faint text-xs">
                Cargá las cantidades seguidas desde 1: el cliente marca hasta la
                última que tenga precio.
                {value.listId && lists != null && !list
                  ? " La lista que usaba este producto ya no existe."
                  : ""}
              </p>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {COUNTS.map((n) => (
                  <div key={n}>
                    <label htmlFor={`patch-${n}`} className="text-dim text-xs">
                      {n} {n === "1" ? "parche" : "parches"} (+$)
                    </label>
                    <input
                      id={`patch-${n}`}
                      className="input"
                      type="number"
                      inputMode="decimal"
                      min={0}
                      value={value.prices[n] ?? ""}
                      onChange={(e) =>
                        onChange({
                          ...value,
                          prices: { ...value.prices, [n]: e.target.value },
                        })
                      }
                    />
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      ) : null}

      <Modal
        open={managing}
        onClose={() => setManaging(false)}
        title="Listas de precios de parches"
        size="lg"
      >
        <PatchListsManager lists={lists ?? []} onChange={onListsChanged} />
      </Modal>
    </div>
  );
}

type Draft = {
  id: string | null;
  name: string;
  prices: Record<string, string>;
};

const emptyDraft = (): Draft => ({ id: null, name: "", prices: {} });

/** Alta, cambio y baja de las listas generales. */
function PatchListsManager({
  lists,
  onChange,
}: {
  lists: PatchList[];
  onChange: (next: PatchList[]) => void;
}) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);

  async function save() {
    if (!draft || busy) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await savePatchListAction(draft.id, {
        name: draft.name,
        prices: Object.fromEntries(
          Object.entries(draft.prices)
            .map(([k, t]) => [k, Number(t.replace(",", "."))] as const)
            .filter(([, n]) => Number.isFinite(n) && n > 0),
        ),
      });
      if (!res.ok) {
        setError(res.error.message);
        return;
      }
      const { list, updatedProducts } = res.data;
      onChange(
        [...lists.filter((l) => l.id !== list.id), list].sort((a, b) =>
          a.name.localeCompare(b.name, "es"),
        ),
      );
      setNotice(
        updatedProducts > 0
          ? `Lista guardada. Se actualizó el precio de los parches en ${updatedProducts} ${updatedProducts === 1 ? "producto" : "productos"}.`
          : "Lista guardada.",
      );
      setDraft(null);
    } catch {
      setError("No pudimos guardar la lista. Probá de nuevo.");
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: string) {
    if (busy) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await deletePatchListAction(id);
      if (!res.ok) {
        setError(res.error.message);
        return;
      }
      onChange(lists.filter((l) => l.id !== id));
      setNotice("Lista borrada.");
      setConfirmDelete(null);
    } catch {
      setError("No pudimos borrar la lista. Probá de nuevo.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <p className="text-faint text-[12.5px] leading-relaxed">
        Una lista por cada cosa que lleva parches (Chop, Porta latas, Porta
        celular…). Cambiás el precio acá y se actualiza en todos los productos
        que usan esa lista.
      </p>
      {error ? (
        <p className="bg-danger/10 text-danger rounded-md px-3 py-2 text-sm">
          {error}
        </p>
      ) : notice ? (
        <p className="text-dim rounded-md bg-[var(--surface-2)] px-3 py-2 text-sm">
          {notice}
        </p>
      ) : null}

      {lists.length === 0 && !draft ? (
        <p className="text-dim text-sm">Todavía no hay listas cargadas.</p>
      ) : null}

      {lists.map((l) =>
        draft?.id === l.id ? null : (
          <div
            key={l.id}
            className="flex flex-wrap items-center gap-2 rounded-xl border border-[var(--border)] p-3"
          >
            <div className="min-w-0 flex-1">
              <b className="text-[13px]">{l.name}</b>
              <div className="text-faint text-[12px]">
                {Object.entries(pricesFromList(l.prices, 4))
                  .map(([n, price]) => `${n}: +${money(price)}`)
                  .join(" · ")}
                {" · "}
                {l.productCount === 0
                  ? "ningún producto la usa"
                  : `la ${l.productCount === 1 ? "usa 1 producto" : `usan ${l.productCount} productos`}`}
              </div>
            </div>
            {confirmDelete === l.id ? (
              <>
                <span className="text-dim text-[12px]">
                  {l.productCount > 0
                    ? "Los productos conservan sus precios. ¿Borrar?"
                    : "¿Borrar?"}
                </span>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm text-danger"
                  disabled={busy}
                  onClick={() => void remove(l.id)}
                >
                  Sí, borrar
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => setConfirmDelete(null)}
                >
                  No
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => {
                    setDraft({
                      id: l.id,
                      name: l.name,
                      prices: asText(l.prices),
                    });
                    setError(null);
                    setNotice(null);
                  }}
                >
                  Cambiar
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => setConfirmDelete(l.id)}
                >
                  Borrar
                </button>
              </>
            )}
          </div>
        ),
      )}

      {draft ? (
        <div className="flex flex-col gap-2.5 rounded-xl border border-[var(--border)] p-3">
          <div className="field">
            <label htmlFor="pl-name">Nombre de la lista</label>
            <input
              id="pl-name"
              className="input"
              maxLength={60}
              placeholder="Ej: Chop"
              value={draft.name}
              onChange={(e) => setDraft({ ...draft, name: e.target.value })}
            />
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {COUNTS.map((n) => (
              <div key={n}>
                <label htmlFor={`pl-${n}`} className="text-dim text-xs">
                  {n} {n === "1" ? "parche" : "parches"} (+$)
                </label>
                <input
                  id={`pl-${n}`}
                  className="input"
                  type="number"
                  inputMode="decimal"
                  min={0}
                  value={draft.prices[n] ?? ""}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      prices: { ...draft.prices, [n]: e.target.value },
                    })
                  }
                />
              </div>
            ))}
          </div>
          <p className="text-faint text-xs">
            Es el precio TOTAL que se suma por esa cantidad (no por cada
            parche). Cargalas seguidas desde 1.
          </p>
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="secondary"
              onClick={() => setDraft(null)}
            >
              Cancelar
            </Button>
            <Button type="button" onClick={save} loading={busy}>
              Guardar lista
            </Button>
          </div>
        </div>
      ) : (
        <div>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => {
              setDraft(emptyDraft());
              setError(null);
              setNotice(null);
            }}
          >
            + Nueva lista
          </button>
        </div>
      )}
    </div>
  );
}
