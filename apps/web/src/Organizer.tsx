import {
  useCallback,
  useEffect,
  useState,
  type ReactElement,
  type SubmitEvent
} from "react";
import QRCode from "qrcode";
import {
  browserSupportsWebAuthn,
  startAuthentication,
  startRegistration
} from "@simplewebauthn/browser";
import { parseZec } from "@zug/core";
import {
  cancelGame,
  createGame,
  fetchOrganizer,
  organizerLoginOptions,
  organizerLoginVerify,
  organizerLogout,
  organizerRegisterOptions,
  organizerRegisterVerify
} from "./api";
import { SiteNav, type NavItem } from "./SiteNav";
import { short, zec } from "./ui";
import { useCopy } from "./use-copy";
import type {
  FeeMode,
  GameTemplate,
  OrganizerGamesResponse,
  Snapshot
} from "./types";

interface GameForm {
  readonly title: string;
  readonly template: GameTemplate;
  readonly prompt: string;
  readonly min: string;
  readonly max: string;
  readonly hints: boolean;
  readonly feeMode: FeeMode;
  readonly baseFeeZec: string;
  readonly feeInterval: string;
  readonly poolGrows: boolean;
  readonly fundingTargetZec: string;
  readonly organizerAddress: string;
}

const initialForm: GameForm = {
  title: "",
  template: "guardian",
  prompt: "",
  min: "1",
  max: "100",
  hints: true,
  feeMode: "doubling",
  baseFeeZec: "0.00071",
  feeInterval: "10",
  poolGrows: true,
  fundingTargetZec: "0.02",
  organizerAddress: ""
};

function statusText(status: Snapshot["game"]["status"]): string {
  if (status === "open") return "LIVE";
  if (status === "closed") return "CLOSED";
  if (status === "cancelling") return "CANCELLING";
  if (status === "cancelled") return "CANCELLED";
  return "AWAITING FUNDING";
}

function FundingPanel({ snapshot }: { readonly snapshot: Snapshot }): ReactElement | null {
  const { copied, copy } = useCopy();
  const funding = snapshot.funding;
  const [qr, setQr] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    if (funding === null) {
      setQr(null);
      return () => {
        active = false;
      };
    }
    void QRCode.toDataURL(funding.uri, {
      margin: 1,
      width: 300,
      color: { dark: "#12160f", light: "#faf7ee" }
    }).then((value) => {
      if (active) setQr(value);
    });
    return () => {
      active = false;
    };
  }, [funding]);

  if (snapshot.game.status === "open") {
    return (
      <section className="funding-panel funded">
        <span className="label">FUNDED AND OPEN</span>
        <p>
          {snapshot.game.title} is live with {zec(snapshot.game.prizeZat)} ZEC locked in its vault.
        </p>
        <a className="cta" href={`/games/${encodeURIComponent(snapshot.game.id)}`}>
          Open game
        </a>
      </section>
    );
  }
  if (snapshot.game.status !== "awaiting_funding" || funding === null) return null;
  return (
    <section className="funding-panel">
      <div className="funding-copy">
        <span className="label">FUND THIS GAME</span>
        <h2>Send the prize to the game vault.</h2>
        <p>
          Send exactly {zec(funding.amountZat)} ZEC. The game opens automatically after the funding
          note is mined and scanned.
        </p>
        <dl>
          <div>
            <dt>VAULT</dt>
            <dd>
              <code>{funding.address}</code>
            </dd>
          </div>
          <div>
            <dt>AMOUNT</dt>
            <dd>{zec(funding.amountZat)} ZEC</dd>
          </div>
          <div>
            <dt>MEMO</dt>
            <dd>
              <code>{funding.memo}</code>
            </dd>
          </div>
        </dl>
        <button
          type="button"
          onClick={() => {
            void copy(funding.uri);
          }}
        >
          {copied ? "COPIED" : "COPY PAYMENT URI"}
        </button>
      </div>
      {qr !== null && <img src={qr} alt="Funding payment QR code" />}
    </section>
  );
}

export function Organizer(): ReactElement {
  const [session, setSession] = useState<OrganizerGamesResponse | null>(null);
  const [checked, setChecked] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [busyGameId, setBusyGameId] = useState<string | null>(null);
  const [authMode, setAuthMode] = useState<"register" | "login">("register");
  const [handle, setHandle] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [loginHandle, setLoginHandle] = useState("");
  const [form, setForm] = useState<GameForm>(initialForm);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const hostname = window.location.hostname;
  const passkeyHostOk =
    hostname === "zugzec.xyz" ||
    hostname === "www.zugzec.xyz" ||
    hostname === "localhost" ||
    hostname === "127.0.0.1";
  const webAuthnAvailable = browserSupportsWebAuthn();

  const passkeyError = (cause: unknown, action: "create" | "sign in"): string => {
    if (cause instanceof Error) {
      if (cause.name === "NotAllowedError") {
        return action === "create"
          ? "No passkey was created. The prompt was cancelled, timed out, or this device has no passkey provider available."
          : "Passkey sign-in was cancelled or timed out.";
      }
      if (cause.name === "SecurityError") {
        return "This page cannot use a passkey. Open https://zugzec.xyz directly.";
      }
      return cause.message;
    }
    return action === "create" ? "Passkey registration failed" : "Passkey login failed";
  };

  const loadOrganizer = useCallback(async (): Promise<void> => {
    try {
      const next = await fetchOrganizer();
      setSession(next);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load organizer");
    } finally {
      setChecked(true);
    }
  }, []);

  useEffect(() => {
    void loadOrganizer();
  }, [loadOrganizer]);

  const authenticated = session !== null;
  useEffect(() => {
    if (!authenticated) return;
    const timer = window.setInterval(() => {
      void loadOrganizer();
    }, 4000);
    return () => {
      window.clearInterval(timer);
    };
  }, [authenticated, loadOrganizer]);

  const passkeyReady = passkeyHostOk && webAuthnAvailable;

  const register = async (event: SubmitEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (!passkeyReady) {
      setError(
        !passkeyHostOk
          ? "Open https://zugzec.xyz directly to create a passkey."
          : "This browser does not expose passkeys. Use a device with passkeys enabled or a security key."
      );
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const registration = await organizerRegisterOptions(handle, displayName);
      const response = await startRegistration({ optionsJSON: registration.options });
      await organizerRegisterVerify(handle, response);
      await loadOrganizer();
    } catch (cause) {
      setError(passkeyError(cause, "create"));
    } finally {
      setBusy(false);
    }
  };

  const login = async (event: SubmitEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (!passkeyReady) {
      setError(
        !passkeyHostOk
          ? "Open https://zugzec.xyz directly to sign in with a passkey."
          : "This browser does not expose passkeys. Use a device with passkeys enabled or a security key."
      );
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const authentication = await organizerLoginOptions(loginHandle);
      const response = await startAuthentication({ optionsJSON: authentication.options });
      await organizerLoginVerify(loginHandle, response);
      await loadOrganizer();
    } catch (cause) {
      setError(passkeyError(cause, "sign in"));
    } finally {
      setBusy(false);
    }
  };

  const logout = async (): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      await organizerLogout();
      setSession(null);
      setSelectedId(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not log out");
    } finally {
      setBusy(false);
    }
  };

  const submitGame = async (event: SubmitEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const baseFeeZat = parseZec(form.baseFeeZec);
      const fundingTargetZat = parseZec(form.fundingTargetZec);
      const min = Number(form.min);
      const max = Number(form.max);
      const feeInterval = Number(form.feeInterval);
      if (!Number.isSafeInteger(min) || !Number.isSafeInteger(max)) {
        throw new Error("Number range must use whole numbers");
      }
      if (!Number.isSafeInteger(feeInterval)) {
        throw new Error("Fee interval must be a whole number");
      }
      const created = await createGame({
        title: form.title,
        template: form.template,
        feeMode: form.feeMode,
        baseFeeZat: baseFeeZat.toString(),
        feeInterval,
        poolGrows: form.poolGrows,
        prompt: form.template === "guardian" ? form.prompt : null,
        range: form.template === "number_guess" ? { min, max, hints: form.hints } : null,
        fundingTargetZat: fundingTargetZat.toString(),
        organizerAddress: form.organizerAddress
      });
      setSession((current) =>
        current === null ? null : { ...current, games: [created, ...current.games] }
      );
      setSelectedId(created.game.id);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not create game");
    } finally {
      setBusy(false);
    }
  };

  const cancel = async (id: string): Promise<void> => {
    setBusyGameId(id);
    setError(null);
    try {
      const updated = await cancelGame(id);
      setSession((current) =>
        current === null
          ? null
          : {
              ...current,
              games: current.games.map((game) => (game.game.id === id ? updated : game))
            }
      );
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not cancel game");
    } finally {
      setBusyGameId(null);
    }
  };

  const selected =
    selectedId === null
      ? undefined
      : session?.games.find((game) => game.game.id === selectedId);

  const setField = <Key extends keyof GameForm>(key: Key, value: GameForm[Key]): void => {
    setForm((current) => ({ ...current, [key]: value }));
  };

  const navItems: readonly NavItem[] = [
    { href: "/", label: "HOME" },
    { href: "/games", label: "GAMES" },
    ...(session !== null
      ? [
          {
            label: "LOG OUT",
            disabled: busy,
            onClick: () => {
              void logout();
            }
          }
        ]
      : [])
  ];

  return (
    <div className="shell">
      <header className="masthead">
        <a className="brand" href="/">
          ZUG
        </a>
        <div className="live">
          <span className="dot" aria-hidden="true" />
          {session === null ? "HOST A GAME" : `HOST · @${session.organizer.handle}`}
        </div>
        <SiteNav items={navItems} />
      </header>

      <main className="organizer-page">
        {error !== null && session !== null && <p className="error-banner">{error}</p>}
        {!checked && <p className="empty">Checking organizer session…</p>}

        {checked && session === null && (
          <>
            <section className="games-intro">
              <span className="label">ORGANIZER ACCESS</span>
              <h1>Host your own game.</h1>
              <p>
                Create a passkey to manage games. No password, no wallet login. You fund each game
                from your own shielded wallet after creating it.
              </p>
            </section>
            {!passkeyHostOk && (
              <p className="auth-warning">
                Passkeys only work on https://zugzec.xyz. This preview URL cannot create or sign in
                to an organizer account.
              </p>
            )}
            {passkeyHostOk && !webAuthnAvailable && (
              <p className="auth-warning">
                This browser does not expose passkeys. Use HTTPS Chrome or Safari on a device with
                screen lock and passkeys enabled, or connect a security key.
              </p>
            )}
            {error !== null && <p className="error-banner auth-error">{error}</p>}
            <div className="auth-single">
              {authMode === "register" ? (
                <>
                  <form className="panel-form" onSubmit={(event) => void register(event)}>
                    <span className="label">NEW ORGANIZER</span>
                    <h2>Create a passkey.</h2>
                    <label>
                      HANDLE
                      <input
                        name="handle"
                        value={handle}
                        onChange={(event) => {
                          setHandle(event.target.value);
                        }}
                        placeholder="your_name"
                        autoComplete="username"
                        required
                        minLength={3}
                        maxLength={24}
                        pattern="[a-zA-Z0-9][a-zA-Z0-9_-]{2,23}"
                      />
                    </label>
                    <label>
                      DISPLAY NAME
                      <input
                        name="displayName"
                        value={displayName}
                        onChange={(event) => {
                          setDisplayName(event.target.value);
                        }}
                        placeholder="Optional"
                        autoComplete="name"
                        maxLength={60}
                      />
                    </label>
                    <button type="submit" disabled={busy || !passkeyReady}>
                      {busy ? "WAITING FOR PASSKEY" : "CREATE PASSKEY"}
                    </button>
                  </form>
                  <button
                    type="button"
                    className="auth-switch"
                    onClick={() => {
                      setAuthMode("login");
                      setError(null);
                    }}
                  >
                    Already have a passkey? Sign in
                  </button>
                </>
              ) : (
                <>
                  <form className="panel-form" onSubmit={(event) => void login(event)}>
                    <span className="label">RETURNING ORGANIZER</span>
                    <h2>Sign in with your passkey.</h2>
                    <label>
                      HANDLE
                      <input
                        name="loginHandle"
                        value={loginHandle}
                        onChange={(event) => {
                          setLoginHandle(event.target.value);
                        }}
                        placeholder="your_name"
                        autoComplete="username"
                        required
                      />
                    </label>
                    <button type="submit" disabled={busy || !passkeyReady}>
                      {busy ? "WAITING FOR PASSKEY" : "SIGN IN"}
                    </button>
                  </form>
                  <button
                    type="button"
                    className="auth-switch"
                    onClick={() => {
                      setAuthMode("register");
                      setError(null);
                    }}
                  >
                    New organizer? Create a passkey
                  </button>
                </>
              )}
            </div>
          </>
        )}

        {session !== null && (
          <>
            <section className="games-intro organizer-intro">
              <span className="label">HOST CONSOLE</span>
              <h1>Create and manage games.</h1>
              <p>
                Rules lock when a game opens. Games cannot be edited after creation. Cancel is only
                allowed before the first attempt. A cancelled funded game refunds the vault to
                your organizer address.
              </p>
            </section>

            {selected !== undefined && <FundingPanel snapshot={selected} />}

            <div className="organizer-layout">
              <form className="panel-form game-form" onSubmit={(event) => void submitGame(event)}>
                <span className="label">NEW GAME</span>
                <h2>Set the rules and vault.</h2>
                <label>
                  TITLE
                  <input
                    value={form.title}
                    onChange={(event) => {
                      setField("title", event.target.value);
                    }}
                    maxLength={80}
                    required
                  />
                </label>
                <label>
                  GAME TYPE
                  <select
                    value={form.template}
                    onChange={(event) => {
                      setField("template", event.target.value as GameTemplate);
                    }}
                  >
                    <option value="guardian">AI game with custom instructions</option>
                    <option value="number_guess">Number guess</option>
                  </select>
                </label>
                {form.template === "guardian" ? (
                  <label>
                    AI INSTRUCTIONS
                    <textarea
                      value={form.prompt}
                      onChange={(event) => {
                        setField("prompt", event.target.value);
                      }}
                      maxLength={4000}
                      required
                      placeholder="Tell the AI host its character and when it should release the vault."
                    />
                  </label>
                ) : (
                  <div className="form-row">
                    <label>
                      MIN
                      <input
                        type="number"
                        min={1}
                        max={9999}
                        value={form.min}
                        onChange={(event) => {
                          setField("min", event.target.value);
                        }}
                        required
                      />
                    </label>
                    <label>
                      MAX
                      <input
                        type="number"
                        min={2}
                        max={10000}
                        value={form.max}
                        onChange={(event) => {
                          setField("max", event.target.value);
                        }}
                        required
                      />
                    </label>
                    <label className="check-label">
                      <input
                        type="checkbox"
                        checked={form.hints}
                        onChange={(event) => {
                          setField("hints", event.target.checked);
                        }}
                      />
                      HIGHER / LOWER HINTS
                    </label>
                  </div>
                )}
                <label>
                  ORGANIZER ADDRESS
                  <input
                    value={form.organizerAddress}
                    onChange={(event) => {
                      setField("organizerAddress", event.target.value);
                    }}
                    placeholder="Your shielded mainnet address for refunds and fees"
                    required
                  />
                </label>
                <div className="form-row">
                  <label>
                    PRIZE TARGET (ZEC)
                    <input
                      value={form.fundingTargetZec}
                      onChange={(event) => {
                        setField("fundingTargetZec", event.target.value);
                      }}
                      required
                    />
                  </label>
                  <label>
                    BASE FEE (ZEC)
                    <input
                      value={form.baseFeeZec}
                      onChange={(event) => {
                        setField("baseFeeZec", event.target.value);
                      }}
                      required
                    />
                  </label>
                </div>
                <div className="form-row">
                  <label>
                    FEE SCHEDULE
                    <select
                      value={form.feeMode}
                      onChange={(event) => {
                        setField("feeMode", event.target.value as FeeMode);
                      }}
                    >
                      <option value="doubling">Doubles every N attempts</option>
                      <option value="flat">Flat fee</option>
                    </select>
                  </label>
                  <label>
                    INTERVAL (ATTEMPTS)
                    <input
                      type="number"
                      min={1}
                      max={1000}
                      value={form.feeInterval}
                      onChange={(event) => {
                        setField("feeInterval", event.target.value);
                      }}
                      required
                    />
                  </label>
                </div>
                <label className="check-label">
                  <input
                    type="checkbox"
                    checked={form.poolGrows}
                    onChange={(event) => {
                      setField("poolGrows", event.target.checked);
                    }}
                  />
                  ATTEMPT FEES GROW THE PRIZE POOL
                </label>
                <p className="form-hint">
                  {form.poolGrows
                    ? "100% of attempt fees stay in the game vault and grow the prize."
                    : "The prize stays fixed. Attempt fees remain in the vault as organizer revenue and are settled when the game closes."}
                </p>
                <button type="submit" disabled={busy}>
                  {busy ? "CREATING" : "CREATE GAME"}
                </button>
              </form>

              <section className="organizer-games">
                <div className="games-card-head">
                  <span className="label">YOUR GAMES</span>
                  <span className="muted">{session.games.length} total</span>
                </div>
                {session.games.length === 0 && <p className="empty">No games yet.</p>}
                {session.games.map((snapshot) => {
                  const game = snapshot.game;
                  const canCancel =
                    game.status === "awaiting_funding" ||
                    (game.status === "open" &&
                      snapshot.attempts.length === 0 &&
                      snapshot.season.status === "open");
                  return (
                    <article className="organizer-game" key={game.id}>
                      <div className="game-card-top">
                        <span className="label">
                          {game.template === "number_guess" ? "NUMBER GUESS" : "AI GAME"}
                        </span>
                        <span className={`status-badge ${game.status}`}>
                          {statusText(game.status)}
                        </span>
                      </div>
                      <h3>{game.title}</h3>
                      <dl className="game-card-stats">
                        <div>
                          <dt>{game.poolGrows ? "POT" : "PRIZE"}</dt>
                          <dd>
                            {zec(game.poolGrows ? snapshot.potZat : game.prizeZat)} ZEC
                          </dd>
                        </div>
                        <div>
                          <dt>ATTEMPTS</dt>
                          <dd>{String(snapshot.attempts.length)}</dd>
                        </div>
                        <div>
                          <dt>FEE</dt>
                          <dd>{zec(snapshot.feeZat)} ZEC</dd>
                        </div>
                      </dl>
                      <div className="game-card-foot">
                        <code>{short(snapshot.vaultAddress)}</code>
                        <div className="game-card-actions">
                          {game.status === "awaiting_funding" && (
                            <button type="button" onClick={() => { setSelectedId(game.id); }}>
                              FUNDING
                            </button>
                          )}
                          <a href={`/games/${encodeURIComponent(game.id)}`}>OPEN</a>
                          {canCancel && (
                            <button
                              type="button"
                              className="secondary-button"
                              disabled={busyGameId === game.id}
                              onClick={() => void cancel(game.id)}
                            >
                              {busyGameId === game.id ? "WAITING" : "CANCEL"}
                            </button>
                          )}
                        </div>
                      </div>
                    </article>
                  );
                })}
              </section>
            </div>
          </>
        )}
      </main>
    </div>
  );
}
