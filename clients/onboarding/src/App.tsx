import { AsyncData, Result } from "@bloodyowl/boxed";
import { ClientContext, useDeferredQuery, useMutation, useQuery } from "@bloodyowl/graphql-client";
import { ErrorBoundary } from "@swan-io/lake/src/components/ErrorBoundary";
import { LoadingView } from "@swan-io/lake/src/components/LoadingView";
import { WithPartnerAccentColor } from "@swan-io/lake/src/components/WithPartnerAccentColor";
import { colors, invariantColors } from "@swan-io/lake/src/constants/design";
import { ToastStack } from "@swan-io/shared-business/src/components/ToastStack";
import { useEffect } from "react";
import { match, P } from "ts-pattern";
import { ErrorView } from "./components/ErrorView";
import { Redirect } from "./components/Redirect";
import { SupportingDocumentCollectionFlow } from "./components/SupportingDocumentCollectionFlow";
import {
  GetPublicOnboardingDocument,
  GetPublicOnboardingVersionDocument,
  UpdatePublicCompanyAccountHolderOnboardingDocument,
  UpdatePublicIndividualAccountHolderOnboardingDocument,
} from "./graphql/partner";
import {
  AccountCountry,
  GetOnboardingDocument,
  UpdateCompanyOnboardingDocument,
  UpdateIndividualOnboardingDocument,
} from "./graphql/unauthenticated";
import { useTitle } from "./hooks/useTitle";
import { ChangeAdminWizard } from "./pages/changeAdmin/ChangeAdminWizard";
import { OnboardingCompanyWizard } from "./pages/company/CompanyOnboardingWizard";
import { OnboardingIndividualWizard } from "./pages/individual/OnboardingIndividualWizard";
import { NotFoundPage } from "./pages/NotFoundPage";
import { OnboardingCompanyWizard as OnboardingCompanyWizardV2 } from "./pages/v2/company/OnboardingCompanyWizard";
import { OnboardingIndividualWizard as OnboardingIndividualWizardV2 } from "./pages/v2/individual/OnboardingIndividualWizard";
import { OnboardingAgeNotEligible } from "./pages/v2/OnboardingAgeNotEligible";
import { env } from "./utils/env";
import { FlagsProvider, flagsClient } from "./utils/flags";
import { client, partnerClient } from "./utils/gql";
import { locale } from "./utils/i18n";
import { Router } from "./utils/routes";
import { logger, logPageView } from "./utils/tracing";

type Props = {
  onboardingId: string;
};

const PageMetadata = ({
  accountCountry,
  projectName,
  projectId,
}: {
  accountCountry?: AccountCountry;
  projectName?: string;
  projectId?: string;
}) => {
  useEffect(() => {
    flagsClient.setContext({ accountCountry, projectId });
  }, [accountCountry, projectId]);

  useTitle((projectName ?? "Swan") + " onboarding");

  return null;
};

const FlowPicker = ({ onboardingId }: Props) => {
  const [data, { query }] = useDeferredQuery(GetOnboardingDocument);
  const [updateIndividualOnboarding, individualOnboardingUpdate] = useMutation(
    UpdateIndividualOnboardingDocument,
  );
  const [updateCompanyOnboarding, companyOnboardingUpdate] = useMutation(
    UpdateCompanyOnboardingDocument,
  );

  useEffect(() => {
    match(data)
      .with(AsyncData.P.Done(Result.P.Ok(P.select())), ({ onboardingInfo }) => {
        if (onboardingInfo == null) {
          return;
        }

        const projectId = onboardingInfo.projectInfo?.id;
        const onboardingId = onboardingInfo.id;
        const accountCountry = onboardingInfo.accountCountry;
        const onboardingType = match(onboardingInfo.info.__typename)
          .returnType<"Company" | "Individual" | undefined>()
          .with("OnboardingCompanyAccountHolderInfo", () => "Company")
          .with("OnboardingIndividualAccountHolderInfo", () => "Individual")
          .exhaustive(() => undefined);

        if (projectId != null && accountCountry != null && onboardingType != null) {
          logger.setContext({
            onboardingVersion: "v1",
            accountCountry,
            projectId,
            onboardingId,
            onboardingType,
          });
          logPageView(); // log initial pageview just after setting the context
        }
      })
      .otherwise(() => {});
  }, [data]);

  useEffect(() => {
    const request = query({ id: onboardingId, language: locale.language }).tapOk(
      ({ onboardingInfo }) => {
        if (onboardingInfo?.language === locale.language) {
          return;
        }
        return match(onboardingInfo?.info.__typename)
          .with("OnboardingCompanyAccountHolderInfo", () =>
            updateCompanyOnboarding({
              input: { onboardingId, language: locale.language },
              language: locale.language,
            }),
          )
          .with("OnboardingIndividualAccountHolderInfo", () =>
            updateIndividualOnboarding({
              input: { onboardingId, language: locale.language },
              language: locale.language,
            }),
          )
          .otherwise(() => {});
      },
    );

    return () => request.cancel();
  }, [onboardingId, query, updateCompanyOnboarding, updateIndividualOnboarding]);

  return match({ data, companyOnboardingUpdate, individualOnboardingUpdate })
    .with(
      { data: P.union(AsyncData.P.NotAsked, AsyncData.P.Loading) },
      { companyOnboardingUpdate: AsyncData.P.Loading },
      { individualOnboardingUpdate: AsyncData.P.Loading },
      () => <LoadingView color={colors.gray[400]} />,
    )
    .with({ data: AsyncData.P.Done(Result.P.Error(P.select())) }, error => (
      <ErrorView error={error} />
    ))
    .with({ data: AsyncData.P.Done(Result.P.Ok(P.select())) }, data => {
      const onboardingInfo = data.onboardingInfo;

      if (onboardingInfo == null) {
        return <ErrorView />;
      }

      const accountCountry = onboardingInfo.accountCountry ?? undefined;
      const projectInfo = onboardingInfo.projectInfo;
      const projectColor = projectInfo?.accentColor ?? invariantColors.defaultAccentColor;
      const accountHolder = onboardingInfo.info;

      // In case of the user returns to an already completed onboarding (back navigator, or a bookmarked one)
      if (onboardingInfo.statusInfo.__typename === "OnboardingFinalizedStatusInfo") {
        const oAuthRedirect = onboardingInfo.oAuthRedirectParameters?.redirectUrl?.trim() ?? "";

        // By order of priority
        if (oAuthRedirect !== "") {
          return <Redirect to={oAuthRedirect} />;
        }

        // Default cases, same behavior as PopupCallbackPage
        return <Redirect to={`${env.BANKING_URL}?source=onboarding`} />;
      }

      return (
        <>
          <PageMetadata
            accountCountry={accountCountry}
            projectId={projectInfo?.id}
            projectName={projectInfo?.name}
          />

          <WithPartnerAccentColor color={projectColor}>
            {match(accountHolder)
              .with({ __typename: "OnboardingIndividualAccountHolderInfo" }, holder => (
                <OnboardingIndividualWizard
                  onboarding={onboardingInfo}
                  onboardingId={onboardingId}
                  holder={holder}
                />
              ))
              .with({ __typename: "OnboardingCompanyAccountHolderInfo" }, holder => (
                <OnboardingCompanyWizard
                  onboarding={onboardingInfo}
                  onboardingId={onboardingId}
                  holder={holder}
                />
              ))
              .otherwise(() => (
                <ErrorView />
              ))}
          </WithPartnerAccentColor>
        </>
      );
    })
    .exhaustive();
};

const FlowPickerV2 = ({ onboardingId }: Props) => {
  const ageNotEligibleRoute = Router.useRoute(["AgeNotEligible"]);
  const [data, { query }] = useDeferredQuery(GetPublicOnboardingDocument);
  const [updateIndividualOnboarding, individualOnboardingUpdate] = useMutation(
    UpdatePublicIndividualAccountHolderOnboardingDocument,
  );
  const [updateCompanyOnboarding, companyOnboardingUpdate] = useMutation(
    UpdatePublicCompanyAccountHolderOnboardingDocument,
  );

  useEffect(() => {
    const request = query({ id: onboardingId, language: locale.language }).tapOk(
      ({ publicAccountHolderOnboarding }) => {
        match(publicAccountHolderOnboarding)
          .with(P.nonNullable, onboarding => {
            logger.setContext({
              onboardingVersion: "v2",
              accountCountry: onboarding.accountInfo?.country ?? "FRA",
              onboardingId: onboarding.id,
              projectId: onboarding.projectInfo.id,
              onboardingType: match(onboarding.__typename)
                .returnType<"Company" | "Individual">()
                .with("CompanyAccountHolderOnboarding", () => "Company")
                .with("IndividualAccountHolderOnboarding", () => "Individual")
                .exhaustive(),
            });
            logPageView(); // log initial pageview just after setting the context

            if (onboarding.accountAdmin?.preferredLanguage === locale.language) {
              return;
            }
            return match(onboarding.__typename)
              .with("CompanyAccountHolderOnboarding", () =>
                updateCompanyOnboarding({
                  input: {
                    onboardingId,
                    accountAdmin: { preferredLanguage: locale.language },
                  },
                  language: locale.language,
                }),
              )
              .with("IndividualAccountHolderOnboarding", () =>
                updateIndividualOnboarding({
                  input: {
                    onboardingId,
                    accountAdmin: { preferredLanguage: locale.language },
                  },
                  language: locale.language,
                }),
              )
              .otherwise(() => {});
          })
          .otherwise(() => {});

        return publicAccountHolderOnboarding;
      },
    );

    return () => request.cancel();
  }, [onboardingId, query, updateCompanyOnboarding, updateIndividualOnboarding]);

  return match({ data, companyOnboardingUpdate, individualOnboardingUpdate })
    .with(
      { data: P.union(AsyncData.P.NotAsked, AsyncData.P.Loading) },
      { companyOnboardingUpdate: AsyncData.P.Loading },
      { individualOnboardingUpdate: AsyncData.P.Loading },
      () => <LoadingView color={colors.gray[400]} />,
    )
    .with({ data: AsyncData.P.Done(Result.P.Error(P.select())) }, error => (
      <ErrorView error={error} />
    ))
    .with({ data: AsyncData.P.Done(Result.P.Ok(P.select())) }, data => {
      const onboardingInfo = data.publicAccountHolderOnboarding;

      if (onboardingInfo == null) {
        return <ErrorView />;
      }

      return match(onboardingInfo)
        .with(P.nonNullable, onboarding => {
          const accountCountry = onboarding.accountInfo?.country ?? undefined;
          const projectInfo = onboarding.projectInfo;
          const projectColor = projectInfo.accentColor ?? invariantColors.defaultAccentColor;

          return (
            <>
              <PageMetadata
                accountCountry={accountCountry}
                projectId={projectInfo.id}
                projectName={projectInfo.name}
              />
              <WithPartnerAccentColor color={projectColor}>
                {match({ onboarding, ageNotEligibleRoute })
                  .with(
                    { ageNotEligibleRoute: { name: "AgeNotEligible" } },
                    ({ ageNotEligibleRoute: { params } }) => (
                      <OnboardingAgeNotEligible
                        projectName={projectInfo.name}
                        projectLogo={projectInfo.logoUri}
                        minimumAge={params.minimumAge}
                      />
                    ),
                  )
                  .with(
                    { onboarding: { __typename: "CompanyAccountHolderOnboarding" } },
                    ({ onboarding: companyOnboarding }) => (
                      <OnboardingCompanyWizardV2 onboarding={companyOnboarding} />
                    ),
                  )
                  .with(
                    { onboarding: { __typename: "IndividualAccountHolderOnboarding" } },
                    ({ onboarding: individualOnboarding }) => (
                      <OnboardingIndividualWizardV2 onboarding={individualOnboarding} />
                    ),
                  )
                  .exhaustive()}
              </WithPartnerAccentColor>
            </>
          );
        })
        .otherwise(() => <ErrorView />);
    })
    .exhaustive();
};

const FlowPickerWizard = ({ onboardingId }: Props) => {
  const [data] = useQuery(GetPublicOnboardingVersionDocument, { id: onboardingId });

  const FlowPickerV1 = () => (
    <ClientContext.Provider value={client}>
      <FlowPicker onboardingId={onboardingId} />
    </ClientContext.Provider>
  );

  return match(data)
    .with(AsyncData.P.NotAsked, AsyncData.P.Loading, () => <LoadingView color={colors.gray[400]} />)
    .with(AsyncData.P.Done(Result.P.Error(P.select())), () => {
      // Temporary fallback while the Onboarding V2 is still in development
      return <FlowPickerV1 />;
    })
    .with(AsyncData.P.Done(Result.P.Ok(P.select())), ({ publicAccountHolderOnboarding }) => {
      return match(publicAccountHolderOnboarding)
        .with(P.nonNullable, onboarding => {
          return match(onboarding.statusInfo)
            .with({ __typename: "OnboardingFinalizedStatusInfo" }, () => {
              return <Redirect to={`${env.BANKING_URL}?source=onboarding`} />;
            })
            .with({ validationVersion: "V2" }, () => {
              return <FlowPickerV2 onboardingId={onboardingId} />;
            })
            .otherwise(() => {
              return <FlowPickerV1 />;
            });
        })
        .otherwise(() => <FlowPickerV1 />);
    })
    .exhaustive();
};

const Routing = () => {
  const route = Router.useRoute(["Area", "SupportingDocumentCollectionArea", "ChangeAdminArea"]);
  return (
    <ErrorBoundary
      key={route?.name}
      onError={error => logger.error(error, { source: "Routing.ErrorBoundary" })}
      fallback={() => <ErrorView />}
    >
      {match(route)
        .with(
          { name: "SupportingDocumentCollectionArea" },
          ({ params: { supportingDocumentCollectionId } }) => (
            <ClientContext.Provider value={partnerClient}>
              <SupportingDocumentCollectionFlow
                supportingDocumentCollectionId={supportingDocumentCollectionId}
              />
            </ClientContext.Provider>
          ),
        )
        .with({ name: "ChangeAdminArea" }, ({ params: { requestId } }) => (
          <ClientContext.Provider value={partnerClient}>
            <ChangeAdminWizard changeAdminRequestId={requestId} />
          </ClientContext.Provider>
        ))
        .with({ name: "Area" }, ({ params: { onboardingId } }) => (
          <ClientContext.Provider value={partnerClient}>
            <FlowPickerWizard onboardingId={onboardingId} />
          </ClientContext.Provider>
        ))
        .with(P.nullish, () => <NotFoundPage />)
        .exhaustive()}
    </ErrorBoundary>
  );
};

export const App = () => {
  return (
    <FlagsProvider>
      <Routing />
      <ToastStack />
    </FlagsProvider>
  );
};
