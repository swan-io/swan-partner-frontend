import { pickerFilterTypes } from "@swan-io/shared-business/src/utils/fraudReport/pickerFilters";
import { getTransactionRail } from "@swan-io/shared-business/src/utils/fraudReport/rail";
import dayjs from "dayjs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  canReportOnRail,
  getReportableRail,
  getReportingWindowStart,
  isReportableType,
} from "../fraudReport";

const NOW = "2026-12-03T10:00:00.000Z";

const noPermission = {
  canReportAnyCardFraud: false,
  canReportOwnCardFraud: false,
  canReportAnyTransferFraud: false,
  canReportOwnTransferFraud: false,
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(NOW));
});

afterEach(() => {
  vi.useRealTimers();
});

describe("getReportableRail", () => {
  const recent = "2026-11-20T09:00:00.000Z";

  it.each([
    ["CardOutDebit", "Card"],
    ["SepaCreditTransferOut", "Transfer"],
    ["SepaInstantCreditTransferOut", "Transfer"],
    ["InternationalCreditTransferOut", "Transfer"],
    ["InternalCreditTransferOut", "Transfer"],
  ])("reports a booked %s on the %s rail", (type, rail) => {
    expect(getReportableRail({ type, status: "Booked", executionDate: recent }).toUndefined()).toBe(
      rail,
    );
  });

  it.each(["CardOutCredit", "SepaCreditTransferIn", "InternalDirectDebitOut", "FeesOut"])(
    "doesn't report a %s",
    type => {
      expect(getReportableRail({ type, status: "Booked", executionDate: recent }).isNone()).toBe(
        true,
      );
    },
  );

  it("accepts a deferred card payment but not a deferred transfer", () => {
    expect(
      getReportableRail({
        type: "CardOutDebit",
        status: "Deferred",
        executionDate: recent,
      }).isSome(),
    ).toBe(true);
    expect(
      getReportableRail({
        type: "SepaCreditTransferOut",
        status: "Deferred",
        executionDate: recent,
      }).isNone(),
    ).toBe(true);
  });

  it("returns nothing for a pending, rejected or canceled transaction", () => {
    for (const status of ["Pending", "Rejected", "Canceled", "Upcoming"] as const) {
      expect(
        getReportableRail({ type: "CardOutDebit", status, executionDate: recent }).isNone(),
      ).toBe(true);
    }
  });

  it("returns nothing for a transaction executed before the 13-month window", () => {
    const windowStart = getReportingWindowStart();

    expect(
      getReportableRail({
        type: "CardOutDebit",
        status: "Booked",
        executionDate: windowStart.toISOString(),
      }).isSome(),
    ).toBe(true);
    expect(
      getReportableRail({
        type: "CardOutDebit",
        status: "Booked",
        executionDate: windowStart.subtract(1, "minute").toISOString(),
      }).isNone(),
    ).toBe(true);
  });

  it("starts the window 13 months ago, at the next day", () => {
    expect(getReportingWindowStart().toISOString()).toBe(
      dayjs.utc("2025-11-04T00:00:00.000Z").toISOString(),
    );
  });
});

describe("isReportableType", () => {
  it("accepts the types the picker lists, each of which has a rail", () => {
    expect(pickerFilterTypes.every(type => isReportableType(type))).toBe(true);
    expect(pickerFilterTypes.every(type => getTransactionRail(type).isSome())).toBe(true);
  });
});

describe("canReportOnRail", () => {
  const own = { accountMembershipId: "membership-1", cardAccountMembershipId: "membership-1" };
  const other = { accountMembershipId: "membership-1", cardAccountMembershipId: "membership-2" };

  it("lets a member who may report any card report every card payment", () => {
    const permissions = { ...noPermission, canReportAnyCardFraud: true };

    expect(canReportOnRail("Card", permissions, own)).toBe(true);
    expect(canReportOnRail("Card", permissions, other)).toBe(true);
    expect(
      canReportOnRail("Card", permissions, {
        accountMembershipId: "membership-1",
        cardAccountMembershipId: null,
      }),
    ).toBe(true);
  });

  it("lets a member who may report their own cards report only those", () => {
    const permissions = { ...noPermission, canReportOwnCardFraud: true };

    expect(canReportOnRail("Card", permissions, own)).toBe(true);
    expect(canReportOnRail("Card", permissions, other)).toBe(false);
    expect(
      canReportOnRail("Card", permissions, {
        accountMembershipId: "membership-1",
        cardAccountMembershipId: null,
      }),
    ).toBe(false);
  });

  it("lets a member with either transfer permission report a transfer", () => {
    expect(
      canReportOnRail("Transfer", { ...noPermission, canReportAnyTransferFraud: true }, other),
    ).toBe(true);
    expect(
      canReportOnRail("Transfer", { ...noPermission, canReportOwnTransferFraud: true }, other),
    ).toBe(true);
  });

  it("doesn't let a member report a rail they have no permission for", () => {
    expect(canReportOnRail("Card", { ...noPermission, canReportAnyTransferFraud: true }, own)).toBe(
      false,
    );
    expect(canReportOnRail("Transfer", { ...noPermission, canReportAnyCardFraud: true }, own)).toBe(
      false,
    );
  });
});
