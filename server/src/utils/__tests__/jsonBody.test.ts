import { describe, expect, test } from "vitest";
import { isJsonContentType } from "../jsonBody";

describe("isJsonContentType", () => {
  test.each([
    "application/json",
    "application/json; charset=utf-8",
    "Application/JSON;charset=UTF-8",
    " application/json ",
  ])("accepts %j", contentType => {
    expect(isJsonContentType(contentType)).toBe(true);
  });

  test.each([
    undefined,
    "",
    "text/plain",
    "text/plain;charset=UTF-8",
    "application/x-www-form-urlencoded",
    "multipart/form-data; boundary=x",
    "application/jsonp",
    "text/plain; application/json",
  ])("refuses %j", contentType => {
    expect(isJsonContentType(contentType)).toBe(false);
  });
});
