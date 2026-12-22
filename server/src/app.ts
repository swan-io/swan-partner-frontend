import { randomUUID } from "node:crypto";
import { lookup } from "node:dns";
import fs from "node:fs";
import { Array, Future, Option, Result } from "@bloodyowl/boxed";
import accepts from "@fastify/accepts";
import cors from "@fastify/cors";
import fastifyHelmet from "@fastify/helmet";
import middie from "@fastify/middie";
import replyFrom from "@fastify/reply-from";
import secureSession from "@fastify/secure-session";
import sensible, { HttpErrorCodes } from "@fastify/sensible";
import fastifyStatic from "@fastify/static";
import fastifyView from "@fastify/view";
import fastify, { FastifyReply } from "fastify";
import mustache from "mustache";
import path from "pathe";
import { match, P } from "ts-pattern";
import {
  createAuthUrl,
  getOAuth2StatePattern,
  getTokenFromCode,
  OAuth2State,
  refreshAccessToken,
} from "./api/oauth2";
import {
  bindAccountMembership,
  createPublicCompanyAccountHolderOnboarding,
  createPublicIndividualAccountHolderOnboarding,
  finalizeOnboarding,
  finalizeOnboardingV2,
  getProjectId,
  parseAccountCountry,
  UnsupportedAccountCountryError,
  UserAgeNotEligibleRejectionError,
} from "./api/partner";
import {
  swan__bindAccountMembership,
  swan__finalizeOnboarding,
  swan__finalizeOnboardingV2,
} from "./api/partner.swan";
import {
  getOnboardingOAuthClientId,
  OnboardingRejectionError,
  onboardCompanyAccountHolder,
  onboardIndividualAccountHolder,
} from "./api/unauthenticated";
import { startDevServer } from "./client/devServer";
import { getProductionRequestHandler } from "./client/prodServer";
import { FlagContext } from "./common/flags";
import { env } from "./env";
import { replyWithAuthError, replyWithError } from "./error";
import { isRouteAllowedForApp } from "./utils/allowedApps";
import { evaluateFlags } from "./utils/flags";
import { requireJsonBody } from "./utils/jsonBody";

const packageJson = JSON.parse(
  fs.readFileSync(path.join(__dirname, "../package.json"), "utf-8"),
) as { version: string };

const keysPath = path.join(__dirname, "../keys");

const keys = {
  key: path.join(keysPath, "_wildcard.swan.local-key.pem"),
  cert: path.join(keysPath, "_wildcard.swan.local.pem"),
};

// Mirrored by `INACTIVITY_LIMIT` in `clients/banking/src/hooks/useSessionKeepAlive.ts`
const COOKIE_MAX_AGE = 60 * (env.NODE_ENV !== "test" ? 5 : 60); // 5 minutes (except for tests)
const OAUTH_STATE_COOKIE_MAX_AGE = 900; // 15 minutes

type InvitationConfig = {
  accessToken: string;
  inviteeAccountMembershipId: string;
  inviterAccountMembershipId: string;
  language: string;
};

type AppConfig =
  | { invitationMode: "SWAN_EMAIL"; allowedCorsOrigins?: string[] }
  | { invitationMode: "LINK"; allowedCorsOrigins?: string[] }
  | {
      invitationMode: "CUSTOM_EMAIL";
      allowedCorsOrigins?: string[];
      sendAccountMembershipInvitation: (config: InvitationConfig) => Promise<unknown>;
    };

declare module "@fastify/secure-session" {
  interface SessionData {
    expiresAt: number;
    accessToken: string;
    refreshToken: string;
    state: string;
  }
}

declare module "fastify" {
  interface FastifyRequest {
    accessToken: string | undefined;
    config: {
      unauthenticatedApiUrl: string;
      partnerApiUrl: string;
      clientId: string;
      clientSecret: string;
    };
  }

  interface FastifyContextConfig {
    /**
     * Apps whose host can call the route. Leave it out to serve the route on every host.
     */
    allowedApps?: readonly AppName[];
    /**
     * Answer 415 to a body that isn't JSON. Set it on every route that proxies a GraphQL API.
     */
    requireJson?: boolean;
  }
}

const appNames = ["banking", "onboarding", "payment"] as const;

export type AppName = (typeof appNames)[number];

const URLS = {
  BANKING: new URL(env.BANKING_URL),
  ONBOARDING: new URL(env.ONBOARDING_URL),
  PAYMENT: new URL(env.PAYMENT_URL),
};

export const getAppNameByHostName = (hostname: string): AppName | undefined => {
  switch (hostname) {
    case URLS.BANKING.hostname:
      return "banking";
    case URLS.ONBOARDING.hostname:
      return "onboarding";
    case URLS.PAYMENT.hostname:
      return "payment";
  }
};

// Missing and blank variables are both sent to the client as `undefined`
const getOptionalEnv = (key: string): string | undefined => {
  const value = process.env[key]?.trim();
  return value === "" ? undefined : value;
};

const getPort = (url: URL) =>
  url.port === "" ? (url.protocol === "https:" ? "443" : "80") : url.port;

const ports = new Set([getPort(URLS.BANKING), getPort(URLS.ONBOARDING), getPort(URLS.PAYMENT)]);

type Reply = FastifyReply | Promise<FastifyReply>;

const assertIsBoundToLocalhost = (host: string) => {
  return new Promise((resolve, reject) => {
    lookup(host, { family: 4 }, (err, address) => {
      if (err != null || address !== "127.0.0.1") {
        reject(
          new Error(`${host} isn't bound to localhost, did you setup your /etc/hosts correctly?`),
        );
      }
      resolve(true);
    });
  });
};

export const start = async (config: AppConfig) => {
  const { invitationMode, allowedCorsOrigins = [] } = config;
  const sendAccountMembershipInvitation =
    config.invitationMode === "CUSTOM_EMAIL" ? config.sendAccountMembershipInvitation : undefined;
  if (env.NODE_ENV === "development") {
    try {
      await Promise.all([
        assertIsBoundToLocalhost(URLS.BANKING.hostname),
        assertIsBoundToLocalhost(URLS.ONBOARDING.hostname),
        assertIsBoundToLocalhost(URLS.PAYMENT.hostname),
      ]);
    } catch (err) {
      console.error(err);
      process.exit(1);
    }

    if (env.NODE_ENV === "development") {
      if (!fs.statSync(keys.key).isFile()) {
        console.error("Missing HTTPS key, did you generate it in `server/keys`?");
        process.exit(1);
      }

      if (!fs.statSync(keys.cert).isFile()) {
        console.error("Missing HTTPS cert, did you generate it in `server/keys`?");
        process.exit(1);
      }
    }
  }

  const app = fastify({
    trustProxy: true,
    // To emulate secure cookies, we use HTTPS locally but expose HTTP in production
    ...(env.NODE_ENV === "development" && {
      https: {
        key: fs.readFileSync(keys.key, "utf-8"),
        cert: fs.readFileSync(keys.cert, "utf-8"),
      },
    }),
    logger: {
      level: env.LOG_LEVEL,
      formatters: {
        level(label) {
          return { level: label };
        },
      },
      ...(env.NODE_ENV === "development" && {
        transport: {
          target: "pino-pretty",
          options: { colorize: true },
        },
      }),
    },
    requestIdHeader: "x-swan-request-id",
    genReqId: () => `req-${randomUUID()}`,
  });

  /**
   * Adds some useful utilities to your Fastify instance
   */
  await app.register(accepts);
  await app.register(middie);
  await app.register(sensible);

  /**
   * Handles the session storage in `swan_session_id`
   *
   * The session can contain the auth information (`expiresAt`, `accessToken`, `refreshToken`).
   * During an OAuth2 flow, we also set a `state` property, which we use for compararison
   * between start and callback to mitigate CSRF risks.
   */
  await app.register(secureSession, {
    cookieName: "swan_session_id",
    key: env.COOKIE_KEY,
    cookie: {
      path: "/",
      secure: env.BANKING_URL.startsWith("https"),
      httpOnly: true,
      // Kept off requests that another site's page starts (form POSTs, iframes, fetch);
      // still sent on top-level navigations, so the OAuth callback and email links work
      sameSite: "lax",
      domain: `.${new URL(env.BANKING_URL).hostname}`,
    },
  });

  await app.register(fastifyHelmet, {
    crossOriginOpenerPolicy: {
      policy: "unsafe-none",
    },
    contentSecurityPolicy: {
      useDefaults: false,
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: [
          "'self'",
          ...(env.NODE_ENV === "development" ? ["'unsafe-inline'"] : []), // Add unsafe-inline to allow vite hot reloading in develpment
          "https://*.checkout.com",
          "https://*.posthog.com",
          "https://static.zdassets.com",
        ],
        objectSrc: ["'none'"],
        fontSrc: ["'self'", "data:"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: [
          "'self'",
          "data:",
          "blob:",
          ...match({ url: env.BANKING_URL })
            .with(
              { url: P.string.includes("local") },
              { url: P.string.includes("master") },
              { url: P.string.includes("preprod") },
              () => ["https:"],
            )
            .otherwise(() => [
              "https://s3.eu-west-1.amazonaws.com/data.swan.io/",
              "https://data.swan.io/",
              "https://support.swan.io/",
            ]),
        ],
        connectSrc: [
          "'self'",
          env.IDENTITY_URL,
          env.BANKING_URL,
          "https://*.posthog.com",
          "https://faro-collector-prod-eu-west-6.grafana.net",
          "https://suggestions.pappers.fr",
          "https://api.placekit.co",
          "https://*.checkout.com",
          "https://*.swan.io",
          "https://*.zdassets.com",
          "https://*.zendesk.com",
          ...match({ url: env.BANKING_URL })
            .with(
              { url: P.string.includes("local") },
              { url: P.string.includes("master") },
              { url: P.string.includes("preprod") },
              () => ["https://s3.eu-west-1.amazonaws.com"],
            )
            .otherwise(() => [
              //@todo fragile, see if with infra if we can use a custom domain swan.io
              "https://s3.eu-west-1.amazonaws.com/swan-supporting-document-prod-live",
              "https://s3.eu-west-1.amazonaws.com/swan-supporting-document-prod-sandbox",
              "https://s3.eu-west-1.amazonaws.com/swan-supporting-document-prod-live-v2",
              "https://s3.eu-west-1.amazonaws.com/swan-supporting-document-prod-sandbox-v2",
              "https://s3.eu-west-1.amazonaws.com/data.swan.io",
            ]),
        ],
        frameSrc: ["'self'", env.IDENTITY_URL, env.PAYMENT_URL, "https://*.checkout.com"],
        frameAncestors: ["'self'", env.BANKING_URL],
        ...(env.NODE_ENV === "development" && {
          workerSrc: ["'self'", "blob:"],
        }), // Used by vite in development
        ...(env.NODE_ENV !== "development" && { reportUri: ["/api/report"] }),
      },
    },
  });

  app.addContentTypeParser(
    ["application/csp-report", "application/reports+json"],
    { parseAs: "string" },
    (_request, body, done) => {
      try {
        done(null, typeof body === "string" && body.length > 0 ? JSON.parse(body) : {});
      } catch {
        done(null, {});
      }
    },
  );

  app.post("/api/report", (request, reply) => {
    request.log.warn(request.body, "csp-violation");
    return reply.status(204).send();
  });

  const corsOptions = {
    origin: [
      URLS.BANKING.origin,
      URLS.ONBOARDING.origin,
      URLS.PAYMENT.origin,
      ...allowedCorsOrigins,
    ],
    credentials: true,
    methods: ["GET", "HEAD", "PUT", "PATCH", "POST", "DELETE"],
  };

  /**
   * The onboarding uses `BANKING_URL` as API root so that session is preserved
   * when the onboarding flow completes with the OAuth2 flow
   */
  await app.register(cors, corsOptions);

  /**
   * View engine for pretty error rendering
   */
  await app.register(fastifyView, {
    engine: {
      mustache,
    },
  });

  /**
   * Serves each restricted route only on the hosts of the apps that use it
   * (`allowedApps` in the route config). Any other host gets a 404 and a warning
   * we can alert on: legitimate traffic never logs it. A refused POST looks like an
   * unknown route, but a refused GET gets a JSON 404 where an unknown GET gets the
   * app page. That's fine: the goal is to detect these calls, not to hide routes.
   * Runs before the session hooks so a refused request doesn't refresh tokens.
   *
   * The check needs one hostname per app. A deployment serving several apps on the
   * same hostname can't tell them apart, so the check is turned off there.
   */
  const hasOneHostnamePerApp =
    new Set([URLS.BANKING.hostname, URLS.ONBOARDING.hostname, URLS.PAYMENT.hostname]).size ===
    appNames.length;

  if (!hasOneHostnamePerApp) {
    app.log.warn(
      "BANKING_URL, ONBOARDING_URL and PAYMENT_URL share a hostname: routes are served on every host",
    );
  }

  app.addHook("onRequest", (request, reply, done) => {
    const { allowedApps } = request.routeOptions.config;
    const appName = getAppNameByHostName(request.hostname);

    if (!hasOneHostnamePerApp || isRouteAllowedForApp(allowedApps, appName)) {
      done();
      return;
    }

    request.log.warn(
      {
        method: request.method,
        route: request.routeOptions.url,
        hostname: request.hostname,
        appName: appName ?? null,
        allowedApps,
      },
      "Route called from a host not allowed to use it",
    );
    reply.callNotFound();
  });

  /**
   * Refuses non-JSON bodies on the routes flagged `requireJson`.
   * Runs before the session hooks so a refused request doesn't refresh tokens.
   */
  app.addHook("onRequest", requireJsonBody);

  /**
   * Try to refresh the tokens if expired or expiring soon
   */
  app.addHook("onRequest", (request, reply, done) => {
    if (!request.url.startsWith("/api/")) {
      done();
    } else {
      const TEN_SECONDS = 10_000;
      const refreshToken = request.session.get("refreshToken");
      const expiresAt = request.session.get("expiresAt") ?? 0;

      if (typeof refreshToken === "string" && expiresAt < Date.now() + TEN_SECONDS) {
        refreshAccessToken({
          refreshToken,
          redirectUri: `${env.BANKING_URL}/auth/callback`,
        })
          .tapOk(({ expiresAt, accessToken, refreshToken }) => {
            request.session.options({
              maxAge: COOKIE_MAX_AGE,
            });
            request.session.set("expiresAt", expiresAt);
            request.session.set("accessToken", accessToken);
            request.session.set("refreshToken", refreshToken);
          })
          .tapError(error => {
            request.log.debug(error, "Failed to refresh access token");
            request.session.delete();
            void reply.redirect("/login");
          })
          .tap(() => {
            done();
          });
      } else {
        // each API call extends the existing session lifetime
        const refreshToken = request.session.get("refreshToken");
        const expiresAt = request.session.get("expiresAt");
        const accessToken = request.session.get("accessToken");

        match({ refreshToken, expiresAt, accessToken })
          .with(
            {
              refreshToken: P.nonNullable,
              expiresAt: P.nonNullable,
              accessToken: P.nonNullable,
            },
            ({ expiresAt, accessToken, refreshToken }) => {
              request.session.options({
                maxAge: COOKIE_MAX_AGE,
              });
              request.session.set("expiresAt", expiresAt);
              request.session.set("accessToken", accessToken);
              request.session.set("refreshToken", refreshToken);
            },
          )
          .otherwise(() => {});
        done();
      }
    }
  });

  app.addHook("onRequest", (request, _reply, done) => {
    request.accessToken = request.session.get("accessToken");
    done();
  });

  app.addHook("onRequest", (request, reply, done) => {
    if (request.url.startsWith("/api/") || request.url.startsWith("/auth/")) {
      void reply.header("cache-control", "private, max-age=0");
    }
    done();
  });

  /**
   * Used to proxy Swan GraphQL APIs
   */
  await app.register(replyFrom, {
    http: {},
  });

  /**
   * Decorates the `reply` object with a `sendFile`
   */
  if (env.NODE_ENV === "production") {
    await app.register(fastifyStatic, {
      root: path.join(__dirname, "./static"),
      wildcard: false,
      cacheControl: false,
    });
  } else {
    const root = path.resolve(__dirname, "../..");

    for (const url of Object.values(URLS)) {
      const appName = getAppNameByHostName(url.hostname);

      if (appName != null) {
        await app.register(fastifyStatic, {
          constraints: { host: url.host },
          root: path.join(root, "clients", appName, "public"),
          wildcard: false,
          decorateReply: false,
        });
      }
    }
  }

  /**
   * An no-op to extend the cookie duration.
   */
  app.post("/api/ping", { config: { allowedApps: ["banking"] } }, async (_request, reply) => {
    return reply.header("cache-control", "private, max-age=0").status(200).send({
      ok: true,
    });
  });

  /**
   * Proxies the Swan "unauthenticated" GraphQL API.
   */
  app.post(
    "/api/unauthenticated",
    { config: { requireJson: true, allowedApps: ["banking", "payment"] } },
    async (_request, reply) => {
      return reply.from(env.UNAUTHENTICATED_API_URL);
    },
  );

  /**
   * Proxies the Swan "partner" GraphQL API.
   */
  app.post(
    "/api/partner",
    { config: { requireJson: true, allowedApps: ["banking", "onboarding"] } },
    async (request, reply) => {
      return reply.from(env.PARTNER_API_URL, {
        rewriteRequestHeaders: (_req, headers) => ({
          ...headers,
          ...(request.accessToken != null
            ? { Authorization: `Bearer ${request.accessToken}` }
            : undefined),
        }),
      });
    },
  );

  /**
   * Proxies the Swan "partner-admin" GraphQL API.
   */
  app.post(
    "/api/partner-admin",
    { config: { requireJson: true, allowedApps: ["banking"] } },
    async (request, reply) => {
      return reply.from(env.PARTNER_ADMIN_API_URL, {
        rewriteRequestHeaders: (_req, headers) => ({
          ...headers,
          ...(request.accessToken != null
            ? { Authorization: `Bearer ${request.accessToken}` }
            : undefined),
        }),
      });
    },
  );

  /**
   * Starts a new individual onboarding and redirects to the onboarding URL
   * e.g. /onboarding/individual/start?accountCountry=FRA
   */
  app.get<{ Querystring: Record<string, string> }>(
    "/onboarding/individual/start",
    { config: { allowedApps: ["onboarding"] } },
    async (request, reply) => {
      const accountCountry = parseAccountCountry(request.query.accountCountry);
      const projectId = await getProjectId(request.log);
      const isOnboardingV2 = request.query.v2 === "true";

      return Future.value(Result.allFromDict({ accountCountry, projectId }))
        .flatMapOk(({ accountCountry, projectId }) => {
          if (isOnboardingV2) {
            return createPublicIndividualAccountHolderOnboarding({
              accountCountry,
              projectId,
            });
          }
          return onboardIndividualAccountHolder({ accountCountry, projectId });
        })
        .tapOk(onboardingId => {
          return reply
            .header("cache-control", "private, max-age=0")
            .redirect(`${env.ONBOARDING_URL}/onboardings/${onboardingId}`);
        })
        .tapError(error => {
          match(error)
            .with(
              P.instanceOf(UnsupportedAccountCountryError),
              P.instanceOf(OnboardingRejectionError),
              error => request.log.warn(error, "Failed to start individual onboarding"),
            )
            .otherwise(error => request.log.error(error, "Failed to start individual onboarding"));

          const errorMessage = match(error as unknown)
            .with(
              { payload: { response: { errors: [{ message: P.string.select() }] } } },
              message => message,
            )
            .otherwise(() => undefined);

          return replyWithError(app, request, reply, {
            status: 400,
            requestId: String(request.id),
            message: errorMessage,
          });
        })
        .map(() => undefined);
    },
  );

  /**
   * Starts a new company onboarding and redirects to the onboarding URL
   * e.g. /onboarding/individual/start?accountCountry=FRA
   */
  app.get<{ Querystring: Record<string, string> }>(
    "/onboarding/company/start",
    { config: { allowedApps: ["onboarding"] } },
    async (request, reply) => {
      const accountCountry = parseAccountCountry(request.query.accountCountry);
      const projectId = await getProjectId(request.log);
      const isOnboardingV2 = request.query.v2 === "true";

      return Future.value(Result.allFromDict({ accountCountry, projectId }))
        .flatMapOk(({ accountCountry, projectId }) => {
          if (isOnboardingV2) {
            return createPublicCompanyAccountHolderOnboarding({
              accountCountry,
              projectId,
            });
          }
          return onboardCompanyAccountHolder({ accountCountry, projectId });
        })
        .tapOk(onboardingId => {
          return reply
            .header("cache-control", "private, max-age=0")
            .redirect(`${env.ONBOARDING_URL}/onboardings/${onboardingId}`);
        })
        .tapError(error => {
          match(error)
            .with(
              P.instanceOf(UnsupportedAccountCountryError),
              P.instanceOf(OnboardingRejectionError),
              error => request.log.warn(error, "Failed to start company onboarding"),
            )
            .otherwise(error => request.log.error(error, "Failed to start company onboarding"));

          return replyWithError(app, request, reply, {
            status: 400,
            requestId: String(request.id),
          });
        })
        .map(() => undefined);
    },
  );

  /**
   * Accept an account membership invitation
   * e.g. /api/invitation/:id
   */
  app.get<{
    Querystring: Record<string, string>;
    Params: { accountMembershipId: string };
  }>(
    "/api/invitation/:accountMembershipId",
    { config: { allowedApps: ["banking"] } },
    async (request, reply) => {
      const queryString = new URLSearchParams();
      queryString.append("accountMembershipId", request.params.accountMembershipId);
      return reply.redirect(`/auth/login?${queryString.toString()}`);
    },
  );

  /**
   * Send an account membership invitation
   * e.g. /api/invitation/:inviteeAccountMembershipId/send?inviterAccountMembershipId=1234&lang=en
   */
  app.post<{
    Params: { inviteeAccountMembershipId: string };
    Querystring: Record<string, string>;
  }>(
    "/api/invitation/:inviteeAccountMembershipId/send",
    { config: { allowedApps: ["banking"] } },
    async (request, reply) => {
      const accessToken = request.accessToken;

      if (accessToken == null) {
        return reply.status(401).send("Unauthorized");
      }
      if (sendAccountMembershipInvitation == null) {
        return reply.status(400).send("Not implemented");
      }

      const { inviterAccountMembershipId, lang = "en" } = request.query;

      if (inviterAccountMembershipId == null) {
        return reply.status(400).send("Missing inviterAccountMembershipId");
      }

      try {
        const result = await sendAccountMembershipInvitation({
          accessToken,
          inviteeAccountMembershipId: request.params.inviteeAccountMembershipId,
          inviterAccountMembershipId,
          language: lang,
        });
        return reply.send({ success: result });
      } catch (err) {
        request.log.error(err, "Failed to send account membership invitation");

        return replyWithError(app, request, reply, {
          status: 400,
          requestId: String(request.id),
        });
      }
    },
  );

  /**
   * Builds a OAuth2 auth link and redirects to it.
   */
  app.get<{ Querystring: Record<string, string> }>(
    "/auth/login",
    { config: { allowedApps: ["banking"] } },
    async (request, reply) => {
      const {
        redirectTo,
        scope = "",
        onboardingId,
        onboardingV2,
        accountMembershipId,
        identificationAccountMembershipId,
        identificationLevel,
        projectId,
        email,
        phoneNumber,
        fromDesktopIdentification,
      } = request.query;
      if (typeof redirectTo === "string") {
        const hostUrl = new URL(env.BANKING_URL);
        const url = new URL(redirectTo, hostUrl);
        if (url.host !== hostUrl.host) {
          return reply.status(403).send("Invalid `redirectTo` param");
        }
      }

      const id = randomUUID();

      // If provided with an `onboardingId`, it means that the callback should end up
      // finalizing the onboarding, otherwise do a simple redirection
      const state: OAuth2State = match({
        onboardingId,
        onboardingV2,
        accountMembershipId,
        projectId,
      })
        // Internal usage only
        .with(
          { onboardingV2: "true", onboardingId: P.string, projectId: P.string },
          ({ onboardingId, projectId }) => ({
            id,
            type: "Swan__FinalizeOnboardingV2" as const,
            onboardingId,
            projectId,
          }),
        )
        .with({ onboardingV2: "true", onboardingId: P.string }, ({ onboardingId }) => ({
          id,
          type: "FinalizeOnboardingV2" as const,
          onboardingId,
        }))
        .with({ onboardingId: P.string, projectId: P.string }, ({ onboardingId, projectId }) => ({
          id,
          type: "Swan__FinalizeOnboarding" as const,
          onboardingId,
          projectId,
        }))
        .with({ onboardingId: P.string }, ({ onboardingId }) => ({
          id,
          type: "FinalizeOnboarding" as const,
          onboardingId,
        }))
        // Internal usage only
        .with(
          { accountMembershipId: P.string, projectId: P.string },
          ({ accountMembershipId, projectId }) => ({
            id,
            type: "Swan__BindAccountMembership" as const,
            accountMembershipId,
            projectId,
          }),
        )
        .with({ accountMembershipId: P.string }, ({ accountMembershipId }) => ({
          id,
          type: "BindAccountMembership" as const,
          accountMembershipId,
        }))
        .otherwise(() => ({ id, type: "Redirect" as const, redirectTo }));

      // `identificationAccountMembershipId` only gives the sign-up its membership context:
      // unlike `accountMembershipId`, it doesn't bind the membership in the callback
      const forwardedAccountMembershipId = accountMembershipId ?? identificationAccountMembershipId;

      request.session.options({
        maxAge: OAUTH_STATE_COOKIE_MAX_AGE,
      });

      // store the state ID to compare it with what we receive
      request.session.set("state", state.id);

      return reply.redirect(
        createAuthUrl({
          scope: scope.split(" ").filter(item => item != null && item !== ""),
          params: {
            ...(email != null ? { email } : null),
            ...(phoneNumber != null ? { phoneNumber } : null),
            ...(onboardingId != null ? { onboardingId } : null),
            ...(identificationLevel != null ? { identificationLevel } : null),
            ...(projectId != null ? { projectId } : null),
            ...(forwardedAccountMembershipId != null
              ? { accountMembershipId: forwardedAccountMembershipId }
              : null),
            ...(fromDesktopIdentification === "true"
              ? { fromDesktopIdentification: "true" }
              : null),
          },
          redirectUri: `${env.BANKING_URL}/auth/callback`,
          state: JSON.stringify(state),
        }),
      );
    },
  );

  /**
   * OAuth2 Redirection handler
   */
  app.get<{ Querystring: Record<string, string> }>(
    "/auth/callback",
    { config: { allowedApps: ["banking"] } },
    async (request, reply) => {
      const state = Result.fromExecution<unknown>(() =>
        JSON.parse(request.query.state ?? "{}"),
      ).getOr({});

      const stateId = request.session.get("state") ?? "UNKNOWN";

      return (
        match({
          code: request.query.code,
          state,
          error: request.query.error,
          errorDescription: request.query.error_description,
        })
          .returnType<Reply>()
          // check `state` against the session saved one, to prevent Cross Site Request Forgery attacks
          .with(
            { code: P.string, state: getOAuth2StatePattern(stateId) },
            async ({ code, state }) => {
              const token = await getTokenFromCode({
                redirectUri: `${env.BANKING_URL}/auth/callback`,
                code,
              });

              return token.match<Reply>({
                Ok: ({ expiresAt, accessToken, refreshToken }) => {
                  // Store the tokens
                  request.session.options({
                    maxAge: COOKIE_MAX_AGE,
                  });

                  request.session.set("expiresAt", expiresAt);
                  request.session.set("accessToken", accessToken);
                  request.session.set("refreshToken", refreshToken);

                  return match(state)
                    .returnType<Reply>()
                    .with({ type: "Redirect" }, ({ redirectTo = "/" }) => {
                      return reply.redirect(redirectTo);
                    })
                    .with({ type: "Swan__FinalizeOnboardingV2" }, ({ onboardingId, projectId }) => {
                      // Finalize the onboarding with the received user token
                      return swan__finalizeOnboardingV2({
                        onboardingId,
                        accessToken,
                        projectId,
                      })
                        .toPromise()
                        .then(result => {
                          return result.match<Reply>({
                            Ok: ({ redirectUrl, state, accountMembershipId, oAuthClientId }) => {
                              if (redirectUrl != null) {
                                const redirectHost = new URL(redirectUrl).hostname;

                                // When onboarding from the dashboard, we don't yet have a OAuth2 client,
                                // so we bypass the second OAuth2 link.
                                if (
                                  redirectHost ===
                                  URLS.BANKING.hostname.replace("banking.", "dashboard.")
                                ) {
                                  return reply.redirect(redirectUrl);
                                }

                                // Never fall back to our own OAuth2 client: the partner's
                                // redirect URI isn't registered on it, so the authorization fails.
                                if (oAuthClientId == null) {
                                  request.log.error(
                                    { onboardingId, projectId },
                                    "Missing project OAuth2 client after onboarding V2 finalization",
                                  );

                                  return replyWithError(app, request, reply, {
                                    status: 500,
                                    requestId: String(request.id),
                                  });
                                }

                                const authUri = createAuthUrl({
                                  oAuthClientId,
                                  scope: [],
                                  redirectUri: redirectUrl,
                                  state: state ?? onboardingId,
                                  params: {},
                                });

                                return reply.redirect(authUri);
                              }

                              return reply.redirect(
                                `${env.BANKING_URL}/projects/${projectId}/${accountMembershipId}/activation`,
                              );
                            },
                            Error: error => {
                              if (error instanceof UserAgeNotEligibleRejectionError) {
                                request.log.warn(
                                  error,
                                  "User age not eligible to finalize onboarding V2",
                                );

                                return reply.redirect(
                                  `${env.ONBOARDING_URL}/projects/${projectId}/onboardings/${onboardingId}/age-not-eligible?minimumAge=${error.minimumAge}`,
                                );
                              }

                              request.log.error(error, "Failed to finalize onboarding V2");

                              return replyWithError(app, request, reply, {
                                status: 400,
                                requestId: String(request.id),
                              });
                            },
                          });
                        });
                    })
                    .with({ type: "FinalizeOnboardingV2" }, ({ onboardingId }) => {
                      // Finalize the onboarding with the received user token
                      return finalizeOnboardingV2({
                        onboardingId,
                        accessToken,
                      })
                        .toPromise()
                        .then(result => {
                          return result.match<Reply>({
                            Ok: ({ redirectUrl, state, accountMembershipId }) => {
                              if (redirectUrl != null) {
                                const authUri = createAuthUrl({
                                  scope: [],
                                  redirectUri: redirectUrl,
                                  state: state ?? onboardingId,
                                  params: {},
                                });

                                return reply.redirect(authUri);
                              }

                              return reply.redirect(
                                `${env.BANKING_URL}/${accountMembershipId}/activation`,
                              );
                            },
                            Error: error => {
                              if (error instanceof UserAgeNotEligibleRejectionError) {
                                request.log.warn(
                                  error,
                                  "User age not eligible to finalize onboarding V2",
                                );

                                return reply.redirect(
                                  `${env.ONBOARDING_URL}/onboardings/${onboardingId}/age-not-eligible?minimumAge=${error.minimumAge}`,
                                );
                              }

                              request.log.error(error, "Failed to finalize onboarding V2");

                              return replyWithError(app, request, reply, {
                                status: 400,
                                requestId: String(request.id),
                              });
                            },
                          });
                        });
                    })
                    .with({ type: "Swan__FinalizeOnboarding" }, ({ onboardingId, projectId }) => {
                      const onboardingOAuthClientId = getOnboardingOAuthClientId({ onboardingId });

                      // Finalize the onboarding with the received user token
                      return onboardingOAuthClientId
                        .flatMapOk(({ onboardingInfo }) =>
                          swan__finalizeOnboarding({
                            onboardingId,
                            accessToken,
                            projectId,
                          }).mapOk(payload => ({
                            ...payload,
                            oAuthClientId: onboardingInfo?.projectInfo?.oAuthClientId ?? undefined,
                          })),
                        )
                        .toPromise()
                        .then(result => {
                          return result.match<Reply>({
                            Ok: ({ redirectUrl, state, accountMembershipId, oAuthClientId }) => {
                              if (redirectUrl != null) {
                                const redirectHost = new URL(redirectUrl).hostname;

                                // When onboarding from the dashboard, we don't yet have a OAuth2 client,
                                // so we bypass the second OAuth2 link.
                                if (
                                  redirectHost ===
                                  URLS.BANKING.hostname.replace("banking.", "dashboard.")
                                ) {
                                  return reply.redirect(redirectUrl);
                                } else {
                                  const authUri = createAuthUrl({
                                    oAuthClientId,
                                    scope: [],
                                    redirectUri: redirectUrl,
                                    state: state ?? onboardingId,
                                    params: {},
                                  });

                                  return reply.redirect(authUri);
                                }
                              }

                              return reply.redirect(
                                `${env.BANKING_URL}/projects/${projectId}/${accountMembershipId}/activation`,
                              );
                            },
                            Error: error => {
                              request.log.error(error, "Failed to finalize onboarding");

                              return replyWithError(app, request, reply, {
                                status: 400,
                                requestId: String(request.id),
                              });
                            },
                          });
                        });
                    })
                    .with({ type: "FinalizeOnboarding" }, ({ onboardingId }) => {
                      // Finalize the onboarding with the received user token
                      return finalizeOnboarding({ onboardingId, accessToken })
                        .toPromise()
                        .then(result => {
                          return result.match<Reply>({
                            Ok: ({ redirectUrl, state, accountMembershipId }) => {
                              if (redirectUrl != null) {
                                const authUri = createAuthUrl({
                                  scope: [],
                                  redirectUri: redirectUrl,
                                  state: state ?? onboardingId,
                                  params: {},
                                });

                                return reply.redirect(authUri);
                              }

                              return reply.redirect(
                                `${env.BANKING_URL}/${accountMembershipId}/activation`,
                              );
                            },
                            Error: error => {
                              request.log.error(error, "Failed to finalize onboarding");

                              return replyWithError(app, request, reply, {
                                status: 400,
                                requestId: String(request.id),
                              });
                            },
                          });
                        });
                    })
                    .with({ type: "BindAccountMembership" }, ({ accountMembershipId }) => {
                      return bindAccountMembership({
                        accountMembershipId,
                        accessToken,
                      })
                        .toPromise()
                        .then(result => {
                          return result.match<Reply>({
                            Ok: ({ accountMembershipId }) => {
                              return reply.redirect(`${env.BANKING_URL}/${accountMembershipId}`);
                            },
                            Error: error => {
                              request.log.error(error, "Failed to bind account membership");
                              return reply.redirect(env.BANKING_URL);
                            },
                          });
                        });
                    })
                    .with(
                      { type: "Swan__BindAccountMembership" },
                      ({ accountMembershipId, projectId }) => {
                        return swan__bindAccountMembership({
                          accountMembershipId,
                          accessToken,
                          projectId,
                        })
                          .toPromise()
                          .then(result => {
                            return result.match<Reply>({
                              Ok: ({ accountMembershipId }) => {
                                return reply.redirect(
                                  `${env.BANKING_URL}/projects/${projectId}/${accountMembershipId}`,
                                );
                              },
                              Error: error => {
                                request.log.error(error, "Failed to bind account membership");
                                return reply.redirect(env.BANKING_URL);
                              },
                            });
                          });
                      },
                    )
                    .otherwise(error => {
                      request.log.error("Received unknown state type in OAuth callback");
                      request.log.error(error);
                      return reply.redirect(env.BANKING_URL);
                    });
                },
                Error: error => {
                  request.log.error(error, "Failed to bind account membership");

                  return replyWithError(app, request, reply, {
                    status: 400,
                    requestId: String(request.id),
                  });
                },
              });
            },
          )
          .with({ error: P.string, errorDescription: P.string }, ({ error, errorDescription }) => {
            return replyWithAuthError(app, request, reply, {
              status: 400,
              description: error === "access_denied" ? "Login failed" : errorDescription,
            });
          })
          .otherwise(() => {
            return replyWithAuthError(app, request, reply, {
              status: 400,
              description: "Could not initiate session",
            });
          })
      );
    },
  );

  /**
   * Clears the session
   */
  app.post("/auth/logout", { config: { allowedApps: ["banking"] } }, async (request, reply) => {
    if (request.session.get("accessToken") == null) {
      return reply.send({ success: false });
    } else {
      request.session.delete();
      return reply.send({ success: true });
    }
  });

  app.get("/api/flags", (request, reply) => {
    const flags = evaluateFlags(request.query as Partial<FlagContext>);
    reply.send(flags);
  });

  /**
   * Exposes environement variables to the client apps at runtime.
   * The client simply has to load `<script src="/env.js"></script>`
   */
  app.get("/env.js", async (request, reply) => {
    const projectId = await getProjectId(request.log);
    const data = {
      VERSION: packageJson.version,
      SWAN_ENVIRONMENT:
        process.env.SWAN_ENVIRONMENT ??
        (env.OAUTH_CLIENT_ID.startsWith("LIVE_") ? "LIVE" : "SANDBOX"),
      ACCOUNT_MEMBERSHIP_INVITATION_MODE: invitationMode,
      BANKING_URL: env.BANKING_URL,
      PAYMENT_URL: env.PAYMENT_URL,
      SWAN_PROJECT_ID: projectId.match({
        Ok: projectId => projectId,
        Error: () => undefined,
      }),
      IS_SWAN_MODE: projectId.match({
        Ok: () => false,
        Error: () => true,
      }),
      DEPLOYMENT_ENVIRONMENT_NAME: getOptionalEnv("DEPLOYMENT_ENVIRONMENT_NAME"),
      BANKING_FARO_URL: getOptionalEnv("BANKING_FARO_URL"),
      ONBOARDING_FARO_URL: getOptionalEnv("ONBOARDING_FARO_URL"),
      PAYMENT_FARO_URL: getOptionalEnv("PAYMENT_FARO_URL"),
      ...Object.fromEntries(
        Array.filterMap(Object.entries(process.env), ([key, value]) =>
          key.startsWith("CLIENT_") ? Option.Some([key, value]) : Option.None(),
        ),
      ),
    };

    return reply
      .header("Content-Type", "application/javascript")
      .header("cache-control", "public, max-age=0")
      .send(`window.__env = ${JSON.stringify(data)};`);
  });

  app.get("/health", async (_request, reply) => {
    return reply.header("cache-control", "private, max-age=0").status(200).send({
      version: packageJson.version,
      date: new Date().toISOString(),
      env: env.NODE_ENV,
    });
  });

  if (env.NODE_ENV !== "production") {
    // in dev mode, we boot vite servers that we proxy
    // the additional ports are the ones they need for the livereload web sockets
    await startDevServer(app, corsOptions);
  } else {
    // in production, simply serve the files
    const productionRequestHandler = getProductionRequestHandler();
    app.get("/*", productionRequestHandler);
  }

  app.setErrorHandler((error, request, reply) => {
    request.log.error(error, "An unexpected error occurred while processing the request");

    const statusCode = error.statusCode as Exclude<HttpErrorCodes, string>;

    // Send error response
    return replyWithError(app, request, reply, {
      status: statusCode ?? 500,
      requestId: String(request.id),
    });
  });

  return {
    app,
    ports,
  };
};
