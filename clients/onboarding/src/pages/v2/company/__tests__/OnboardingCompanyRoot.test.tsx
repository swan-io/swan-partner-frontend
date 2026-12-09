import { Result } from "@bloodyowl/boxed";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { GraphQLError } from "graphql";
import { isMatching } from "ts-pattern";
import { describe, expect, test } from "vitest";
import {
  createMockClient,
  renderWithProviders,
} from "../../../../../../banking/src/utils/__tests__/testing";
import { CompanyOnboardingFragment } from "../../../../graphql/partner";
import { OnboardingCompanyRoot } from "../OnboardingCompanyRoot";

const underage = "Must be at least 18 years old";
const currentYear = new Date().getUTCFullYear();

const bornInParis = { city: "Paris", country: "FRA", postalCode: "75001" };

const renderRoot = (birthDate: string, client = createMockClient({}), birthPlace = bornInParis) =>
  renderWithProviders(
    <OnboardingCompanyRoot
      serverValidationErrors={[]}
      onboarding={
        {
          id: "onboarding-id",
          accountInfo: { country: "FRA" },
          accountAdmin: null,
          projectInfo: { id: "project-id" },
          company: {
            // up to 3 characters, so the company search doesn't query the registry
            name: "ABC",
            legalFormCode: "5710",
            companyType: "Company",
            address: { country: "FRA" },
            relatedIndividuals: [
              {
                __typename: "CompanyLegalRepresentative",
                type: "LegalRepresentative",
                firstName: "Camille",
                lastName: "Martin",
                birthInfo: { birthDate, ...birthPlace },
                legalRepresentative: { roles: ["Président"] },
              },
            ],
          },
        } as unknown as NonNullable<CompanyOnboardingFragment>
      }
    />,
    { client },
  );

const pickRepresentativeAndContinue = async () => {
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: /Who are you/ }));
  await user.click(await screen.findByRole("option", { name: /Camille Martin/ }));
  await user.click(screen.getByRole("button", { name: "Next" }));
};

describe("OnboardingCompanyRoot", () => {
  test.each([
    { case: "with a full birth date", birthDate: `${currentYear - 10}-01-01` },
    { case: "with only a birth month", birthDate: `${currentYear - 10}-01` },
    { case: "with only a birth year", birthDate: `${currentYear - 10}` },
  ])(
    "refuses a registry representative under 18 $case picked as the account admin",
    async ({ birthDate }) => {
      renderRoot(birthDate);

      await pickRepresentativeAndContinue();

      expect(await screen.findByText(underage)).toBeDefined();
    },
  );

  test.each([
    { case: "aged 18 or more", birthDate: `${currentYear - 30}-01-01` },
    { case: "aged 18 or more with only a birth month", birthDate: `${currentYear - 30}-01` },
    { case: "with a birth date in another format", birthDate: `01/${currentYear - 10}` },
  ])("sends a registry representative $case to the API", async ({ birthDate }) => {
    renderRoot(
      birthDate,
      createMockClient({
        UpdatePublicCompanyAccountHolderOnboarding: variables =>
          isMatching(
            { input: { accountAdmin: { lastName: "Martin", birthInfo: { birthDate } } } },
            variables,
          )
            ? Result.Error([new GraphQLError("Internal server error")])
            : Result.Ok({
                updatePublicCompanyAccountHolderOnboarding: { __typename: "ValidationRejection" },
              }),
      }),
    );

    await pickRepresentativeAndContinue();

    expect(await screen.findByText("An error occurred")).toBeDefined();
    expect(screen.queryByText(underage)).toBeNull();
  });

  test("sends a registry representative born outside France without their saved birth postal code", async () => {
    const birthDate = `${currentYear - 30}-01-01`;
    renderRoot(
      birthDate,
      createMockClient({
        UpdatePublicCompanyAccountHolderOnboarding: variables =>
          isMatching(
            { input: { accountAdmin: { lastName: "Martin", birthInfo: { postalCode: "" } } } },
            variables,
          )
            ? Result.Error([new GraphQLError("Internal server error")])
            : Result.Ok({
                updatePublicCompanyAccountHolderOnboarding: { __typename: "ValidationRejection" },
              }),
      }),
      { city: "Heerlen", country: "NLD", postalCode: "6411" },
    );

    await pickRepresentativeAndContinue();

    expect(await screen.findByText("An error occurred")).toBeDefined();
  });
});
