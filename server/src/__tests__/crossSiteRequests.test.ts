import { Future, Result } from "@bloodyowl/boxed";
import fastify, { type FastifyInstance } from "fastify";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";

const { refreshAccessToken } = vi.hoisted(() => ({ refreshAccessToken: vi.fn() }));

vi.mock("../api/oauth2", async importOriginal => ({
  ...(await importOriginal<typeof import("../api/oauth2")>()),
  refreshAccessToken,
}));

// The dev server boots Vite and the flags client polls Tggl: neither is needed here
vi.mock("../client/devServer", () => ({ startDevServer: async () => {} }));
vi.mock("../utils/flags", () => ({ evaluateFlags: vi.fn() }));

const BANKING_HOST = "banking.swan.local:8080";

// What a cross-site `<form enctype="text/plain">` sends: `name=value`, the `=` hidden in `variables`
const FORM_BODY = '{"query":"mutation { x }","variables":{"x":"="}}';

/** Stands in for the GraphQL APIs: answers every POST and counts the requests it gets */
let upstream: FastifyInstance;
let upstreamCalls = 0;

beforeAll(async () => {
  upstream = fastify();
  upstream.addContentTypeParser("*", { parseAs: "string" }, (_request, body, done) =>
    done(null, body),
  );
  upstream.post("/*", async () => {
    upstreamCalls++;
    return { data: {} };
  });
  await upstream.listen({ port: 0, host: "127.0.0.1" });
});

afterAll(async () => {
  await upstream.close();
});

let app: FastifyInstance;

beforeEach(async () => {
  const address = upstream.server.address();
  const upstreamUrl = `http://127.0.0.1:${typeof address === "object" ? address?.port : ""}`;
  upstreamCalls = 0;

  vi.stubEnv("NODE_ENV", "test");
  vi.stubEnv("LOG_LEVEL", "silent");
  vi.stubEnv("PARTNER_API_URL", `${upstreamUrl}/partner`);
  vi.stubEnv("PARTNER_ADMIN_API_URL", `${upstreamUrl}/partner-admin`);
  vi.stubEnv("UNAUTHENTICATED_API_URL", `${upstreamUrl}/unauthenticated`);
  vi.stubEnv("OAUTH_SERVER_URL", "http://oauth.test");
  vi.stubEnv("OAUTH_CLIENT_ID", "SANDBOX_test");
  vi.stubEnv("OAUTH_CLIENT_SECRET", "secret");
  vi.stubEnv("TGGL_SERVER_KEY", "tggl");
  vi.stubEnv("COOKIE_KEY", "ab".repeat(32));
  vi.stubEnv("IDENTITY_URL", "https://identity.swan.local:8080");
  vi.stubEnv("BANKING_URL", `https://${BANKING_HOST}`);
  vi.stubEnv("ONBOARDING_URL", "https://onboarding.swan.local:8080");
  vi.stubEnv("PAYMENT_URL", "https://payment.swan.local:8080");

  vi.resetModules();
  const { start } = await import("../app.js");
  ({ app } = await start({ invitationMode: "LINK" }));
});

afterEach(async () => {
  await app.close();
  vi.unstubAllEnvs();
  refreshAccessToken.mockReset();
});

const post = (url: string, contentType: string) =>
  app.inject({
    method: "POST",
    url,
    headers: { host: BANKING_HOST, "content-type": contentType },
    payload: FORM_BODY,
  });

describe.each(["/api/partner", "/api/partner-admin", "/api/unauthenticated"])("POST %s", url => {
  test.each([
    "text/plain",
    "text/plain;charset=UTF-8",
    "application/x-www-form-urlencoded",
    "multipart/form-data; boundary=x",
  ])("answers 415 to a %s body, without calling the API", async contentType => {
    const response = await post(url, contentType);

    expect(response.statusCode).toBe(415);
    expect(upstreamCalls).toBe(0);
  });

  test("forwards a JSON body", async () => {
    const response = await post(url, "application/json; charset=utf-8");

    expect(response.statusCode).toBe(200);
    expect(upstreamCalls).toBe(1);
  });
});

test("the session cookie is SameSite=Lax", async () => {
  app.get("/test/session", (request, reply) => {
    request.session.set("accessToken", "access");
    return reply.send();
  });

  const response = await app.inject({
    method: "GET",
    url: "/test/session",
    headers: { host: BANKING_HOST },
  });

  expect(String(response.headers["set-cookie"])).toMatch(/^swan_session_id=.*; SameSite=Lax/);
});

// The `/api/projects/:projectId/*` proxies of `index.swan.ts` (not booted here) use the same flag
test("any route flagged requireJson answers 415 to a non-JSON body", async () => {
  app.post("/api/test/json-only", { config: { requireJson: true } }, (_request, reply) =>
    reply.send({ ok: true }),
  );

  expect((await post("/api/test/json-only", "text/plain")).statusCode).toBe(415);
  expect((await post("/api/test/json-only", "application/json")).statusCode).toBe(200);
});

test("a refused request doesn't refresh the session tokens", async () => {
  refreshAccessToken.mockReturnValue(
    Future.value(
      Result.Ok({ accessToken: "new-access", refreshToken: "new-refresh", expiresAt: 1 }),
    ),
  );

  // Stores a session whose access token is expired, so `/api/*` calls try to refresh it
  app.get("/test/expired-session", (request, reply) => {
    request.session.set("accessToken", "access");
    request.session.set("refreshToken", "refresh");
    request.session.set("expiresAt", 0);
    return reply.send();
  });
  const session = await app.inject({
    method: "GET",
    url: "/test/expired-session",
    headers: { host: BANKING_HOST },
  });
  const cookie = String(session.headers["set-cookie"]).split(";")[0] ?? "";

  const postWithSession = (contentType: string) =>
    app.inject({
      method: "POST",
      url: "/api/partner",
      headers: { host: BANKING_HOST, cookie, "content-type": contentType },
      payload: FORM_BODY,
    });

  const refused = await postWithSession("text/plain");
  expect(refused.statusCode).toBe(415);
  expect(refused.headers["set-cookie"]).toBeUndefined();
  expect(refreshAccessToken).not.toHaveBeenCalled();

  // Same session with a JSON body: the refresh runs, so the assertions above are meaningful
  const allowed = await postWithSession("application/json");
  expect(allowed.statusCode).toBe(200);
  expect(refreshAccessToken).toHaveBeenCalledOnce();
});
