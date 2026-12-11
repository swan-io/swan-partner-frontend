import { Option, Result } from "@bloodyowl/boxed";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PermissionProvider } from "../../hooks/usePermissions";
import {
  createMockClient,
  ME,
  MEMBER_MANAGER,
  NO_FRAUD_REPORT_RIGHTS,
  OWN_CARD_ONLY,
  OWN_TRANSFER_ONLY,
  permissions,
  Rights,
  renderWithProviders,
} from "../../utils/__tests__/testing";
import { useFlag } from "../../utils/flags";
import { Router } from "../../utils/routes";
import { ProfilePage } from "../ProfilePage";

vi.mock("../../utils/flags", async importOriginal => ({
  ...(await importOriginal<typeof import("../../utils/flags")>()),
  useFlag: vi.fn(),
}));

const openProfile = ({
  rights = MEMBER_MANAGER,
  flag = true,
}: {
  rights?: Rights;
  flag?: boolean;
} = {}) => {
  vi.mocked(useFlag).mockImplementation(name => name === "fraudReporting" && flag);
  Router.replace("AccountProfile", { accountMembershipId: ME });

  renderWithProviders(
    <PermissionProvider
      value={Option.Some({ accountMembership: permissions(rights), settings: null })}
    >
      <ProfilePage
        accountMembershipId={ME}
        accentColor="#6240b5"
        additionalInfo={{}}
        email="ada@example.com"
      />
    </PermissionProvider>,
    {
      client: createMockClient({
        ProfilePage: () =>
          Result.Ok({
            __typename: "Query",
            projectInfo: {
              __typename: "ProjectInfo",
              id: "project-1",
              B2BMembershipIDVerification: false,
            },
            user: {
              __typename: "User",
              id: "user-me",
              firstName: "Ada",
              preferredLastName: "Lovelace",
              fullName: "Ada Lovelace",
              mobilePhoneNumber: null,
              birthDate: null,
            },
          }),
      }),
    },
  );
};

const expectNoFraudReportTile = async () => {
  expect(await screen.findByText("Support")).toBeDefined();
  expect(screen.queryByText("Report transactions")).toBeNull();
};

describe("ProfilePage fraud report entry point", () => {
  beforeEach(() => {
    vi.mocked(useFlag).mockReset();
  });

  it("opens the fraud report from the Support section", async () => {
    openProfile();

    const link = await screen.findByRole("link", { name: "Report a fraud" });
    expect(link.getAttribute("href")).toBe(
      Router.AccountFraudReportRoot({ accountMembershipId: ME }),
    );

    await userEvent.click(link);

    await waitFor(() => {
      expect(window.location.pathname).toBe(
        Router.AccountFraudReportRoot({ accountMembershipId: ME }),
      );
    });
  });

  it.each([
    [
      "a member who may report any card payment or transfer",
      { ...MEMBER_MANAGER, canInitiatePayments: false },
    ],
    ["a cardholder who may report their own card payments", OWN_CARD_ONLY],
    ["a member who may report their own transfers", OWN_TRANSFER_ONLY],
  ])("offers it to %s", async (_, rights) => {
    openProfile({ rights });

    expect(await screen.findByText("Report transactions")).toBeDefined();
  });

  it("offers nothing while the fraudReporting flag is off", async () => {
    openProfile({ flag: false });

    await expectNoFraudReportTile();
  });

  it("offers nothing to a member with no fraud report permission", async () => {
    openProfile({ rights: NO_FRAUD_REPORT_RIGHTS });

    await expectNoFraudReportTile();
  });
});
