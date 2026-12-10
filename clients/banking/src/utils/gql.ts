import { Future, Option, Result } from "@bloodyowl/boxed";
import {
  Client,
  ClientError,
  InvalidGraphQLResponseError,
  MakeRequest,
  parseGraphQLError,
  print,
} from "@bloodyowl/graphql-client";
import { badStatusToError, emptyToError, Request } from "@bloodyowl/request";
import { isNullish } from "@swan-io/lake/src/utils/nullish";
import { registerErrorToRequestId } from "@swan-io/shared-business/src/state/toasts";
import { getLocation } from "@zoontek/chicane";
import { GraphQLError } from "graphql";
import { customAlphabet } from "nanoid";
import { match, P } from "ts-pattern";
import partnerSchemaConfig from "../../../../scripts/graphql/dist/partner-schema-config.json";
import unauthenticatedSchemaConfig from "../../../../scripts/graphql/dist/unauthenticated-schema-config.json";
import { logClientError } from "./clientErrorLog";
import { env } from "./env";
import { locale } from "./i18n";
import { projectConfiguration } from "./projectId";
import { Router } from "./routes";
import { logger } from "./tracing";

const alphabet = "0123456789abcdefghijklmnopqrstuvwxyz";
const nanoid = customAlphabet(alphabet, 8);

export const errorToRequestId = new WeakMap<WeakKey, string>();
registerErrorToRequestId(errorToRequestId);

const isUnauthorizedResponse = (response: unknown) => {
  const value = response as { status?: number; statusCode?: number } | undefined;
  return value?.status === 401 || value?.statusCode === 401;
};

const isUnauthorizedLikeString = (value: string) => {
  const lowerCased = value.toLowerCase();
  return lowerCased.includes("unauthenticated") || lowerCased.includes("unauthorized");
};

const isUserNotFoundError = (clientError: ClientError) =>
  ClientError.toArray(clientError).some(error =>
    match(error)
      .with(
        { extensions: { code: "Identity_NotFound", meta: { fieldName: "id", fieldValue: "" } } },
        () => true,
      )
      .otherwise(() => false),
  );

// Expected when logged out: AuthStatus checks `user` with no id, which the API rejects.
const isExpectedAuthStatusError = (operationName: string, clientError: ClientError) =>
  operationName === "AuthStatus" && isUserNotFoundError(clientError);

const filterOutUnauthorizedError = (operationName: string, clientError: ClientError) => {
  if (
    isNullish(Router.getRoute(["ProjectLogin"])) && // We are not on the project login page
    operationName !== "AuthStatus" && // The session expire didn't occured after a simple logged in check
    ClientError.toArray(clientError).some(error =>
      match(error)
        .with({ status: 401 }, () => true)
        .with({ extensions: { response: P.select() } }, res => isUnauthorizedResponse(res))
        .with({ message: P.select(P.string) }, message => isUnauthorizedLikeString(message))
        .otherwise(() => false),
    )
  ) {
    // never resolve, this way we never trigger an error screen
    return Future.make<Result<unknown, ClientError>>(() => {
      window.location.replace(
        Router.ProjectLogin({ sessionExpired: "true", redirectTo: getLocation().toString() }),
      );
    });
  } else {
    return Future.value(Result.Error(clientError));
  }
};

const makeRequest: MakeRequest = ({ url, headers, operationName, document, variables }) => {
  const requestId = "req-" + nanoid();

  return Request.make({
    url,
    method: "POST",
    type: "json",
    headers: {
      ...headers,
      "accept-language": locale.language,
      "x-swan-request-id": requestId,
      // Used for reporting in GraphQL federation
      "x-graphql-client-name": "banking",
      "x-graphql-client-version": env.VERSION,
    },
    body: JSON.stringify({
      operationName,
      query: print(document),
      variables,
    }),
  })
    .mapOkToResult(badStatusToError)
    .mapOkToResult(emptyToError)
    .mapOkToResult(payload =>
      match(payload as unknown)
        .returnType<Result<unknown, GraphQLError[] | InvalidGraphQLResponseError>>()
        .with({ errors: P.select(P.array()) }, errors =>
          Result.Error(errors.map(parseGraphQLError)),
        )
        .with({ data: P.select(P.nonNullable) }, data => {
          return Result.Ok(data);
        })
        .otherwise(response => Result.Error(new InvalidGraphQLResponseError(response))),
    )
    .flatMapError(error => filterOutUnauthorizedError(operationName, error))
    .tapError(errors => {
      const shouldLog = !isExpectedAuthStatusError(operationName, errors);
      const context = { source: "GraphQL.Client", requestId, operationName };

      ClientError.forEach(errors, error => {
        if (shouldLog) {
          logClientError(error, context, logger);
        }

        errorToRequestId.set(error, requestId);
      });
    });
};

export const partnerClient = new Client({
  url: match(projectConfiguration)
    .with(
      Option.P.Some({ projectId: P.select(), mode: "MultiProject" }),
      projectId => `/api/projects/${projectId}/partner`,
    )
    .otherwise(() => "/api/partner"),
  makeRequest,
  schemaConfig: partnerSchemaConfig,
});

export const partnerAdminClient = new Client({
  url: match(projectConfiguration)
    .with(
      Option.P.Some({ projectId: P.select(), mode: "MultiProject" }),
      projectId => `/api/projects/${projectId}/partner-admin`,
    )
    .otherwise(() => "/api/partner-admin"),
  makeRequest,
  schemaConfig: partnerSchemaConfig,
});

export const unauthenticatedClient = new Client({
  url: "/api/unauthenticated",
  makeRequest,
  schemaConfig: unauthenticatedSchemaConfig,
});
