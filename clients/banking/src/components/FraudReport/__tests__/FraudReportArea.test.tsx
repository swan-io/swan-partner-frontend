import { Option, Result } from "@bloodyowl/boxed";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent, { UserEvent } from "@testing-library/user-event";
import { replaceUnsafe } from "@zoontek/chicane";
import { GraphQLError } from "graphql";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PermissionProvider } from "../../../hooks/usePermissions";
import {
  createMockClient,
  goThroughHistory,
  ME,
  MEMBER_MANAGER,
  MockHandlers,
  NO_FRAUD_REPORT_RIGHTS,
  OWN_CARD_ONLY,
  permissions,
  Rights,
  renderWithProviders,
} from "../../../utils/__tests__/testing";
import { useFlag } from "../../../utils/flags";
import { setPreferredLanguage } from "../../../utils/i18n";
import { posthogLogger } from "../../../utils/logger";
import { Router } from "../../../utils/routes";
import { FraudReportArea } from "../FraudReportArea";

vi.mock("../../../utils/flags", async importOriginal => ({
  ...(await importOriginal<typeof import("../../../utils/flags")>()),
  useFlag: vi.fn(),
}));

vi.mock("../../../utils/i18n", async importOriginal => ({
  ...(await importOriginal<typeof import("../../../utils/i18n")>()),
  setPreferredLanguage: vi.fn(),
}));

vi.mock("../../../utils/logger", async importOriginal => {
  const original = await importOriginal<typeof import("../../../utils/logger")>();
  return { ...original, posthogLogger: { ...original.posthogLogger, event: vi.fn() } };
});

const member = (id: string, fullName: string) => ({
  __typename: "AccountMembership",
  id,
  email: `${id}@example.com`,
  status: "Enabled",
  user: { __typename: "User", id: `user-${id}`, fullName, mobilePhoneNumber: null },
});

const me = member(ME, "Ada Lovelace");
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

const createBackend = (overrides: MockHandlers = {}) =>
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
    ...overrides,
  });

const openFraudReport = ({
  flag,
  rights = MEMBER_MANAGER,
  overrides,
}: {
  flag: boolean;
  rights?: Rights;
  overrides?: MockHandlers;
}) => {
  vi.mocked(useFlag).mockImplementation(name => name === "fraudReporting" && flag);

  renderWithProviders(
    <PermissionProvider
      value={Option.Some({ accountMembership: permissions(rights), settings: null })}
    >
      <FraudReportArea
        accountMembershipId={ME}
        accountId="account-1"
        projectName="Lakeflow"
        projectLogo={undefined}
        accentColor="#6240b5"
      />
    </PermissionProvider>,
    { client: createBackend(overrides) },
  );
};

const reportForGrace = async (user: UserEvent) => {
  await user.click(await screen.findByRole("button", { name: "Start" }));
  await user.click(await screen.findByText("No"));
  await user.click(await screen.findByRole("button", { name: /Who are you reporting for/ }));
  await user.click(await screen.findByText("Grace Hopper"));
  await user.click(screen.getByRole("button", { name: "Continue" }));
};

const openPicker = async (user: UserEvent) => {
  await user.click(await screen.findByRole("button", { name: "Select transactions" }));
  return (await screen.findByText("Merchant grace")).closest<HTMLElement>(
    "[role=dialog]",
  ) as HTMLElement;
};

const saveCase = async (user: UserEvent, picker: HTMLElement) => {
  await user.click(within(picker).getByRole("checkbox", { name: /Merchant grace/ }));
  await user.click(within(picker).getByRole("button", { name: "Confirm selection" }));
  await user.click(screen.getByRole("button", { name: "Continue" }));
};

const reportPath = Router.AccountFraudReportRoot({ accountMembershipId: ME });
const path = () => window.location.pathname;

describe("FraudReportArea", () => {
  beforeEach(() => {
    Router.replace("AccountFraudReportRoot", { accountMembershipId: ME });
    vi.mocked(useFlag).mockReset();
    vi.mocked(posthogLogger.event).mockReset();
    vi.mocked(setPreferredLanguage).mockReset();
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
    openFraudReport({ flag: true, rights: NO_FRAUD_REPORT_RIGHTS });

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

    await reportForGrace(user);

    const picker = await openPicker(user);
    expect(within(picker).queryByText("Merchant ada")).toBeNull();

    await saveCase(user, picker);

    expect(await screen.findByText("Describe what happened")).toBeDefined();

    // The API can't cancel a draft yet (FRONT-2575): closing leaves, and the draft stays until it expires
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
    expect(screen.getByText("English")).toBeDefined();
    await user.click(screen.getByRole("button", { name: "Continue" }));

    await user.click(await screen.findByRole("button", { name: "Select transactions" }));
    const picker = (await screen.findByText("Merchant ada")).closest<HTMLElement>(
      "[role=dialog]",
    ) as HTMLElement;
    expect(within(picker).queryByText("Merchant grace")).toBeNull();
  });

  it("changes the language only when another one is picked", async () => {
    const user = userEvent.setup();
    openFraudReport({ flag: true, rights: OWN_CARD_ONLY });

    await user.click(await screen.findByRole("button", { name: "Start" }));
    expect(await screen.findByText("Confirm who this report is for")).toBeDefined();

    await user.click(screen.getByRole("button", { name: "English" }));
    await user.click(await screen.findByRole("option", { name: "English" }));
    expect(setPreferredLanguage).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "English" }));
    await user.click(await screen.findByRole("option", { name: "Français" }));
    expect(setPreferredLanguage).toHaveBeenCalledWith("fr");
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
      expect(posthogLogger.event).toHaveBeenCalledWith("fraud_report:report_start", {});
    });

    await user.click(await screen.findByText("Yes"));
    await user.click(screen.getByRole("button", { name: "Continue" }));
    await screen.findByRole("button", { name: "Select transactions" });
    expect(posthogLogger.event).toHaveBeenLastCalledWith("fraud_report:step_complete", {
      step: "Victim",
    });
    expect(posthogLogger.event).toHaveBeenCalledTimes(2);
  });

  it("lists the victim's card payments for a manager who can't manage cards", async () => {
    const user = userEvent.setup();
    openFraudReport({ flag: true, rights: { ...MEMBER_MANAGER, canManageCards: false } });

    await reportForGrace(user);

    await user.click(await screen.findByRole("button", { name: "Select transactions" }));
    expect(await screen.findByText("Merchant grace")).toBeDefined();
  });

  // The flows that save a case take several seconds on a slow runner
  describe("step URLs", { timeout: 15_000 }, () => {
    it("gives each step its URL, and Back and Forward move between them with their answers", async () => {
      const user = userEvent.setup();
      openFraudReport({ flag: true });

      await reportForGrace(user);
      await screen.findByRole("button", { name: "Select transactions" });
      expect(path()).toBe(`${reportPath}/transactions`);

      await goThroughHistory("back");

      const victim = await screen.findByRole("button", { name: /Who are you reporting for/ });
      expect(within(victim).getByText("Grace Hopper")).toBeDefined();
      expect(path()).toBe(`${reportPath}/victim`);

      await goThroughHistory("forward");

      expect(await screen.findByRole("button", { name: "Select transactions" })).toBeDefined();
      expect(path()).toBe(`${reportPath}/transactions`);
    });

    it("adds the case ID to the URL once the case is saved, on earlier steps too", async () => {
      const user = userEvent.setup();
      openFraudReport({ flag: true });

      await reportForGrace(user);
      await saveCase(user, await openPicker(user));
      await waitFor(() => expect(path()).toBe(`${reportPath}/case-1/incident`));
      const length = window.history.length;

      await goThroughHistory("back");
      await waitFor(() => expect(path()).toBe(`${reportPath}/case-1/transactions`));
      await goThroughHistory("forward");
      await waitFor(() => expect(path()).toBe(`${reportPath}/case-1/incident`));
      expect(window.history.length).toBe(length);
    });

    it("leaves the report from a later step without entries that Back would reopen", async () => {
      const user = userEvent.setup();
      Router.push("AccountProfile", { accountMembershipId: ME });
      Router.push("AccountFraudReportRoot", { accountMembershipId: ME });
      openFraudReport({ flag: true });

      await reportForGrace(user);
      await waitFor(() => expect(path()).toBe(`${reportPath}/transactions`));
      await user.click(screen.getByRole("button", { name: "Close" }));
      await waitFor(() => expect(path()).toBe("/membership-me/transactions"));

      await goThroughHistory("back");

      await waitFor(() => expect(path()).toBe("/membership-me/profile"));
    });

    it.each([
      ["the first step's", "victim"],
      ["a later step's", "review"],
    ])("opens the intro on %s URL without a case", async (_, step) => {
      replaceUnsafe(`${reportPath}/${step}`);
      openFraudReport({ flag: true });

      expect(await screen.findByRole("button", { name: "Start" })).toBeDefined();
      await waitFor(() => expect(path()).toBe(reportPath));
    });
  });

  describe("saved links", { timeout: 15_000 }, () => {
    const storedCase = (overrides: Record<string, unknown> = {}) => ({
      ...draftCase("account-1"),
      fraudDetails: {
        __typename: "FraudDetails",
        reportedReason: "Manipulated",
        reportedTypology: "FakeAdvisor",
        description: "A fake advisor called me",
        discoveredAt: "2026-11-20",
        discoveryDetails: null,
        fraudsterChannels: [],
        sharedInformationWithFraudster: [],
        hasFiledPoliceComplaint: null,
      },
      reportedTransactions: {
        __typename: "TransactionConnection",
        edges: [{ __typename: "TransactionEdge", node: cardPayment("grace", grace.id, false) }],
      },
      ...overrides,
    });

    const readCase = (disputeCase: unknown) => () => Result.Ok({ disputeCase });

    const openLink = (link: string, FraudReportCase: MockHandlers[string]) => {
      replaceUnsafe(`${reportPath}/${link}`);
      openFraudReport({ flag: true, overrides: { FraudReportCase } });
    };

    it("reopens a report on its transactions step with the saved transactions", async () => {
      openLink("case-1/transactions", readCase(storedCase()));

      expect(await screen.findByText("Merchant grace")).toBeDefined();
      expect(path()).toBe(`${reportPath}/case-1/transactions`);
    });

    it("reopens a report on a later step with the saved answers", async () => {
      openLink("case-1/incident", readCase(storedCase()));

      expect(await screen.findByDisplayValue("A fake advisor called me")).toBeDefined();
      expect(path()).toBe(`${reportPath}/case-1/incident`);
    });

    it.each([
      ["is further", "case-1/review"],
      ["has no step", "case-1"],
      ["has an unknown step", "case-1/unknown"],
    ])("reopens a report on the first step left to answer when its link %s", async (_, link) => {
      openLink(link, readCase(storedCase({ fraudDetails: null })));

      expect(await screen.findByText("Describe what happened")).toBeDefined();
      await waitFor(() => expect(path()).toBe(`${reportPath}/case-1/incident`));
    });

    it.each([
      [
        "submitted",
        "This report has already been submitted",
        storedCase({
          statusInfo: {
            __typename: "DisputeCaseSubmittedStatusInfo",
            submittedAt: "2026-11-24T11:00:00.000Z",
          },
        }),
      ],
      [
        "expired",
        "This report has expired",
        storedCase({
          statusInfo: {
            __typename: "DisputeCaseExpiredStatusInfo",
            expiredAt: "2026-11-24T11:00:00.000Z",
          },
        }),
      ],
      [
        "canceled",
        "This report was canceled",
        storedCase({
          statusInfo: {
            __typename: "DisputeCaseCanceledStatusInfo",
            canceledAt: "2026-11-24T11:00:00.000Z",
          },
        }),
      ],
      ["missing", "We can't find this report", null],
      [
        "another account's",
        "We can't find this report",
        storedCase({ account: { __typename: "Account", id: "account-2" } }),
      ],
    ])("shows the page of a report that can't be reopened: %s", async (_, title, disputeCase) => {
      openLink("case-1/incident", readCase(disputeCase));

      expect(await screen.findByText(title)).toBeDefined();
      expect(screen.queryByText("Describe what happened")).toBeNull();
    });

    it("shows the page of a missing report when the members load after it", async () => {
      replaceUnsafe(`${reportPath}/case-1/incident`);
      openFraudReport({
        flag: true,
        overrides: {
          FraudReportCase: readCase(null),
          // Two pages: the report is read before the last one loads
          FraudReportMembers: ({ after }) =>
            Result.Ok({
              __typename: "Query",
              accountMemberships: {
                __typename: "AccountMembershipConnection",
                pageInfo: {
                  __typename: "PageInfo",
                  endCursor: after == null ? "1" : null,
                  hasNextPage: after == null,
                },
                edges: [
                  {
                    __typename: "AccountMembershipEdge",
                    cursor: after == null ? me.id : grace.id,
                    node: after == null ? me : grace,
                  },
                ],
              },
            }),
        },
      });

      expect(await screen.findByText("We can't find this report")).toBeDefined();
    });

    it("keeps the language while a document uploads, as changing it reloads the page", async () => {
      const user = userEvent.setup();
      // An upload that never ends
      vi.stubGlobal(
        "XMLHttpRequest",
        class {
          upload = { addEventListener: () => {} };
          addEventListener() {}
          open() {}
          send() {}
          abort() {}
        },
      );
      const base = storedCase();
      replaceUnsafe(`${reportPath}/case-1/documents`);
      openFraudReport({
        flag: true,
        overrides: {
          FraudReportCase: readCase({
            ...base,
            fraudDetails: { ...base.fraudDetails, fraudsterChannels: ["Phone"] },
            fraudCardDetails: {
              __typename: "FraudCardDetails",
              isLostOrStolen: false,
              lostOrStolenNoticedAt: null,
              hasContactedMerchant: false,
            },
          }),
          GenerateSupportingDocumentUploadUrl: () =>
            Result.Ok({
              generateSupportingDocumentUploadUrl: {
                __typename: "GenerateSupportingDocumentUploadUrlSuccessPayload",
                supportingDocumentId: "document-1",
                upload: { url: "https://upload.example", fields: [] },
              },
            }),
        },
      });

      const input = await screen.findByLabelText(/Police report/);
      expect(screen.getByRole<HTMLButtonElement>("button", { name: "English" }).disabled).toBe(
        false,
      );

      await user.upload(input, new File(["file"], "report.pdf", { type: "application/pdf" }));

      await waitFor(() =>
        expect(screen.getByRole<HTMLButtonElement>("button", { name: "English" }).disabled).toBe(
          true,
        ),
      );
    });

    it("reads the report again after a failed load", async () => {
      const user = userEvent.setup();
      let calls = 0;
      openLink("case-1/incident", () =>
        calls++ === 0
          ? Result.Error([new GraphQLError("Internal server error")])
          : readCase(storedCase())(),
      );

      await user.click(await screen.findByRole("button", { name: "Try again" }));

      expect(await screen.findByDisplayValue("A fake advisor called me")).toBeDefined();
    });
  });
});
