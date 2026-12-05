"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { runAction } from "@/lib/run-action";
import { toast } from "@/stores/toastStore";
import {
  removeBudgetAction,
  saveApiTotalAction,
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

export type ApiTotalView = {
  totalUsd: number;
  renewalDay: number;
  /** Lo gastado en el asistente por todo el equipo este mes. */
  spentUsd: number;
  byPerson: Array<{ name: string; spentUsd: number }>;
  /** "AAAA-MM-DD" */
  renewsOn: string;
};

const dayMonth = (key: string) => {
  const [, m, d] = key.split("-");
  return `${Number(d)}/${Number(m)}`;
};

/**
 * Tu API del mes (solo el dueño): el total que tenés, cuánto de eso gastó el
 * equipo en el asistente y quién. El total lo cargás vos; lo gastado es lo que
 * midió el panel (la factura exacta está en la consola de Anthropic).
 */
export function ApiTotalCard({ api }: { api: ApiTotalView }) {
  const router = useRouter();
  const [total, setTotal] = useState(String(api.totalUsd));
  const [day, setDay] = useState(String(api.renewalDay));
  const [saving, setSaving] = useState(false);
  const left = Math.max(0, api.totalUsd - api.spentUsd);
  const pct =
    api.totalUsd > 0 ? Math.min(100, (api.spentUsd / api.totalUsd) * 100) : 0;

  async function save() {
    const totalUsd = toNumber(total);
    const renewalDay = Number(day);
    if (total.trim() === "" || !Number.isFinite(totalUsd) || totalUsd < 0) {
      toast("Poné cuántos dólares de API tenés por mes.", "danger");
      return;
    }
    if (!Number.isInteger(renewalDay) || renewalDay < 1 || renewalDay > 28) {
      toast("El día de renovación va del 1 al 28.", "danger");
      return;
    }
    setSaving(true);
    const res = await runAction(() =>
      saveApiTotalAction({ totalUsd, renewalDay }),
    );
    setSaving(false);
    if (res.ok) {
      toast("Total de API guardado.", "success");
      router.refresh();
    }
  }

  return (
    <section className="ui-card section-card grid gap-3 p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-fg text-[15px] font-semibold">Tu API este mes</h2>
        <span className="text-dim text-xs">
          Se renueva el {dayMonth(api.renewsOn)}
        </span>
      </div>
      <div className="flex flex-wrap items-baseline gap-x-6 gap-y-1">
        <span className="text-[22px] font-semibold">{usd(left)}</span>
        <span className="text-dim text-[13px]">
          te quedan de {usd(api.totalUsd)} · el equipo gastó {usd(api.spentUsd)}{" "}
          en el asistente
        </span>
      </div>
      <div
        className="h-2 overflow-hidden rounded-full"
        style={{ background: "var(--hover)" }}
        role="progressbar"
        aria-label="API gastada este mes"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(pct)}
      >
        <div
          className="h-full rounded-full"
          style={{
            width: `${pct}%`,
            background: pct >= 90 ? "var(--danger)" : "var(--gold)",
          }}
        />
      </div>
      {api.byPerson.length > 0 ? (
        <ul className="text-dim grid gap-1 text-[13px]">
          {api.byPerson.map((p) => (
            <li key={p.name} className="flex justify-between gap-4">
              <span>{p.name}</span>
              <span className="text-fg">{usd(p.spentUsd)}</span>
            </li>
          ))}
        </ul>
      ) : (
        <div className="text-dim text-[13px]">
          Todavía nadie usó el asistente este mes.
        </div>
      )}
      <div className="flex flex-wrap items-end gap-3">
        <label className="field w-36">
          <span className="text-dim text-xs">Total por mes (US$)</span>
          <input
            className="input py-2 text-sm"
            inputMode="decimal"
            value={total}
            onChange={(e) => setTotal(e.target.value)}
          />
        </label>
        <label className="field w-36">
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
          disabled={saving}
          onClick={save}
        >
          {saving ? "Guardando…" : "Guardar"}
        </button>
        <a
          href="https://platform.claude.com/"
          target="_blank"
          rel="noopener noreferrer"
          className="btn btn-secondary btn-sm ml-auto"
        >
          Ver el saldo real en la consola
        </a>
      </div>
      <p className="text-faint text-xs">
        Cuenta solo lo que se gasta desde esta pantalla. Los banners con IA y
        cualquier otro uso de tu API no pasan por acá: el número exacto de la
        cuenta está en la consola de Anthropic.
      </p>
    </section>
  );
}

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
