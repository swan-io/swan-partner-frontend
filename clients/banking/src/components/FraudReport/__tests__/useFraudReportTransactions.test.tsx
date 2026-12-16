import { Option, Result } from "@bloodyowl/boxed";
import { ClientContext } from "@bloodyowl/graphql-client";
import { FraudReportPickerRow } from "@swan-io/shared-business/src/utils/fraudReport/picker";
import { act, renderHook, waitFor } from "@testing-library/react";
import dayjs from "dayjs";
import { GraphQLError } from "graphql";
import { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TransactionStatus, TransactionTypeEnum } from "../../../graphql/partner";
import { createMockClient, MockHandlers } from "../../../utils/__tests__/testing";
import { PAGE_SIZE, useFraudReportTransactions } from "../useFraudReportTransactions";

const NOW = "2026-12-03T10:00:00.000Z";

type Node = {
  id: string;
  type: TransactionTypeEnum;
  status: TransactionStatus;
  executionDate: string;
  counterparty: string;
  amount: string;
  cardAccountMembershipId?: string;
  // The API answers card payments with any of the card transaction types
  typename?: "CardTransaction" | "InPersonCardTransaction" | "OnlineCardTransaction";
};

const card = (
  id: string,
  cardAccountMembershipId: string,
  overrides: Partial<Node> = {},
): Node => ({
  id,
  type: "CardOutDebit",
  status: "Booked",
  executionDate: "2026-11-20T09:00:00.000Z",
  counterparty: `Merchant ${id}`,
  amount: "12.50",
  cardAccountMembershipId,
  ...overrides,
});

const transfer = (id: string, overrides: Partial<Node> = {}): Node => ({
  id,
  type: "SepaCreditTransferOut",
  status: "Booked",
  executionDate: "2026-11-21T09:00:00.000Z",
  counterparty: `Beneficiary ${id}`,
  amount: "100.00",
  ...overrides,
});

const toGraphQLNode = (node: Node, canQueryCardOnTransaction: boolean) => ({
  __typename: node.type.startsWith("Card")
    ? (node.typename ?? "CardTransaction")
    : "SEPACreditTransferTransaction",
  id: node.id,
  type: node.type,
  statusInfo: { __typename: `${node.status}TransactionStatusInfo`, status: node.status },
  executionDate: node.executionDate,
  counterparty: node.counterparty,
  amount: { __typename: "Amount", value: node.amount, currency: "EUR" },
  ...(node.type.startsWith("Card") && canQueryCardOnTransaction
    ? {
        cardDetails:
          node.cardAccountMembershipId == null
            ? null
            : {
                __typename: "CardOutDetails",
                card: {
                  __typename: "Card",
                  id: `card-${node.cardAccountMembershipId}`,
                  accountMembership: {
                    __typename: "AccountMembership",
                    id: node.cardAccountMembershipId,
                  },
                },
              },
      }
    : {}),
});

type Filters = {
  type?: string[];
  status?: string[];
  search?: string;
  amount?: string;
  isAfterExecutionDate?: string;
  isBeforeExecutionDate?: string;
};

// A fake API: applies the filters it gets to the account's transactions, most recent first, then
// pages them in the asked order
const transactions = (nodes: Node[]) => (variables: Record<string, unknown>) => {
  const filters = (variables.filters ?? {}) as Filters;
  const first = Number(variables.first);
  const start = variables.after == null ? 0 : Number(variables.after);

  if (
    filters.isAfterExecutionDate != null &&
    filters.isBeforeExecutionDate != null &&
    filters.isBeforeExecutionDate < filters.isAfterExecutionDate
  ) {
    return Result.Error([new GraphQLError("isBeforeExecutionDate is before isAfterExecutionDate")]);
  }

  const matching = nodes.filter(
    node =>
      (filters.type == null || filters.type.includes(node.type)) &&
      (filters.status == null || filters.status.includes(node.status)) &&
      (filters.search == null ||
        node.counterparty.toLowerCase().includes(filters.search.toLowerCase())) &&
      (filters.amount == null || Number(filters.amount) === Number(node.amount)) &&
      (filters.isAfterExecutionDate == null ||
        node.executionDate >= filters.isAfterExecutionDate) &&
      (filters.isBeforeExecutionDate == null || node.executionDate < filters.isBeforeExecutionDate),
  );

  const ordered = variables.direction === "Asc" ? matching.toReversed() : matching;
  const page = ordered.slice(start, start + first);

  return Result.Ok({
    __typename: "Query",
    account: {
      __typename: "Account",
      id: variables.accountId,
      transactions: {
        __typename: "TransactionConnection",
        pageInfo: {
          __typename: "PageInfo",
          endCursor: String(start + page.length),
          hasNextPage: start + first < matching.length,
        },
        edges: page.map(node => ({
          __typename: "TransactionEdge",
          node: toGraphQLNode(node, variables.canQueryCardOnTransaction === true),
        })),
      },
    },
  });
};

const renderTransactions = (handlers: MockHandlers, { canQueryCardOnTransaction = true } = {}) => {
  const client = createMockClient(handlers);

  return renderHook(
    () => useFraudReportTransactions({ accountId: "account-1", canQueryCardOnTransaction }),
    {
      wrapper: ({ children }: { children: ReactNode }) => (
        <ClientContext.Provider value={client}>{children}</ClientContext.Provider>
      ),
    },
  );
};

type HookResult = ReturnType<typeof renderTransactions>["result"];

const ids = (result: HookResult) => result.current.rows.map(({ transaction }) => transaction.id);

const waitForLoaded = (result: HookResult) =>
  waitFor(() => {
    expect(result.current.loading).toBe(false);
    expect(result.current.rows.length + (result.current.error.isSome() ? 1 : 0)).toBeGreaterThan(0);
  });

const range = (count: number, make: (index: number) => Node) =>
  Array.from({ length: count }, (_, index) => make(index));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(NOW));
});

afterEach(() => {
  vi.useRealTimers();
});

describe("useFraudReportTransactions", () => {
  it("lists only the reportable transactions of the last 13 months", async () => {
    const { result } = renderTransactions({
      FraudReportPickerTransactions: transactions([
        card("card-booked", "membership-1"),
        card("card-deferred", "membership-1", { status: "Deferred" }),
        card("card-pending", "membership-1", { status: "Pending" }),
        card("card-released", "membership-1", { status: "Released" }),
        card("card-credit", "membership-1", { type: "CardOutCredit" }),
        transfer("sepa"),
        transfer("instant", { type: "SepaInstantCreditTransferOut" }),
        transfer("international", { type: "InternationalCreditTransferOut" }),
        transfer("internal", { type: "InternalCreditTransferOut" }),
        transfer("transfer-deferred", { status: "Deferred" }),
        transfer("transfer-pending", { status: "Pending" }),
        transfer("transfer-in", { type: "SepaCreditTransferIn" }),
        transfer("direct-debit", { type: "SepaDirectDebitOut" }),
        transfer("fees", { type: "FeesOut" }),
        // 13 months back is 2025-11-03 at 10:00 UTC: the list starts on the next day
        transfer("in-window", { executionDate: "2025-11-04T00:00:00.000Z" }),
        transfer("too-old", { executionDate: "2025-11-03T23:59:59.000Z" }),
      ]),
    });

    await waitForLoaded(result);

    expect(ids(result)).toEqual([
      "card-booked",
      "card-deferred",
      "sepa",
      "instant",
      "international",
      "internal",
      "in-window",
    ]);
    expect(result.current.error).toEqual(Option.None());
  });

  it("drops the window's first day once the picker stays open past midnight UTC", async () => {
    const { result, rerender } = renderTransactions({
      FraudReportPickerTransactions: transactions([
        transfer("first-day", { executionDate: "2025-11-04T00:00:00.000Z" }),
        transfer("second-day", { executionDate: "2025-11-05T00:00:00.000Z" }),
      ]),
    });

    await waitForLoaded(result);
    expect(ids(result)).toEqual(["first-day", "second-day"]);

    vi.setSystemTime(new Date("2026-12-04T00:00:01.000Z"));
    rerender();

    expect(ids(result)).toEqual(["second-day"]);
  });

  it("leaves the transactions that can't be reported out of the pages", async () => {
    const { result } = renderTransactions({
      FraudReportPickerTransactions: transactions([
        ...range(PAGE_SIZE, index =>
          card(`pending-${index}`, "membership-1", { status: "Pending" }),
        ),
        ...range(PAGE_SIZE, index => transfer(`fees-${index}`, { type: "FeesOut" })),
        transfer("sepa"),
      ]),
    });

    await waitForLoaded(result);

    // The first page already holds a reportable transaction, with no more pages to load
    expect(ids(result)).toEqual(["sepa"]);
    expect(result.current.hasMore).toBe(false);
  });

  it("gives the picker each row with its card's account membership", async () => {
    const { result } = renderTransactions({
      FraudReportPickerTransactions: transactions([
        card("card-1", "membership-1", {
          executionDate: "2026-11-20T09:00:00.000Z",
          counterparty: "Coffee shop",
          amount: "4.20",
        }),
        card("in-person", "membership-2", { typename: "InPersonCardTransaction" }),
        card("online", "membership-3", { typename: "OnlineCardTransaction" }),
        card("card-without-details", "membership-1", { cardAccountMembershipId: undefined }),
        transfer("transfer-1", {
          executionDate: "2026-11-21T09:00:00.000Z",
          counterparty: "Landlord",
          amount: "950.00",
        }),
      ]),
    });

    await waitForLoaded(result);

    expect(result.current.rows).toEqual([
      {
        transaction: {
          id: "card-1",
          rail: "Card",
          type: "CardOutDebit",
          executionDate: "2026-11-20T09:00:00.000Z",
          counterparty: "Coffee shop",
          amount: { value: "4.20", currency: "EUR" },
        },
        cardAccountMembershipId: "membership-1",
        alreadyReported: false,
      },
      {
        transaction: {
          id: "in-person",
          rail: "Card",
          type: "CardOutDebit",
          executionDate: "2026-11-20T09:00:00.000Z",
          counterparty: "Merchant in-person",
          amount: { value: "12.50", currency: "EUR" },
        },
        cardAccountMembershipId: "membership-2",
        alreadyReported: false,
      },
      {
        transaction: {
          id: "online",
          rail: "Card",
          type: "CardOutDebit",
          executionDate: "2026-11-20T09:00:00.000Z",
          counterparty: "Merchant online",
          amount: { value: "12.50", currency: "EUR" },
        },
        cardAccountMembershipId: "membership-3",
        alreadyReported: false,
      },
      // The API leaves the card out when the user can't see it: no victim matches it
      {
        transaction: {
          id: "card-without-details",
          rail: "Card",
          type: "CardOutDebit",
          executionDate: "2026-11-20T09:00:00.000Z",
          counterparty: "Merchant card-without-details",
          amount: { value: "12.50", currency: "EUR" },
        },
        cardAccountMembershipId: null,
        alreadyReported: false,
      },
      {
        transaction: {
          id: "transfer-1",
          rail: "Transfer",
          type: "SepaCreditTransferOut",
          executionDate: "2026-11-21T09:00:00.000Z",
          counterparty: "Landlord",
          amount: { value: "950.00", currency: "EUR" },
        },
        cardAccountMembershipId: null,
        alreadyReported: false,
      },
    ] satisfies FraudReportPickerRow[]);
  });

  it("loads the next page on onEndReached, and only once for the same page", async () => {
    const { result } = renderTransactions({
      FraudReportPickerTransactions: transactions(
        range(PAGE_SIZE * 2 + 5, index => transfer(`transfer-${index}`)),
      ),
    });

    await waitForLoaded(result);

    expect(result.current.rows).toHaveLength(PAGE_SIZE);
    expect(result.current.hasMore).toBe(true);

    act(() => {
      result.current.onEndReached();
      result.current.onEndReached();
    });

    expect(result.current.loading).toBe(true);

    await waitFor(() => expect(result.current.rows).toHaveLength(PAGE_SIZE * 2));
    expect(result.current.loading).toBe(false);
    expect(result.current.hasMore).toBe(true);

    // The picker calls again once the page is in, while the end of its list is still in view
    act(() => result.current.onEndReached());

    await waitFor(() => expect(result.current.rows).toHaveLength(PAGE_SIZE * 2 + 5));
    expect(result.current.loading).toBe(false);
    expect(result.current.hasMore).toBe(false);
    expect(new Set(ids(result)).size).toBe(PAGE_SIZE * 2 + 5);

    act(() => result.current.onEndReached());

    expect(result.current.loading).toBe(false);
    expect(result.current.rows).toHaveLength(PAGE_SIZE * 2 + 5);
  });

  it("maps the picker's filters to the API's", async () => {
    const { result } = renderTransactions({
      FraudReportPickerTransactions: transactions([
        card("coffee-match", "membership-1", {
          counterparty: "Coffee shop",
          amount: "4.20",
          executionDate: "2026-11-10T09:00:00.000Z",
        }),
        card("coffee-other-amount", "membership-1", {
          counterparty: "Coffee shop",
          amount: "5.00",
          executionDate: "2026-11-10T09:00:00.000Z",
        }),
        card("coffee-first-day", "membership-1", {
          counterparty: "Coffee shop",
          amount: "4.20",
          // The picker's dates are the user's days
          executionDate: dayjs("2026-11-09T12:00").toISOString(),
        }),
        card("coffee-last-day", "membership-1", {
          counterparty: "Coffee shop",
          amount: "4.20",
          executionDate: dayjs("2026-11-12T12:00").toISOString(),
        }),
        card("coffee-before", "membership-1", {
          counterparty: "Coffee shop",
          amount: "4.20",
          executionDate: dayjs("2026-11-08T12:00").toISOString(),
        }),
        card("coffee-after", "membership-1", {
          counterparty: "Coffee shop",
          amount: "4.20",
          executionDate: dayjs("2026-11-13T12:00").toISOString(),
        }),
        transfer("coffee-transfer", {
          counterparty: "Coffee shop",
          amount: "4.20",
          executionDate: "2026-11-10T09:00:00.000Z",
        }),
        card("bakery", "membership-1", {
          counterparty: "Bakery",
          amount: "4.20",
          executionDate: "2026-11-10T09:00:00.000Z",
        }),
      ]),
    });

    await waitForLoaded(result);
    expect(result.current.rows).toHaveLength(8);

    act(() =>
      result.current.onFiltersChange({
        search: "coffee",
        amount: "4.20",
        fromDate: "2026-11-09",
        toDate: "2026-11-12",
        types: ["CardOutDebit"],
      }),
    );

    await waitFor(() =>
      expect(ids(result)).toEqual(["coffee-match", "coffee-first-day", "coffee-last-day"]),
    );
    expect(result.current.loading).toBe(false);
  });

  it("keeps the 13 months limit when the start date is older", async () => {
    const { result } = renderTransactions({
      FraudReportPickerTransactions: transactions([
        transfer("in-window", { executionDate: "2025-11-05T09:00:00.000Z" }),
        transfer("too-old", { executionDate: "2025-10-01T09:00:00.000Z" }),
      ]),
    });

    await waitForLoaded(result);

    act(() => result.current.onFiltersChange({ fromDate: "2025-01-01", toDate: "2025-12-31" }));

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(ids(result)).toEqual(["in-window"]);
  });

  it("doesn't send a search shorter than 3 characters", async () => {
    const { result } = renderTransactions({
      FraudReportPickerTransactions: transactions([
        transfer("landlord", { counterparty: "Landlord" }),
        transfer("bakery", { counterparty: "Bakery" }),
      ]),
    });

    await waitForLoaded(result);

    act(() => result.current.onFiltersChange({ search: "zz" }));

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(ids(result)).toEqual(["landlord", "bakery"]);
  });

  it("loads the list again from the first page when the filters change, then without them", async () => {
    const { result } = renderTransactions({
      FraudReportPickerTransactions: transactions([
        ...range(PAGE_SIZE + 1, index =>
          transfer(`landlord-${index}`, { counterparty: "Landlord" }),
        ),
        transfer("bakery-1", { counterparty: "Bakery" }),
      ]),
    });

    await waitForLoaded(result);

    act(() => result.current.onEndReached());
    await waitFor(() => expect(result.current.rows).toHaveLength(PAGE_SIZE + 2));

    act(() => result.current.onFiltersChange({ search: "bakery" }));

    expect(result.current.loading).toBe(true);

    await waitFor(() => expect(ids(result)).toEqual(["bakery-1"]));
    expect(result.current.loading).toBe(false);
    expect(result.current.hasMore).toBe(false);

    // Sent when the picker closes
    act(() => result.current.onFiltersChange({}));

    expect(result.current.loading).toBe(true);

    await waitFor(() => expect(result.current.rows).toHaveLength(PAGE_SIZE));
    expect(result.current.loading).toBe(false);
    expect(result.current.hasMore).toBe(true);
    expect(ids(result)[0]).toBe("landlord-0");
  });

  it("loads the list again from the first page in the date order the picker asks for", async () => {
    const { result } = renderTransactions({
      FraudReportPickerTransactions: transactions(
        range(PAGE_SIZE + 1, index =>
          transfer(`transfer-${index}`, {
            executionDate: dayjs("2026-11-30T09:00:00.000Z").subtract(index, "hour").toISOString(),
          }),
        ),
      ),
    });

    await waitForLoaded(result);

    act(() => result.current.onEndReached());
    await waitFor(() => expect(result.current.rows).toHaveLength(PAGE_SIZE + 1));

    act(() => result.current.onSortChange("Asc"));

    expect(result.current.loading).toBe(true);

    await waitFor(() => expect(ids(result)[0]).toBe(`transfer-${PAGE_SIZE}`));
    expect(result.current.rows).toHaveLength(PAGE_SIZE);
    expect(result.current.loading).toBe(false);
    expect(result.current.hasMore).toBe(true);

    // Sent when the picker closes
    act(() => result.current.onSortChange("Desc"));

    await waitFor(() => expect(ids(result)[0]).toBe("transfer-0"));
    expect(result.current.rows).toHaveLength(PAGE_SIZE);
    expect(result.current.loading).toBe(false);
  });

  it("gives no card a membership when the user can't read other members' cards", async () => {
    const { result } = renderTransactions(
      {
        FraudReportPickerTransactions: transactions([
          card("card-1", "membership-1"),
          transfer("transfer-1"),
        ]),
      },
      { canQueryCardOnTransaction: false },
    );

    await waitForLoaded(result);

    expect(
      result.current.rows.map(({ transaction, cardAccountMembershipId }) => [
        transaction.id,
        cardAccountMembershipId,
      ]),
    ).toEqual([
      ["card-1", null],
      ["transfer-1", null],
    ]);
  });

  it("lists nothing when the dates are all before the 13 months", async () => {
    const { result } = renderTransactions({
      FraudReportPickerTransactions: transactions([
        transfer("in-window", { executionDate: "2025-11-05T09:00:00.000Z" }),
        transfer("too-old", { executionDate: "2024-03-01T09:00:00.000Z" }),
      ]),
    });

    await waitForLoaded(result);

    act(() => result.current.onFiltersChange({ fromDate: "2024-01-01", toDate: "2024-06-30" }));

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(ids(result)).toEqual([]);
    expect(result.current.error).toEqual(Option.None());
  });

  it("returns the error when a later page can't be loaded", async () => {
    const pages = transactions(range(PAGE_SIZE + 1, index => transfer(`transfer-${index}`)));

    const { result } = renderTransactions({
      FraudReportPickerTransactions: variables =>
        variables.after == null
          ? pages(variables)
          : Result.Error([new GraphQLError("Internal server error")]),
    });

    await waitForLoaded(result);

    act(() => result.current.onEndReached());

    await waitFor(() => expect(result.current.error.isSome()).toBe(true));
    expect(result.current.loading).toBe(false);
    expect(result.current.hasMore).toBe(false);
    expect(result.current.rows).toEqual([]);
  });

  it("returns the error when the transactions can't be loaded", async () => {
    const { result } = renderTransactions({
      FraudReportPickerTransactions: () => Result.Error([new GraphQLError("Forbidden")]),
    });

    await waitForLoaded(result);

    expect(result.current.error.isSome()).toBe(true);
    expect(result.current.rows).toEqual([]);
    expect(result.current.hasMore).toBe(false);
  });
});
