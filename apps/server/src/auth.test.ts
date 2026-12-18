import { describe, expect, it } from "vitest";
import { AuthService, SESSION_MAX_AGE_SECONDS } from "./auth.js";
import { loadConfig } from "./config.js";
import { GameStore } from "./state.js";

function config() {
  return loadConfig({
    ZUG_MNEMONIC: "test mnemonic",
    DEEPSEEK_API_KEY: "test-key",
    WEB_ORIGIN: "https://zugzec.xyz"
  });
}

describe("organizer auth", () => {
  it("creates, authenticates and revokes sessions", () => {
    const store = GameStore.open(":memory:");
    const auth = new AuthService(store, config());
    store.createOrganizer({
      id: "org1",
      handle: "alice",
      displayName: "Alice",
      createdAt: 1
    });
    const organizer = store.getOrganizer("org1");
    if (organizer === null) throw new Error("missing organizer");
    const session = auth.createSession(organizer, 1000);
    expect(auth.authenticate(session.token, 1001)?.handle).toBe("alice");
    expect(auth.authenticate("wrong", 1001)).toBeNull();
    expect(auth.authenticate(session.token, session.expiresAt + 1)).toBeNull();
    const second = auth.createSession(organizer, 1000);
    auth.logout(second.token);
    expect(auth.authenticate(second.token, 1001)).toBeNull();
    store.close();
  });

  it("starts passkey registration and login options", async () => {
    const store = GameStore.open(":memory:");
    const auth = new AuthService(store, config());
    const registration = await auth.registerOptions("Alice", "Alice A", 1000);
    expect(registration.organizer.handle).toBe("alice");
    expect(registration.organizer.displayName).toBe("Alice A");
    expect(registration.options.rp.id).toBe("zugzec.xyz");
    expect(registration.options.challenge.length).toBeGreaterThan(10);
    const retry = await auth.registerOptions("alice", "", 1001);
    expect(retry.organizer.id).toBe(registration.organizer.id);
    store.insertCredential({
      id: "cred1",
      organizerId: registration.organizer.id,
      publicKey: "pk",
      counter: 0,
      transports: ["internal"],
      createdAt: 1002
    });
    const login = await auth.loginOptions("alice", 1003);
    expect(login.options.allowCredentials).toHaveLength(1);
    expect(login.options.allowCredentials?.[0]?.id).toBe("cred1");
    await expect(auth.registerOptions("alice", "again", 1004)).rejects.toThrow(
      "already registered"
    );
    store.close();
  });

  it("formats secure session cookies", () => {
    const store = GameStore.open(":memory:");
    const auth = new AuthService(store, config());
    const cookie = auth.sessionCookie("abc", SESSION_MAX_AGE_SECONDS);
    expect(cookie).toContain("zug_session=abc");
    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("SameSite=Lax");
    expect(cookie).toContain("Secure");
    expect(auth.clearCookie()).toContain("Max-Age=0");
    store.close();
  });
});
