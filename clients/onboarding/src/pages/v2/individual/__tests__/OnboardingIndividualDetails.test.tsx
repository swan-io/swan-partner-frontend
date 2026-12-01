import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test } from "vitest";
import {
  createMockClient,
  renderWithProviders,
} from "../../../../../../banking/src/utils/__tests__/testing";
import { IndividualOnboardingFragment } from "../../../../graphql/partner";
import { OnboardingIndividualDetails } from "../OnboardingIndividualDetails";

const underage = "Must be at least 18 years old";
const currentYear = new Date().getUTCFullYear();

const renderDetails = (birthYear: number) =>
  renderWithProviders(
    <OnboardingIndividualDetails
      onboarding={
        {
          id: "onboarding-id",
          accountInfo: { country: "FRA" },
          accountAdmin: { birthInfo: { birthDate: `${birthYear}-01-01` } },
        } as NonNullable<IndividualOnboardingFragment>
      }
      serverValidationErrors={[]}
    />,
    { client: createMockClient({}) },
  );

describe("OnboardingIndividualDetails", () => {
  test("refuses a typed birth date under 18", async () => {
    const user = userEvent.setup();
    renderDetails(currentYear - 30);

    const year = screen.getByPlaceholderText("Year");
    await user.clear(year);
    await user.type(year, String(currentYear - 10));
    await user.tab();

    expect(await screen.findByText(underage)).toBeDefined();
  });

  test("refuses a saved birth date under 18 on submit", async () => {
    const user = userEvent.setup();
    renderDetails(currentYear - 10);

    await user.click(screen.getByRole("button", { name: "Next" }));

    expect(await screen.findByText(underage)).toBeDefined();
  });
});
