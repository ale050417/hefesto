import { isAdmin } from "@/core/auth/permissions";
import { requireStaff } from "@/core/auth/session";
import { DegradedNotice } from "@/components/shared/degraded-notice";
import { safeLoad } from "@/lib/safe-load";
import {
  ApiTotalCard,
  BudgetAdmin,
  type ApiTotalView,
  type StaffBudgetRow,
} from "@/features/ia/components/budget-admin";
import { IaChat, type ChatMessageView } from "@/features/ia/components/ia-chat";
import {
  budgetStatus,
  DEFAULT_EFFORT,
  DEFAULT_MODEL,
  IA_EFFORT_IDS,
  IA_MODEL_IDS,
  keyToDate,
  nextRenewalKey,
  periodStartKey,
  type IaEffort,
  type IaModel,
} from "@/features/ia/pricing";
import * as repo from "@/features/ia/repository";
import { getBudgetStatus, isIaConfigured } from "@/features/ia/service";

export const dynamic = "force-dynamic";
export const metadata = { title: "Asistente IA" };

/** El equipo con su saldo y lo gastado este mes (vista del dueño). */
async function loadStaffBudgets(): Promise<StaffBudgetRow[]> {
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
async function loadApiTotal(): Promise<ApiTotalView> {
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
 * Asistente IA con saldo (pedido de Ale, 2026-12-05): Claude de uso general
 * para el equipo. Cada persona ve su saldo y sus conversaciones; el dueño,
 * además, los saldos de todos.
 */
export default async function IaPage({
  searchParams,
}: {
  searchParams: Promise<{ c?: string }>;
}) {
  const user = await requireStaff();
  const { c } = await searchParams;
  const admin = await isAdmin();

  const [budgetR, chatsR, chatR, staffR, apiR] = await Promise.all([
    safeLoad("ia:saldo", getBudgetStatus(user.id), null),
    safeLoad("ia:conversaciones", repo.listChats(user.id), []),
    safeLoad(
      "ia:conversacion",
      c && /^[0-9a-f-]{36}$/i.test(c)
        ? repo.findChat(c, user.id)
        : Promise.resolve(null),
      null,
    ),
    safeLoad(
      "ia:equipo",
      admin ? loadStaffBudgets() : Promise.resolve([]),
      [] as StaffBudgetRow[],
    ),
    safeLoad(
      "ia:total",
      admin ? loadApiTotal() : Promise.resolve(null),
      null as ApiTotalView | null,
    ),
  ]);

  const chat = chatR.value;
  const messagesR = await safeLoad(
    "ia:mensajes",
    chat ? repo.listMessages(chat.id) : Promise.resolve([]),
    [],
  );
  const messages: ChatMessageView[] = messagesR.value.map((m) => ({
    role: m.role as "user" | "assistant",
    body: m.body,
    files: m.files,
    costUsd: m.costUsd === null ? null : Number(m.costUsd),
    model: m.model,
    effort: m.effort,
  }));

  const model = IA_MODEL_IDS.includes(chat?.model as IaModel)
    ? (chat!.model as IaModel)
    : DEFAULT_MODEL;
  const effort = IA_EFFORT_IDS.includes(chat?.effort as IaEffort)
    ? (chat!.effort as IaEffort)
    : DEFAULT_EFFORT;

  const degraded = [
    budgetR.ok ? null : "tu saldo",
    chatsR.ok && chatR.ok && messagesR.ok ? null : "las conversaciones",
    staffR.ok ? null : "los saldos del equipo",
    apiR.ok ? null : "tu total de API",
  ].filter((s): s is string => s !== null);

  return (
    <div className="view grid gap-5">
      <DegradedNotice sources={degraded} />
      <div className="page-head">
        <div>
          <div className="eyebrow">Claude, para lo que necesites</div>
          <h1 className="page-title">Asistente IA</h1>
          <div className="page-sub">
            Preguntale lo que quieras, pedile archivos o que busque en la web
          </div>
        </div>
      </div>

      <IaChat
        key={chat?.id ?? "nueva"}
        configured={isIaConfigured()}
        budget={budgetR.value}
        budgetKnown={budgetR.ok}
        chats={chatsR.value.map((ch) => ({ id: ch.id, title: ch.title }))}
        chatId={chat?.id ?? null}
        initialMessages={messages}
        initialModel={model}
        initialEffort={effort}
      />

      {admin && apiR.value ? <ApiTotalCard api={apiR.value} /> : null}
      {admin ? <BudgetAdmin staff={staffR.value} /> : null}
    </div>
  );
}
