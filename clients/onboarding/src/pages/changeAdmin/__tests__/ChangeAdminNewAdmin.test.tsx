import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test } from "vitest";
import {
  createMockClient,
  renderWithProviders,
} from "../../../../../banking/src/utils/__tests__/testing";
import { ChangeAdminNewAdmin } from "../ChangeAdminNewAdmin";

const underage = "Must be at least 18 years old";
const currentYear = new Date().getUTCFullYear();

const renderNewAdmin = (birthYear: number) =>
  renderWithProviders(
    <ChangeAdminNewAdmin
      initialValues={{
        isNewAdminLegalRepresentative: true,
        firstName: "Camille",
        lastName: "Martin",
        email: "camille.martin@example.com",
        phoneNumber: "+33612345678",
        birthDate: `${birthYear}-01-01`,
        birthCountry: "FRA",
      }}
      changeAdminRequestId="request-id"
      previousStep="ChangeAdminContext2"
      nextStep="ChangeAdminDocuments"
    />,
    { client: createMockClient({}) },
  );

describe("ChangeAdminNewAdmin", () => {
  test("refuses a typed birth date under 18", async () => {
    const user = userEvent.setup();
    renderNewAdmin(currentYear - 30);

    const year = screen.getByPlaceholderText("Year");
    await user.clear(year);
    await user.type(year, String(currentYear - 10));
    await user.tab();

    expect(await screen.findByText(underage)).toBeDefined();
  });

  test("refuses a saved birth date under 18 on submit", async () => {
    const user = userEvent.setup();
    renderNewAdmin(currentYear - 10);

    await user.click(screen.getByRole("button", { name: "Next" }));

    expect(await screen.findByText(underage)).toBeDefined();
  });
});
