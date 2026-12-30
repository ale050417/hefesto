"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { useCan } from "@/components/auth/perms-provider";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import {
  PATCH_PLACES,
  normalizePatchPlaces,
  patchCountsOffered,
  patchesExtra,
} from "@/features/products/patches";
import { cn } from "@/lib/utils";
import { createCatalogOrderAction, loadSaleCatalogAction } from "../actions";
import { normalizeSearch, type SaleCatalogItem } from "../sale-catalog";

const PAYS = [
  { v: "transfer", l: "Transferencia" },
  { v: "mercadopago", l: "MercadoPago" },
  { v: "cash", l: "Efectivo" },
] as const;

const MAX_RESULTS = 30;
const money = (n: number) => `$${n.toLocaleString("es-AR")}`;

type Line = {
  key: number;
  product: SaleCatalogItem;
  variant: string | null;
  color: string | null;
  patches: string[];
  qty: string;
};

/** La combinación elegida (tamaño + color) con su precio de la tienda. */
function optionOf(l: Line) {
  const { options } = l.product;
  return (
    options.find((o) => o.variantLabel === l.variant && o.color === l.color) ??
    options.find((o) => o.variantLabel === l.variant) ??
    options[0] ??
    null
  );
}

/** Precio de la tienda por unidad: la combinación más sus parches. */
function unitPriceOf(l: Line): number {
  const base = optionOf(l)?.unitPrice ?? l.product.price;
  return base + (patchesExtra(l.product.patches, l.patches) ?? 0);
}

const qtyOf = (l: Line) => Math.max(0, Math.floor(Number(l.qty) || 0));

/**
 * "Pedido de catálogo" (pedido de Ale, 2026-12-29): cuando un cliente quiere
 * algo que ya está publicado, atención al cliente lo carga acá sin abrir una
 * consulta. Elige el producto, el nombre del cliente y listo: el pedido queda
 * en "pendiente de pago" al precio de la tienda.
 */
export function CatalogOrderButton() {
  const router = useRouter();
  const canCreate = useCan("pedidos", "crear");
  const [open, setOpen] = useState(false);
  const [catalog, setCatalog] = useState<SaleCatalogItem[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [lines, setLines] = useState<Line[]>([]);
  const [customer, setCustomer] = useState("");
  const [note, setNote] = useState("");
  const [pay, setPay] = useState<(typeof PAYS)[number]["v"]>("transfer");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const results = useMemo(() => {
    const needle = normalizeSearch(search);
    if (!needle || !catalog) return [];
    return catalog.filter((p) =>
      normalizeSearch(`${p.name} ${p.categoryName ?? ""}`).includes(needle),
    );
  }, [catalog, search]);

  if (!canCreate) return null;

  async function loadCatalog() {
    setLoadError(null);
    const res = await loadSaleCatalogAction().catch(() => null);
    if (res?.ok) setCatalog(res.items);
    else setLoadError(res?.message ?? "No pudimos traer el catálogo.");
  }

  function openModal() {
    setOpen(true);
    setDone(null);
    setError(null);
    if (!catalog) void loadCatalog();
  }

  function close() {
    setOpen(false);
    setLines([]);
    setSearch("");
    setCustomer("");
    setNote("");
    setError(null);
  }

  function addProduct(p: SaleCatalogItem) {
    setLines((ls) => [
      ...ls,
      {
        key: Date.now() + ls.length,
        product: p,
        variant: p.variants[0] ?? null,
        color: p.colorMode === "single" ? (p.colors[0]?.name ?? null) : null,
        patches: [],
        qty: "1",
      },
    ]);
    setSearch("");
    setError(null);
  }

  const update = (key: number, patch: Partial<Line>) => {
    setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));
    setError(null);
  };

  function togglePatch(l: Line, place: string) {
    const next =
      normalizePatchPlaces(
        l.patches.includes(place)
          ? l.patches.filter((x) => x !== place)
          : [...l.patches, place],
      ) ?? l.patches;
    update(l.key, { patches: next });
  }

  const units = lines.reduce((a, l) => a + qtyOf(l), 0);
  const total = lines.reduce((a, l) => a + unitPriceOf(l) * qtyOf(l), 0);
  /** Sin carrete ni gramos no se puede costear solo: lo carga el operador. */
  const sinCosto = lines.find((l) => !(optionOf(l)?.hasStock ?? false));
  const problem =
    lines.length === 0
      ? "Buscá el producto que pidió el cliente."
      : lines.some((l) => qtyOf(l) < 1)
        ? "Poné la cantidad de cada producto."
        : sinCosto
          ? `«${sinCosto.product.name}» no tiene carrete ni gramos cargados para esa elección: pedile al operador que lo cargue desde «Cargar venta».`
          : !customer.trim()
            ? "Falta el nombre del cliente."
            : null;

  async function submit() {
    if (busy || problem) return;
    setBusy(true);
    setError(null);
    try {
      const res = await createCatalogOrderAction({
        customerName: customer,
        note: note || null,
        paymentMethod: pay,
        items: lines.map((l) => ({
          productId: l.product.id,
          variantLabel: l.variant,
          color: l.color,
          patches: l.patches,
          quantity: qtyOf(l),
        })),
      });
      if (!res.ok) {
        setError(res.error.message);
        return;
      }
      setDone(`${customer.trim()} · ${money(total)}`);
      setLines([]);
      setCustomer("");
      setNote("");
      router.refresh();
    } catch {
      setError("No pudimos cargar el pedido. Probá de nuevo.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button type="button" className="btn btn-secondary" onClick={openModal}>
        Pedido de catálogo
      </button>
      <Modal open={open} onClose={close} title="Pedido de catálogo" size="lg">
        {done ? (
          <div className="flex flex-col gap-4">
            <p className="text-fg text-sm">
              Listo: el pedido de <b>{done}</b> quedó en{" "}
              <b>pendiente de pago</b>. Lo ves en Pedidos; cuando el cliente
              pague o señe, marcalo confirmado.
            </p>
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="secondary"
                onClick={() => setDone(null)}
              >
                Cargar otro
              </Button>
              <Button type="button" onClick={close}>
                Listo
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-4">
            <p className="text-faint text-[12.5px] leading-relaxed">
              Para cuando un cliente quiere algo que ya está publicado: elegí el
              producto y queda el pedido cargado al precio de la tienda, sin
              abrir una consulta.
            </p>

            <div className="field">
              <label htmlFor="co-search">Producto</label>
              <input
                id="co-search"
                className="input"
                value={search}
                maxLength={80}
                autoComplete="off"
                placeholder={
                  catalog
                    ? "Buscar producto o categoría…"
                    : "Cargando catálogo…"
                }
                disabled={!catalog}
                onChange={(e) => setSearch(e.target.value)}
              />
              {loadError ? (
                <p className="text-danger text-xs">
                  {loadError}{" "}
                  <button
                    type="button"
                    className="underline"
                    onClick={() => void loadCatalog()}
                  >
                    Reintentar
                  </button>
                </p>
              ) : null}
              {search.trim() ? (
                <div className="max-h-48 overflow-auto rounded-md border border-[var(--border)]">
                  {results.length === 0 ? (
                    <div className="text-faint p-3 text-[12.5px]">
                      Sin resultados.
                    </div>
                  ) : (
                    results.slice(0, MAX_RESULTS).map((p) => {
                      const prices = p.options.map((o) => o.unitPrice);
                      const min = prices.length ? Math.min(...prices) : p.price;
                      const max = prices.length ? Math.max(...prices) : p.price;
                      return (
                        <button
                          key={p.id}
                          type="button"
                          className="hover:bg-surface-2 flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm"
                          onClick={() => addProduct(p)}
                        >
                          <span className="min-w-0 break-words">
                            {p.name}
                            {p.categoryName ? (
                              <span className="text-faint">
                                {" "}
                                · {p.categoryName}
                              </span>
                            ) : null}
                          </span>
                          <span className="text-dim shrink-0 text-xs">
                            {max > min ? "desde " : ""}
                            {money(min)}
                          </span>
                        </button>
                      );
                    })
                  )}
                  {results.length > MAX_RESULTS ? (
                    <div className="text-faint p-3 text-[12.5px]">
                      Hay más resultados: escribí algo más para afinar.
                    </div>
                  ) : null}
                </div>
              ) : lines.length > 0 ? (
                <p className="text-faint text-xs">
                  ¿Pidió algo más? Buscalo y se suma al mismo pedido.
                </p>
              ) : null}
            </div>

            {lines.map((l) => {
              const p = l.product;
              const counts = patchCountsOffered(p.patches);
              const maxPatches = counts.length ? Math.max(...counts) : 0;
              const unit = unitPriceOf(l);
              const hasStock = optionOf(l)?.hasStock ?? false;
              return (
                <div
                  key={l.key}
                  className="flex flex-col gap-2.5 rounded-xl border border-[var(--border)] p-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <b className="min-w-0 text-[13px] break-words">{p.name}</b>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm shrink-0"
                      onClick={() =>
                        setLines((ls) => ls.filter((x) => x.key !== l.key))
                      }
                    >
                      Quitar
                    </button>
                  </div>

                  {p.variants.length > 0 ? (
                    <div>
                      <div className="text-dim mb-1.5 text-[12px] font-medium">
                        {p.variants.some((v) => v.includes(" + "))
                          ? "¿Qué combinación?"
                          : "¿Qué tamaño?"}
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {p.variants.map((v) => (
                          <button
                            key={v}
                            type="button"
                            aria-pressed={l.variant === v}
                            className={cn("chip", l.variant === v && "active")}
                            onClick={() => update(l.key, { variant: v })}
                          >
                            {v}
                          </button>
                        ))}
                      </div>
                    </div>
                  ) : null}

                  {p.colorMode === "single" && p.colors.length > 0 ? (
                    <div>
                      <div className="text-dim mb-1.5 text-[12px] font-medium">
                        ¿De qué color?
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {p.colors.map((c) => (
                          <button
                            key={c.name}
                            type="button"
                            aria-pressed={l.color === c.name}
                            className={cn(
                              "chip",
                              l.color === c.name && "active",
                            )}
                            onClick={() => update(l.key, { color: c.name })}
                          >
                            <span
                              aria-hidden
                              className="mr-1.5 inline-block h-3 w-3 rounded-full align-[-1px]"
                              style={{
                                background: c.hex ?? "#888",
                                border: "1px solid rgba(128,128,128,.4)",
                              }}
                            />
                            {c.name}
                          </button>
                        ))}
                      </div>
                    </div>
                  ) : null}

                  {p.patches?.mode === "included" ? (
                    <div className="text-faint text-[11.5px]">
                      Este diseño ya trae sus parches (incluidos en el precio).
                    </div>
                  ) : null}
                  {maxPatches > 0 ? (
                    <div>
                      <div className="text-dim mb-1.5 text-[12px] font-medium">
                        ¿Lleva parches?{" "}
                        <span className="text-faint font-normal">
                          (marcá dónde, hasta {maxPatches})
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {PATCH_PLACES.map((place) => {
                          const on = l.patches.includes(place);
                          return (
                            <button
                              key={place}
                              type="button"
                              aria-pressed={on}
                              disabled={!on && l.patches.length >= maxPatches}
                              className={cn("chip", on && "active")}
                              onClick={() => togglePatch(l, place)}
                            >
                              {place}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ) : null}

                  <div className="flex flex-wrap items-center gap-2">
                    <label
                      htmlFor={`co-qty-${l.key}`}
                      className="text-dim text-[12px] font-medium"
                    >
                      Cantidad
                    </label>
                    <input
                      id={`co-qty-${l.key}`}
                      className="input text-center"
                      style={{ width: 80 }}
                      type="number"
                      min={1}
                      max={9999}
                      value={l.qty}
                      onChange={(e) => update(l.key, { qty: e.target.value })}
                    />
                    <span className="text-faint ml-auto text-[12px]">
                      {money(unit)} c/u
                      {qtyOf(l) > 1 ? (
                        <>
                          {" · "}
                          <b className="text-fg">{money(unit * qtyOf(l))}</b>
                        </>
                      ) : null}
                    </span>
                  </div>
                  {!hasStock ? (
                    <p className="bg-warning/10 text-warning rounded-md px-3 py-2 text-[12px]">
                      Esta elección no tiene carrete ni gramos cargados: no se
                      puede costear sola. Pedile al operador que la cargue.
                    </p>
                  ) : null}
                </div>
              );
            })}

            <div className="grid-2">
              <div className="field">
                <label htmlFor="co-customer">Cliente</label>
                <input
                  id="co-customer"
                  className="input"
                  maxLength={120}
                  placeholder="Nombre del cliente"
                  value={customer}
                  onChange={(e) => {
                    setCustomer(e.target.value);
                    setError(null);
                  }}
                />
              </div>
              <div className="field">
                <label htmlFor="co-pay">Cómo va a pagar</label>
                <select
                  id="co-pay"
                  className="select"
                  value={pay}
                  onChange={(e) =>
                    setPay(e.target.value as (typeof PAYS)[number]["v"])
                  }
                >
                  {PAYS.map((x) => (
                    <option key={x.v} value={x.v}>
                      {x.l}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="field">
              <label htmlFor="co-note">Aclaración (opcional)</label>
              <input
                id="co-note"
                className="input"
                maxLength={160}
                placeholder="Ej: lo retira el viernes"
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
            </div>

            {error ? (
              <p className="bg-danger/10 text-danger rounded-md px-3 py-2 text-sm">
                {error}
              </p>
            ) : problem ? (
              <p className="text-faint text-[12.5px]">{problem}</p>
            ) : null}

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border)] pt-4">
              <div className="text-sm">
                <span className="text-faint">
                  Total{units > 0 ? ` (${units} u.)` : ""}:{" "}
                </span>
                <b className="text-fg">{money(total)}</b>
              </div>
              <div className="flex gap-2">
                <Button type="button" variant="secondary" onClick={close}>
                  Cancelar
                </Button>
                <Button
                  type="button"
                  onClick={submit}
                  loading={busy}
                  disabled={!!problem}
                >
                  {busy ? "Cargando…" : "Cargar pedido"}
                </Button>
              </div>
            </div>
          </div>
        )}
      </Modal>
    </>
  );
}
