import { Future, Result } from "@bloodyowl/boxed";
import type { FastifyBaseLogger } from "fastify";
import { GraphQLClient } from "graphql-request";
import { match, P } from "ts-pattern";
import { env } from "../env";
import { AccountCountry, getSdk } from "../graphql/partner";
import { fetchWithTimeout } from "../utils/fetch";
import { getClientAccessToken, OAuth2ClientCredentialsError, OAuth2NetworkError } from "./oauth2";

export const sdk = getSdk(new GraphQLClient(env.PARTNER_API_URL, { fetch: fetchWithTimeout }));

export class ServerError extends Error {
  tag = "ServerError";
  payload: unknown;

  constructor(payload: unknown) {
    super("Server error");
    this.payload = payload;
  }

  toString() {
    return `ServerError: ${JSON.stringify(this.payload)}`;
  }
}

export const toFuture = <T>(promise: Promise<T>): Future<Result<T, ServerError>> => {
  return Future.fromPromise(promise).mapError(error => new ServerError(error));
};

let projectId: Future<
  Result<string, OAuth2NetworkError | SyntaxError | OAuth2ClientCredentialsError>
>;
let projectIdFailed = false;

const isUnauthenticatedContextError = (error: unknown) =>
  match(error)
    .with({ payload: { response: { errors: P.array({ message: P.string }).select() } } }, errors =>
      errors.some(({ message }) => message.includes("Unauthenticated context forbidden")),
    )
    .otherwise(() => false);

export const getProjectId = (log: FastifyBaseLogger) => {
  if (projectId != null && !projectIdFailed) {
    return projectId;
  }
  projectIdFailed = false;

  projectId = getClientAccessToken()
    .flatMapOk(accessToken =>
      toFuture(sdk.ProjectId({}, { Authorization: `Bearer ${accessToken}` })),
    )
    .mapOk(({ projectInfo: { id } }) => id)
    .tapError(error => {
      // Multi-project (Swan mode) client credentials have no project: the failure is
      // permanent and expected (`/env.js` reads it as IS_SWAN_MODE), so it is not retried
      if (isUnauthenticatedContextError(error)) {
        log.info(error, "No project ID for these client credentials, serving in Swan mode");
      } else {
        projectIdFailed = true;
        log.error(error, "Failed to get project ID");
      }
    });

  return projectId;
};

export class UnsupportedAccountCountryError extends Error {
  tag = "UnsupportedAccountCountryError";
}

export const parseAccountCountry = (
  accountCountry: unknown,
): Result<AccountCountry, UnsupportedAccountCountryError> =>
  match(accountCountry)
    .with("FRA", "DEU", "ESP", "NLD", "ITA", "BEL", value => Result.Ok(value))
    .otherwise(country => Result.Error(new UnsupportedAccountCountryError(String(country))));

export class FinalizeOnboardingRejectionError extends Error {
  tag = "FinalizeOnboardingRejectionError";
}

export class UserAgeNotEligibleRejectionError extends Error {
  tag = "UserAgeNotEligibleRejectionError";
  minimumAge: number;

  constructor({ onboardingId, minimumAge }: { onboardingId: string; minimumAge: number }) {
    super(JSON.stringify({ onboardingId, minimumAge }));
    this.minimumAge = minimumAge;
  }
}

export const finalizeOnboarding = ({
  onboardingId,
  accessToken,
}: {
  onboardingId: string;
  accessToken: string;
}) => {
  return toFuture(
    sdk.FinalizeOnboarding({ input: { onboardingId } }, { Authorization: `Bearer ${accessToken}` }),
  )
    .mapOkToResult(({ finalizeOnboarding }) =>
      match(finalizeOnboarding)
        .with({ __typename: "FinalizeOnboardingSuccessPayload" }, ({ onboarding }) =>
          Result.Ok(onboarding),
        )
        .otherwise(({ __typename, message }) =>
          Result.Error(
            new FinalizeOnboardingRejectionError(
              JSON.stringify({ onboardingId, __typename, message }),
            ),
          ),
        ),
    )
    .mapOk(onboarding => {
      const oauthRedirectUrl = onboarding.oAuthRedirectParameters?.redirectUrl?.trim();
      const redirectUrl =
        oauthRedirectUrl != null && oauthRedirectUrl !== "" ? oauthRedirectUrl : undefined;

      return {
        accountMembershipId: onboarding.account?.legalRepresentativeMembership.id,
        redirectUrl,
        state: onboarding.oAuthRedirectParameters?.state ?? undefined,
      };
    });
};

export const finalizeOnboardingV2 = ({
  onboardingId,
  accessToken,
}: {
  onboardingId: string;
  accessToken: string;
}) => {
  return toFuture(
    sdk.FinalizeAccountHolderOnboarding(
      { input: { onboardingId } },
      { Authorization: `Bearer ${accessToken}` },
    ),
  )
    .mapOkToResult(({ finalizeAccountHolderOnboarding }) =>
      match(finalizeAccountHolderOnboarding)
        .with({ __typename: "FinalizeAccountHolderOnboardingSuccessPayload" }, ({ onboarding }) =>
          Result.Ok(onboarding),
        )
        .with({ __typename: "UserAgeNotEligibleRejection" }, ({ minimumAge }) =>
          Result.Error(new UserAgeNotEligibleRejectionError({ onboardingId, minimumAge })),
        )
        .otherwise(({ __typename, message }) =>
          Result.Error(
            new FinalizeOnboardingRejectionError(
              JSON.stringify({ onboardingId, __typename, message }),
            ),
          ),
        ),
    )
    .mapOk(onboarding => {
      const oauthRedirectUrl = onboarding.oAuthRedirectParameters?.redirectUrl?.trim();
      const redirectUrl =
        oauthRedirectUrl != null && oauthRedirectUrl !== "" ? oauthRedirectUrl : undefined;

      return {
        accountMembershipId: onboarding.account?.legalRepresentativeMembership.id,
        redirectUrl,
        state: onboarding.oAuthRedirectParameters?.state ?? undefined,
      };
    });
};

export class BindAccountMembershipRejectionError extends Error {
  tag = "BindAccountMembershipRejectionError";
}

export const bindAccountMembership = ({
  accountMembershipId,
  accessToken,
}: {
  accountMembershipId: string;
  accessToken: string;
}) => {
  const bindAccountMembership = toFuture(
    sdk.BindAccountMembership(
      { input: { accountMembershipId } },
      { Authorization: `Bearer ${accessToken}` },
    ),
  );
  return bindAccountMembership.mapOkToResult(({ bindAccountMembership }) => {
    return match(bindAccountMembership)
      .with(
        { __typename: "BindAccountMembershipSuccessPayload" },
        ({ accountMembership: { id } }) => Result.Ok({ accountMembershipId: id }),
      )
      .otherwise(({ __typename, message }) =>
        Result.Error(
          new BindAccountMembershipRejectionError(
            JSON.stringify({ accountMembershipId, __typename, message }),
          ),
        ),
      );
  });
};

class CreateOnboardingRejectionError extends Error {
  tag = "CreateOnboardingRejectionError";
}

export const createPublicIndividualAccountHolderOnboarding = ({
  projectId,
  accountCountry,
}: {
  projectId: string;
  accountCountry: AccountCountry;
}) => {
  return toFuture(
    sdk.CreatePublicIndividualAccountHolderOnboarding({
      input: { projectId, accountInfo: { country: accountCountry }, accountAdmin: {} },
    }),
  ).mapOkToResult(({ createPublicIndividualAccountHolderOnboarding }) =>
    match(createPublicIndividualAccountHolderOnboarding)
      .with(
        { __typename: "CreatePublicIndividualAccountHolderOnboardingSuccessPayload" },
        ({ onboarding: { id } }) => Result.Ok(id),
      )
      .with(
        {
          __typename: P.union("PublicOnboardingDisabledRejection"),
        },
        ({ __typename, message }) =>
          Result.Error(new CreateOnboardingRejectionError(JSON.stringify({ __typename, message }))),
      )
      .exhaustive(),
  );
};

export const createPublicCompanyAccountHolderOnboarding = ({
  projectId,
  accountCountry,
}: {
  projectId: string;
  accountCountry: AccountCountry;
}) => {
  return toFuture(
    sdk.CreatePublicCompanyAccountHolderOnboarding({
      input: { accountInfo: { country: accountCountry }, accountAdmin: {}, company: {}, projectId },
    }),
  ).mapOkToResult(({ createPublicCompanyAccountHolderOnboarding }) =>
    match(createPublicCompanyAccountHolderOnboarding)
      .with(
        { __typename: "CreatePublicCompanyAccountHolderOnboardingSuccessPayload" },
        ({ onboarding: { id } }) => Result.Ok(id),
      )
      .with(
        {
          __typename: P.union("PublicOnboardingDisabledRejection"),
        },
        ({ __typename, message }) =>
          Result.Error(new CreateOnboardingRejectionError(JSON.stringify({ __typename, message }))),
      )
      .exhaustive(),
  );
};
