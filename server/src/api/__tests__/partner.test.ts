import { Future, Result } from "@bloodyowl/boxed";
import { fastify } from "fastify";
import type { GraphQLError } from "graphql";
import { ClientError } from "graphql-request";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

const { ProjectId } = vi.hoisted(() => ({ ProjectId: vi.fn() }));

vi.mock("../oauth2", async importOriginal => ({
  ...(await importOriginal<typeof import("../oauth2")>()),
  getClientAccessToken: () => Future.value(Result.Ok("client-token")),
}));

vi.mock("../../graphql/partner", async importOriginal => ({
  ...(await importOriginal<typeof import("../../graphql/partner")>()),
  getSdk: () => ({ ProjectId }),
}));

beforeEach(() => {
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
  vi.stubEnv("BANKING_URL", "https://banking.swan.local:8080");
  vi.stubEnv("ONBOARDING_URL", "https://onboarding.swan.local:8080");
  vi.stubEnv("PAYMENT_URL", "https://payment.swan.local:8080");
  // getProjectId caches its result at module level
  vi.resetModules();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  ProjectId.mockReset();
});

const graphqlError = (message: string) => {
  const errors = [{ message, extensions: { code: "Forbidden" } } as unknown as GraphQLError];
  return new ClientError(
    {
      data: null,
      errors,
      status: 200,
      headers: new Headers(),
      body: JSON.stringify({ data: null, errors }),
    },
    { query: "query ProjectId { projectInfo { id } }" },
  );
};

const createLogger = () => {
  const lines: string[] = [];
  const { log } = fastify({
    logger: { level: "info", stream: { write: (line: string) => void lines.push(line) } },
  });
  return { log, lines };
};

test("getProjectId logs a failure as one JSON error line through the given logger", async () => {
  ProjectId.mockRejectedValue(new Error("socket hang up"));
  const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
  const { getProjectId } = await import("../partner.js");
  const { log, lines } = createLogger();

  const result = await getProjectId(log);

  expect(result.isError()).toBe(true);
  expect(consoleError).not.toHaveBeenCalled();
  expect(lines).toHaveLength(1);

  expect(JSON.parse(lines[0] ?? "")).toMatchObject({
    level: 50,
    msg: "Failed to get project ID",
    err: {
      type: "ServerError",
      message: "Server error",
      tag: "ServerError",
      stack: expect.any(String),
      payload: { message: "socket hang up" },
    },
  });
});

test("getProjectId logs nothing when the project ID is fetched", async () => {
  ProjectId.mockResolvedValue({ projectInfo: { id: "project-id" } });
  const { getProjectId } = await import("../partner.js");
  const { log, lines } = createLogger();

  const result = await getProjectId(log);

  expect(result).toEqual(Result.Ok("project-id"));
  expect(lines).toHaveLength(0);
});

test("getProjectId caches an unauthenticated context failure and logs it once at info level", async () => {
  ProjectId.mockRejectedValue(graphqlError("Execution in Unauthenticated context forbidden"));
  const { getProjectId } = await import("../partner.js");
  const { log, lines } = createLogger();

  const first = await getProjectId(log);
  const second = await getProjectId(log);

  expect(first.isError()).toBe(true);
  expect(second.isError()).toBe(true);
  expect(ProjectId).toHaveBeenCalledTimes(1);
  expect(lines).toHaveLength(1);
  expect(JSON.parse(lines[0] ?? "")).toMatchObject({
    level: 30,
    msg: "No project ID for these client credentials, serving in Swan mode",
  });
});

test.each([
  ["another GraphQL error", graphqlError("Internal server error")],
  ["another context forbidden error", graphqlError("Execution in User context forbidden")],
  ["a network error", new Error("socket hang up")],
])("getProjectId retries %s and logs each one as an error", async (_, error) => {
  ProjectId.mockRejectedValue(error);
  const { getProjectId } = await import("../partner.js");
  const { log, lines } = createLogger();

  await getProjectId(log);
  await getProjectId(log);

  expect(ProjectId).toHaveBeenCalledTimes(2);
  expect(lines.map(line => JSON.parse(line))).toMatchObject([
    { level: 50, msg: "Failed to get project ID" },
    { level: 50, msg: "Failed to get project ID" },
  ]);
});
