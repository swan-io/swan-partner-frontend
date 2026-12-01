import { screen, within } from "@testing-library/react";
import userEvent, { UserEvent } from "@testing-library/user-event";
import { assert, describe, expect, test } from "vitest";
import { CompanyRenewalInfoFragment, GetVerificationRenewalQuery } from "../../../graphql/partner";
import { createMockClient, renderWithProviders } from "../../../utils/__tests__/testing";
import { VerificationRenewalAdministratorInformation } from "../VerificationRenewalAdministratorInformation";

const underage = "Must be at least 18 years old";
const currentYear = new Date().getUTCFullYear();

const renderAdministratorInformation = (birthYear: number) =>
  renderWithProviders(
    <VerificationRenewalAdministratorInformation
      accountHolderType="Company"
      verificationRenewalId="verification-renewal-id"
      previousStep={undefined}
      verificationRenewal={
        {
          __typename: "WaitingForInformationVerificationRenewal",
          id: "verification-renewal-id",
          verificationRequirements: ["AccountAdminDetailsRequired"],
        } as unknown as GetVerificationRenewalQuery["verificationRenewal"]
      }
      info={
        {
          __typename: "CompanyVerificationRenewalInfo",
          type: "Company",
          accountAdmin: {
            firstName: "Camille",
            lastName: "Martin",
            email: "camille.martin@example.com",
            typeOfRepresentation: "LegalRepresentative",
            birthInfo: { birthDate: `${birthYear}-01-01` },
          },
        } as unknown as CompanyRenewalInfoFragment
      }
    />,
    { client: createMockClient({}) },
  );

const openEditModal = async (user: UserEvent) => {
  await user.click(screen.getByRole("button", { name: "Edit" }));
  const modal = (await screen.findByText("Edit information")).closest("[role=dialog]");
  assert(modal instanceof HTMLElement);
  return modal;
};

describe("VerificationRenewalAdministratorInformation", () => {
  test("refuses a typed birth date under 18", async () => {
    const user = userEvent.setup();
    renderAdministratorInformation(currentYear - 30);
    const modal = await openEditModal(user);

    const year = within(modal).getByPlaceholderText("Year");
    await user.clear(year);
    await user.type(year, String(currentYear - 10));
    await user.tab();

    expect(await within(modal).findByText(underage)).toBeDefined();
  });

  test("refuses a saved birth date under 18 on submit", async () => {
    const user = userEvent.setup();
    renderAdministratorInformation(currentYear - 10);
    const modal = await openEditModal(user);

    await user.click(within(modal).getByRole("button", { name: "Validate" }));

    expect(await within(modal).findByText(underage)).toBeDefined();
  });
});
