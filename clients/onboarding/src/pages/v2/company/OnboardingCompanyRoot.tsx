import { Option } from "@bloodyowl/boxed";
import { useDeferredQuery, useMutation } from "@bloodyowl/graphql-client";
import { LakeHeading } from "@swan-io/lake/src/components/LakeHeading";
import { LakeLabel } from "@swan-io/lake/src/components/LakeLabel";
import { LakeText } from "@swan-io/lake/src/components/LakeText";
import { LakeTextInput } from "@swan-io/lake/src/components/LakeTextInput";
import { RadioGroup } from "@swan-io/lake/src/components/RadioGroup";
import { ResponsiveContainer } from "@swan-io/lake/src/components/ResponsiveContainer";
import { Tile } from "@swan-io/lake/src/components/Tile";
import { breakpoints, colors } from "@swan-io/lake/src/constants/design";
import { useFirstMountState } from "@swan-io/lake/src/hooks/useFirstMountState";
import { noop } from "@swan-io/lake/src/utils/function";
import { filterRejectionsToResult } from "@swan-io/lake/src/utils/gql";
import { isNotNullish, isNullish } from "@swan-io/lake/src/utils/nullish";
import { omit } from "@swan-io/lake/src/utils/object";
import { trim } from "@swan-io/lake/src/utils/string";
import {
  CountryCCA3,
  companyCountries,
  isCountryCCA3,
} from "@swan-io/shared-business/src/constants/countries";
import { showToast } from "@swan-io/shared-business/src/state/toasts";
import { ExtractedDate } from "@swan-io/shared-business/src/utils/date";
import { translateError } from "@swan-io/shared-business/src/utils/i18n";
import {
  validateAdultBirthdate,
  validateNullableRequired,
  validateRequired,
} from "@swan-io/shared-business/src/utils/validation";
import { useForm } from "@swan-io/use-form";
import dayjs from "dayjs";
import { useCallback, useEffect, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { match, P } from "ts-pattern";
import { OnboardingCountryPicker } from "../../../components/CountryPicker";
import { LakeCompanyInput } from "../../../components/LakeCompanyInput";
import { LegalFormsInput } from "../../../components/LegalFormsInput";
import { OnboardingFooter } from "../../../components/OnboardingFooter";
import { PowerOfAttorneyDownloadDocument } from "../../../components/PowerOfAttorneyDownloadDocument";
import {
  formatValueRepresentative,
  RepresentativeFormsInput,
  UNLISTED_REPRESENTATIVE,
} from "../../../components/RepresentativeFormInput";
import {
  CompanyInfo,
  CompanyOnboardingFragment,
  CompanyRelatedIndividual,
  FieldValidationError,
  GetPublicCompamyInfoRegistryDataDocument,
  UpdatePublicCompanyAccountHolderOnboardingDocument,
} from "../../../graphql/partner";
import { locale, t } from "../../../utils/i18n";
import {
  cleanData,
  isMainCompanyOfCapitalDeposit,
  toBirthInfoInput,
  transformRelatedIndividualsToInput,
} from "../../../utils/onboarding";
import { CompanySuggestion } from "../../../utils/Pappers";
import { maskUuid } from "../../../utils/redaction";
import { Router } from "../../../utils/routes";
import { hasOnboardingPrefilled } from "../../../utils/session";
import { getUpdateOnboardingError } from "../../../utils/templateTranslations";
import { logger } from "../../../utils/tracing";
import {
  badUserInputErrorPattern,
  extractServerValidationFields,
  getValidationErrorMessage,
} from "../../../utils/validation";

export type InitFieldApiRequired = "name" | "country" | "legalFormCode" | "typeOfRepresentation";

type Props = {
  onboarding: NonNullable<CompanyOnboardingFragment>;
  serverValidationErrors: {
    fieldName: InitFieldApiRequired;
    code: FieldValidationError;
  }[];
};

const parseRegistryBirthDate = (value: string | null | undefined): ExtractedDate | undefined => {
  const date = dayjs(value ?? "", ["YYYY-MM-DD", "YYYY-MM", "YYYY"], true);

  if (date.isValid()) {
    return { day: date.format("DD"), month: date.format("MM"), year: date.format("YYYY") };
  }
};

// An empty list has nothing to pick from: treat it as no list, so the picker is hidden
const toRepresentatives = (individuals: CompanyRelatedIndividual[] | null | undefined) =>
  individuals != null && individuals.length > 0 ? individuals : undefined;

const styles = StyleSheet.create({
  gap: {
    gap: "32px",
  },
  grid: {
    display: "grid",
    gap: "8px",
  },
  gridDesktop: {
    gap: "16px 32px",
  },
  emptyResult: {
    paddingHorizontal: 24,
    paddingVertical: 4,
  },
  link: {
    color: colors.partner[500],
    textDecorationLine: "underline",
  },
  linkHover: {
    opacity: 0.8,
  },
});

export const OnboardingCompanyRoot = ({ onboarding, serverValidationErrors }: Props) => {
  const onboardingId = onboarding.id;
  const { accountAdmin, accountInfo, company, projectInfo } = onboarding;
  const projectId = projectInfo?.id;
  const isCapitalDepositMainCompany = isMainCompanyOfCapitalDeposit(onboarding);
  const isFirstMount = useFirstMountState();

  const initialCountry = match([company?.address?.country, accountInfo?.country])
    .returnType<CountryCCA3>()
    .with([P.when(isCountryCCA3), P._], ([country]) => country)
    .with([P._, P.when(isCountryCCA3)], ([_, country]) => country)
    .otherwise(() => "FRA");

  const [updateCompanyOnboarding, updateResult] = useMutation(
    UpdatePublicCompanyAccountHolderOnboardingDocument,
  );
  const [_publicCompany, { query }] = useDeferredQuery(GetPublicCompamyInfoRegistryDataDocument);

  const [siren, setSiren] = useState<string | null>(null);
  const [publicData, setPublicData] = useState<CompanyInfo>();
  const [manualMode, setManualMode] = useState<boolean>(
    initialCountry !== "FRA" || isCapitalDepositMainCompany,
  );
  const [updateError, setUpdateError] = useState(false);
  const companyType = publicData?.companyType ?? company?.companyType;
  const [representatives, setRepresentatives] = useState(
    isCapitalDepositMainCompany ? undefined : toRepresentatives(company?.relatedIndividuals),
  );

  const resetToManualMode = useCallback(() => {
    logger.event("set_manual_mode", {
      onboardingId: maskUuid(onboardingId),
      from: "search_company_dropdown",
    });
    setManualMode(true);
    setRepresentatives(undefined);
    hasOnboardingPrefilled.delete();
    setPublicData(undefined);
  }, [onboardingId]);

  const findRepresentative = (value: string | undefined) =>
    representatives?.find(item =>
      match(item)
        .with(
          {
            __typename: P.not("CompanyRelatedCompany"),
            lastName: P.string,
            firstName: P.string,
          },
          ({ lastName, firstName }) => formatValueRepresentative(lastName, firstName) === value,
        )
        .otherwise(() => false),
    );

  const { Field, FieldsListener, setFieldValue, setFieldError, submitForm } = useForm({
    name: {
      initialValue: company?.name ?? "",
      sanitize: trim,
      validate: validateRequired,
    },
    country: {
      initialValue: initialCountry,
      validate: validateRequired,
    },
    legalFormCode: {
      initialValue: company?.legalFormCode ?? undefined,
      validate: (value, { getFieldValue }) => {
        if (getFieldValue("country") !== "FRA" || manualMode === true) {
          return validateNullableRequired(value);
        }
      },
    },
    typeOfRepresentation: {
      initialValue: accountAdmin?.typeOfRepresentation || "LegalRepresentative",
    },
    currentRepresentative: {
      initialValue: accountAdmin?.lastName ? "" : undefined,
      validate: (value, { getFieldValue }) => {
        if (getFieldValue("country") === "FRA" && representatives && value == null) {
          return t("error.requiredField");
        }
        const birthDate = parseRegistryBirthDate(findRepresentative(value)?.birthInfo?.birthDate);

        if (isNotNullish(birthDate)) {
          return validateAdultBirthdate(birthDate);
        }
      },
    },
  });

  useEffect(() => {
    if (isFirstMount && serverValidationErrors.length > 0) {
      serverValidationErrors.forEach(({ fieldName, code }) => {
        const message = getValidationErrorMessage(code);
        setFieldError(fieldName, message);
      });
      setManualMode(true);
    }
  }, [serverValidationErrors, isFirstMount, setFieldError]);

  const onPressNext = () => {
    submitForm({
      onSuccess: values => {
        const option = Option.allFromDict(omit(values, ["currentRepresentative"]));

        if (option.isNone()) {
          return;
        }
        const currentValues = option.get();
        const { country, typeOfRepresentation, ...input } = currentValues;
        const representation =
          companyType === "SelfEmployed" ? "LegalRepresentative" : typeOfRepresentation;

        if (isNullish(currentValues.legalFormCode)) {
          setManualMode(true);
          logger.event("set_manual_mode", {
            onboardingId: maskUuid(onboardingId),
            from: "submit_without_legalFormCode",
          });
          return;
        }

        const selectedRepresentative = values.currentRepresentative
          .flatMap(value => Option.fromNullable(value))
          .map(findRepresentative)
          .toUndefined();
        const cleanedRepresentative = cleanData(selectedRepresentative);

        if (isNotNullish(selectedRepresentative)) {
          hasOnboardingPrefilled.add({ hasAccountAdmin: true });
        }

        const formMutation = () =>
          updateCompanyOnboarding({
            input: {
              onboardingId,
              company: {
                ...input,
                address: { country },
              },
              accountAdmin: {
                firstName: cleanedRepresentative?.firstName,
                lastName: cleanedRepresentative?.lastName,
                address: cleanedRepresentative?.address,
                birthInfo: toBirthInfoInput(
                  selectedRepresentative?.birthInfo,
                  accountInfo?.country,
                ),
                nationality: cleanedRepresentative?.nationality,
                email: cleanedRepresentative?.email,
                typeOfRepresentation: representation,
              },
            },
            language: locale.language,
          })
            .mapOk(data => data.updatePublicCompanyAccountHolderOnboarding)
            .mapOkToResult(filterRejectionsToResult)
            .tapOk(() => Router.push("Details", { onboardingId }))
            .tapError(error => {
              match(error)
                .with(badUserInputErrorPattern, ({ fields }) => {
                  const invalidFields = extractServerValidationFields(fields, path => {
                    return match(path)
                      .with(["company", "name"], () => "name" as const)
                      .with(["company", "legalFormCode"], () => "legalFormCode" as const)
                      .otherwise(() => null);
                  });
                  invalidFields.forEach(({ fieldName, code }) => {
                    const message = getValidationErrorMessage(code, currentValues[fieldName]);
                    setFieldError(fieldName, message);
                  });
                })
                .otherwise(noop);
              showToast({ variant: "error", error, ...getUpdateOnboardingError(error) });
            });

        if (publicData != null) {
          const companyInfo = cleanData(publicData);
          const relatedIndividuals = transformRelatedIndividualsToInput(
            publicData?.relatedIndividuals,
            accountInfo?.country,
          );

          updateCompanyOnboarding({
            input: {
              onboardingId,
              company: {
                vatNumber: companyInfo.vatNumber,
                tradeName: companyInfo.tradeName,
                taxIdentificationNumber: companyInfo.taxIdentificationNumber,
                registrationNumber: companyInfo.registrationNumber,
                registrationDate: companyInfo.registrationDate,
                businessActivity: companyInfo.businessActivity,
                businessActivityCode: companyInfo.businessActivityCode,
                businessActivityDescription: companyInfo.businessActivityDescription,
                relatedCompanies: companyInfo.relatedCompanies,
                relatedIndividuals,
                address: companyInfo.address,
              },
            },
            language: locale.language,
          })
            .tapOk(() => {
              hasOnboardingPrefilled.set({
                registrationNumber: Boolean(companyInfo.registrationNumber),
                vatNumber: Boolean(companyInfo.vatNumber),
                registrationDate: Boolean(companyInfo.registrationDate),
              });
            })
            .tapError(error => {
              logger.error(error, { source: "UpdateCompanyOnboarding" });
              hasOnboardingPrefilled.delete();
            })
            .then(() => {
              formMutation();
            });
        } else {
          formMutation();
        }
      },
    });
  };

  useEffect(() => {
    if (siren != null) {
      query({
        input: { registrationNumber: siren, residencyAddressCountry: "FRA", projectId },
      })
        .tapOk(({ publicCompanyInfoRegistryData }) => {
          match(publicCompanyInfoRegistryData)
            .with({ __typename: "CompanyInfo" }, companyInfo => {
              const { legalFormCode, ...info } = companyInfo;
              setPublicData(info);
              setFieldValue("legalFormCode", legalFormCode ?? undefined);
              setFieldValue("currentRepresentative", undefined);
              setFieldValue("typeOfRepresentation", "LegalRepresentative");
              setRepresentatives(toRepresentatives(companyInfo.relatedIndividuals));
            })
            .otherwise(noop);
        })
        .tapError(() => {
          setManualMode(true);
          hasOnboardingPrefilled.delete();
        });
    }
  }, [siren, projectId, query, setFieldValue]);

  const onSelectCompany = useCallback(
    ({ siren, name }: CompanySuggestion) => {
      setSiren(siren);
      setFieldValue("name", name);
    },
    [setFieldValue],
  );

  return (
    <>
      <ResponsiveContainer breakpoint={breakpoints.medium} style={styles.gap}>
        {({ large, small }) => (
          <>
            <View>
              <LakeHeading level={1}>{t("company.step.organisation.title")}</LakeHeading>
              <LakeText>{t("company.step.organisation.subtitle")}</LakeText>
            </View>
            <Tile style={styles.gap}>
              <View style={[styles.grid, large && styles.gridDesktop]}>
                {/* Kept mounted so the country is still submitted for the main company */}
                <Field name="country">
                  {({ value, onChange }) =>
                    isCapitalDepositMainCompany ? null : (
                      <OnboardingCountryPicker
                        label={t("company.step.organisation.countryLabel")}
                        value={value}
                        countries={companyCountries}
                        holderType="company"
                        onlyIconHelp={small}
                        onValueChange={country => {
                          setManualMode(country !== "FRA");
                          onChange(country);
                        }}
                      />
                    )
                  }
                </Field>

                <FieldsListener names={["country", "currentRepresentative"]}>
                  {({ country, currentRepresentative }) => (
                    <>
                      <Field name="name">
                        {({ value, valid, error, onChange, ref }) => (
                          <LakeLabel
                            label={t("company.step.organisation.nameLabel")}
                            render={id =>
                              manualMode === false ? (
                                <LakeCompanyInput
                                  id={id}
                                  ref={ref}
                                  value={value}
                                  error={error}
                                  onValueChange={onChange}
                                  onSuggestion={onSelectCompany}
                                  onLoadError={_error => {
                                    // @todo track paper error in grafana
                                    // If papers not working, switching to manual mode
                                    logger.warn("Pappers API error, switching to manual mode", {
                                      onboardingId,
                                    });
                                    resetToManualMode();
                                  }}
                                  emptyResult={
                                    <LakeText style={styles.emptyResult}>
                                      {t("company.step.organisation.notListed")}{" "}
                                      <Pressable
                                        onPress={resetToManualMode}
                                        style={({ hovered }) => hovered && styles.linkHover}
                                      >
                                        <LakeText style={styles.link}>
                                          {t("company.step.organisation.addDetails")}
                                        </LakeText>
                                      </Pressable>
                                    </LakeText>
                                  }
                                />
                              ) : (
                                <LakeTextInput
                                  id={id}
                                  ref={ref}
                                  value={value}
                                  valid={valid}
                                  error={error}
                                  onChangeText={onChange}
                                />
                              )
                            }
                          />
                        )}
                      </Field>

                      <Field name="legalFormCode">
                        {({ value, onChange, ref, error }) =>
                          manualMode ? (
                            <LakeLabel
                              label={t("company.step.organisation.legalFormLabel")}
                              render={id => (
                                <LegalFormsInput
                                  id={id}
                                  ref={ref}
                                  value={value}
                                  country={country.value}
                                  placeholder={t("company.step.organisation.legalFormPlaceholder")}
                                  error={error}
                                  help={
                                    companyType === "SelfEmployed"
                                      ? t("company.step.organisation.relationAuto")
                                      : undefined
                                  }
                                  onValueChange={code => {
                                    onChange(code);
                                    setUpdateError(false);
                                    // Saving the legalFormCode here to update companyType in graphql cache
                                    updateCompanyOnboarding({
                                      input: {
                                        onboardingId,
                                        company: {
                                          legalFormCode: code,
                                        },
                                      },
                                      language: locale.language,
                                    })
                                      .mapOk(
                                        data => data.updatePublicCompanyAccountHolderOnboarding,
                                      )
                                      .mapOkToResult(filterRejectionsToResult)
                                      .tapError(() => setUpdateError(true));
                                  }}
                                  onLoadError={error =>
                                    showToast({
                                      variant: "error",
                                      error,
                                      title: translateError(error),
                                    })
                                  }
                                />
                              )}
                            />
                          ) : null
                        }
                      </Field>

                      {representatives && (
                        <Field name="currentRepresentative">
                          {({ value, onChange, error }) => (
                            <RepresentativeFormsInput
                              individuals={representatives}
                              value={value}
                              onChange={next => {
                                onChange(next);
                                if (next !== value) {
                                  setFieldValue(
                                    "typeOfRepresentation",
                                    next === UNLISTED_REPRESENTATIVE
                                      ? "PowerOfAttorney"
                                      : "LegalRepresentative",
                                  );
                                }
                              }}
                              error={error}
                            />
                          )}
                        </Field>
                      )}

                      <Field name="typeOfRepresentation">
                        {({ value, onChange }) =>
                          (manualMode ||
                            representatives == null ||
                            currentRepresentative.value === UNLISTED_REPRESENTATIVE) &&
                          (updateError ||
                            (companyType != null && companyType !== "SelfEmployed")) ? (
                            <>
                              <LakeLabel
                                label={t("company.step.organisation.relationLabel")}
                                render={() => (
                                  <RadioGroup
                                    direction="row"
                                    items={[
                                      {
                                        name: t("company.step.organisation.relation.legal"),
                                        value: "LegalRepresentative",
                                      },
                                      {
                                        name: t("company.step.organisation.relation.attorney"),
                                        value: "PowerOfAttorney",
                                      },
                                    ]}
                                    value={value}
                                    onValueChange={onChange}
                                  />
                                )}
                              />

                              {value === "PowerOfAttorney" && (
                                <PowerOfAttorneyDownloadDocument
                                  title={t("company.step.organisation.powerOfAttorney.helper")}
                                  language={locale.language}
                                />
                              )}
                            </>
                          ) : null
                        }
                      </Field>
                    </>
                  )}
                </FieldsListener>
              </View>
            </Tile>
          </>
        )}
      </ResponsiveContainer>
      <OnboardingFooter
        onNext={onPressNext}
        justifyContent="start"
        loading={updateResult.isLoading()}
      />
    </>
  );
};
