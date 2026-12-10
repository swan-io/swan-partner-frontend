import { Option, Result } from "@bloodyowl/boxed";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import dayjs from "dayjs";
import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AccountMembershipPermissionsFragment, TransactionStatus } from "../../graphql/partner";
import { PermissionProvider } from "../../hooks/usePermissions";
import { createMockClient, renderWithProviders } from "../../utils/__tests__/testing";
import { useFlag } from "../../utils/flags";
import { Router } from "../../utils/routes";
import { TransactionDetail } from "../TransactionDetail";

vi.mock("../../utils/flags", async importOriginal => ({
  ...(await importOriginal<typeof import("../../utils/flags")>()),
  useFlag: vi.fn(),
}));

const ME = "membership-me";

type Rights = Pick<
  AccountMembershipPermissionsFragment,
  "canViewAccount" | "canManageAccountMembership" | "canManageCards" | "canInitiatePayments"
> & { cardCount?: number };

// May report any card payment and any transfer
const MEMBER_MANAGER: Rights = {
  canViewAccount: true,
  canManageAccountMembership: true,
  canManageCards: true,
  canInitiatePayments: true,
};

// A cardholder with no other right: they may report their own card payments only
const OWN_CARD_ONLY: Rights = {
  canViewAccount: false,
  canManageAccountMembership: false,
  canManageCards: false,
  canInitiatePayments: false,
  cardCount: 1,
};

// May report the transfers they made, no card payment
const OWN_TRANSFER_ONLY: Rights = {
  canViewAccount: true,
  canManageAccountMembership: false,
  canManageCards: false,
  canInitiatePayments: true,
};

const NO_RIGHTS: Rights = {
  canViewAccount: true,
  canManageAccountMembership: false,
  canManageCards: false,
  canInitiatePayments: false,
};

const permissions = ({
  cardCount = 0,
  ...rights
}: Rights): AccountMembershipPermissionsFragment => ({
  __typename: "AccountMembership",
  id: ME,
  canManageBeneficiaries: false,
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

type Transaction = {
  rail: "Card" | "Transfer";
  type?: string;
  status?: TransactionStatus;
  executionDate?: string;
  cardAccountMembershipId?: string;
};

const yesterday = () => dayjs().subtract(1, "day").toISOString();

const statusInfo = (status: TransactionStatus, date: string) => ({
  __typename: `${status}TransactionStatusInfo`,
  status,
  ...(status === "Booked" ? { bookingDate: date } : {}),
  ...(status === "Pending" ? { pendingEndDate: null } : {}),
});

const toGraphQLTransaction = (
  {
    rail,
    type = rail === "Card" ? "CardOutDebit" : "SepaCreditTransferOut",
    status = "Booked",
    executionDate = yesterday(),
    cardAccountMembershipId = ME,
  }: Transaction,
  {
    canQueryCardOnTransaction,
    canQueryCardOwner,
  }: { canQueryCardOnTransaction: boolean; canQueryCardOwner: boolean },
) => ({
  __typename: rail === "Card" ? "CardTransaction" : "SEPACreditTransferTransaction",
  id: "transaction-1",
  type,
  side: "Debit",
  label: rail === "Card" ? "Bakery" : "Rent",
  reference: "",
  counterparty: rail === "Card" ? "Bakery" : "Landlord",
  amount: { __typename: "Amount", value: "12.50", currency: "EUR" },
  statusInfo: statusInfo(status, executionDate),
  executionDate,
  createdAt: executionDate,
  updatedAt: executionDate,
  statementCanBeGenerated: false,
  feesType: null,
  originTransaction: null,
  ...(rail === "Card"
    ? {
        merchant: null,
        enrichedTransactionInfo: null,
        payment: null,
        originalAmount: null,
        reservedAmount: null,
        reservedAmountReleasedAt: null,
        ...(canQueryCardOnTransaction
          ? {
              cardDetails: {
                __typename: "CardOutDetails",
                maskedPan: "XXXXXXXXXXXX1234",
                card: {
                  __typename: "Card",
                  id: `card-${cardAccountMembershipId}`,
                  accountMembership: {
                    __typename: "AccountMembership",
                    id: cardAccountMembershipId,
                    user: {
                      __typename: "User",
                      id: `user-${cardAccountMembershipId}`,
                      fullName: "Ada Lovelace",
                    },
                  },
                },
              },
            }
          : {}),
        ...(canQueryCardOwner
          ? {
              fraudReportCardDetails: {
                __typename: "CardOutDetails",
                card: {
                  __typename: "Card",
                  id: `card-${cardAccountMembershipId}`,
                  accountMembership: {
                    __typename: "AccountMembership",
                    id: cardAccountMembershipId,
                  },
                },
              },
            }
          : {}),
      }
    : {
        beneficiary: null,
        debtor: { __typename: "SEPACreditTransferDebtor", name: "Ada Lovelace", IBAN: null },
        creditor: { __typename: "SEPACreditTransferCreditor", name: "Landlord", IBAN: null },
      }),
});

const openTransaction = ({
  transaction,
  rights = MEMBER_MANAGER,
  flag = true,
}: {
  transaction: Transaction;
  rights?: Rights;
  flag?: boolean;
}) => {
  vi.mocked(useFlag).mockImplementation(name => name === "fraudReporting" && flag);

  renderWithProviders(
    <PermissionProvider
      value={Option.Some({ accountMembership: permissions(rights), settings: null })}
    >
      <TransactionDetail accountMembershipId={ME} transactionId="transaction-1" large={true} />
    </PermissionProvider>,
    {
      client: createMockClient({
        Transaction: ({ canQueryCardOnTransaction, canQueryCardOwner }) =>
          Result.Ok({
            __typename: "Query",
            transaction: toGraphQLTransaction(transaction, {
              canQueryCardOnTransaction: canQueryCardOnTransaction === true,
              canQueryCardOwner: canQueryCardOwner === true,
            }),
          }),
      }),
    },
  );
};

// The amount shows once the transaction is loaded
const waitForTransaction = () => screen.findByText("-€12.50");

// jsdom lays nothing out, so the tab bar has no room: the tabs not shown sit in its "More" menu
const openSupportTab = async () => {
  await userEvent.click(await screen.findByRole("button", { name: /More/ }));
  await userEvent.click(within(await screen.findByRole("menu")).getByText("Support"));
};

// TabView also renders every label in a hidden copy used to measure the tabs, so a Support tab
// would be found here even in the "More" menu
const expectNoSupportTab = async () => {
  await waitForTransaction();
  expect(screen.queryByText("Support")).toBeNull();
};

describe("TransactionDetail fraud report entry point", () => {
  beforeEach(() => {
    vi.mocked(useFlag).mockReset();
  });

  it("opens the fraud report from the Support tab of a reportable card payment", async () => {
    openTransaction({ transaction: { rail: "Card" } });

    await openSupportTab();

    expect(await screen.findByText("I don't recognize this transaction")).toBeDefined();
    const link = screen.getByText("Report this transaction").closest("a");
    expect(link?.getAttribute("href")).toBe(
      Router.AccountFraudReportRoot({ accountMembershipId: ME }),
    );
  });

  it("goes back to the details when the next transaction can't be reported", async () => {
    vi.mocked(useFlag).mockImplementation(name => name === "fraudReporting");
    const transactions: Record<string, Transaction> = {
      reportable: { rail: "Card" },
      notReportable: { rail: "Card", status: "Pending" },
    };

    const Panel = () => {
      const [transactionId, setTransactionId] = useState("reportable");

      return (
        <PermissionProvider
          value={Option.Some({ accountMembership: permissions(MEMBER_MANAGER), settings: null })}
        >
          <button type="button" onClick={() => setTransactionId("notReportable")}>
            Next
          </button>

          <TransactionDetail accountMembershipId={ME} transactionId={transactionId} large={true} />
        </PermissionProvider>
      );
    };

    renderWithProviders(<Panel />, {
      client: createMockClient({
        Transaction: ({ id, canQueryCardOnTransaction, canQueryCardOwner }) =>
          Result.Ok({
            __typename: "Query",
            transaction: {
              ...toGraphQLTransaction(transactions[String(id)] as Transaction, {
                canQueryCardOnTransaction: canQueryCardOnTransaction === true,
                canQueryCardOwner: canQueryCardOwner === true,
              }),
              id,
            },
          }),
      }),
    });

    await openSupportTab();
    expect(await screen.findByText("Report this transaction")).toBeDefined();

    await userEvent.click(screen.getByRole("button", { name: "Next" }));

    expect(await screen.findByText("Pending")).toBeDefined();
    expect(screen.queryByText("Report this transaction")).toBeNull();
  });

  it("offers nothing while the fraudReporting flag is off", async () => {
    openTransaction({ transaction: { rail: "Card" }, flag: false });

    await expectNoSupportTab();
  });

  it("offers nothing on a transaction the API wouldn't take", async () => {
    openTransaction({ transaction: { rail: "Card", type: "CardOutCredit" } });

    await expectNoSupportTab();
  });

  it("offers nothing on a pending card payment", async () => {
    openTransaction({ transaction: { rail: "Card", status: "Pending" } });

    await expectNoSupportTab();
  });

  it("offers nothing on a transaction older than 13 months", async () => {
    openTransaction({
      transaction: { rail: "Card", executionDate: dayjs().subtract(14, "month").toISOString() },
    });

    await expectNoSupportTab();
  });

  it("lets a member who may report any card report another member's card payment", async () => {
    openTransaction({ transaction: { rail: "Card", cardAccountMembershipId: "membership-grace" } });

    await openSupportTab();

    expect(await screen.findByText("Report this transaction")).toBeDefined();
  });

  it("lets a member who may report any card but can't see the card report it", async () => {
    openTransaction({
      transaction: { rail: "Card", cardAccountMembershipId: "membership-grace" },
      rights: { ...MEMBER_MANAGER, canManageCards: false },
    });

    await openSupportTab();

    expect(await screen.findByText("Report this transaction")).toBeDefined();
  });

  it("lets a member who may report any transfer report one they didn't make", async () => {
    openTransaction({
      transaction: { rail: "Transfer" },
      rights: { ...MEMBER_MANAGER, canInitiatePayments: false },
    });

    await openSupportTab();

    expect(await screen.findByText("Report this transaction")).toBeDefined();
  });

  it("doesn't show a cardholder another member's card", async () => {
    openTransaction({
      transaction: { rail: "Card", cardAccountMembershipId: "membership-grace" },
      rights: OWN_CARD_ONLY,
    });

    await waitForTransaction();
    expect(screen.queryByText("Ada Lovelace")).toBeNull();
    expect(screen.queryByText(/1234/)).toBeNull();
  });

  it("lets a cardholder report a payment made with their own card", async () => {
    openTransaction({ transaction: { rail: "Card" }, rights: OWN_CARD_ONLY });

    await openSupportTab();

    expect(await screen.findByText("Report this transaction")).toBeDefined();
  });

  it("doesn't let a cardholder report a payment made with another member's card", async () => {
    openTransaction({
      transaction: { rail: "Card", cardAccountMembershipId: "membership-grace" },
      rights: OWN_CARD_ONLY,
    });

    await expectNoSupportTab();
  });

  it("lets a member who may report their own transfers report a transfer", async () => {
    openTransaction({ transaction: { rail: "Transfer" }, rights: OWN_TRANSFER_ONLY });

    await openSupportTab();

    expect(await screen.findByText("Report this transaction")).toBeDefined();
  });

  it("doesn't let a member report a card payment with only a transfer permission", async () => {
    openTransaction({ transaction: { rail: "Card" }, rights: OWN_TRANSFER_ONLY });

    await expectNoSupportTab();
  });

  it("offers nothing to a member with no fraud report permission", async () => {
    openTransaction({ transaction: { rail: "Transfer" }, rights: NO_RIGHTS });

    await expectNoSupportTab();
  });
});
