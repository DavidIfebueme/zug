import type {
  AuthenticationResponseJSON,
  PublicKeyCredentialCreationOptionsJSON,
  PublicKeyCredentialRequestOptionsJSON,
  RegistrationResponseJSON
} from "@simplewebauthn/browser";
import type {
  GameSummary,
  GameTemplate,
  FeeMode,
  NumberRange,
  OrganizerGamesResponse,
  OrganizerInfo,
  Snapshot
} from "./types";

const base = String(import.meta.env.VITE_AGENT_URL ?? "");

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(`${base}${path}`, {
    ...init,
    credentials: "include",
    cache: "no-store"
  });
  let body: unknown = null;
  try {
    body = await response.json();
  } catch {
    body = null;
  }
  if (!response.ok) {
    const message =
      typeof body === "object" &&
      body !== null &&
      "error" in body &&
      typeof (body as { readonly error?: unknown }).error === "string"
        ? (body as { readonly error: string }).error
        : `Agent returned ${String(response.status)}`;
    throw new Error(message);
  }
  return body as T;
}

export async function fetchSnapshot(): Promise<Snapshot> {
  return await request<Snapshot>("/api/snapshot");
}

export async function fetchGame(id: string): Promise<Snapshot> {
  return await request<Snapshot>(`/api/games/${encodeURIComponent(id)}`);
}

export async function fetchGames(): Promise<readonly GameSummary[]> {
  const body = await request<{ readonly games: readonly GameSummary[] }>("/api/games");
  return body.games;
}

export interface CreateGameInput {
  readonly title: string;
  readonly template: GameTemplate;
  readonly feeMode: FeeMode;
  readonly baseFeeZat: string;
  readonly feeInterval: number;
  readonly poolGrows: boolean;
  readonly prompt: string | null;
  readonly range: NumberRange | null;
  readonly fundingTargetZat: string;
  readonly organizerAddress: string;
}

export async function createGame(input: CreateGameInput): Promise<Snapshot> {
  const body = await request<{ readonly game: Snapshot }>("/api/organizer/games", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(input)
  });
  return body.game;
}

export async function cancelGame(id: string): Promise<Snapshot> {
  const body = await request<{ readonly game: Snapshot }>(
    `/api/organizer/games/${encodeURIComponent(id)}/cancel`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}"
    }
  );
  return body.game;
}

export async function fetchOrganizer(): Promise<OrganizerGamesResponse | null> {
  const response = await fetch(`${base}/api/organizer`, {
    credentials: "include",
    cache: "no-store"
  });
  if (response.status === 401) return null;
  if (!response.ok) throw new Error(`Agent returned ${String(response.status)}`);
  return (await response.json()) as OrganizerGamesResponse;
}

export interface RegistrationOptions {
  readonly organizer: OrganizerInfo;
  readonly options: PublicKeyCredentialCreationOptionsJSON;
}

export interface AuthenticationOptions {
  readonly organizer: OrganizerInfo;
  readonly options: PublicKeyCredentialRequestOptionsJSON;
}

export async function organizerRegisterOptions(
  handle: string,
  displayName: string
): Promise<RegistrationOptions> {
  return await request<RegistrationOptions>("/api/organizers/register/options", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ handle, displayName })
  });
}

export async function organizerRegisterVerify(
  handle: string,
  response: RegistrationResponseJSON
): Promise<OrganizerInfo> {
  const body = await request<{ readonly organizer: OrganizerInfo }>(
    "/api/organizers/register/verify",
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ handle, response })
    }
  );
  return body.organizer;
}

export async function organizerLoginOptions(handle: string): Promise<AuthenticationOptions> {
  return await request<AuthenticationOptions>("/api/organizers/login/options", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ handle })
  });
}

export async function organizerLoginVerify(
  handle: string,
  response: AuthenticationResponseJSON
): Promise<OrganizerInfo> {
  const body = await request<{ readonly organizer: OrganizerInfo }>(
    "/api/organizers/login/verify",
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ handle, response })
    }
  );
  return body.organizer;
}

export async function organizerLogout(): Promise<void> {
  await request<{ readonly ok: boolean }>("/api/organizers/logout", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: "{}"
  });
}
