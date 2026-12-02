import { describe, expect, it } from "vitest";
import { AccountMembershipPermissionsFragment } from "../../graphql/partner";
import { getPermissionMatrix } from "../usePermissions";

type AccountStatus = "Opened" | "Suspended";

type Rights = Partial<
  Pick<
    AccountMembershipPermissionsFragment,
    | "canViewAccount"
    | "canInitiatePayments"
    | "canManageAccountMembership"
    | "canManageCards"
    | "legalRepresentative"
  >
> & {
  status?: AccountMembershipPermissionsFragment["statusInfo"]["status"];
  cardCount?: number;
  accountStatus?: AccountStatus;
};

const membership = ({
  status = "Enabled",
  cardCount = 0,
  accountStatus = "Opened",
  ...rights
}: Rights = {}): AccountMembershipPermissionsFragment => ({
  __typename: "AccountMembership",
  id: "membership-1",
  canViewAccount: false,
  canManageBeneficiaries: false,
  canInitiatePayments: false,
  canManageAccountMembership: false,
  canManageCards: false,
  legalRepresentative: false,
  ...rights,
  // The matrix only matches on status, so one typename serves every status here
  statusInfo: { __typename: "AccountMembershipEnabledStatusInfo", status },
  allCards: { __typename: "CardConnection", totalCount: cardCount },
  account: {
    __typename: "Account",
    id: "account-1",
    statusInfo:
      accountStatus === "Opened"
        ? { __typename: "AccountOpenedStatus", status: "Opened" }
        : { __typename: "AccountSuspendedStatus", status: "Suspended" },
    paymentLevel: "Unlimited",
    merchantProfiles: { __typename: "MerchantProfileConnection", totalCount: 0 },
  },
});

const fraudRights = (rights: Rights = {}) => {
  const matrix = getPermissionMatrix({ accountMembership: membership(rights), settings: null });
  return {
    anyCard: matrix.canReportAnyCardFraud,
    ownCard: matrix.canReportOwnCardFraud,
    anyTransfer: matrix.canReportAnyTransferFraud,
    ownTransfer: matrix.canReportOwnTransferFraud,
    otherMember: matrix.canReportFraudForOtherMember,
  };
};

const NONE = {
  anyCard: false,
  ownCard: false,
  anyTransfer: false,
  ownTransfer: false,
  otherMember: false,
};
const ALL_FOR_OTHERS = { ...NONE, anyCard: true, anyTransfer: true, otherMember: true };

describe("fraud report permissions", () => {
  it("lets a member with canViewAccount and canManageAccountMembership report for any member", () => {
    expect(fraudRights({ canViewAccount: true, canManageAccountMembership: true })).toEqual(
      ALL_FOR_OTHERS,
    );
  });

  it("requires canViewAccount and canManageAccountMembership together to report for others", () => {
    expect(fraudRights({ canManageAccountMembership: true })).toEqual(NONE);
    expect(fraudRights({ canViewAccount: true })).toEqual(NONE);
  });

  it("doesn't need canManageCards to report another member's card fraud", () => {
    expect(fraudRights({ canViewAccount: true, canManageCards: true })).toEqual(NONE);
    expect(
      fraudRights({ canViewAccount: true, canManageAccountMembership: true, canManageCards: false })
        .anyCard,
    ).toBe(true);
  });

  it("lets a cardholder without canViewAccount report fraud on their own cards only", () => {
    expect(fraudRights({ cardCount: 1 })).toEqual({ ...NONE, ownCard: true });
  });

  it("doesn't let a member without cards or rights report anything", () => {
    expect(fraudRights()).toEqual(NONE);
  });

  it("lets a member with canViewAccount and canInitiatePayments report their own transfers only", () => {
    expect(fraudRights({ canViewAccount: true, canInitiatePayments: true })).toEqual({
      ...NONE,
      ownTransfer: true,
    });
  });

  it("requires canViewAccount and canInitiatePayments together for own transfers", () => {
    expect(fraudRights({ canInitiatePayments: true }).ownTransfer).toBe(false);
    expect(fraudRights({ canViewAccount: true }).ownTransfer).toBe(false);
  });

  it("still lets a member report fraud when the account is suspended", () => {
    const suspended = { accountStatus: "Suspended" } as const;

    expect(
      fraudRights({ ...suspended, canViewAccount: true, canManageAccountMembership: true }),
    ).toEqual(ALL_FOR_OTHERS);
    expect(fraudRights({ ...suspended, canViewAccount: true, canInitiatePayments: true })).toEqual({
      ...NONE,
      ownTransfer: true,
    });
    expect(fraudRights({ ...suspended, cardCount: 1 })).toEqual({ ...NONE, ownCard: true });
  });

  it("doesn't let a member name another victim without canManageAccountMembership", () => {
    expect(
      fraudRights({ legalRepresentative: true, canViewAccount: true, canInitiatePayments: true })
        .otherMember,
    ).toBe(false);
  });

  it("gives no fraud right to a membership that isn't Enabled", () => {
    for (const status of ["BindingUserError", "Suspended", "Disabled", "InvitationSent"] as const) {
      expect(
        fraudRights({
          status,
          legalRepresentative: true,
          canViewAccount: true,
          canInitiatePayments: true,
          canManageCards: true,
          canManageAccountMembership: true,
          cardCount: 2,
        }),
      ).toEqual(NONE);
    }
  });
});
