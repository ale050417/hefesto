import { describe, expect, it } from "vitest";
import { buildFcmMessage, fcmConfigured } from "./fcm";

describe("fcm", () => {
  it("arma el mensaje con el link para abrir la pantalla", () => {
    const m = buildFcmMessage("tok", {
      title: "Consulta nueva",
      body: "Ana",
      link: "/admin/consultas?id=1",
      tag: "inquiry_new:/admin/consultas?id=1",
    });
    expect(m.message.token).toBe("tok");
    expect(m.message.data.link).toBe("/admin/consultas?id=1");
    expect(m.message.android.notification.tag).toContain("inquiry_new");
  });
  it("sin la cuenta de servicio no está configurado", () => {
    expect(fcmConfigured()).toBe(false);
  });
});
