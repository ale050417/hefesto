import Link from "next/link";
import { requireStaff } from "@/core/auth/session";
import { DegradedNotice } from "@/components/shared/degraded-notice";
import { safeLoad } from "@/lib/safe-load";
import { IaChat, type ChatMessageView } from "@/features/ia/components/ia-chat";
import { DESIGN_DEFAULT_EFFORT, DEFAULT_MODEL } from "@/features/ia/pricing";
import * as repo from "@/features/ia/repository";
import {
  getBudgetStatus,
  isIaConfigured,
  loadDesignColors,
} from "@/features/ia/service";
import { chatSettings, toMessageView } from "@/features/ia/views";

export const dynamic = "force-dynamic";
export const metadata = { title: "Diseño 3D" };

/**
 * Diseño 3D (pedido de Ale, 2026-12-23): el equipo describe una pieza o sube
 * una foto y Opus 5.6 la modela; se ve en 3D y se baja el STL. Desde el
 * 2026-12-24 también hace figuras y separa la pieza en partes de color. Gasta del mismo
 * saldo de la API que el Asistente IA (los saldos se manejan en esa pantalla).
 */
export default async function Diseno3dPage({
  searchParams,
}: {
  searchParams: Promise<{ c?: string }>;
}) {
  const user = await requireStaff();
  const { c } = await searchParams;

  const [budgetR, chatsR, chatR, palette] = await Promise.all([
    safeLoad("ia:saldo", getBudgetStatus(user.id), null),
    safeLoad("ia:piezas", repo.listChats(user.id, "design3d"), []),
    safeLoad(
      "ia:pieza",
      c && /^[0-9a-f-]{36}$/i.test(c)
        ? repo.findChat(c, user.id)
        : Promise.resolve(null),
      null,
    ),
    // Si no se pueden leer, se elige el color a mano: no es para avisar.
    loadDesignColors(),
  ]);

  // Una conversación del Asistente IA no se abre acá.
  const chat = chatR.value?.kind === "design3d" ? chatR.value : null;
  const messagesR = await safeLoad(
    "ia:mensajes",
    chat ? repo.listMessages(chat.id) : Promise.resolve([]),
    [],
  );
  const messages: ChatMessageView[] = messagesR.value.map(toMessageView);
  const effort = chat ? chatSettings(chat).effort : DESIGN_DEFAULT_EFFORT;

  const degraded = [
    budgetR.ok ? null : "tu saldo",
    chatsR.ok && chatR.ok && messagesR.ok ? null : "las piezas guardadas",
  ].filter((s): s is string => s !== null);

  return (
    <div className="view grid gap-5">
      <DegradedNotice sources={degraded} />
      <div className="page-head">
        <div>
          <div className="eyebrow">Opus 5.6, con tu saldo de la API</div>
          <h1 className="page-title">Diseño 3D</h1>
          <div className="page-sub">
            Describí una pieza o una figura, o subí una foto: la ves en 3D con
            sus colores, pedís cambios y la bajás para imprimir.{" "}
            <Link href="/admin/ia" className="underline">
              Ir al Asistente IA
            </Link>
          </div>
        </div>
      </div>

      <IaChat
        key={chat?.id ?? "nueva"}
        kind="design3d"
        configured={isIaConfigured()}
        budget={budgetR.value}
        budgetKnown={budgetR.ok}
        chats={chatsR.value.map((ch) => ({ id: ch.id, title: ch.title }))}
        chatId={chat?.id ?? null}
        initialMessages={messages}
        initialModel={DEFAULT_MODEL}
        initialEffort={effort}
        palette={palette}
      />
    </div>
  );
}
