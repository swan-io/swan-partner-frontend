import { Result } from "@bloodyowl/boxed";
import { match } from "ts-pattern";
import { exchangeToken } from "./oauth2.swan";
import {
  BindAccountMembershipRejectionError,
  FinalizeOnboardingRejectionError,
  sdk,
  toFuture,
  UserAgeNotEligibleRejectionError,
} from "./partner";

export const swan__finalizeOnboarding = ({
  onboardingId,
  accessToken,
  projectId,
}: {
  onboardingId: string;
  accessToken: string;
  projectId: string;
}) => {
  return exchangeToken(accessToken, {
    type: "AccountMemberToken",
    projectId,
  })
    .flatMapOk(accessToken =>
      toFuture(
        sdk.FinalizeOnboarding(
          { input: { onboardingId } },
          { "x-swan-token": `Bearer ${accessToken}` },
        ),
      ),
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

export const swan__finalizeOnboardingV2 = ({
  onboardingId,
  accessToken,
  projectId,
}: {
  onboardingId: string;
  accessToken: string;
  projectId: string;
}) => {
  return exchangeToken(accessToken, {
    type: "AccountMemberToken",
    projectId,
  })
    .flatMapOk(accessToken =>
      toFuture(
        sdk.FinalizeAccountHolderOnboarding(
          { input: { onboardingId } },
          { "x-swan-token": `Bearer ${accessToken}` },
        ),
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
        oAuthClientId: onboarding.projectInfo.oAuthClientId ?? undefined,
      };
    });
};

export const swan__bindAccountMembership = ({
  accountMembershipId,
  accessToken,
  projectId,
}: {
  accountMembershipId: string;
  accessToken: string;
  projectId: string;
}) => {
  const bindAccountMembership = exchangeToken(accessToken, {
    type: "AccountMemberToken",
    projectId,
  }).flatMapOk(accessToken =>
    toFuture(
      sdk.BindAccountMembership(
        { input: { accountMembershipId } },
        { "x-swan-token": `Bearer ${accessToken}` },
      ),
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
