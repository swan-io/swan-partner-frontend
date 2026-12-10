import { Option, Result } from "@bloodyowl/boxed";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AccountMembershipPermissionsFragment } from "../../../graphql/partner";
import { PermissionProvider } from "../../../hooks/usePermissions";
import { createMockClient, renderWithProviders } from "../../../utils/__tests__/testing";
import { useFlag } from "../../../utils/flags";
import { posthogLogger } from "../../../utils/logger";
import { Router } from "../../../utils/routes";
import { FraudReportArea } from "../FraudReportArea";

vi.mock("../../../utils/flags", async importOriginal => ({
  ...(await importOriginal<typeof import("../../../utils/flags")>()),
  useFlag: vi.fn(),
}));

vi.mock("../../../utils/logger", async importOriginal => {
  const original = await importOriginal<typeof import("../../../utils/logger")>();
  return { ...original, posthogLogger: { ...original.posthogLogger, event: vi.fn() } };
});

type Rights = Pick<
  AccountMembershipPermissionsFragment,
  "canViewAccount" | "canManageAccountMembership" | "canManageCards"
> & { cardCount?: number };

const MEMBER_MANAGER: Rights = {
  canViewAccount: true,
  canManageAccountMembership: true,
  canManageCards: true,
};

// A cardholder with no other right: they can report their own card payments only
const OWN_CARD_ONLY: Rights = {
  canViewAccount: false,
  canManageAccountMembership: false,
  canManageCards: false,
  cardCount: 1,
};

const NO_RIGHTS: Rights = {
  canViewAccount: false,
  canManageAccountMembership: false,
  canManageCards: false,
};

const permissions = ({
  cardCount = 0,
  ...rights
}: Rights): AccountMembershipPermissionsFragment => ({
  __typename: "AccountMembership",
  id: "membership-me",
  canManageBeneficiaries: false,
  canInitiatePayments: false,
  legalRepresentative: false,
  ...rights,
  statusInfo: { __typename: "AccountMembershipEnabledStatusInfo", status: "Enabled" },
  allCards: { __typename: "CardConnection", totalCount: cardCount },
  account: {
    __typename: "Account",
    id: "account-1",
    statusInfo: { __typename: "AccountOpenedStatus", status: "Opened" },
    paymentLevel: "Unlimited",
    merchantProfiles: { __typename: "MerchantProfileConnection", totalCount: 0 },
  },
});

const member = (id: string, fullName: string) => ({
  __typename: "AccountMembership",
  id,
  email: `${id}@example.com`,
  status: "Enabled",
  user: { __typename: "User", id: `user-${id}`, fullName, mobilePhoneNumber: null },
});

const me = member("membership-me", "Ada Lovelace");
const grace = member("membership-grace", "Grace Hopper");

// The API sends a card payment's card only when the query asks for it
const cardPayment = (id: string, cardAccountMembershipId: string, withCard: boolean) => ({
  __typename: "CardTransaction",
  id,
  type: "CardOutDebit",
  statusInfo: { __typename: "BookedTransactionStatusInfo", status: "Booked" },
  executionDate: new Date().toISOString(),
  counterparty: `Merchant ${id}`,
  amount: { __typename: "Amount", value: "12.50", currency: "EUR" },
  ...(withCard
    ? {
        cardDetails: {
          __typename: "CardOutDetails",
          card: {
            __typename: "Card",
            id: `card-${cardAccountMembershipId}`,
            accountMembership: { __typename: "AccountMembership", id: cardAccountMembershipId },
          },
        },
      }
    : {}),
});

const draftCase = (accountId: unknown) => ({
  __typename: "FraudDisputeCase",
  id: "case-1",
  account: { __typename: "Account", id: accountId },
  statusInfo: { __typename: "DisputeCaseDraftStatusInfo", expiresAt: "2026-12-24T10:00:00.000Z" },
  fraudDetails: null,
  fraudCardDetails: null,
  fraudTransferDetails: null,
  victimAccountMembership: null,
  hasVictim: false,
  externalReference: null,
  supportingDocumentCollection: {
    __typename: "SupportingDocumentCollection",
    id: "collection-1",
    statusInfo: {
      __typename: "SupportingDocumentCollectionWaitingForDocumentStatusInfo",
      status: "WaitingForDocument",
    },
  },
  createdAt: "2026-11-24T10:00:00.000Z",
  updatedAt: "2026-11-24T10:00:00.000Z",
});

const createBackend = () =>
  createMockClient({
    FraudReportCurrentMember: () => Result.Ok({ __typename: "Query", accountMembership: me }),
    FraudReportMembers: () =>
      Result.Ok({
        __typename: "Query",
        accountMemberships: {
          __typename: "AccountMembershipConnection",
          pageInfo: { __typename: "PageInfo", endCursor: null, hasNextPage: false },
          edges: [me, grace].map(node => ({
            __typename: "AccountMembershipEdge",
            cursor: node.id,
            node,
          })),
        },
      }),
    FraudReportPickerTransactions: ({ accountId, canQueryCardOnTransaction }) =>
      Result.Ok({
        __typename: "Query",
        account: {
          __typename: "Account",
          id: accountId,
          transactions: {
            __typename: "TransactionConnection",
            pageInfo: { __typename: "PageInfo", endCursor: "2", hasNextPage: false },
            edges: [
              cardPayment("ada", me.id, canQueryCardOnTransaction === true),
              cardPayment("grace", grace.id, canQueryCardOnTransaction === true),
            ].map(node => ({
              __typename: "TransactionEdge",
              node,
            })),
          },
        },
      }),
    DraftFraudDisputeCase: ({ input }) =>
      Result.Ok({
        __typename: "Mutation",
        draftFraudDisputeCase: {
          __typename: "DraftFraudDisputeCaseSuccessPayload",
          disputeCase: draftCase((input as { accountId: unknown }).accountId),
        },
      }),
  });

const openFraudReport = ({ flag, rights = MEMBER_MANAGER }: { flag: boolean; rights?: Rights }) => {
  vi.mocked(useFlag).mockImplementation(name => name === "fraudReporting" && flag);
  Router.replace("AccountFraudReportRoot", { accountMembershipId: "membership-me" });

  renderWithProviders(
    <PermissionProvider
      value={Option.Some({ accountMembership: permissions(rights), settings: null })}
    >
      <FraudReportArea
        accountMembershipId="membership-me"
        accountId="account-1"
        projectName="Lakeflow"
        projectLogo={undefined}
        accentColor="#6240b5"
      />
    </PermissionProvider>,
    { client: createBackend() },
  );
};

describe("FraudReportArea", () => {
  beforeEach(() => {
    vi.mocked(useFlag).mockReset();
    vi.mocked(posthogLogger.event).mockReset();
    // jsdom has no CSS global: the member search of the victim step reads CSS.highlights
    vi.stubGlobal("CSS", {});
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("doesn't exist while the fraudReporting flag is off", async () => {
    openFraudReport({ flag: false });

    expect(await screen.findByText("Page not found")).toBeDefined();
    expect(screen.queryByRole("button", { name: "Start" })).toBeNull();
  });

  it("doesn't exist for a member who can't report fraud", async () => {
    openFraudReport({ flag: true, rights: NO_RIGHTS });

    expect(await screen.findByText("Page not found")).toBeDefined();
    expect(screen.queryByRole("button", { name: "Start" })).toBeNull();
  });

  it("opens the report on the intro, in the project's page", async () => {
    openFraudReport({ flag: true });

    expect(await screen.findByRole("button", { name: "Start" })).toBeDefined();
    expect(screen.getByText("Lakeflow")).toBeDefined();
  });

  it("goes back to the account's transactions when closed before anything is saved", async () => {
    openFraudReport({ flag: true });

    await userEvent.click(await screen.findByRole("button", { name: "Close" }));

    await waitFor(() => {
      expect(window.location.pathname).toBe("/membership-me/transactions");
    });
  });

  it("lists the victim's card payments, and leaves for the transactions on close once a draft is saved", async () => {
    const user = userEvent.setup();
    openFraudReport({ flag: true });

    await user.click(await screen.findByRole("button", { name: "Start" }));
    await user.click(await screen.findByText("No"));
    await user.click(await screen.findByRole("button", { name: /Who are you reporting for/ }));
    await user.click(await screen.findByText("Grace Hopper"));
    await user.click(screen.getByRole("button", { name: "Continue" }));

    await user.click(await screen.findByRole("button", { name: "Select transactions" }));
    const picker = (await screen.findByText("Merchant grace")).closest<HTMLElement>(
      "[role=dialog]",
    ) as HTMLElement;
    expect(within(picker).queryByText("Merchant ada")).toBeNull();

    await user.click(within(picker).getByRole("checkbox", { name: /Merchant grace/ }));
    await user.click(within(picker).getByRole("button", { name: "Confirm selection" }));
    await user.click(screen.getByRole("button", { name: "Continue" }));

    expect(await screen.findByText("Describe what happened")).toBeDefined();

    // The API can't cancel a draft yet (FRONT-2445): closing leaves, and the draft stays until it expires
    await user.click(screen.getByRole("button", { name: "Close" }));

    await waitFor(() => {
      expect(window.location.pathname).toBe("/membership-me/transactions");
    });
  });

  it("lists a cardholder's own card payments when they can only report for themselves", async () => {
    const user = userEvent.setup();
    openFraudReport({ flag: true, rights: OWN_CARD_ONLY });

    expect(await screen.findByText("English")).toBeDefined();
    await user.click(await screen.findByRole("button", { name: "Start" }));
    expect(await screen.findByText("Confirm who this report is for")).toBeDefined();
    // Changing the language reloads the page: it's offered on the intro only
    expect(screen.queryByText("English")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Continue" }));

    await user.click(await screen.findByRole("button", { name: "Select transactions" }));
    const picker = (await screen.findByText("Merchant ada")).closest<HTMLElement>(
      "[role=dialog]",
    ) as HTMLElement;
    expect(within(picker).queryByText("Merchant grace")).toBeNull();
  });

  it("goes to the account's home when closed by a member who can't see the transactions", async () => {
    openFraudReport({ flag: true, rights: OWN_CARD_ONLY });

    await userEvent.click(await screen.findByRole("button", { name: "Close" }));

    await waitFor(() => {
      expect(window.location.pathname).toBe("/membership-me");
    });
  });

  it("sends the report's start and finished steps to PostHog", async () => {
    const user = userEvent.setup();
    openFraudReport({ flag: true });

    await user.click(await screen.findByRole("button", { name: "Start" }));
    await waitFor(() => {
      expect(posthogLogger.event).toHaveBeenCalledWith("fraudReport.started", {});
    });

    await user.click(await screen.findByText("Yes"));
    await user.click(screen.getByRole("button", { name: "Continue" }));
    await screen.findByRole("button", { name: "Select transactions" });
    expect(posthogLogger.event).toHaveBeenLastCalledWith("fraudReport.stepDone", {
      step: "Victim",
    });
    expect(posthogLogger.event).toHaveBeenCalledTimes(2);
  });

  it("lists the victim's card payments for a manager who can't manage cards", async () => {
    const user = userEvent.setup();
    openFraudReport({ flag: true, rights: { ...MEMBER_MANAGER, canManageCards: false } });

    await user.click(await screen.findByRole("button", { name: "Start" }));
    await user.click(await screen.findByText("No"));
    await user.click(await screen.findByRole("button", { name: /Who are you reporting for/ }));
    await user.click(await screen.findByText("Grace Hopper"));
    await user.click(screen.getByRole("button", { name: "Continue" }));

    await user.click(await screen.findByRole("button", { name: "Select transactions" }));
    expect(await screen.findByText("Merchant grace")).toBeDefined();
  });
});
