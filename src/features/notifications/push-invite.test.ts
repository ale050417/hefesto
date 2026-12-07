import { describe, expect, it } from "vitest";
import {
  PUSH_INVITE_SNOOZE_DAYS,
  inviteSnoozed,
  pushInviteKind,
} from "./push-invite";

const DAY = 24 * 60 * 60 * 1000;
const now = Date.parse("2026-12-06T22:00:00Z");
const daysAgo = (n: number) => new Date(now - n * DAY).toISOString();

describe("inviteSnoozed · el «Ahora no» del cartel de avisos", () => {
  it("sin respuesta previa, el cartel sale", () => {
    expect(inviteSnoozed(null, now)).toBe(false);
    expect(inviteSnoozed("", now)).toBe(false);
  });

  it("durante la semana después de «Ahora no» no vuelve a salir", () => {
    expect(PUSH_INVITE_SNOOZE_DAYS).toBe(7);
    expect(inviteSnoozed(daysAgo(0), now)).toBe(true);
    expect(inviteSnoozed(daysAgo(6.9), now)).toBe(true);
  });

  it("pasada la semana vuelve a salir", () => {
    expect(inviteSnoozed(daysAgo(7), now)).toBe(false);
    expect(inviteSnoozed(daysAgo(30), now)).toBe(false);
  });

  it("un valor roto o una fecha en el futuro no lo esconden para siempre", () => {
    expect(inviteSnoozed("cualquier cosa", now)).toBe(false);
    expect(inviteSnoozed(daysAgo(-2), now)).toBe(false);
  });
});

describe("pushInviteKind · qué cartel corresponde", () => {
  it("todavía no los activó: se ofrece activarlos", () => {
    expect(pushInviteKind("off", false)).toBe("activate");
    expect(pushInviteKind("off", true)).toBe("activate");
  });

  it("iPhone sin instalar: se explica cómo agregarlo a inicio", () => {
    expect(pushInviteKind("unsupported", true)).toBe("home-screen");
  });

  it("nada cuando ya están, los bloqueó, el servidor no puede o el navegador no sirve", () => {
    expect(pushInviteKind("on", false)).toBeNull();
    expect(pushInviteKind("denied", false)).toBeNull();
    expect(pushInviteKind("unconfigured", false)).toBeNull();
    expect(pushInviteKind("unsupported", false)).toBeNull();
  });
});
