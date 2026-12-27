import { createHmac } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { mockWarn, mockInfo, mockError } = vi.hoisted(() => ({
  mockWarn: vi.fn(),
  mockInfo: vi.fn(),
  mockError: vi.fn(),
}));

vi.mock("@/lib/fq-logger", () => ({
  getLogger: vi.fn(async () => ({
    warn: mockWarn,
    info: mockInfo,
    error: mockError,
  })),
}));

import { POST } from "./route";

const TEST_SECRET = "test-sentry-webhook-secret";
const TEST_SLACK_URL = "https://hooks.slack.com/services/T000/B000/XXXX";

const signBody = (body: string, secret = TEST_SECRET) =>
  createHmac("sha256", secret).update(body, "utf8").digest("hex");

const sampleAlertPayload = {
  data: {
    event: {
      title: "TypeError: Cannot read properties of undefined",
      culprit: "app/[locale]/pages/[pageId]/page.tsx",
      level: "error",
      web_url: "https://sentry.io/organizations/furqan/issues/123/",
    },
    triggered_rule: "Production errors",
  },
};

const makeRequest = (
  body: string,
  headers: Record<string, string | undefined>,
) => {
  const reqHeaders = new Headers({ "content-type": "application/json" });
  for (const [key, value] of Object.entries(headers)) {
    if (value !== undefined) reqHeaders.set(key, value);
  }
  return new Request("https://furqan.example/api/webhooks/sentry", {
    method: "POST",
    headers: reqHeaders,
    body,
  });
};

const restoreEnv = (key: string, value: string | undefined) => {
  if (value === undefined) {
    delete process.env[key];
  } else {
    process.env[key] = value;
  }
};

describe("POST /api/webhooks/sentry", () => {
  const originalSecret = process.env.SENTRY_WEBHOOK_SECRET;
  const originalSlackUrl = process.env.SLACK_WEBHOOK_URL;
  const mockFetch = vi.fn<typeof fetch>();

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.SENTRY_WEBHOOK_SECRET = TEST_SECRET;
    process.env.SLACK_WEBHOOK_URL = TEST_SLACK_URL;
    vi.stubGlobal("fetch", mockFetch);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    restoreEnv("SENTRY_WEBHOOK_SECRET", originalSecret);
    restoreEnv("SLACK_WEBHOOK_URL", originalSlackUrl);
  });

  it("rejects missing or invalid signature with 401 before doing any work", async () => {
    const rawBody = JSON.stringify(sampleAlertPayload);

    const missingSigRes = await POST(
      makeRequest(rawBody, { "sentry-hook-resource": "event_alert" }),
    );
    expect(missingSigRes.status).toBe(200);
    expect(await missingSigRes.json()).toMatchObject({
      success: false,
      code: 401,
      message: "Invalid signature",
    });

    const badSigRes = await POST(
      makeRequest(rawBody, {
        "sentry-hook-resource": "event_alert",
        "sentry-hook-signature": signBody(rawBody, "wrong-secret"),
      }),
    );
    expect(badSigRes.status).toBe(200);
    expect(await badSigRes.json()).toMatchObject({
      success: false,
      code: 401,
      message: "Invalid signature",
    });
    expect(mockFetch).not.toHaveBeenCalled();
    expect(mockWarn).toHaveBeenCalledTimes(2);
    expect(mockError).not.toHaveBeenCalled();
  });

  it("acknowledges non-event_alert resources with 200 and drops them", async () => {
    const rawBody = JSON.stringify({ action: "created" });

    const res = await POST(
      makeRequest(rawBody, {
        "sentry-hook-resource": "installation",
        "sentry-hook-signature": signBody(rawBody),
      }),
    );

    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      success: true,
      data: { relayed: false },
    });
    expect(mockFetch).not.toHaveBeenCalled();
    expect(mockInfo).toHaveBeenCalledWith("webhooks.sentry.dropped", {
      resource: "installation",
    });
  });

  it("relays event_alert payloads to Slack with Block Kit formatting", async () => {
    const rawBody = JSON.stringify(sampleAlertPayload);
    mockFetch.mockResolvedValueOnce(new Response("ok", { status: 200 }));

    const res = await POST(
      makeRequest(rawBody, {
        "sentry-hook-resource": "event_alert",
        "sentry-hook-signature": signBody(rawBody),
      }),
    );

    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      success: true,
      data: { relayed: true },
    });

    expect(mockFetch).toHaveBeenCalledTimes(1);
    const [url, init] = mockFetch.mock.calls[0];
    expect(url).toBe(TEST_SLACK_URL);
    expect(init?.method).toBe("POST");

    const parsedBody = JSON.parse(String(init?.body)) as {
      blocks: Array<{ type: string; text?: { text: string }; elements?: Array<{ text: string }> }>;
    };
    expect(parsedBody.blocks).toHaveLength(3);
    expect(parsedBody.blocks[0].text?.text).toContain(sampleAlertPayload.data.event.title);
    expect(parsedBody.blocks[1].elements?.[0].text).toBe(
      "app/[locale]/pages/[pageId]/page.tsx · Production errors",
    );
    expect(parsedBody.blocks[2].text?.text).toContain(sampleAlertPayload.data.event.web_url);
    expect(mockInfo).toHaveBeenCalledWith("webhooks.sentry.relayed", {
      triggeredRule: "Production errors",
    });
  });

  it("throws when Slack responds non-2xx without calling logger.error()", async () => {
    const rawBody = JSON.stringify(sampleAlertPayload);
    mockFetch.mockResolvedValueOnce(new Response("rate limited", { status: 500 }));

    await expect(
      POST(
        makeRequest(rawBody, {
          "sentry-hook-resource": "event_alert",
          "sentry-hook-signature": signBody(rawBody),
        }),
      ),
    ).rejects.toThrow("Slack webhook post failed with status 500");

    expect(mockError).not.toHaveBeenCalled();
  });
});
