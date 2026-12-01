import { screen, within } from "@testing-library/react";
import userEvent, { UserEvent } from "@testing-library/user-event";
import { assert, describe, expect, test } from "vitest";
import {
  createMockClient,
  renderWithProviders,
} from "../../../../../../banking/src/utils/__tests__/testing";
import { CompanyOnboardingFragment, RelatedIndividualType } from "../../../../graphql/partner";
import { OnboardingCompanyOwnership } from "../OnboardingCompanyOwnership";

const underage = "Must be at least 18 years old";
const currentYear = new Date().getUTCFullYear();

const person = (type: RelatedIndividualType, birthYear: number) => ({
  __typename: `Company${type}`,
  type,
  firstName: "Camille",
  lastName: "Martin",
  sex: "Female",
  email: null,
  nationality: "FRA",
  taxIdentificationNumber: null,
  birthInfo: {
    birthDate: `${birthYear}-01-01`,
    city: "Paris",
    country: "FRA",
    postalCode: "75001",
  },
  address: { addressLine1: "1 rue de la Paix", city: "Paris", postalCode: "75002", country: "FRA" },
  unitedStatesTaxInfo: { isUnitedStatesPerson: false, unitedStatesTaxIdentificationNumber: null },
  legalRepresentative: type === "UltimateBeneficialOwner" ? undefined : { roles: ["CEO"] },
  ultimateBeneficialOwner:
    type === "LegalRepresentative"
      ? undefined
      : { qualificationType: "Ownership", ownership: { totalPercentage: 50, type: "Direct" } },
});

const renderOwnership = (individual: ReturnType<typeof person>) =>
  renderWithProviders(
    <OnboardingCompanyOwnership
      nextStep="Finalize"
      serverValidationErrors={[]}
      onboarding={
        {
          id: "onboarding-id",
          accountInfo: { country: "FRA" },
          accountAdmin: null,
          statusInfo: { __typename: "OnboardingValidStatusInfo" },
          company: { address: { country: "FRA" }, relatedIndividuals: [individual] },
        } as unknown as NonNullable<CompanyOnboardingFragment>
      }
    />,
    { client: createMockClient({}) },
  );

const openEditModal = async (user: UserEvent) => {
  await user.click(screen.getByRole("button", { name: "Open actions" }));
  await user.click(await screen.findByText("Edit"));
  const modal = (await screen.findByText("Are you adding an Individual or Company?")).closest(
    "[role=dialog]",
  );
  assert(modal instanceof HTMLElement);
  return modal;
};

const typeBirthYear = async (user: UserEvent, modal: HTMLElement, birthYear: number) => {
  const year = within(modal).getByPlaceholderText("Year");
  await user.clear(year);
  await user.type(year, String(birthYear));
  await user.tab();
};

describe("OnboardingCompanyOwnership", () => {
  test.each([
    { type: "LegalRepresentative", title: "Edit a legal representative" },
    {
      type: "LegalRepresentativeAndUltimateBeneficialOwner",
      title: "Edit a legal representative and company owner",
    },
  ] as const)("refuses a typed birth date under 18 for a $type", async ({ type, title }) => {
    const user = userEvent.setup();
    renderOwnership(person(type, currentYear - 30));
    const modal = await openEditModal(user);

    await user.click(within(modal).getByRole("button", { name: "Next" }));
    await screen.findByText(title);
    await typeBirthYear(user, modal, currentYear - 10);

    expect(await within(modal).findByText(underage)).toBeDefined();
  });

  test("refuses a beneficial owner under 18 once changed to a legal representative", async () => {
    const user = userEvent.setup();
    renderOwnership(person("UltimateBeneficialOwner", currentYear - 10));
    const modal = await openEditModal(user);

    await user.click(within(modal).getByText("Ultimate Beneficial Owner (UBO)"));
    await user.click(await screen.findByRole("option", { name: "Legal representative" }));
    await user.click(within(modal).getByRole("button", { name: "Next" }));
    await screen.findByText("Edit a legal representative");
    await user.click(within(modal).getByRole("button", { name: "Next" }));

    expect(await within(modal).findByText(underage)).toBeDefined();
  });

  test("lets a beneficial owner born this year through to the address", async () => {
    const user = userEvent.setup();
    renderOwnership(person("UltimateBeneficialOwner", currentYear - 30));
    const modal = await openEditModal(user);

    await user.click(within(modal).getByRole("button", { name: "Next" }));
    await screen.findByText("Edit a company owner (UBO)");
    await typeBirthYear(user, modal, currentYear);
    await user.click(within(modal).getByRole("button", { name: "Next" }));

    expect(await within(modal).findByText("Country of residence")).toBeDefined();
  });
});
