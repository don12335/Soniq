import { postInnertube } from "./innertubeClient";
import { TV_PROFILE } from "./playbackProfiles";
import { isSignedInToYoutube, subscribeToYoutubeAuth } from "./youtubeAuth";

export interface YoutubeAccountProfile {
  name: string;
  email?: string;
  handle?: string;
  photoUrl?: string;
}

let cached: YoutubeAccountProfile | null = null;
let loadedForSignIn = false;
const listeners = new Set<() => void>();

function textOf(value: unknown): string {
  if (typeof value === "string") return value.trim();
  if (!value || typeof value !== "object") return "";
  const record = value as { simpleText?: unknown; runs?: { text?: unknown }[] };
  if (typeof record.simpleText === "string") return record.simpleText.trim();
  if (Array.isArray(record.runs)) {
    return record.runs.map((run) => (typeof run.text === "string" ? run.text : "")).join("").trim();
  }
  return "";
}

function photoOf(value: unknown): string | undefined {
  const record = value && typeof value === "object" ? value as { thumbnails?: { url?: unknown; width?: unknown }[] } : null;
  const thumbs = record?.thumbnails?.filter((item) => typeof item.url === "string") ?? [];
  const best = [...thumbs].sort((a, b) => Number(b.width ?? 0) - Number(a.width ?? 0))[0];
  const url = typeof best?.url === "string" ? best.url : "";
  if (!url) return undefined;
  return url.startsWith("//") ? `https:${url}` : url;
}

function collect(node: unknown, found: YoutubeAccountProfile[]): void {
  if (!node || typeof node !== "object") return;
  if (Array.isArray(node)) {
    node.forEach((item) => collect(item, found));
    return;
  }
  const record = node as Record<string, unknown>;
  const name = textOf(record.accountName);
  if (name) {
    const email = textOf(record.accountByline);
    const handle = textOf(record.channelHandle);
    const photoUrl = photoOf(record.accountPhoto);
    found.push({
      name,
      ...(email ? { email } : {}),
      ...(handle ? { handle } : {}),
      ...(photoUrl ? { photoUrl } : {}),
    });
  }
  Object.values(record).forEach((value) => collect(value, found));
}

export function getYoutubeAccountProfile(): YoutubeAccountProfile | null {
  return cached;
}

export function subscribeToYoutubeAccount(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

async function load(): Promise<void> {
  if (!isSignedInToYoutube()) {
    cached = null;
    loadedForSignIn = false;
    listeners.forEach((listener) => listener());
    return;
  }
  if (loadedForSignIn) return;
  loadedForSignIn = true;
  try {
    const body = await postInnertube(
      "account/accounts_list",
      {
        accountReadMask: { returnOwner: true, returnBrandAccounts: true, returnPersonaAccounts: false },
        callCircumstance: "SWITCHING_USERS_FULL",
      },
      { profile: TV_PROFILE, requireAuth: true },
    );
    const found: YoutubeAccountProfile[] = [];
    collect(body, found);
    cached = found[0] ?? null;
  } catch {
    cached = null;
    loadedForSignIn = false;
  }
  listeners.forEach((listener) => listener());
}

if (typeof window !== "undefined") {
  subscribeToYoutubeAuth(() => {
    loadedForSignIn = false;
    void load();
  });
  void load();
}
