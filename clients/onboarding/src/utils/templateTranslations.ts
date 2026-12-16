import { ClientError } from "@bloodyowl/graphql-client";
import { CountryCCA3 } from "@swan-io/shared-business/src/constants/countries";
import { showToast } from "@swan-io/shared-business/src/state/toasts";
import { SupportedLanguage, translateError } from "@swan-io/shared-business/src/utils/i18n";
import { match, P } from "ts-pattern";
import { CompanyType } from "../graphql/unauthenticated";
import { isTranslationKey, t } from "./i18n";

export const getErrorFieldLabel = (field: string) =>
  match(`step.finalizeError.${field}`)
    .with(P.when(isTranslationKey), key => t(key))
    .otherwise(() => field);

export type OnboardingMutationError =
  | Error
  | ClientError
  | { __typename: "ForbiddenRejection" }
  | { __typename: "InternalErrorRejection" }
  | { __typename: "ValidationRejection" }
  | { __typename: "OnboardingAlreadyFinalizedRejection" }
  | { __typename: "OnboardingNotFoundRejection" }
  | { __typename: "PublicOnboardingDisabledRejection" }
  | { __typename: "OnboardingNotCompletedRejection" }
  | { __typename: "SupportingDocumentNotFoundRejection" }
  | { __typename: "SupportingDocumentStatusDoesNotAllowDeletionRejection" }
  | { __typename: "PublicSupportingDocumentCollectionStatusDoesNotAllowDeletionRejection" }
  | { __typename: "SupportingDocumentCollectionNotFoundRejection" }
  | { __typename: "SupportingDocumentCollectionStatusNotAllowedRejection" }
  | { __typename: "SupportingDocumentUploadNotAllowedRejection" };

export const getUpdateOnboardingError = (
  error: OnboardingMutationError,
): { title: string; description: string } => {
  return match(error)
    .with({ __typename: "ValidationRejection" }, () => {
      return {
        title: t("error.invalidFields"),
        description: t("error.fixInvalidFields"),
      };
    })
    .with({ __typename: "InternalErrorRejection" }, error => {
      return {
        title: translateError(error),
        description: t("error.tryAgain"),
      };
    })
    .with({ __typename: "OnboardingAlreadyFinalizedRejection" }, error => {
      return {
        title: translateError(error),
        description: t("error.onboarding.alreadyFinalized"),
      };
    })
    .with({ __typename: "ForbiddenRejection" }, error => {
      // this should never happen because the user won't be able to load the onboarding UI
      // if they don't have the right permissions
      return {
        title: translateError(error),
        description: t("error.tryAgain"),
      };
    })
    .otherwise(error => {
      return {
        title: translateError(error),
        description: t("error.tryAgain"),
      };
    });
};

export const showOnboardingMutationError = (error: OnboardingMutationError) =>
  showToast({ variant: "error", error, ...getUpdateOnboardingError(error) });

export const getRegistrationNumberName = (
  country: CountryCCA3,
  companyType: CompanyType,
  locale: SupportedLanguage,
) => {
  const name = match(country)
    .with("AUT", () => "Firmenbuchnummer")
    .with("BEL", () =>
      match(locale)
        .with("fr", () => "numéro BCE")
        .with("nl", () => "KBO-nummer")
        .otherwise(() => "KBO number"),
    )
    .with("HRV", () => "Matični broj poslovnog subjekta [MBS]")
    .with("CYP", () => "Αριθμός Μητρώου Εταιρίας Şirket kayıt numarası")
    .with("CZE", () => "Identifikační číslo")
    .with("DNK", () => "CVR-nummer")
    .with("EST", () => "Kood")
    .with("FIN", () => "Y-tunnus")
    .with("FRA", () => (companyType === "Association" ? "SIREN or RNA" : "SIREN"))
    .with("DEU", () => "Registernummer")
    .with(
      "GRC",
      () => "τον Αριθμό Γενικού Εμπορικού Μητρώου τον Αριθμό Φορολογικού Μητρώου [Α.Φ.Μ.]",
    )
    .with("HUN", () => "Cégjegyzékszáma")
    .with("IRL", () => "Company Number")
    .with("ISL", () => "TIN")
    .with("ITA", () => "REA number")
    .with("LVA", () => "Reģistrācijas numurs")
    .with("LIE", () => "UID")
    .with("LTU", () => "Juridinio asmens kodas")
    .with("LUX", () => "Numéro d'immatriculation")
    .with("MLT", () => "Registration Number")
    .with("NLD", () =>
      match(locale)
        .with("fr", () => "numéro KvK")
        .with("nl", () => "KvK-nummer")
        .otherwise(() => "KvK number"),
    )
    .with("NOR", () => "TIN")
    .with("POL", () => "Numer w Krajowym Rejestrze Sądowym [numer KRS]")
    .with("PRT", () => "Número de Identificação Pessoa Coletiva [NIPC]")
    .with("ROU", () => "Număr de ordine în Registrul Comerţului")
    .with("SVK", () => "Identifikačného čísla Identification number")
    .with("SVN", () => "Matična številka")
    .with("ESP", () => "Número de identificación fiscal [NIF]")
    .with("SWE", () => "Registreringsnummer")
    .otherwise(() => null);

  if (name == null) {
    return "";
  }
  return `${name}`;
};

export const getRegistrationNumberLabel = (
  country: CountryCCA3,
  companyType: CompanyType,
  locale: SupportedLanguage,
) => {
  const registrationNumberLegalName = getRegistrationNumberName(country, companyType, locale);
  const base = match(country)
    .with("BEL", () => t("company.step.legal.registrationNumberLabel.BEL"))
    .otherwise(() => t("company.step.legal.registrationNumberLabel"));
  return registrationNumberLegalName === "" ? base : `${base} (${registrationNumberLegalName})`;
};
