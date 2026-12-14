import { describe, expect, test } from "vitest";
import { isRouteAllowedForApp } from "../allowedApps";

describe("isRouteAllowedForApp", () => {
  test("allows every app when the route has no restriction", () => {
    expect(isRouteAllowedForApp(undefined, "payment")).toBe(true);
    expect(isRouteAllowedForApp(undefined, undefined)).toBe(true);
  });

  test("allows an app listed by the route", () => {
    expect(isRouteAllowedForApp(["banking", "onboarding"], "onboarding")).toBe(true);
  });

  test("refuses an app not listed by the route", () => {
    expect(isRouteAllowedForApp(["banking"], "onboarding")).toBe(false);
    expect(isRouteAllowedForApp(["banking", "onboarding"], "payment")).toBe(false);
  });

  test("refuses an unknown host on a restricted route", () => {
    expect(isRouteAllowedForApp(["banking"], undefined)).toBe(false);
  });

  test("refuses every app when the route allows none", () => {
    expect(isRouteAllowedForApp([], "banking")).toBe(false);
  });
});
