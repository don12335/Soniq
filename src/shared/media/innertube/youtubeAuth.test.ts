import { afterEach, describe, expect, it, vi } from "vitest";
import {
  cancelYoutubeSignIn,
  isSignedInToYoutube,
  resumePendingYoutubeSignIn,
  signInToYoutube,
  signOutOfYoutube,
  YoutubeSignInError,
} from "./youtubeAuth";

const CODE_URL = "https://www.youtube.com/o/oauth2/device/code";

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("signInToYoutube", () => {
  afterEach(async () => {
    cancelYoutubeSignIn();
    await signOutOfYoutube();
    localStorage.removeItem("soniq_youtube_oauth_v1");
    localStorage.removeItem("soniq_youtube_oauth_pending_v1");
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("shows the device code and keeps the token once the account approves it", async () => {
    vi.useFakeTimers();
    let polls = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo) => {
        if (String(input) === CODE_URL) {
          return json({
            device_code: "dev",
            user_code: "ABCD-EFGH",
            verification_url: "https://www.google.com/device",
            expires_in: 1800,
            interval: 5,
          });
        }
        // YouTube answers "not yet" with 400, the same status as a hard failure.
        if (polls++ === 0) return json({ error: "authorization_pending" }, 400);
        return json({ access_token: "access", refresh_token: "refresh", expires_in: 3600 });
      }),
    );

    const onPrompt = vi.fn();
    const done = signInToYoutube({ onPrompt });
    await vi.advanceTimersByTimeAsync(5_000);
    await done;

    expect(onPrompt).toHaveBeenCalledWith({
      userCode: "ABCD-EFGH",
      verificationUrl: "https://www.google.com/device",
      expiresInSeconds: 1800,
    });
    expect(isSignedInToYoutube()).toBe(true);
    const stored = JSON.parse(localStorage.getItem("soniq_youtube_oauth_v1") ?? "{}");
    expect(stored.access_token).toBe("access");
    expect(stored.refresh_token).toBe("refresh");
    expect(stored.client.client_id).toContain(".apps.googleusercontent.com");
  });

  it("reports a denied approval instead of the raw server error", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo) => {
        if (String(input) === CODE_URL) {
          return json({
            device_code: "dev",
            user_code: "ABCD-EFGH",
            verification_url: "https://www.google.com/device",
            expires_in: 1800,
            interval: 5,
          });
        }
        return json({ error: "access_denied" }, 400);
      }),
    );

    const error = await signInToYoutube({ onPrompt: () => undefined }).catch((caught) => caught);
    expect(error).toBeInstanceOf(YoutubeSignInError);
    expect(error.failure).toBe("denied");
    expect(isSignedInToYoutube()).toBe(false);
  });

  it("stops polling when the code expires before anyone approves it", async () => {
    vi.useFakeTimers();
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo) => {
        if (String(input) === CODE_URL) {
          return json({
            device_code: "dev",
            user_code: "ABCD-EFGH",
            verification_url: "https://www.google.com/device",
            expires_in: 1,
            interval: 5,
          });
        }
        return json({ error: "authorization_pending" }, 400);
      }),
    );

    const done = signInToYoutube({ onPrompt: () => undefined });
    const failure = done.catch((error) => error);
    await vi.advanceTimersByTimeAsync(5_000);

    const error = await failure;
    expect(error).toBeInstanceOf(YoutubeSignInError);
    expect(error.failure).toBe("expired");
  });

  it("finishes a sign-in that was still waiting when the window closed", async () => {
    vi.useFakeTimers();
    localStorage.setItem(
      "soniq_youtube_oauth_pending_v1",
      JSON.stringify({
        deviceCode: "dev",
        userCode: "ABCD-EFGH",
        verificationUrl: "https://www.google.com/device",
        expiresAt: Date.now() + 60_000,
        intervalMs: 5_000,
      }),
    );
    const fetchMock = vi.fn(async (input: RequestInfo) => {
      expect(String(input)).toBe("https://www.youtube.com/o/oauth2/token");
      return json({ access_token: "access", refresh_token: "refresh", expires_in: 3600 });
    });
    vi.stubGlobal("fetch", fetchMock);

    resumePendingYoutubeSignIn();
    await vi.advanceTimersByTimeAsync(0);

    expect(isSignedInToYoutube()).toBe(true);
    expect(localStorage.getItem("soniq_youtube_oauth_pending_v1")).toBeNull();
  });
});
