import {
  createHash,
  createHmac,
  randomBytes,
  randomInt,
  randomUUID,
  timingSafeEqual
} from "node:crypto";
import type { Config } from "./config.js";
import type { OrganizerRecord } from "./game-types.js";
import type { GameStore } from "./state.js";

const OTP_TTL_MS = 10 * 60_000;
const OTP_RESEND_MS = 60_000;
const OTP_WINDOW_MS = 60 * 60_000;
const OTP_MAX_SENDS = 5;
const OTP_MAX_ATTEMPTS = 5;
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export class AuthError extends Error {
  constructor(
    readonly status: number,
    message: string
  ) {
    super(message);
  }
}

export interface SessionResult {
  readonly organizer: OrganizerRecord;
  readonly token: string;
  readonly expiresAt: number;
}

export interface OtpEmail {
  readonly to: string;
  readonly code: string;
  readonly expiresMinutes: number;
}

export type EmailSender = (message: OtpEmail) => Promise<void>;

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function normalizeEmail(rawEmail: string): string {
  const email = rawEmail.trim().toLowerCase();
  if (
    email.length === 0 ||
    email.length > 254 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
  ) {
    throw new AuthError(400, "Enter a valid email address");
  }
  return email;
}

function hashCode(config: Config, email: string, code: string): string {
  return createHmac("sha256", Buffer.from(config.walletKey))
    .update(`${email}:${code}`)
    .digest("hex");
}

function handleSeed(email: string): string {
  const local = email.split("@")[0] ?? "";
  const cleaned = local
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, "")
    .replace(/^[^a-z0-9]+/, "");
  if (cleaned.length >= 3) return cleaned.slice(0, 24);
  const padded = `${cleaned}organizer`.replace(/[^a-z0-9_-]/g, "");
  return padded.slice(0, 24);
}

export function brevoSender(config: Config): EmailSender {
  return async ({ to, code, expiresMinutes }) => {
    if (config.brevoApiKey.length === 0 || config.brevoSenderEmail.length === 0) {
      throw new AuthError(503, "Email sign-in is not configured");
    }
    const text = `Your ZUG organizer code is ${code}. It expires in ${String(expiresMinutes)} minutes. If you did not request it, ignore this email.`;
    const html = `<p>Your ZUG organizer code is <strong style="font-size:20px;letter-spacing:2px">${code}</strong>.</p><p>It expires in ${String(expiresMinutes)} minutes. If you did not request it, ignore this email.</p>`;
    let response: Response;
    try {
      response = await fetch("https://api.brevo.com/v3/smtp/email", {
        method: "POST",
        headers: {
          "api-key": config.brevoApiKey,
          "content-type": "application/json",
          accept: "application/json"
        },
        body: JSON.stringify({
          sender: {
            name: config.brevoSenderName,
            email: config.brevoSenderEmail
          },
          to: [{ email: to }],
          subject: "Your ZUG organizer code",
          textContent: text,
          htmlContent: html
        }),
        signal: AbortSignal.timeout(15_000)
      });
    } catch (error) {
      console.error("Brevo request failed", error);
      throw new AuthError(502, "Could not send the code. Try again.");
    }
    if (!response.ok) {
      const detail = await response.text().catch(() => "");
      console.error(`Brevo returned ${String(response.status)}: ${detail.slice(0, 300)}`);
      throw new AuthError(502, "Could not send the code. Try again.");
    }
  };
}

export class AuthService {
  constructor(
    private readonly store: GameStore,
    private readonly config: Config,
    private readonly sendEmail: EmailSender = brevoSender(config)
  ) {}

  async requestOtp(rawEmail: string, now: number = Date.now()): Promise<void> {
    const email = normalizeEmail(rawEmail);
    const existing = this.store.getOtp(email);
    if (existing !== null && now - existing.lastSentAt < OTP_RESEND_MS) {
      const wait = Math.ceil((OTP_RESEND_MS - (now - existing.lastSentAt)) / 1000);
      throw new AuthError(429, `Wait ${String(wait)} seconds before requesting another code.`);
    }
    let windowStart = now;
    let sendCount = 0;
    if (existing !== null && now - existing.windowStart < OTP_WINDOW_MS) {
      windowStart = existing.windowStart;
      sendCount = existing.sendCount;
    }
    if (sendCount >= OTP_MAX_SENDS) {
      throw new AuthError(429, "Too many codes requested. Try again later.");
    }
    const code = randomInt(0, 1_000_000).toString().padStart(6, "0");
    await this.sendEmail({ to: email, code, expiresMinutes: OTP_TTL_MS / 60_000 });
    this.store.upsertOtp({
      email,
      codeHash: hashCode(this.config, email, code),
      expiresAt: now + OTP_TTL_MS,
      attempts: 0,
      lastSentAt: now,
      windowStart,
      sendCount: sendCount + 1
    });
  }

  verifyOtp(rawEmail: string, rawCode: string, now: number = Date.now()): SessionResult {
    const email = normalizeEmail(rawEmail);
    const code = rawCode.trim();
    if (!/^\d{6}$/.test(code)) throw new AuthError(400, "Enter the 6-digit code from the email.");
    const otp = this.store.getOtp(email);
    if (otp === null || otp.expiresAt < now || otp.attempts >= OTP_MAX_ATTEMPTS) {
      if (otp !== null && (otp.expiresAt < now || otp.attempts >= OTP_MAX_ATTEMPTS)) {
        this.store.deleteOtp(email);
      }
      throw new AuthError(401, "That code is invalid or expired.");
    }
    const expected = Buffer.from(otp.codeHash, "hex");
    const actual = Buffer.from(hashCode(this.config, email, code), "hex");
    if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) {
      this.store.updateOtpAttempts(email, otp.attempts + 1);
      throw new AuthError(401, "That code is invalid or expired.");
    }
    this.store.deleteOtp(email);
    const organizer = this.findOrCreateOrganizer(email, now);
    return this.createSession(organizer, now);
  }

  private findOrCreateOrganizer(email: string, now: number): OrganizerRecord {
    const existing = this.store.getOrganizerByEmail(email);
    if (existing !== null) return existing;
    const seed = handleSeed(email);
    let handle = seed;
    while (this.store.getOrganizerByHandle(handle) !== null) {
      handle = `${seed.slice(0, 19)}-${randomBytes(2).toString("hex")}`;
    }
    const local = email.split("@")[0] ?? "";
    const displayName = (local.trim().length > 0 ? local.trim() : handle).slice(0, 60);
    const organizer: OrganizerRecord = {
      id: randomUUID(),
      email,
      handle,
      displayName,
      createdAt: now
    };
    this.store.createOrganizer(organizer);
    return organizer;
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
