import { Option } from "@bloodyowl/boxed";
import { pickerFilterTypes } from "@swan-io/shared-business/src/utils/fraudReport/pickerFilters";
import { getTransactionRail } from "@swan-io/shared-business/src/utils/fraudReport/rail";
import {
  FraudReportRail,
  FraudReportTransactionType,
} from "@swan-io/shared-business/src/utils/fraudReport/types";
import dayjs from "dayjs";
import { match } from "ts-pattern";
import { FraudReportPickerCardDetailsFragment, TransactionStatus } from "../graphql/partner";

// The API takes transactions executed in the last 13 months only
const REPORTING_WINDOW_MONTHS = 13;

export const isReportableType = (type: string): type is FraudReportTransactionType =>
  pickerFilterTypes.some(item => item === type);

// The API takes booked or deferred card payments, and booked transfers only. The picker's status
// filter applies to every type, so its query also returns deferred transfers
const isReportableStatus = (rail: FraudReportRail, status: TransactionStatus) =>
  match(rail)
    .with("Card", () => status === "Booked" || status === "Deferred")
    .with("Transfer", () => status === "Booked")
    .exhaustive();

// Rounded to the next day, so no transaction the API finds too old is offered. It also keeps the
// picker's input equal through the day: filters that map to the same input don't reload the list
export const getReportingWindowStart = () =>
  dayjs.utc().subtract(REPORTING_WINDOW_MONTHS, "month").add(1, "day").startOf("day");

type ReportableTransaction = {
  type: string;
  status: TransactionStatus;
  executionDate: string;
};

// None when the API wouldn't take the transaction in a fraud report
export const getReportableRail = (
  { type, status, executionDate }: ReportableTransaction,
  windowStart: dayjs.Dayjs = getReportingWindowStart(),
): Option<FraudReportRail> =>
  !dayjs(executionDate).isBefore(windowStart)
    ? getTransactionRail(type).filter(rail => isReportableStatus(rail, status))
    : Option.None();

export const getCardAccountMembershipId = (
  cardDetails: FraudReportPickerCardDetailsFragment | null | undefined,
) =>
  match(cardDetails)
    .with({ __typename: "CardOutDetails" }, ({ card }) => card?.accountMembership.id ?? null)
    .otherwise(() => null);

type FraudReportPermissions = {
  canReportAnyCardFraud: boolean;
  canReportOwnCardFraud: boolean;
  canReportAnyTransferFraud: boolean;
  canReportOwnTransferFraud: boolean;
};

export const hasFraudReportPermission = (permissions: FraudReportPermissions) =>
  permissions.canReportAnyCardFraud ||
  permissions.canReportOwnCardFraud ||
  permissions.canReportAnyTransferFraud ||
  permissions.canReportOwnTransferFraud;

// Transfers carry no initiator: a member who may report only their own transfers can't be told
// which ones they made, so every transfer is offered, as in the picker
export const canReportOnRail = (
  rail: FraudReportRail,
  permissions: FraudReportPermissions,
  {
    accountMembershipId,
    cardAccountMembershipId,
  }: { accountMembershipId: string; cardAccountMembershipId: string | null },
) =>
  match(rail)
    .with(
      "Card",
      () =>
        permissions.canReportAnyCardFraud ||
        (permissions.canReportOwnCardFraud && cardAccountMembershipId === accountMembershipId),
    )
    .with(
      "Transfer",
      () => permissions.canReportAnyTransferFraud || permissions.canReportOwnTransferFraud,
    )
    .exhaustive();
