import { Array, Option } from "@bloodyowl/boxed";
import { ClientError, useForwardAsyncDataPagination, useQuery } from "@bloodyowl/graphql-client";
import { FraudReportPickerRow } from "@swan-io/shared-business/src/utils/fraudReport/picker";
import {
  FraudReportPickerFilters,
  pickerFilterTypes,
  toExecutionDateBounds,
} from "@swan-io/shared-business/src/utils/fraudReport/pickerFilters";
import { FraudReportDateSort } from "@swan-io/shared-business/src/utils/fraudReport/transactions";
import dayjs from "dayjs";
import { useCallback, useState } from "react";
import {
  FraudReportPickerTransactionsDocument,
  FraudReportPickerTransactionsQuery,
  TransactionsFiltersInput,
} from "../../graphql/partner";
import {
  getCardAccountMembershipId,
  getReportableRail,
  getReportingWindowStart,
  isReportableType,
} from "../../utils/fraudReport";
import { toSearchFilter } from "../../utils/search";

// The API's maximum page size: card rows are filtered by victim on the client, so fewer pages
export const PAGE_SIZE = 100;

type Node = NonNullable<
  NonNullable<FraudReportPickerTransactionsQuery["account"]>["transactions"]
>["edges"][number]["node"];

const toTransactionsFilters = (filters: FraudReportPickerFilters): TransactionsFiltersInput => {
  const windowStart = getReportingWindowStart();
  const { isAfterExecutionDate, isBeforeExecutionDate } = toExecutionDateBounds(filters);
  const isAfter =
    isAfterExecutionDate != null && dayjs(isAfterExecutionDate).isAfter(windowStart)
      ? isAfterExecutionDate
      : windowStart.toISOString();

  return {
    type: filters.types ?? pickerFilterTypes,
    status: ["Booked", "Deferred"],
    // Like every search in the app, nothing under 3 characters is sent
    search: toSearchFilter(filters.search),
    amount: filters.amount,
    isAfterExecutionDate: isAfter,
    // A range entirely before the window gets no transaction, rather than bounds the wrong way round
    isBeforeExecutionDate:
      isBeforeExecutionDate != null && dayjs(isBeforeExecutionDate).isBefore(isAfter)
        ? isAfter
        : isBeforeExecutionDate,
  };
};

const toPickerRow = (node: Node, windowStart: dayjs.Dayjs): Option<FraudReportPickerRow> => {
  const { type } = node;

  // Narrows the type for the row: getReportableRail turns down the other types anyway
  if (!isReportableType(type)) {
    return Option.None();
  }

  return getReportableRail(
    { type, status: node.statusInfo.status, executionDate: node.executionDate },
    windowStart,
  ).map(rail => ({
    transaction: {
      id: node.id,
      rail,
      type,
      executionDate: node.executionDate,
      counterparty: node.counterparty,
      amount: { value: node.amount.value, currency: node.amount.currency },
    },
    cardAccountMembershipId:
      "cardDetails" in node ? getCardAccountMembershipId(node.cardDetails) : null,
    // The API doesn't say yet which transactions are in a submitted case (FRONT-2447)
    alreadyReported: false,
  }));
};

export type FraudReportTransactions = {
  rows: FraudReportPickerRow[];
  loading: boolean;
  hasMore: boolean;
  onEndReached: () => void;
  onFiltersChange: (filters: FraudReportPickerFilters) => void;
  onSortChange: (direction: FraudReportDateSort) => void;
  // The picker has no error state: the page decides how to show it. A failed page also
  // empties `rows`: graphql-client drops the pages already loaded
  error: Option<ClientError>;
};

export const useFraudReportTransactions = ({
  accountId,
  canQueryCardOnTransaction,
}: {
  accountId: string;
  // Without it, card rows have no account membership, so the picker lists none
  canQueryCardOnTransaction: boolean;
}): FraudReportTransactions => {
  const [filters, setFilters] = useState(() => toTransactionsFilters({}));
  const [direction, setDirection] = useState<FraudReportDateSort>("Desc");

  // New variables reload the list from its first page; setVariables adds a page to it
  const [data, { isLoading, setVariables }] = useQuery(FraudReportPickerTransactionsDocument, {
    accountId,
    first: PAGE_SIZE,
    filters,
    direction,
    canQueryCardOnTransaction,
  });

  const connection = useForwardAsyncDataPagination(
    data.mapOk(({ account }) => account?.transactions),
  );

  const page = connection.toOption().flatMap(result => result.toOption());

  // The query's window is set when the filters are, so a picker left open past midnight UTC
  // still gets a day the API now finds too old: each render drops it
  const windowStart = getReportingWindowStart();

  const rows = page
    .flatMap(transactions => Option.fromNullable(transactions))
    .map(({ edges }) => Array.filterMap(edges, ({ node }) => toPickerRow(node, windowStart)))
    .getOr([]);

  const nextCursor = page
    .flatMap(transactions => Option.fromNullable(transactions?.pageInfo))
    .flatMap(({ hasNextPage, endCursor }) =>
      hasNextPage === true ? Option.fromNullable(endCursor) : Option.None(),
    )
    .toUndefined();

  // Asking twice for the same cursor sets the same variables, so no second request
  const onEndReached = useCallback(() => {
    if (nextCursor != null) {
      setVariables({ after: nextCursor });
    }
  }, [nextCursor, setVariables]);

  const onFiltersChange = useCallback((filters: FraudReportPickerFilters) => {
    setFilters(toTransactionsFilters(filters));
  }, []);

  return {
    rows,
    loading: isLoading,
    hasMore: nextCursor != null,
    onEndReached,
    onFiltersChange,
    onSortChange: setDirection,
    error: connection
      .toOption()
      .flatMap(result => result.match({ Ok: () => Option.None(), Error: Option.Some })),
  };
};
