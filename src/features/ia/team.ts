import type { ApiTotalView, StaffBudgetRow } from "./components/budget-admin";
import {
  budgetStatus,
  keyToDate,
  nextRenewalKey,
  periodStartKey,
} from "./pricing";
import * as repo from "./repository";

/**
 * Saldos del equipo en el asistente IA (vista del dueño). Lo comparten la
 * página del panel, sus acciones y la API de la app.
 */

/** El equipo con su saldo y lo gastado este mes. */
export async function loadStaffBudgets(): Promise<StaffBudgetRow[]> {
  const staff = await repo.listStaffWithBudgets();
  return Promise.all(
    staff.map(async (s) => {
      if (s.limitUsd === undefined) {
        return { id: s.id, name: s.name ?? "Sin nombre", status: null };
      }
      const budget = {
        limitUsd: s.limitUsd,
        renewalDay: s.renewalDay ?? 1,
        topupUsd: s.topupUsd ?? 0,
        topupPeriod: s.topupPeriod ?? null,
      };
      const spent = await repo.sumSpentSince(
        s.id,
        keyToDate(periodStartKey(budget.renewalDay)),
      );
      return {
        id: s.id,
        name: s.name ?? "Sin nombre",
        renewalDay: budget.renewalDay,
        status: budgetStatus(budget, spent),
      };
    }),
  );
}

/** El total de API del dueño contra lo que gastó el equipo este mes. */
export async function loadApiTotal(): Promise<ApiTotalView> {
  const api = await repo.getApiTotal();
  const byPerson = await repo.sumSpentByPersonSince(
    keyToDate(periodStartKey(api.renewalDay)),
  );
  return {
    ...api,
    spentUsd: byPerson.reduce((sum, p) => sum + p.spentUsd, 0),
    byPerson: byPerson
      .map((p) => ({ name: p.name ?? "Sin nombre", spentUsd: p.spentUsd }))
      .sort((a, b) => b.spentUsd - a.spentUsd),
    renewsOn: nextRenewalKey(api.renewalDay),
  };
}

/**
 * Suma saldo extra para lo que queda del mes en curso. Devuelve false si la
 * persona todavía no tiene un saldo mensual asignado.
 */
export async function topupStaffBudget(
  profileId: string,
  amountUsd: number,
): Promise<boolean> {
  const budget = await repo.findBudget(profileId);
  if (!budget) return false;
  return repo.addTopup(profileId, amountUsd, periodStartKey(budget.renewalDay));
}

export const TOPUP_NEEDS_BUDGET = "Primero asignale un saldo mensual.";
