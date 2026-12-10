import { InvalidGraphQLResponseError } from "@bloodyowl/graphql-client";
import { BadStatusError, EmptyResponseError, NetworkError, TimeoutError } from "@bloodyowl/request";
import { GraphQLError } from "graphql";
import { describe, expect, it, vi } from "vitest";
import { logClientError } from "../clientErrorLog";

const url = "/api/projects/6c4996cc-7094-4c41-985f-83fb4b981339/partner";
const context = { source: "GraphQL.Client", requestId: "req-abc12345" };

type Level = "info" | "warn" | "error";

const expectLoggedOnce = (error: unknown, level: Level, ...args: unknown[]) => {
  const log = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
  logClientError(error, context, log);

  for (const other of ["info", "warn", "error"] as const) {
    if (other === level) {
      expect(log[other]).toHaveBeenCalledOnce();
      expect(log[other]).toHaveBeenCalledWith(...args);
    } else {
      expect(log[other]).not.toHaveBeenCalled();
    }
  }
};

describe("logClientError", () => {
  it("logs a network error as info", () => {
    expectLoggedOnce(new NetworkError(url), "info", "Network error occurred", context);
  });

  it("logs a timeout as info", () => {
    expectLoggedOnce(new TimeoutError(url, 30_000), "info", "Request timed out", context);
  });

  it("logs an empty response as a warning", () => {
    expectLoggedOnce(new EmptyResponseError(url), "warn", "Empty response error occurred", context);
  });

  it.each([404, 409, 499])("logs a %i status as info, with the status", status => {
    expectLoggedOnce(
      new BadStatusError(url, status),
      "info",
      `Bad status error occurred with status ${status}`,
      context,
    );
  });

  it.each([400, 403, 429, 500, 503])("logs a %i status as an error", status => {
    const error = new BadStatusError(url, status);
    expectLoggedOnce(error, "error", error, context);
  });

  it.each([
    ["a GraphQL error", new GraphQLError("Unexpected error.")],
    ["an invalid response", new InvalidGraphQLResponseError({})],
  ])("logs %s as an error", (_, error) => {
    expectLoggedOnce(error, "error", error, context);
  });
});
