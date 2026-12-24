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
import * as repo from "@/features/ia/repository";
import { getBudgetStatus, isIaConfigured } from "@/features/ia/service";
import { loadApiTotal, loadStaffBudgets } from "@/features/ia/team";
import { chatSettings, toMessageView } from "@/features/ia/views";

export const dynamic = "force-dynamic";
export const metadata = { title: "Asistente IA" };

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

  // Una pieza de «Diseño 3D» se abre en su sección, no acá.
  const chat = chatR.value?.kind === "chat" ? chatR.value : null;
  const messagesR = await safeLoad(
    "ia:mensajes",
    chat ? repo.listMessages(chat.id) : Promise.resolve([]),
    [],
  );
  const messages: ChatMessageView[] = messagesR.value.map(toMessageView);
  const { model, effort } = chatSettings(chat);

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
