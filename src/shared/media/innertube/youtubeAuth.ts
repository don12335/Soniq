import { log } from "@/shared/utils/logger";

/**
 * YouTube Music sign-in through the TV device-code flow: Soniq shows a short
 * code, the account is approved on another screen, and what comes back is an
 * OAuth token pair. The token then rides along on every InnerTube request, which
 * is what makes the personal home feed, the account's library and
 * account-restricted tracks reachable.
 */

const STORAGE_KEY = "soniq_youtube_oauth_v1";
const PENDING_KEY = "soniq_youtube_oauth_pending_v1";
const CODE_URL = "https://www.youtube.com/o/oauth2/device/code";
const TOKEN_URL = "https://www.youtube.com/o/oauth2/token";
const REVOKE_URL = "https://www.youtube.com/o/oauth2/revoke";
const REFRESH_MARGIN_MS = 5 * 60 * 1000;
const DEVICE_GRANT = "http://oauth.net/grant_type/device/1.0";
const MIN_POLL_MS = 5_000;

/**
 * The OAuth client embedded in youtube.com/tv. Signing in used to scrape that
 * page for it, but the page only contains the script when the request claims to
 * be a TV (Cobalt), and a renderer is not allowed to set that User-Agent. The
 * scrape then fails with "Could not obtain script URL" on every platform.
 * This is the same client the page would have returned.
 */
const TV_CLIENT: YoutubeOAuthClient = {
  client_id: "861556708454-d6dlm3lh05idd8npek18k6be8ba3oc68.apps.googleusercontent.com",
  client_secret: "SboVhoG9s0rNafixCSGGKXAT",
};

export interface YoutubeOAuthClient {
  client_id: string;
  client_secret: string;
}

export interface YoutubeCredentials {
  access_token: string;
  refresh_token: string;
  /** ISO timestamp. */
  expiry_date: string;
  client: YoutubeOAuthClient;
}

export interface DeviceCodePrompt {
  userCode: string;
  verificationUrl: string;
  expiresInSeconds: number;
}

type Listener = (credentials: YoutubeCredentials | null) => void;

const listeners = new Set<Listener>();
let credentials: YoutubeCredentials | null = readStored();
let refreshInFlight: Promise<string | null> | null = null;

function readStored(): YoutubeCredentials | null {
  if (typeof localStorage === "undefined") return null;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<YoutubeCredentials>;
    if (!parsed.access_token || !parsed.refresh_token || !parsed.expiry_date) return null;
    if (!parsed.client?.client_id || !parsed.client?.client_secret) return null;
    return parsed as YoutubeCredentials;
  } catch {
    return null;
  }
}

function store(next: YoutubeCredentials | null): void {
  credentials = next;
  try {
    if (next) localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    else localStorage.removeItem(STORAGE_KEY);
  } catch {
    // a full or blocked storage must not break playback
  }
  listeners.forEach((listener) => listener(next));
}

export function subscribeToYoutubeAuth(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function isSignedInToYoutube(): boolean {
  return credentials !== null;
}

function isExpired(value: YoutubeCredentials): boolean {
  const expiry = new Date(value.expiry_date).getTime();
  return !Number.isFinite(expiry) || Date.now() > expiry - REFRESH_MARGIN_MS;
}

async function refresh(current: YoutubeCredentials): Promise<string | null> {
  const response = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      client_id: current.client.client_id,
      client_secret: current.client.client_secret,
      refresh_token: current.refresh_token,
      grant_type: "refresh_token",
    }),
  });
  const data = (await response.json().catch(() => null)) as
    | { access_token?: string; expires_in?: number; error?: string }
    | null;

  if (!response.ok || !data?.access_token) {
    // An invalid_grant means the account revoked Soniq; anything else is worth
    // another try later, so only the hard failure clears the session.
    if (data?.error === "invalid_grant") {
      log("yellow", "youtube", "YouTube Music session was revoked, signing out");
      store(null);
    }
    return null;
  }

  store({
    ...current,
    access_token: data.access_token,
    expiry_date: new Date(Date.now() + (data.expires_in ?? 3600) * 1000).toISOString(),
  });
  return data.access_token;
}

/** A usable access token, refreshed if needed, or null when signed out. */
export async function getYoutubeAccessToken(): Promise<string | null> {
  const current = credentials;
  if (!current) return null;
  if (!isExpired(current)) return current.access_token;
  if (!refreshInFlight) {
    refreshInFlight = refresh(current).finally(() => {
      refreshInFlight = null;
    });
  }
  return refreshInFlight;
}

/**
 * Drops the cached access token so the next request refreshes it. Used when
 * YouTube rejects a token the client still believes is valid.
 */
export function invalidateYoutubeAccessToken(): void {
  if (!credentials) return;
  store({ ...credentials, expiry_date: new Date(0).toISOString() });
}

export type YoutubeSignInFailure = "expired" | "denied" | "incomplete" | "unavailable";

export class YoutubeSignInError extends Error {
  readonly failure: YoutubeSignInFailure;

  constructor(failure: YoutubeSignInFailure) {
    super(failure);
    this.name = "YoutubeSignInError";
    this.failure = failure;
  }
}

export interface SignInHandlers {
  onPrompt: (prompt: DeviceCodePrompt) => void;
  signal?: AbortSignal;
}

interface DeviceCodeResponse {
  device_code?: string;
  user_code?: string;
  verification_url?: string;
  expires_in?: number;
  interval?: number;
  error?: string;
}

interface TokenResponse {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
  error?: string;
}

function abortError(): DOMException {
  return new DOMException("Aborted", "AbortError");
}

function wait(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) return Promise.reject(abortError());
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(abortError());
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

function stringField(source: Record<string, unknown>, ...keys: string[]): string | undefined {
  for (const key of keys) {
    const value = source[key];
    if (typeof value === "string" && value) return value;
  }
  return undefined;
}

function numberField(source: Record<string, unknown>, ...keys: string[]): number | undefined {
  for (const key of keys) {
    const value = source[key];
    const parsed = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
    if (Number.isFinite(parsed)) return parsed;
  }
  return undefined;
}

function readBody(text: string): Record<string, unknown> | null {
  const trimmed = text.trim();
  if (!trimmed) return null;
  try {
    const parsed = JSON.parse(trimmed) as unknown;
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : null;
  } catch {
    // A form body is what the token endpoint sends when it is not speaking JSON.
    const params = new URLSearchParams(trimmed);
    if (!params.has("access_token") && !params.has("error")) return null;
    return Object.fromEntries(params.entries());
  }
}

async function postJson<T>(url: string, body: unknown, signal?: AbortSignal): Promise<T | null> {
  let response: Response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal,
    });
  } catch (error) {
    if (signal?.aborted || (error instanceof DOMException && error.name === "AbortError")) {
      throw error;
    }
    return null;
  }
  const parsed = readBody(await response.text().catch(() => ""));
  return parsed as T | null;
}

interface PendingGrant {
  deviceCode: string;
  userCode: string;
  verificationUrl: string;
  /** Epoch ms. */
  expiresAt: number;
  intervalMs: number;
}

export interface YoutubeSignInState {
  running: boolean;
  prompt: DeviceCodePrompt | null;
  failure: YoutubeSignInFailure | null;
}

const signInListeners = new Set<() => void>();
let signInState: YoutubeSignInState = { running: false, prompt: null, failure: null };
let signInTask: Promise<void> | null = null;
let signInAbort: AbortController | null = null;

function publishSignIn(next: YoutubeSignInState): void {
  if (
    next.running === signInState.running &&
    next.prompt === signInState.prompt &&
    next.failure === signInState.failure
  ) {
    return;
  }
  signInState = next;
  signInListeners.forEach((listener) => listener());
}

export function subscribeToYoutubeSignIn(listener: () => void): () => void {
  signInListeners.add(listener);
  return () => signInListeners.delete(listener);
}

export function getYoutubeSignInState(): YoutubeSignInState {
  return signInState;
}

function readPending(): PendingGrant | null {
  if (typeof localStorage === "undefined") return null;
  try {
    const parsed = JSON.parse(localStorage.getItem(PENDING_KEY) ?? "") as Partial<PendingGrant>;
    if (!parsed.deviceCode || !parsed.userCode || !parsed.verificationUrl || !parsed.expiresAt) return null;
    if (parsed.expiresAt <= Date.now()) {
      localStorage.removeItem(PENDING_KEY);
      return null;
    }
    return {
      deviceCode: parsed.deviceCode,
      userCode: parsed.userCode,
      verificationUrl: parsed.verificationUrl,
      expiresAt: parsed.expiresAt,
      intervalMs: Math.max(parsed.intervalMs ?? MIN_POLL_MS, MIN_POLL_MS),
    };
  } catch {
    return null;
  }
}

function writePending(grant: PendingGrant): void {
  try {
    localStorage.setItem(PENDING_KEY, JSON.stringify(grant));
  } catch {
    // the in-memory poll still finishes this session
  }
}

function clearPending(): void {
  try {
    localStorage.removeItem(PENDING_KEY);
  } catch {
    // nothing else holds the code
  }
}

function promptFrom(grant: PendingGrant): DeviceCodePrompt {
  return {
    userCode: grant.userCode,
    verificationUrl: grant.verificationUrl,
    expiresInSeconds: Math.max(0, Math.round((grant.expiresAt - Date.now()) / 1000)),
  };
}

function acceptToken(body: Record<string, unknown>): TokenResponse {
  const nested = body.token ?? body.Token;
  const source =
    nested && typeof nested === "object" ? (nested as Record<string, unknown>) : body;
  return {
    access_token: stringField(source, "access_token", "accessToken"),
    refresh_token: stringField(source, "refresh_token", "refreshToken"),
    expires_in: numberField(source, "expires_in", "expiresIn"),
    error: stringField(body, "error") ?? stringField(source, "error"),
  };
}

async function pollGrant(grant: PendingGrant, signal: AbortSignal, onPrompt: SignInHandlers["onPrompt"]): Promise<void> {
  const prompt = promptFrom(grant);
  publishSignIn({ running: true, prompt, failure: null });
  writePending(grant);
  onPrompt(prompt);

  let intervalMs = grant.intervalMs;
  try {
    while (Date.now() < grant.expiresAt) {
      const body = await postJson<Record<string, unknown>>(
        TOKEN_URL,
        {
          client_id: TV_CLIENT.client_id,
          client_secret: TV_CLIENT.client_secret,
          code: grant.deviceCode,
          grant_type: DEVICE_GRANT,
        },
        signal,
      );
      // A dropped response is a network hiccup. The approval is still valid,
      // so losing one poll must not throw the sign-in away.
      if (!body) {
        await wait(intervalMs, signal);
        continue;
      }
      const token = acceptToken(body);

      if (token.access_token) {
        if (!token.refresh_token) throw new YoutubeSignInError("incomplete");
        clearPending();
        store({
          access_token: token.access_token,
          refresh_token: token.refresh_token,
          expiry_date: new Date(Date.now() + (token.expires_in ?? 3600) * 1000).toISOString(),
          client: TV_CLIENT,
        });
        publishSignIn({ running: false, prompt: null, failure: null });
        log("green", "youtube", "signed in to YouTube Music");
        return;
      }

      if (token.error === "slow_down") intervalMs += MIN_POLL_MS;
      if (token.error === "authorization_pending" || token.error === "slow_down") {
        await wait(intervalMs, signal);
        continue;
      }
      if (token.error === "access_denied") throw new YoutubeSignInError("denied");
      if (token.error === "expired_token") throw new YoutubeSignInError("expired");
      throw new YoutubeSignInError("unavailable");
    }
    throw new YoutubeSignInError("expired");
  } catch (error) {
    clearPending();
    if (signal.aborted || (error instanceof DOMException && error.name === "AbortError")) {
      publishSignIn({ running: false, prompt: null, failure: null });
      throw error;
    }
    const failure = error instanceof YoutubeSignInError ? error.failure : "unavailable";
    publishSignIn({ running: false, prompt: null, failure });
    throw error instanceof YoutubeSignInError ? error : new YoutubeSignInError("unavailable");
  }
}

function track(task: Promise<void>, controller: AbortController): Promise<void> {
  signInAbort = controller;
  signInTask = task.finally(() => {
    if (signInAbort === controller) signInAbort = null;
    signInTask = null;
  });
  return signInTask;
}

function beginPolling(grant: PendingGrant, onPrompt: SignInHandlers["onPrompt"]): Promise<void> {
  if (signInTask) return signInTask;
  const controller = new AbortController();
  return track(pollGrant(grant, controller.signal, onPrompt), controller);
}

export async function signInToYoutube({ onPrompt }: SignInHandlers): Promise<void> {
  if (signInTask) {
    if (signInState.prompt) onPrompt(signInState.prompt);
    return signInTask;
  }

  const controller = new AbortController();
  publishSignIn({ running: true, prompt: null, failure: null });
  const task = (async () => {
    const device = await postJson<DeviceCodeResponse>(
      CODE_URL,
      {
        client_id: TV_CLIENT.client_id,
        scope: "http://gdata.youtube.com https://www.googleapis.com/auth/youtube-paid-content",
        device_id: crypto.randomUUID(),
        device_model: "ytlr::",
      },
      controller.signal,
    );
    if (!device?.device_code || !device.user_code || !device.verification_url) {
      throw new YoutubeSignInError("unavailable");
    }
    await pollGrant(
      {
        deviceCode: device.device_code,
        userCode: device.user_code,
        verificationUrl: device.verification_url,
        expiresAt: Date.now() + (device.expires_in ?? 1800) * 1000,
        intervalMs: Math.max((device.interval ?? 5) * 1000, MIN_POLL_MS),
      },
      controller.signal,
      onPrompt,
    );
  })().catch((error) => {
    if (controller.signal.aborted) {
      publishSignIn({ running: false, prompt: null, failure: null });
      throw error;
    }
    if (error instanceof YoutubeSignInError && signInState.failure === error.failure) throw error;
    const failure = error instanceof YoutubeSignInError ? error.failure : "unavailable";
    publishSignIn({ running: false, prompt: null, failure });
    throw error instanceof YoutubeSignInError ? error : new YoutubeSignInError("unavailable");
  });
  return track(task, controller);
}

/** Continues a sign-in that was still waiting when the window was closed or reloaded. */
export function resumePendingYoutubeSignIn(): void {
  if (signInTask || isSignedInToYoutube()) return;
  const pending = readPending();
  if (!pending) return;
  void beginPolling(pending, () => undefined).catch(() => undefined);
}

export function cancelYoutubeSignIn(): void {
  signInAbort?.abort();
}

export async function signOutOfYoutube(): Promise<void> {
  cancelYoutubeSignIn();
  clearPending();
  const current = credentials;
  store(null);
  if (!current) return;
  try {
    await fetch(`${REVOKE_URL}?token=${encodeURIComponent(current.access_token)}`, { method: "POST" });
  } catch {
    // the local session is already gone; a failed revoke only leaves it live on Google's side
  }
}

resumePendingYoutubeSignIn();
