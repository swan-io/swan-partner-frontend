import { Result } from "@bloodyowl/boxed";
import { screen, within } from "@testing-library/react";
import userEvent, { UserEvent } from "@testing-library/user-event";
import { assert, describe, expect, test } from "vitest";
import {
  CompanyRenewalInfoFragment,
  GetVerificationRenewalQuery,
  UpdateCompanyVerificationRenewalMutation,
  UpdateCompanyVerificationRenewalMutationVariables,
} from "../../../graphql/partner";
import { createMockClient, renderWithProviders } from "../../../utils/__tests__/testing";
import { Router } from "../../../utils/routes";
import { VerificationRenewalAdministratorInformation } from "../VerificationRenewalAdministratorInformation";
import { VerificationRenewalArea } from "../VerificationRenewalArea";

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

const yes = "Yes";
const powerOfAttorney = "No, but I have a power of attorney";

const radioItem = (label: string) => {
  const item = screen.getByText(label).parentElement;
  assert(item instanceof HTMLElement);
  return item;
};

const isEnabled = (element: HTMLElement) => element.getAttribute("aria-disabled") !== "true";

// Lake's RadioGroup has no aria-checked: the selected item is the one whose dot is not hidden
const isSelected = (label: string) =>
  radioItem(label).querySelector('[role="presentation"] [aria-hidden="true"]') == null;

// The backend creates every renewal with an empty typeOfRepresentation
const openNewCompanyRenewal = ({ rejectUpdate = false } = {}) => {
  let accountAdmin: CompanyRenewalInfoFragment["accountAdmin"] = {
    __typename: "CompanyVerificationRenewalAccountAdmin",
    firstName: "Camille",
    lastName: "Martin",
    email: "camille.martin@example.com",
    typeOfRepresentation: null,
    birthInfo: {
      __typename: "BirthInfo",
      birthDate: "1985-04-12",
      city: null,
      country: null,
      postalCode: null,
    },
  };

  const renewal = () => ({
    __typename: "WaitingForInformationVerificationRenewal" as const,
    id: "new-company-renewal",
    accountCountries: ["FRA" as const],
    verificationRequirements: ["LegalRepresentativeDetailsRequired" as const],
    supportingDocumentCollection: null,
    info: {
      __typename: "CompanyVerificationRenewalInfo" as const,
      type: "Company" as const,
      additionalDetails: null,
      company: {
        __typename: "CompanyVerificationRenewalCompanyInfo" as const,
        name: "Atelier Martin",
        businessActivityDescription: "Furniture restoration",
        monthlyPaymentVolume: "LessThan10000" as const,
        residencyAddress: {
          __typename: "Address" as const,
          addressLine1: "12 rue des Lilas",
          addressLine2: null,
          city: "Lyon",
          postalCode: "69003",
          country: "FRA",
        },
        ultimateBeneficialOwners: [],
      },
      accountAdmin,
    },
  });

  const createClient = () =>
    createMockClient({
      GetVerificationRenewal: () =>
        Result.Ok({
          __typename: "Query",
          projectInfo: {
            __typename: "ProjectInfo",
            id: "project-id",
            accentColor: null,
            name: "Lakeflow",
            logoUri: null,
          },
          verificationRenewal: renewal(),
        } satisfies GetVerificationRenewalQuery),
      UpdateCompanyVerificationRenewal: variables => {
        if (rejectUpdate) {
          return Result.Ok({
            __typename: "Mutation",
            updateCompanyVerificationRenewal: {
              __typename: "ForbiddenRejection",
              message: "Forbidden",
            },
          } satisfies UpdateCompanyVerificationRenewalMutation);
        }

        // The API merges a partial update: a field left out keeps its stored value
        const { input } = variables as UpdateCompanyVerificationRenewalMutationVariables;
        const update = input.accountAdmin ?? {};

        accountAdmin = {
          ...accountAdmin,
          firstName: update.firstName ?? accountAdmin.firstName,
          lastName: update.lastName ?? accountAdmin.lastName,
          email: update.email ?? accountAdmin.email,
          typeOfRepresentation: update.typeOfRepresentation ?? accountAdmin.typeOfRepresentation,
          birthInfo: {
            ...accountAdmin.birthInfo,
            birthDate: update.birthInfo?.birthDate ?? accountAdmin.birthInfo.birthDate,
          },
        };

        return Result.Ok({
          __typename: "Mutation",
          updateCompanyVerificationRenewal: {
            __typename: "UpdateCompanyVerificationRenewalSuccessPayload",
            verificationRenewal: renewal(),
          },
        } satisfies UpdateCompanyVerificationRenewalMutation);
      },
    });

  const open = () => {
    Router.replace("VerificationRenewalAdministratorInformation", {
      verificationRenewalId: "new-company-renewal",
    });

    // A new client per render: reopening reads what the backend stored, not the client cache
    return renderWithProviders(
      <VerificationRenewalArea verificationRenewalId="new-company-renewal" />,
      { client: createClient() },
    );
  };

  let rendered = open();

  const reopen = () => {
    rendered.unmount();
    rendered = open();
  };

  return { reopen };
};

describe("VerificationRenewalAdministratorInformation, new renewal", () => {
  test("asks whether the administrator is a legal representative, with no answer preselected", async () => {
    const user = userEvent.setup();
    openNewCompanyRenewal();

    expect(await screen.findByText(yes)).toBeDefined();
    expect(isEnabled(radioItem(yes))).toBe(true);
    expect(isEnabled(radioItem(powerOfAttorney))).toBe(true);
    expect(isSelected(yes)).toBe(false);
    expect(isSelected(powerOfAttorney)).toBe(false);
    expect(screen.queryByText("This field is required")).toBeNull();
    expect(isEnabled(screen.getByRole("button", { name: "Next" }))).toBe(false);

    await user.click(screen.getByText(yes));

    expect(isSelected(yes)).toBe(true);
    expect(isEnabled(screen.getByRole("button", { name: "Next" }))).toBe(true);
  });

  test("saves the answer on Next and shows it when coming back", async () => {
    const user = userEvent.setup();
    openNewCompanyRenewal();

    await user.click(await screen.findByText(powerOfAttorney));
    await user.click(screen.getByText("Next"));
    expect(await screen.findByText("Update your information")).toBeDefined();

    await user.click(screen.getByText("Back"));
    expect(await screen.findByText(powerOfAttorney)).toBeDefined();
    expect(isSelected(powerOfAttorney)).toBe(true);
    expect(isSelected(yes)).toBe(false);
  });

  test("stays on the step with an error when the answer is refused", async () => {
    const user = userEvent.setup();
    openNewCompanyRenewal({ rejectUpdate: true });

    await user.click(await screen.findByText(yes));
    await user.click(screen.getByText("Next"));

    expect(await screen.findByText("Access forbidden")).toBeDefined();
    expect(screen.getByText("camille.martin@example.com")).toBeDefined();
    expect(screen.queryByText("Update your information")).toBeNull();
  });

  test("keeps the answer chosen on the page when the modal saves", async () => {
    const user = userEvent.setup();
    openNewCompanyRenewal();

    await user.click(await screen.findByText(powerOfAttorney));
    const modal = await openEditModal(user);
    const firstName = within(modal).getByDisplayValue("Camille");
    await user.clear(firstName);
    await user.type(firstName, "Camila");
    await user.click(within(modal).getByRole("button", { name: "Validate" }));

    expect(await screen.findByText("Camila")).toBeDefined();
    expect(isSelected(powerOfAttorney)).toBe(true);
  });

  test("doesn't store the answer when only the modal saves", async () => {
    const user = userEvent.setup();
    const { reopen } = openNewCompanyRenewal();

    await user.click(await screen.findByText(powerOfAttorney));
    const modal = await openEditModal(user);
    const firstName = within(modal).getByDisplayValue("Camille");
    await user.clear(firstName);
    await user.type(firstName, "Camila");
    await user.click(within(modal).getByRole("button", { name: "Validate" }));
    expect(await screen.findByText("Camila")).toBeDefined();

    reopen();

    expect(await screen.findByText("Camila")).toBeDefined();
    expect(isSelected(powerOfAttorney)).toBe(false);
    expect(isSelected(yes)).toBe(false);
  });
});
