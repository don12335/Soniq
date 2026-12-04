import { log } from "@/shared/utils/logger";

/**
 * YouTube Music sign-in through the TV device-code flow: Soniq shows a short
 * code, the account is approved on another screen, and what comes back is an
 * OAuth token pair. The token then rides along on every InnerTube request, which
 * is what makes the personal home feed, the account's library and
 * account-restricted tracks reachable.
 */

const STORAGE_KEY = "soniq_youtube_oauth_v1";
const TOKEN_URL = "https://www.youtube.com/o/oauth2/token";
const REVOKE_URL = "https://www.youtube.com/o/oauth2/revoke";
const REFRESH_MARGIN_MS = 5 * 60 * 1000;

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

export interface SignInHandlers {
  onPrompt: (prompt: DeviceCodePrompt) => void;
  signal?: AbortSignal;
}

export async function signInToYoutube({ onPrompt, signal }: SignInHandlers): Promise<void> {
  // Imported here so the OAuth client only loads when someone signs in.
  const { Innertube } = await import("youtubei.js/web");
  const innertube = await Innertube.create({
    retrieve_player: false,
    generate_session_locally: true,
    enable_session_cache: false,
    fetch: (input, init) => fetch(input, init),
  });

  innertube.session.on("auth-pending", (data) => {
    onPrompt({
      userCode: data.user_code,
      verificationUrl: data.verification_url,
      expiresInSeconds: data.expires_in,
    });
  });

  const aborted = new Promise<never>((_, reject) => {
    if (!signal) return;
    if (signal.aborted) reject(new DOMException("Aborted", "AbortError"));
    signal.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")), {
      once: true,
    });
  });

  await Promise.race([innertube.session.signIn(), ...(signal ? [aborted] : [])]);

  const tokens = innertube.session.oauth.oauth2_tokens;
  const client = innertube.session.oauth.client_id;
  if (!tokens?.access_token || !tokens.refresh_token || !client) {
    throw new Error("YouTube returned an incomplete token pair.");
  }

  store({
    access_token: tokens.access_token,
    refresh_token: tokens.refresh_token,
    expiry_date: tokens.expiry_date,
    client,
  });
  log("green", "youtube", "signed in to YouTube Music");
}

export async function signOutOfYoutube(): Promise<void> {
  const current = credentials;
  store(null);
  if (!current) return;
  try {
    await fetch(`${REVOKE_URL}?token=${encodeURIComponent(current.access_token)}`, { method: "POST" });
  } catch {
    // the local session is already gone; a failed revoke only leaves it live on Google's side
  }
}
