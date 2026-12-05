"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { runAction } from "@/lib/run-action";
import { toast } from "@/stores/toastStore";
import {
  removeBudgetAction,
  saveBudgetAction,
  topupBudgetAction,
} from "../actions";
import type { BudgetStatus } from "../pricing";

export type StaffBudgetRow = {
  id: string;
  name: string;
  renewalDay?: number;
  /** null = todavía no tiene saldo asignado. */
  status: BudgetStatus | null;
};

const usd = (n: number) =>
  `US$ ${n.toLocaleString("es-AR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
const toNumber = (s: string) => Number(s.replace(",", "."));

/**
 * Saldos del asistente IA (solo el dueño): cuánto tiene cada persona por mes,
 * qué día se renueva, cuánto gastó y un botón para sumarle saldo este mes.
 */
export function BudgetAdmin({ staff }: { staff: StaffBudgetRow[] }) {
  return (
    <section className="ui-card section-card grid gap-3 p-4">
      <div>
        <h2 className="text-fg text-[15px] font-semibold">Saldos del equipo</h2>
        <p className="text-dim text-[13px]">
          El saldo mensual vuelve a estar entero el día de renovación (poné el
          día en que recargás la API). La recarga suma saldo solo para el mes en
          curso.
        </p>
      </div>
      {staff.length === 0 ? (
        <div className="text-dim text-sm">No hay nadie del equipo cargado.</div>
      ) : (
        <div className="grid gap-3">
          {staff.map((s) => (
            <BudgetRowForm key={s.id} row={s} />
          ))}
        </div>
      )}
    </section>
  );
}

function BudgetRowForm({ row }: { row: StaffBudgetRow }) {
  const router = useRouter();
  const [limit, setLimit] = useState(
    row.status ? String(row.status.limitUsd) : "",
  );
  const [day, setDay] = useState(String(row.renewalDay ?? 1));
  const [topup, setTopup] = useState("");
  // Guardar tarda un par de segundos: el botón lo dice mientras tanto.
  const [busy, setBusy] = useState<"save" | "topup" | "remove" | null>(null);
  const s = row.status;

  async function save() {
    const limitUsd = toNumber(limit);
    const renewalDay = Number(day);
    if (limit.trim() === "" || !Number.isFinite(limitUsd) || limitUsd < 0) {
      toast("Poné cuántos dólares por mes le das.", "danger");
      return;
    }
    if (!Number.isInteger(renewalDay) || renewalDay < 1 || renewalDay > 28) {
      toast("El día de renovación va del 1 al 28.", "danger");
      return;
    }
    setBusy("save");
    const res = await runAction(() =>
      saveBudgetAction({ profileId: row.id, limitUsd, renewalDay }),
    );
    setBusy(null);
    if (res.ok) {
      toast(`Saldo de ${row.name} guardado.`, "success");
      router.refresh();
    }
  }

  async function addTopup() {
    const amountUsd = toNumber(topup);
    if (!Number.isFinite(amountUsd) || amountUsd <= 0) {
      toast("Poné cuánto querés recargar.", "danger");
      return;
    }
    setBusy("topup");
    const res = await runAction(() =>
      topupBudgetAction({ profileId: row.id, amountUsd }),
    );
    setBusy(null);
    if (res.ok) {
      setTopup("");
      toast(`Le sumaste ${usd(amountUsd)} a ${row.name}.`, "success");
      router.refresh();
    }
  }

  async function remove() {
    setBusy("remove");
    const res = await runAction(() => removeBudgetAction(row.id));
    setBusy(null);
    if (res.ok) {
      toast(`${row.name} ya no tiene acceso al asistente.`, "success");
      router.refresh();
    }
  }

  return (
    <div
      className="grid gap-3 rounded-lg border p-3"
      style={{ borderColor: "var(--border)" }}
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <b className="text-[14px]">{row.name}</b>
        <span className="text-dim text-[13px]">
          {s
            ? `Gastó ${usd(s.spentUsd)} de ${usd(s.limitUsd + s.topupUsd)} · le quedan ${usd(s.availableUsd)}`
            : "Sin acceso al asistente"}
        </span>
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <label className="field w-32">
          <span className="text-dim text-xs">Saldo por mes (US$)</span>
          <input
            className="input py-2 text-sm"
            inputMode="decimal"
            placeholder="0"
            value={limit}
            onChange={(e) => setLimit(e.target.value)}
          />
        </label>
        <label className="field w-32">
          <span className="text-dim text-xs">Día de renovación</span>
          <input
            className="input py-2 text-sm"
            inputMode="numeric"
            value={day}
            onChange={(e) => setDay(e.target.value)}
          />
        </label>
        <button
          type="button"
          className="btn btn-primary btn-sm"
          disabled={busy !== null}
          onClick={save}
        >
          {busy === "save" ? "Guardando…" : s ? "Guardar" : "Dar acceso"}
        </button>
        {s ? (
          <>
            <label className="field ml-auto w-32">
              <span className="text-dim text-xs">Recargar este mes (US$)</span>
              <input
                className="input py-2 text-sm"
                inputMode="decimal"
                placeholder="10"
                value={topup}
                onChange={(e) => setTopup(e.target.value)}
              />
            </label>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={busy !== null}
              onClick={addTopup}
            >
              {busy === "topup" ? "Recargando…" : "Recargar"}
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              disabled={busy !== null}
              onClick={remove}
            >
              Quitar acceso
            </button>
          </>
        ) : null}
      </div>
    </div>
  );
}
