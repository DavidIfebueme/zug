import { createHash, randomBytes, randomUUID } from "node:crypto";
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type PublicKeyCredentialCreationOptionsJSON,
  type PublicKeyCredentialRequestOptionsJSON,
  type RegistrationResponseJSON
} from "@simplewebauthn/server";
import type { Config } from "./config.js";
import type { OrganizerRecord } from "./game-types.js";
import type { GameStore } from "./state.js";

const CHALLENGE_TTL_MS = 10 * 60_000;
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const SUPPORTED_ALGORITHMS = [-7, -257, -8];

export interface SessionResult {
  readonly organizer: OrganizerRecord;
  readonly token: string;
  readonly expiresAt: number;
}

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function normalizeHandle(value: string): string {
  const handle = value.trim().toLowerCase();
  if (!/^[a-z0-9][a-z0-9_-]{2,23}$/.test(handle)) {
    throw new Error("Handle must be 3 to 24 characters using letters, numbers, _ or -");
  }
  return handle;
}

function normalizeDisplayName(value: string, fallback: string): string {
  const displayName = value.trim();
  if (displayName.length === 0) return fallback;
  if (displayName.length > 60) throw new Error("Display name is limited to 60 characters");
  return displayName;
}

export class AuthService {
  constructor(
    private readonly store: GameStore,
    private readonly config: Config
  ) {}

  private expectedOrigins(): readonly string[] {
    const origins = [this.config.publicOrigin];
    const url = new URL(this.config.publicOrigin);
    if (!url.hostname.startsWith("www.") && url.hostname !== "localhost" && url.hostname !== "127.0.0.1") {
      const www = new URL(this.config.publicOrigin);
      www.hostname = `www.${www.hostname}`;
      origins.push(www.origin);
    }
    return origins;
  }

  async registerOptions(
    rawHandle: string,
    rawDisplayName: string,
    now: number = Date.now()
  ): Promise<{ readonly organizer: OrganizerRecord; readonly options: PublicKeyCredentialCreationOptionsJSON }> {
    const handle = normalizeHandle(rawHandle);
    const displayName = normalizeDisplayName(rawDisplayName, handle);
    const existing = this.store.getOrganizerByHandle(handle);
    if (existing !== null && this.store.listCredentials(existing.id).length > 0) {
      throw new Error("That handle is already registered");
    }
    const organizer =
      existing ??
      {
        id: randomUUID(),
        handle,
        displayName,
        createdAt: now
      };
    if (existing === null) this.store.createOrganizer(organizer);
    const options = await generateRegistrationOptions({
      rpName: "ZUG",
      rpID: this.config.rpId,
      userName: organizer.handle,
      userID: new TextEncoder().encode(organizer.id),
      userDisplayName: organizer.displayName,
      attestationType: "none",
      supportedAlgorithmIDs: SUPPORTED_ALGORITHMS,
      authenticatorSelection: {
        residentKey: "preferred",
        userVerification: "preferred"
      }
    });
    this.store.saveChallenge(organizer.id, "register", options.challenge, now + CHALLENGE_TTL_MS);
    return { organizer, options };
  }

  async registerVerify(
    rawHandle: string,
    response: RegistrationResponseJSON,
    now: number = Date.now()
  ): Promise<SessionResult> {
    const handle = normalizeHandle(rawHandle);
    const organizer = this.store.getOrganizerByHandle(handle);
    if (organizer === null) throw new Error("Organizer not found");
    const expectedChallenge = this.store.consumeChallenge(organizer.id, "register", now);
    if (expectedChallenge === null) throw new Error("Registration challenge expired");
    const verification = await verifyRegistrationResponse({
      response,
      expectedChallenge,
      expectedOrigin: [...this.expectedOrigins()],
      expectedRPID: this.config.rpId,
      supportedAlgorithmIDs: SUPPORTED_ALGORITHMS,
      requireUserVerification: false
    });
    if (!verification.verified) throw new Error("Passkey registration failed");
    const { credential } = verification.registrationInfo;
    this.store.insertCredential({
      id: credential.id,
      organizerId: organizer.id,
      publicKey: Buffer.from(credential.publicKey).toString("base64url"),
      counter: credential.counter,
      transports: credential.transports ?? [],
      createdAt: now
    });
    return this.createSession(organizer, now);
  }

  async loginOptions(
    rawHandle: string,
    now: number = Date.now()
  ): Promise<{ readonly organizer: OrganizerRecord; readonly options: PublicKeyCredentialRequestOptionsJSON }> {
    const handle = normalizeHandle(rawHandle);
    const organizer = this.store.getOrganizerByHandle(handle);
    if (organizer === null) throw new Error("Organizer or passkey not found");
    const credentials = this.store.listCredentials(organizer.id);
    if (credentials.length === 0) throw new Error("Organizer or passkey not found");
    const options = await generateAuthenticationOptions({
      rpID: this.config.rpId,
      allowCredentials: credentials.map((credential) => ({
        id: credential.id,
        transports: [...credential.transports]
      })),
      userVerification: "preferred"
    });
    this.store.saveChallenge(organizer.id, "login", options.challenge, now + CHALLENGE_TTL_MS);
    return { organizer, options };
  }

  async loginVerify(
    rawHandle: string,
    response: AuthenticationResponseJSON,
    now: number = Date.now()
  ): Promise<SessionResult> {
    const handle = normalizeHandle(rawHandle);
    const organizer = this.store.getOrganizerByHandle(handle);
    if (organizer === null) throw new Error("Organizer not found");
    const stored = this.store.getCredential(response.id);
    if (stored?.organizerId !== organizer.id) {
      throw new Error("Passkey is not registered for that organizer");
    }
    const expectedChallenge = this.store.consumeChallenge(organizer.id, "login", now);
    if (expectedChallenge === null) throw new Error("Login challenge expired");
    const verification = await verifyAuthenticationResponse({
      response,
      expectedChallenge,
      expectedOrigin: [...this.expectedOrigins()],
      expectedRPID: this.config.rpId,
      credential: {
        id: stored.id,
        publicKey: Buffer.from(stored.publicKey, "base64url"),
        counter: stored.counter,
        transports: [...stored.transports]
      },
      requireUserVerification: false
    });
    if (!verification.verified) throw new Error("Passkey login failed");
    this.store.updateCredentialCounter(stored.id, verification.authenticationInfo.newCounter);
    return this.createSession(organizer, now);
  }

  createSession(organizer: OrganizerRecord, now: number = Date.now()): SessionResult {
    const token = randomBytes(32).toString("base64url");
    const expiresAt = now + SESSION_TTL_MS;
    this.store.createSession(hashToken(token), organizer.id, expiresAt);
    return { organizer, token, expiresAt };
  }

  authenticate(token: string | null, now: number = Date.now()): OrganizerRecord | null {
    if (token === null || token.length === 0) return null;
    const organizerId = this.store.getSession(hashToken(token), now);
    if (organizerId === null) return null;
    return this.store.getOrganizer(organizerId);
  }

  logout(token: string | null): void {
    if (token !== null && token.length > 0) this.store.deleteSession(hashToken(token));
  }

  sessionCookie(token: string, maxAgeSeconds: number): string {
    const secure = this.config.publicOrigin.startsWith("https://") ? "; Secure" : "";
    return `zug_session=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${String(maxAgeSeconds)}${secure}`;
  }

  clearCookie(): string {
    const secure = this.config.publicOrigin.startsWith("https://") ? "; Secure" : "";
    return `zug_session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0${secure}`;
  }
}

export const SESSION_MAX_AGE_SECONDS = Math.floor(SESSION_TTL_MS / 1000);
