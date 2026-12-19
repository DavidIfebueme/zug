import { describe, expect, it } from "vitest";
import {
  AuthError,
  AuthService,
  SESSION_MAX_AGE_SECONDS,
  type OtpEmail
} from "./auth.js";
import { loadConfig } from "./config.js";
import { GameStore } from "./state.js";

function config() {
  return loadConfig({
    ZUG_MNEMONIC: "test mnemonic",
    DEEPSEEK_API_KEY: "test-key",
    WEB_ORIGIN: "https://zugzec.xyz"
  });
}

function captureSender(): {
  readonly sent: OtpEmail[];
  readonly send: (message: OtpEmail) => Promise<void>;
} {
  const sent: OtpEmail[] = [];
  return {
    sent,
    send: (message) => {
      sent.push(message);
      return Promise.resolve();
    }
  };
}

describe("organizer email auth", () => {
  it("creates and verifies a one-time code for a new organizer", async () => {
    const store = GameStore.open(":memory:");
    const sender = captureSender();
    const auth = new AuthService(store, config(), sender.send);
    await auth.requestOtp("Alice@Example.com", 1000);
    expect(sender.sent).toHaveLength(1);
    expect(sender.sent[0]?.to).toBe("alice@example.com");
    const code = sender.sent[0]?.code ?? "";
    expect(code).toMatch(/^\d{6}$/);
    expect(() => {
      auth.verifyOtp("alice@example.com", code === "000000" ? "999999" : "000000", 1001);
    }).toThrow(AuthError);
    const session = auth.verifyOtp("alice@example.com", code, 1002);
    expect(session.organizer.email).toBe("alice@example.com");
    expect(session.organizer.handle).toBe("alice");
    expect(auth.authenticate(session.token, 1003)?.id).toBe(session.organizer.id);
    expect(auth.authenticate(session.token, session.expiresAt + 1)).toBeNull();
    store.close();
  });

  it("reuses the organizer account on later email logins", async () => {
    const store = GameStore.open(":memory:");
    const sender = captureSender();
    const auth = new AuthService(store, config(), sender.send);
    await auth.requestOtp("alice@example.com", 1000);
    const first = auth.verifyOtp("alice@example.com", sender.sent[0]?.code ?? "", 1001);
    await auth.requestOtp("alice@example.com", 2000);
    const second = auth.verifyOtp("alice@example.com", sender.sent[1]?.code ?? "", 2001);
    expect(second.organizer.id).toBe(first.organizer.id);
    expect(store.getOrganizerByEmail("alice@example.com")?.handle).toBe("alice");
    store.close();
  });

  it("limits resends, expired codes, and wrong attempts", async () => {
    const store = GameStore.open(":memory:");
    const sender = captureSender();
    const auth = new AuthService(store, config(), sender.send);
    await auth.requestOtp("alice@example.com", 1000);
    await expect(auth.requestOtp("alice@example.com", 1000 + 30_000)).rejects.toMatchObject({
      status: 429
    });
    await auth.requestOtp("alice@example.com", 1000 + 61_000);
    expect(sender.sent).toHaveLength(2);
    const code = sender.sent[1]?.code ?? "";
    expect(() => auth.verifyOtp("alice@example.com", code, 1000 + 61_000 + 10 * 60_000 + 1)).toThrow(
      AuthError
    );
    await auth.requestOtp("alice@example.com", 1000 + 61_000 + 10 * 60_000 + 2);
    const fresh = sender.sent[2]?.code ?? "";
    const wrong = fresh === "000000" ? "999999" : "000000";
    for (let index = 0; index < 5; index += 1) {
      expect(() => auth.verifyOtp("alice@example.com", wrong, 900_000 + index)).toThrow(AuthError);
    }
    expect(() => auth.verifyOtp("alice@example.com", fresh, 900_100)).toThrow(AuthError);
    expect(store.getOrganizerByEmail("alice@example.com")).toBeNull();
    store.close();
  });

  it("rejects invalid email and shared organizer handles", async () => {
    const store = GameStore.open(":memory:");
    store.createOrganizer({
      id: "old",
      email: "",
      handle: "alice",
      displayName: "Old Alice",
      createdAt: 1
    });
    const sender = captureSender();
    const auth = new AuthService(store, config(), sender.send);
    await expect(auth.requestOtp("not an email", 1000)).rejects.toMatchObject({ status: 400 });
    await auth.requestOtp("alice@example.com", 1000);
    const session = auth.verifyOtp("alice@example.com", sender.sent[0]?.code ?? "", 1001);
    expect(session.organizer.id).not.toBe("old");
    expect(session.organizer.handle).not.toBe("alice");
    expect(session.organizer.handle.startsWith("alice-")).toBe(true);
    store.close();
  });

  it("formats secure session cookies", () => {
    const store = GameStore.open(":memory:");
    const auth = new AuthService(store, config(), captureSender().send);
    const cookie = auth.sessionCookie("abc", SESSION_MAX_AGE_SECONDS);
    expect(cookie).toContain("zug_session=abc");
    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("SameSite=Lax");
    expect(cookie).toContain("Secure");
    expect(auth.clearCookie()).toContain("Max-Age=0");
    store.close();
  });
});
