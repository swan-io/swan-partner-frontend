import type { onRequestHookHandler } from "fastify";

/**
 * Tells whether a `content-type` header names JSON (`application/json`, any parameters).
 */
export const isJsonContentType = (contentType: string | undefined): boolean =>
  contentType?.split(";")[0]?.trim().toLowerCase() === "application/json";

/**
 * Answers 415 to a body that isn't JSON on the routes flagged `requireJson` (the GraphQL proxies).
 *
 * A page on another site can only send `text/plain`, `multipart/form-data` or
 * `application/x-www-form-urlencoded` without a CORS preflight, and the federation
 * gateway runs any POST body as JSON. Requiring JSON keeps such a request from
 * reaching the API with the user's session.
 */
export const requireJsonBody: onRequestHookHandler = (request, reply, done) => {
  if (
    request.routeOptions.config.requireJson !== true ||
    isJsonContentType(request.headers["content-type"])
  ) {
    done();
    return;
  }
  void reply.code(415).send({ error: "Unsupported Media Type" });
};
