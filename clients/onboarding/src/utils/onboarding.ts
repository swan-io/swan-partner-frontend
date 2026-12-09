import { isNotNullishOrEmpty } from "@swan-io/lake/src/utils/nullish";
import {
  CountryCCA3,
  isCountryCCA3,
  isFrenchTerritoryCCA3,
  isTerritoryCCA3,
} from "@swan-io/shared-business/src/constants/countries";
import { match, P } from "ts-pattern";
import {
  CompanyAccountHolderOnboardingAccountAdmin,
  CompanyLegalRepresentativeAndUltimateBeneficialOwner,
  CompanyOnboardingFragment,
  CompanyRelatedIndividual,
  RelatedIndividualInput,
  RelatedIndividualUltimateBeneficialOwner,
  RelatedIndividualUltimateBeneficialOwnerInput,
  UltimateBeneficialOwnerQualificationType,
  UnitedStatesTaxInfo,
  UnitedStatesTaxInfoInput,
} from "../graphql/partner";

const toUltimateBeneficialOwnerInput = (
  ubo: RelatedIndividualUltimateBeneficialOwner | null | undefined,
): RelatedIndividualUltimateBeneficialOwnerInput | undefined => {
  if (ubo == null) {
    return undefined;
  }

  const { qualificationType, identityDocumentInfo, ownership, controlTypes } = ubo;

  const raw = match(qualificationType)
    .with("Ownership", qualificationType => ({
      qualificationType,
      identityDocumentInfo,
      ownership: ownership ?? { type: "Direct" as const },
    }))
    .with("Control", qualificationType => ({
      qualificationType,
      identityDocumentInfo,
      controlTypes: controlTypes ?? [],
    }))
    .otherwise(() => ({
      qualificationType: "LegalRepresentative" as UltimateBeneficialOwnerQualificationType,
      identityDocumentInfo,
    }));

  return cleanData(raw);
};

const toUnitedStatesTaxInfoInput = (
  info: UnitedStatesTaxInfo | null | undefined,
): UnitedStatesTaxInfoInput | undefined =>
  info?.isUnitedStatesPerson != null
    ? {
        isUnitedStatesPerson: info.isUnitedStatesPerson,
        unitedStatesTaxIdentificationNumber: info.unitedStatesTaxIdentificationNumber ?? undefined,
      }
    : undefined;

export const transformRelatedIndividualsToInput = (
  individuals: CompanyRelatedIndividual[] | undefined | null,
  accountCountry: string | null | undefined,
): RelatedIndividualInput[] => {
  if (!individuals) {
    return [];
  }

  return individuals.map(individual => {
    const { unitedStatesTaxInfo, ultimateBeneficialOwner, birthInfo, ...rest } =
      individual as CompanyLegalRepresentativeAndUltimateBeneficialOwner; // Cast for typescript to be able to descruture ultimateBeneficialOwner

    return {
      ...cleanData(rest),
      birthInfo: toBirthInfoInput(birthInfo, accountCountry),
      unitedStatesTaxInfo: toUnitedStatesTaxInfoInput(unitedStatesTaxInfo),
      ultimateBeneficialOwner: toUltimateBeneficialOwnerInput(ultimateBeneficialOwner),
    };
  }) as RelatedIndividualInput[];
};

export const namesMatch = (
  a: { firstName?: string | null; lastName?: string | null },
  b: { firstName?: string | null; lastName?: string | null },
): boolean =>
  isNotNullishOrEmpty(a.firstName) &&
  isNotNullishOrEmpty(a.lastName) &&
  isNotNullishOrEmpty(b.firstName) &&
  isNotNullishOrEmpty(b.lastName) &&
  a.firstName.trim().toLowerCase() === b.firstName.trim().toLowerCase() &&
  a.lastName.trim().toLowerCase() === b.lastName.trim().toLowerCase();

export const upsertAccountAdminInRelatedIndividuals = (
  accountAdmin: CompanyAccountHolderOnboardingAccountAdmin | null | undefined,
  relatedIndividuals: CompanyRelatedIndividual[] | null | undefined,
  updatedFields: Omit<RelatedIndividualInput, "type">,
  accountCountry: string | null | undefined,
): RelatedIndividualInput[] => {
  const inputs = transformRelatedIndividualsToInput(relatedIndividuals, accountCountry);

  const matchIndex = inputs.findIndex(
    individual =>
      accountAdmin?.firstName != null &&
      accountAdmin.lastName != null &&
      namesMatch(accountAdmin, individual),
  );

  // Add new individual
  if (matchIndex === -1) {
    return [
      ...inputs,
      {
        ...updatedFields,
        type: "LegalRepresentative" as const,
        legalRepresentative: { roles: [] },
      },
    ];
  }

  // Update existing individual
  return inputs.map((individual, index) =>
    index === matchIndex ? { ...individual, ...updatedFields } : individual,
  );
};

// Utility function to clean data from __typename and undefined fields
type CleanData<T> = T extends (infer U)[]
  ? CleanData<U>[]
  : T extends object
    ? { [K in keyof T as K extends "__typename" ? never : K]: CleanData<T[K]> }
    : T;

export const cleanData = <T>(value: T): CleanData<T> => {
  if (value == null) {
    return undefined as CleanData<T>;
  }

  if (Array.isArray(value)) {
    return value
      .map(item => cleanData(item))
      .filter((item): item is NonNullable<typeof item> => item !== undefined) as CleanData<T>;
  }

  if (typeof value === "object") {
    const record = value as Record<string, unknown>;
    const cleaned: Record<string, unknown> = {};

    for (const [key, item] of Object.entries(record)) {
      if (key === "__typename") {
        continue;
      }

      const next = cleanData(item);

      if (next !== undefined) {
        cleaned[key] = next;
      }
    }

    return cleaned as CleanData<T>;
  }

  return value as CleanData<T>;
};

export const isMainCompanyOfCapitalDeposit = (
  onboarding: Pick<CompanyOnboardingFragment, "capitalDepositType">,
) => onboarding.capitalDepositType === "MainCompanyAccount";

// French works councils (CSE) often have no registration number, so the API doesn't require one
const CSE_LEGAL_FORM_CODES = ["XK4T", "K99N"] as const;

export const isCompanyRegistrationNumberRequired = (company: {
  country: string | null | undefined;
  legalFormCode: string | null | undefined;
}) =>
  match(company)
    .with({ country: "DEU" }, () => false)
    .with({ country: "FRA", legalFormCode: P.union(...CSE_LEGAL_FORM_CODES) }, () => false)
    .otherwise(() => true);

// person country pickers only list sovereign countries: a French territory is France, and
// another territory has no equivalent in the list so it's left empty to be picked again
export const toSovereignCountry = (value: unknown): CountryCCA3 | undefined =>
  match(value)
    .returnType<CountryCCA3 | undefined>()
    .with(P.when(isFrenchTerritoryCCA3), () => "FRA" as const)
    .with(P.when(isCountryCCA3), cca3 => (isTerritoryCCA3(cca3) ? undefined : cca3))
    .otherwise(() => undefined);

// the birth postal code is only needed for FICOBA: French account and person born in France
export const isBirthPostalCodeRequired = ({
  accountCountry,
  birthCountry,
}: {
  accountCountry: string | null | undefined;
  birthCountry: CountryCCA3 | undefined;
}) => accountCountry === "FRA" && isFrenchTerritoryCCA3(birthCountry);

// a hidden birth postal code can still hold a value (city suggestion, saved data) that the API
// checks against the birth country format: send it empty so it never blocks the step
export const getBirthPostalCodeInput = ({
  postalCode,
  ...rest
}: Parameters<typeof isBirthPostalCodeRequired>[0] & { postalCode: string }) =>
  isBirthPostalCodeRequired(rest) ? postalCode : "";

// saved birth info sent back to the API: drops a postal code the form would hide
export const toBirthInfoInput = <T extends { country?: string | null; postalCode?: string | null }>(
  birthInfo: T | null | undefined,
  accountCountry: string | null | undefined,
) =>
  birthInfo == null
    ? undefined
    : {
        ...cleanData(birthInfo),
        postalCode:
          birthInfo.postalCode == null
            ? undefined
            : getBirthPostalCodeInput({
                accountCountry,
                birthCountry: isCountryCCA3(birthInfo.country) ? birthInfo.country : undefined,
                postalCode: birthInfo.postalCode,
              }),
      };
