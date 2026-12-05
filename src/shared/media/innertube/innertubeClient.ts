import { getClientVisitorData } from "@/shared/api/visitorSession";
import { getYoutubeAccessToken, invalidateYoutubeAccessToken } from "./youtubeAuth";

export type InnertubeEndpoint = "search" | "browse" | "next" | "player" | (string & {});

export interface InnertubeProfile {
  clientName: string;
  clientVersion: string;
  clientIdHeader: string;
  origin: string;
  userAgent?: string;
  includeUserAgentInContext?: boolean;
  extraContext?: Record<string, string | number>;
}

export const WEB_REMIX_PROFILE: InnertubeProfile = {
  clientName: "WEB_REMIX",
  clientVersion: "1.20260911.08.00",
  clientIdHeader: "67",
  origin: "https://music.youtube.com",
};

export const USER_AGENT_HEADER_OVERRIDE = "x-liner-user-agent";

export class InnertubeError extends Error {
  constructor(
    message: string,
    public readonly status: number,
  ) {
    super(message);
    this.name = "InnertubeError";
  }
}

export interface InnertubeRequestOptions {
  profile?: InnertubeProfile;
  signal?: AbortSignal;
  /** A library write. Never repeat it signed out: that would report success and change nothing. */
  requireAuth?: boolean;
}

function buildClientContext(profile: InnertubeProfile, visitorData: string): Record<string, unknown> {
  return {
    clientName: profile.clientName,
    clientVersion: profile.clientVersion,
    hl: "en",
    gl: "US",
    ...(visitorData ? { visitorData } : {}),
    ...(profile.includeUserAgentInContext && profile.userAgent ? { userAgent: profile.userAgent } : {}),
    ...profile.extraContext,
  };
}

function buildHeaders(
  profile: InnertubeProfile,
  visitorData: string,
  accessToken: string | null,
): Record<string, string> {
  return {
    "content-type": "application/json",
    accept: "application/json",
    "x-youtube-client-name": profile.clientIdHeader,
    "x-youtube-client-version": profile.clientVersion,
    "x-origin": profile.origin,
    ...(visitorData ? { "x-goog-visitor-id": visitorData } : {}),
    ...(accessToken ? { authorization: `Bearer ${accessToken}` } : {}),
    ...(profile.userAgent ? { [USER_AGENT_HEADER_OVERRIDE]: profile.userAgent } : {}),
  };
}

export async function postInnertube(
  endpoint: InnertubeEndpoint,
  body: Record<string, unknown>,
  options: InnertubeRequestOptions = {},
): Promise<unknown> {
  const profile = options.profile ?? WEB_REMIX_PROFILE;
  // Catalog reads can proceed while visitor data refreshes. Playback requests
  // keep waiting for it because the player endpoint may require a valid token.
  let visitorWait: ReturnType<typeof setTimeout> | undefined;
  const visitorData = endpoint === "player"
    ? await getClientVisitorData().catch(() => "")
    : await Promise.race([
        getClientVisitorData().catch(() => ""),
        new Promise<string>((resolve) => {
          visitorWait = setTimeout(() => resolve(""), 1800);
        }),
      ]);
  if (visitorWait) clearTimeout(visitorWait);
  const url = `${profile.origin}/youtubei/v1/${endpoint}?prettyPrint=false`;
  const payload = {
    ...body,
    context: {
      client: buildClientContext(profile, visitorData),
      user: { lockedSafetyMode: false },
    },
  };

  const send = async (accessToken: string | null): Promise<Response> => {
    try {
      return await fetch(url, {
        method: "POST",
        headers: buildHeaders(profile, visitorData, accessToken),
        body: JSON.stringify(payload),
        signal: options.signal,
      });
    } catch (error) {
      if (options.signal?.aborted) throw error;
      throw new InnertubeError("YouTube Music is unreachable.", 0);
    }
  };

  const accessToken = await getYoutubeAccessToken();
  if (options.requireAuth && !accessToken) {
    throw new InnertubeError("YouTube Music is not signed in.", 401);
  }
  let response = await send(accessToken);

  if (accessToken && response.status === 401) {
    invalidateYoutubeAccessToken();
    if (options.requireAuth) {
      throw new InnertubeError("YouTube Music rejected the sign-in.", 401);
    }
    // A rejected token must not take the catalog down with it: repeat as a guest,
    // which is how a signed-out install works.
    response = await send(null);
  }

  if (!response.ok) {
    throw new InnertubeError(`YouTube Music ${endpoint} failed with HTTP ${response.status}.`, response.status);
  }

  try {
    return (await response.json()) as unknown;
  } catch {
    throw new InnertubeError(`YouTube Music ${endpoint} returned invalid JSON.`, 502);
  }
}
