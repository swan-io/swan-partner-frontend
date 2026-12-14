import { Result } from "@bloodyowl/boxed";
import { ClientError } from "@bloodyowl/graphql-client";
import { screen, waitFor } from "@testing-library/react";
import { GraphQLError } from "graphql";
import { describe, expect, it } from "vitest";
import {
  createMockClient,
  ME,
  MEMBER_MANAGER,
  NO_FRAUD_REPORT_RIGHTS,
  permissions,
  Rights,
  renderWithProviders,
} from "../../utils/__tests__/testing";
import { Router } from "../../utils/routes";
import { AccountFraudReportRedirect } from "../AccountFraudReportRedirect";

const ACCOUNT_ID = "account-1";

// The user's memberships, by account: an account missing here is one the user can't see,
// whether it exists or not
const renderLink = (
  memberships: Record<string, Rights>,
  { accountId = ACCOUNT_ID, error }: { accountId?: string; error?: ClientError } = {},
) => {
  Router.replace("AccountFraudReportLink", { accountId });

  const client = createMockClient({
    AccountFraudReportLink: variables => {
      if (error != null) {
        return Result.Error(error);
      }

      const rights = memberships[String(variables.accountId)];

      return Result.Ok({
        projectInfo: { __typename: "ProjectInfo", id: "project-1", webBankingSettings: null },
        user: {
          __typename: "User",
          id: "user-1",
          accountMemberships: {
            __typename: "AccountMembershipConnection",
            edges:
              rights == null
                ? []
                : [{ __typename: "AccountMembershipEdge", node: permissions(rights) }],
          },
        },
      });
    },
  });

  return renderWithProviders(<AccountFraudReportRedirect accountId={accountId} />, { client });
};

const currentPath = () => window.location.pathname;

describe("AccountFraudReportRedirect", () => {
  it("opens the fraud report of the user's membership on the account", async () => {
    renderLink({ [ACCOUNT_ID]: MEMBER_MANAGER });

    await waitFor(() =>
      expect(currentPath()).toBe(Router.AccountFraudReportRoot({ accountMembershipId: ME })),
    );
  });

  it("opens the account root when the user may not report fraud", async () => {
    renderLink({ [ACCOUNT_ID]: NO_FRAUD_REPORT_RIGHTS });

    await waitFor(() =>
      expect(currentPath()).toBe(Router.AccountRoot({ accountMembershipId: ME })),
    );
  });

  it("shows the not found page when the user has no membership on the account", async () => {
    renderLink({ "another-account": MEMBER_MANAGER });

    expect(await screen.findByText("Page not found")).toBeTruthy();
    expect(currentPath()).toBe(Router.AccountFraudReportLink({ accountId: ACCOUNT_ID }));
  });

  it("shows the error view, without redirecting, when the request fails", async () => {
    renderLink(
      { [ACCOUNT_ID]: MEMBER_MANAGER },
      { error: [new GraphQLError("Internal server error")] },
    );

    expect(await screen.findByText("An error occurred")).toBeTruthy();
    expect(currentPath()).toBe(Router.AccountFraudReportLink({ accountId: ACCOUNT_ID }));
  });
});
