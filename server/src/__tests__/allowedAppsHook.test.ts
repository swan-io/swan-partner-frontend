import { Future, Result } from "@bloodyowl/boxed";
import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const { refreshAccessToken } = vi.hoisted(() => ({ refreshAccessToken: vi.fn() }));

vi.mock("../api/oauth2", async importOriginal => ({
  ...(await importOriginal<typeof import("../api/oauth2")>()),
  refreshAccessToken,
}));

// The dev server boots Vite and the flags client polls Tggl: neither is needed here
vi.mock("../client/devServer", () => ({ startDevServer: async () => {} }));
vi.mock("../utils/flags", () => ({ evaluateFlags: vi.fn() }));

const HOSTS = {
  banking: "banking.swan.local:8080",
  onboarding: "onboarding.swan.local:8080",
  payment: "payment.swan.local:8080",
  unknown: "unknown.swan.local:8080",
};

const REACHED = 204;

const setEnv = (urls: { BANKING_URL: string; ONBOARDING_URL: string; PAYMENT_URL: string }) => {
  vi.stubEnv("NODE_ENV", "test");
  vi.stubEnv("LOG_LEVEL", "silent");
  vi.stubEnv("PARTNER_API_URL", "http://partner.test/graphql");
  vi.stubEnv("PARTNER_ADMIN_API_URL", "http://partner-admin.test/graphql");
  vi.stubEnv("UNAUTHENTICATED_API_URL", "http://unauthenticated.test/graphql");
  vi.stubEnv("OAUTH_SERVER_URL", "http://oauth.test");
  vi.stubEnv("OAUTH_CLIENT_ID", "SANDBOX_test");
  vi.stubEnv("OAUTH_CLIENT_SECRET", "secret");
  vi.stubEnv("TGGL_SERVER_KEY", "tggl");
  vi.stubEnv("COOKIE_KEY", "ab".repeat(32));
  vi.stubEnv("IDENTITY_URL", "https://identity.swan.local:8080");
  vi.stubEnv("BANKING_URL", urls.BANKING_URL);
  vi.stubEnv("ONBOARDING_URL", urls.ONBOARDING_URL);
  vi.stubEnv("PAYMENT_URL", urls.PAYMENT_URL);
};

/**
 * Boots the real server, then adds a last `onRequest` hook that answers 204: a request that
 * gets it went through every app hook and would reach the route handler. Requests matching no
 * route (`is404`) are left alone, so a refused route and an unknown route both stay 404.
 */
const startApp = async () => {
  vi.resetModules();
  const { start } = await import("../app.js");
  const { app } = await start({ invitationMode: "LINK" });

  // Stores a session whose access token is expired, so `/api/*` calls try to refresh it
  app.get("/test/expired-session", (request, reply) => {
    request.session.set("accessToken", "access");
    request.session.set("refreshToken", "refresh");
    request.session.set("expiresAt", 0);
    return reply.send();
  });

  app.addHook("onRequest", (request, reply, done) => {
    if (request.is404 || request.url === "/test/expired-session") {
      done();
      return;
    }
    void reply.code(REACHED).send();
  });

  return app;
};

// POSTs send JSON, as the apps do: the GraphQL proxies refuse any other body
const JSON_HEADERS = { "content-type": "application/json" };

const call = (app: FastifyInstance, method: "GET" | "POST", url: string, host: string) =>
  app.inject({ method, url, headers: { host, ...(method === "POST" ? JSON_HEADERS : {}) } });

afterEach(() => {
  vi.unstubAllEnvs();
  refreshAccessToken.mockReset();
});

describe("with one hostname per app", () => {
  let app: FastifyInstance;

  beforeEach(async () => {
    setEnv({
      BANKING_URL: `https://${HOSTS.banking}`,
      ONBOARDING_URL: `https://${HOSTS.onboarding}`,
      PAYMENT_URL: `https://${HOSTS.payment}`,
    });
    app = await startApp();
  });

  afterEach(async () => {
    await app.close();
  });

  // Pins the `allowedApps` of every restricted route in `app.ts` (the `index.swan.ts` ones aren't
  // booted here): a wrong entry breaks login, onboarding or payment for everyone
  test.each([
    ["POST", "/api/ping", ["banking"]],
    ["POST", "/api/unauthenticated", ["banking", "payment"]],
    ["POST", "/api/partner", ["banking", "onboarding"]],
    ["POST", "/api/partner-admin", ["banking"]],
    ["GET", "/onboarding/individual/start", ["onboarding"]],
    ["GET", "/onboarding/company/start", ["onboarding"]],
    ["GET", "/api/invitation/membership-id", ["banking"]],
    ["POST", "/api/invitation/membership-id/send", ["banking"]],
    ["GET", "/auth/login", ["banking"]],
    ["GET", "/auth/callback", ["banking"]],
    ["POST", "/auth/logout", ["banking"]],
  ] as const)("%s %s is served on %j only", async (method, url, allowedApps) => {
    for (const appName of ["banking", "onboarding", "payment", "unknown"] as const) {
      const response = await call(app, method, url, HOSTS[appName]);
      const expected = (allowedApps as readonly string[]).includes(appName) ? REACHED : 404;
      expect({ appName, status: response.statusCode }).toEqual({ appName, status: expected });
    }
  });

  test.each([
    ["GET", "/api/flags"],
    ["GET", "/health"],
  ] as const)("%s %s has no restriction", async (method, url) => {
    for (const host of Object.values(HOSTS)) {
      const response = await call(app, method, url, host);
      expect({ host, status: response.statusCode }).toEqual({ host, status: REACHED });
    }
  });

  test("a refused request doesn't refresh the session tokens", async () => {
    refreshAccessToken.mockReturnValue(
      Future.value(
        Result.Ok({ accessToken: "new-access", refreshToken: "new-refresh", expiresAt: 1 }),
      ),
    );

    const session = await call(app, "GET", "/test/expired-session", HOSTS.banking);
    const cookie = String(session.headers["set-cookie"]).split(";")[0] ?? "";

    const refused = await app.inject({
      method: "POST",
      url: "/api/partner",
      headers: { host: HOSTS.payment, cookie, ...JSON_HEADERS },
    });
    expect(refused.statusCode).toBe(404);
    expect(refreshAccessToken).not.toHaveBeenCalled();

    // Same session on an allowed host: the refresh runs, so the assertion above is meaningful
    const allowed = await app.inject({
      method: "POST",
      url: "/api/partner",
      headers: { host: HOSTS.banking, cookie, ...JSON_HEADERS },
    });
    expect(allowed.statusCode).toBe(REACHED);
    expect(refreshAccessToken).toHaveBeenCalledOnce();
  });
});

describe("with apps sharing a hostname", () => {
  test("serves every route on every host", async () => {
    // Same hostname on two ports: outside production, two apps on the exact same host would
    // register their static files twice
    setEnv({
      BANKING_URL: "https://swan.local:8080",
      ONBOARDING_URL: "https://swan.local:8081",
      PAYMENT_URL: `https://${HOSTS.payment}`,
    });
    const app = await startApp();

    try {
      for (const host of ["swan.local:8080", HOSTS.payment, HOSTS.unknown]) {
        const partnerAdmin = await call(app, "POST", "/api/partner-admin", host);
        const onboardingStart = await call(app, "GET", "/onboarding/company/start", host);
        expect({ host, partnerAdmin: partnerAdmin.statusCode }).toEqual({
          host,
          partnerAdmin: REACHED,
        });
        expect({ host, onboardingStart: onboardingStart.statusCode }).toEqual({
          host,
          onboardingStart: REACHED,
        });
      }
    } finally {
      await app.close();
    }
  });
});
