import { describe, expect, it } from "vitest";
import {
  CompanyAccountHolderOnboardingAccountAdmin,
  CompanyRelatedIndividual,
  RelatedIndividualInput,
} from "../../graphql/partner";
import {
  cleanData,
  getBirthPostalCodeInput,
  isBirthPostalCodeRequired,
  isCompanyRegistrationNumberRequired,
  namesMatch,
  toBirthInfoInput,
  toSovereignCountry,
  transformRelatedIndividualsToInput,
  upsertAccountAdminInRelatedIndividuals,
} from "../onboarding";

const asIndividuals = (individuals: unknown[]) =>
  individuals as unknown as CompanyRelatedIndividual[];

const asAdmin = (admin: unknown) => admin as CompanyAccountHolderOnboardingAccountAdmin;

const asUpdatedFields = (fields: unknown) => fields as Omit<RelatedIndividualInput, "type">;

describe("cleanData", () => {
  it("returns undefined for null or undefined", () => {
    expect(cleanData(null)).toBeUndefined();
    expect(cleanData(undefined)).toBeUndefined();
  });

  it("strips __typename and drops undefined and null fields", () => {
    expect(cleanData({ __typename: "X", a: 1, b: undefined, c: null })).toEqual({ a: 1 });
  });

  it("keeps empty strings and zeros", () => {
    expect(cleanData({ a: 0, b: "" })).toEqual({ a: 0, b: "" });
  });

  it("cleans nested objects recursively", () => {
    expect(cleanData({ __typename: "X", nested: { __typename: "Y", v: 2 } })).toEqual({
      nested: { v: 2 },
    });
  });

  it("cleans arrays and filters out null items", () => {
    expect(cleanData([{ __typename: "X", a: 1 }, null, { a: 2 }])).toEqual([{ a: 1 }, { a: 2 }]);
  });
});

describe("namesMatch", () => {
  it("matches names ignoring case and surrounding whitespace", () => {
    expect(
      namesMatch({ firstName: " John ", lastName: "DOE" }, { firstName: "john", lastName: "doe" }),
    ).toBe(true);
  });

  it("returns false when names differ", () => {
    expect(
      namesMatch({ firstName: "John", lastName: "Doe" }, { firstName: "Jane", lastName: "Doe" }),
    ).toBe(false);
  });

  it("returns false when a name is missing or empty", () => {
    expect(
      namesMatch({ firstName: "John", lastName: null }, { firstName: "John", lastName: "Doe" }),
    ).toBe(false);
    expect(namesMatch({ firstName: "", lastName: "Doe" }, { firstName: "", lastName: "Doe" })).toBe(
      false,
    );
  });
});

describe("transformRelatedIndividualsToInput", () => {
  it("returns an empty array for null or undefined", () => {
    expect(transformRelatedIndividualsToInput(null, "FRA")).toEqual([]);
    expect(transformRelatedIndividualsToInput(undefined, "FRA")).toEqual([]);
  });

  it("strips __typename and normalizes missing tax info and beneficial owner", () => {
    const result = transformRelatedIndividualsToInput(
      asIndividuals([
        {
          __typename: "CompanyLegalRepresentative",
          firstName: "John",
          lastName: "Doe",
          unitedStatesTaxInfo: null,
          ultimateBeneficialOwner: null,
        },
      ]),
      "FRA",
    );
    expect(result).toEqual([{ firstName: "John", lastName: "Doe" }]);
  });

  it("maps an ownership beneficial owner with a default ownership type", () => {
    const result = transformRelatedIndividualsToInput(
      asIndividuals([
        {
          __typename: "CompanyUltimateBeneficialOwner",
          firstName: "John",
          lastName: "Doe",
          ultimateBeneficialOwner: {
            __typename: "RelatedIndividualUltimateBeneficialOwner",
            qualificationType: "Ownership",
            identityDocumentInfo: null,
            ownership: null,
            controlTypes: null,
          },
        },
      ]),
      "FRA",
    );
    expect(result[0]?.ultimateBeneficialOwner).toEqual({
      qualificationType: "Ownership",
      ownership: { type: "Direct" },
    });
  });

  it("maps the united states tax info when present", () => {
    const result = transformRelatedIndividualsToInput(
      asIndividuals([
        {
          __typename: "CompanyLegalRepresentative",
          firstName: "John",
          lastName: "Doe",
          unitedStatesTaxInfo: {
            __typename: "UnitedStatesTaxInfo",
            isUnitedStatesPerson: true,
            unitedStatesTaxIdentificationNumber: "123456789",
          },
        },
      ]),
      "FRA",
    );
    expect(result[0]?.unitedStatesTaxInfo).toEqual({
      isUnitedStatesPerson: true,
      unitedStatesTaxIdentificationNumber: "123456789",
    });
  });

  it("clears a saved birth postal code when the field is hidden", () => {
    const individuals = asIndividuals([
      {
        __typename: "CompanyUltimateBeneficialOwner",
        firstName: "Jan",
        lastName: "de Vries",
        birthInfo: { __typename: "BirthInfo", country: "NLD", city: "Heerlen", postalCode: "6411" },
      },
      {
        __typename: "CompanyUltimateBeneficialOwner",
        firstName: "Camille",
        lastName: "Martin",
        birthInfo: { __typename: "BirthInfo", country: "FRA", city: "Paris", postalCode: "75001" },
      },
    ]);

    expect(
      transformRelatedIndividualsToInput(individuals, "FRA").map(({ birthInfo }) => birthInfo),
    ).toEqual([
      { country: "NLD", city: "Heerlen", postalCode: "" },
      { country: "FRA", city: "Paris", postalCode: "75001" },
    ]);
    expect(transformRelatedIndividualsToInput(individuals, "NLD")[1]?.birthInfo?.postalCode).toBe(
      "",
    );
  });
});

describe("upsertAccountAdminInRelatedIndividuals", () => {
  const related = asIndividuals([
    { __typename: "CompanyLegalRepresentative", firstName: "John", lastName: "Doe" },
  ]);

  it("appends a new legal representative when the admin is not found", () => {
    const result = upsertAccountAdminInRelatedIndividuals(
      asAdmin({ firstName: "Jane", lastName: "Smith" }),
      related,
      asUpdatedFields({ firstName: "Jane", lastName: "Smith" }),
      "FRA",
    );
    expect(result).toHaveLength(2);
    expect(result[1]).toEqual({
      firstName: "Jane",
      lastName: "Smith",
      type: "LegalRepresentative",
      legalRepresentative: { roles: [] },
    });
  });

  it("updates the matching individual in place", () => {
    const result = upsertAccountAdminInRelatedIndividuals(
      asAdmin({ firstName: "John", lastName: "Doe" }),
      related,
      asUpdatedFields({ firstName: "Johnny", lastName: "Doe" }),
      "FRA",
    );
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({ firstName: "Johnny", lastName: "Doe" });
  });

  it("appends when the admin is null", () => {
    const result = upsertAccountAdminInRelatedIndividuals(
      null,
      related,
      asUpdatedFields({ firstName: "Jane", lastName: "Smith" }),
      "FRA",
    );
    expect(result).toHaveLength(2);
  });
});

describe("isCompanyRegistrationNumberRequired", () => {
  it("is optional for a French CSE", () => {
    expect(isCompanyRegistrationNumberRequired({ country: "FRA", legalFormCode: "XK4T" })).toBe(
      false,
    );
    expect(isCompanyRegistrationNumberRequired({ country: "FRA", legalFormCode: "K99N" })).toBe(
      false,
    );
  });

  it("is required for other French legal forms", () => {
    expect(isCompanyRegistrationNumberRequired({ country: "FRA", legalFormCode: "5RDO" })).toBe(
      true,
    );
    expect(isCompanyRegistrationNumberRequired({ country: "FRA", legalFormCode: null })).toBe(true);
  });

  it("is optional for German companies", () => {
    expect(isCompanyRegistrationNumberRequired({ country: "DEU", legalFormCode: "2HBR" })).toBe(
      false,
    );
  });

  it("is required for other countries", () => {
    expect(isCompanyRegistrationNumberRequired({ country: "BEL", legalFormCode: "XK4T" })).toBe(
      true,
    );
    expect(isCompanyRegistrationNumberRequired({ country: undefined, legalFormCode: null })).toBe(
      true,
    );
  });
});

describe("toSovereignCountry", () => {
  it("maps French territories to France", () => {
    expect(toSovereignCountry("MTQ")).toBe("FRA");
    expect(toSovereignCountry("REU")).toBe("FRA");
    expect(toSovereignCountry("FRA")).toBe("FRA");
  });

  it("keeps sovereign countries", () => {
    expect(toSovereignCountry("POL")).toBe("POL");
  });

  it("drops other territories", () => {
    expect(toSovereignCountry("PRI")).toBeUndefined();
    expect(toSovereignCountry("GRL")).toBeUndefined();
  });

  it("drops values that aren't country codes", () => {
    expect(toSovereignCountry(undefined)).toBeUndefined();
    expect(toSovereignCountry("FR")).toBeUndefined();
  });
});

describe("isBirthPostalCodeRequired", () => {
  it("is required for a French account and a person born in France", () => {
    expect(isBirthPostalCodeRequired({ accountCountry: "FRA", birthCountry: "FRA" })).toBe(true);
    expect(isBirthPostalCodeRequired({ accountCountry: "FRA", birthCountry: "GLP" })).toBe(true);
  });

  it("is not required for a person born outside France", () => {
    expect(isBirthPostalCodeRequired({ accountCountry: "FRA", birthCountry: "POL" })).toBe(false);
    expect(isBirthPostalCodeRequired({ accountCountry: "FRA", birthCountry: undefined })).toBe(
      false,
    );
  });

  it("is not required for a non-French account", () => {
    expect(isBirthPostalCodeRequired({ accountCountry: "DEU", birthCountry: "FRA" })).toBe(false);
    expect(isBirthPostalCodeRequired({ accountCountry: undefined, birthCountry: "FRA" })).toBe(
      false,
    );
  });
});

describe("getBirthPostalCodeInput", () => {
  it("keeps the postal code when the field is shown", () => {
    expect(
      getBirthPostalCodeInput({ accountCountry: "FRA", birthCountry: "FRA", postalCode: "75001" }),
    ).toBe("75001");
  });

  it("clears the postal code when the field is hidden", () => {
    expect(
      getBirthPostalCodeInput({ accountCountry: "NLD", birthCountry: "NLD", postalCode: "6411" }),
    ).toBe("");
    expect(
      getBirthPostalCodeInput({ accountCountry: "FRA", birthCountry: "TUR", postalCode: "99" }),
    ).toBe("");
  });
});

describe("toBirthInfoInput", () => {
  it("clears a saved birth postal code when the field is hidden", () => {
    expect(
      toBirthInfoInput(
        { __typename: "BirthInfo", country: "NLD", city: "Heerlen", postalCode: "6411" },
        "FRA",
      ),
    ).toEqual({ country: "NLD", city: "Heerlen", postalCode: "" });
  });

  it("keeps a saved birth postal code when the field is shown", () => {
    expect(toBirthInfoInput({ country: "FRA", city: "Paris", postalCode: "75001" }, "FRA")).toEqual(
      { country: "FRA", city: "Paris", postalCode: "75001" },
    );
  });

  it("sends no postal code when none was saved", () => {
    expect(toBirthInfoInput({ country: "FRA", city: "Paris", postalCode: null }, "FRA")).toEqual({
      country: "FRA",
      city: "Paris",
    });
    expect(toBirthInfoInput(null, "FRA")).toBeUndefined();
  });
});
