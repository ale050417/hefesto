import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { env } from "@/core/config/env";
import { sendDelayReminders } from "@/features/recordatorios/service";

/**
 * Tarea diaria de Vercel (vercel.json, 9 de la mañana en Argentina): le
 * recuerda a quien cotiza los presupuestos y pedidos demorados.
 *
 * Con CRON_SECRET configurado, exige el secreto. Sin él corre igual: no
 * devuelve datos y sale como mucho una vez por día por persona, así que
 * llamarla de afuera no sirve para nada.
 */
export const dynamic = "force-dynamic";
export const maxDuration = 60;

function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export async function GET(req: Request) {
  const secret = env.CRON_SECRET;
  const auth = req.headers.get("authorization") ?? "";
  if (secret && !safeEqual(auth, `Bearer ${secret}`)) {
    return NextResponse.json({ ok: false }, { status: 401 });
  }
  try {
    const result = await sendDelayReminders();
    console.log("[cron:recordatorios]", result);
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("[cron:recordatorios] falló:", error);
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}
