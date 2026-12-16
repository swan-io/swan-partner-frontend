import { Array, AsyncData, Option, Result } from "@bloodyowl/boxed";
import { useMutation, useQuery } from "@bloodyowl/graphql-client";
import { Box } from "@swan-io/lake/src/components/Box";
import { EmptyView } from "@swan-io/lake/src/components/EmptyView";
import { LakeText } from "@swan-io/lake/src/components/LakeText";
import { LoadingView } from "@swan-io/lake/src/components/LoadingView";
import { ResponsiveContainer } from "@swan-io/lake/src/components/ResponsiveContainer";
import { Space } from "@swan-io/lake/src/components/Space";
import { Tile } from "@swan-io/lake/src/components/Tile";
import { WithPartnerAccentColor } from "@swan-io/lake/src/components/WithPartnerAccentColor";
import { breakpoints, invariantColors } from "@swan-io/lake/src/constants/design";
import { filterRejectionsToResult } from "@swan-io/lake/src/utils/gql";
import {
  Document,
  SupportingDocumentCollection,
  SupportingDocumentCollectionRef,
  toDocumentPurposes,
} from "@swan-io/shared-business/src/components/SupportingDocumentCollection";
import { showToast } from "@swan-io/shared-business/src/state/toasts";
import { ReactNode, useRef } from "react";
import { match, P } from "ts-pattern";
import {
  PublicSupportingDocumentCollectionDocument,
  RequestPublicPortalSupportingDocumentCollectionReviewDocument,
  SupportingDocumentPurposeEnum,
} from "../graphql/partner";
import { usePublicPortalSupportingDocuments } from "../hooks/usePublicPortalSupportingDocuments";
import { NotFoundPage } from "../pages/NotFoundPage";
import { locale, t } from "../utils/i18n";
import { Router } from "../utils/routes";
import { showOnboardingMutationError } from "../utils/templateTranslations";
import { ErrorView } from "./ErrorView";
import { OnboardingFooter } from "./OnboardingFooter";
import { OnboardingHeader } from "./OnboardingHeader";
import { OnboardingStepContent } from "./OnboardingStepContent";
import { StepTitle } from "./StepTitle";
import { SupportingDocumentCollectionSuccessPage } from "./SupportingDocumentCollectionSuccess";

type Props = {
  supportingDocumentCollectionId: string;
};

const DocumentsStepTile = ({ small, children }: { small: boolean; children: ReactNode }) => {
  if (small) {
    return <>{children}</>;
  }
  return <Tile>{children}</Tile>;
};

export const SupportingDocumentCollectionFlow = ({ supportingDocumentCollectionId }: Props) => {
  const route = Router.useRoute([
    "SupportingDocumentCollectionRoot",
    "SupportingDocumentCollectionSuccess",
  ]);
  const [data] = useQuery(PublicSupportingDocumentCollectionDocument, {
    supportingDocumentCollectionId,
  });
  const { generateUpload, onRemoveFile } = usePublicPortalSupportingDocuments({
    supportingDocumentCollectionId,
  });
  const [requestReview, reviewRequest] = useMutation(
    RequestPublicPortalSupportingDocumentCollectionReviewDocument,
  );

  const supportingDocumentCollectionRef =
    useRef<SupportingDocumentCollectionRef<SupportingDocumentPurposeEnum>>(null);

  const onPressNext = ({ force } = { force: false }) => {
    const supportingDocumentCollection = supportingDocumentCollectionRef.current;
    if (supportingDocumentCollection == null) {
      return;
    }
    if (force || supportingDocumentCollection.areAllRequiredDocumentsFilled()) {
      requestReview({ input: { supportingDocumentCollectionId } })
        .mapOk(data => data.requestPublicPortalSupportingDocumentCollectionReview)
        .mapOkToResult(filterRejectionsToResult)
        .tapOk(() => {
          Router.push("SupportingDocumentCollectionSuccess", { supportingDocumentCollectionId });
        })
        .tapError(showOnboardingMutationError);
    } else {
      showToast({
        variant: "error",
        title: t("supportingDocumentCollection.missingDocuments.title"),
        description: t("supportingDocumentCollection.missingDocuments.description"),
      });
    }
  };

  return match(data)
    .with(AsyncData.P.NotAsked, AsyncData.P.Loading, () => <LoadingView />)
    .with(AsyncData.P.Done(Result.P.Error(P.select())), error => <ErrorView error={error} />)
    .with(
      AsyncData.P.Done(
        Result.P.Ok({
          publicSupportingDocumentCollection: P.select(P.nonNullable),
        }),
      ),
      supportingDocumentCollection => {
        const requiredPurposes = new Set(
          supportingDocumentCollection.requiredSupportingDocumentPurposes.map(item => item.name),
        );
        const docs = Array.filterMap(supportingDocumentCollection.supportingDocuments, document =>
          match(document)
            .returnType<Option<Document<SupportingDocumentPurposeEnum>>>()
            .with(P.nullish, () => Option.None())
            .with({ statusInfo: { __typename: "SupportingDocumentNotUploadedStatusInfo" } }, () =>
              Option.None(),
            )
            .with(
              {
                statusInfo: {
                  __typename: "SupportingDocumentWaitingForUploadStatusInfo",
                },
              },
              () => Option.None(),
            )
            // Hide `Validated` docs as they're results from internal upload
            .with({ statusInfo: { __typename: "SupportingDocumentValidatedStatusInfo" } }, () =>
              Option.None(),
            )
            .with(
              { statusInfo: { __typename: "SupportingDocumentRefusedStatusInfo" } },
              document =>
                requiredPurposes.has(document.purpose.name)
                  ? Option.Some({
                      purpose: document.purpose.name,
                      file: {
                        id: document.id,
                        name: document.statusInfo.filename,
                        statusInfo: {
                          status: "Refused",
                          reason: document.statusInfo.reason,
                          reasonCode: document.statusInfo.reasonCode,
                        },
                      },
                    })
                  : Option.None(),
            )
            .with(
              { statusInfo: { __typename: "SupportingDocumentUploadedStatusInfo" } },
              document =>
                requiredPurposes.has(document.purpose.name)
                  ? Option.Some({
                      purpose: document.purpose.name,
                      file: {
                        id: document.id,
                        name: document.statusInfo.filename,
                        statusInfo: { status: "Uploaded" },
                      },
                    })
                  : Option.None(),
            )
            .exhaustive(),
        );

        return (
          <WithPartnerAccentColor
            color={
              supportingDocumentCollection.projectInfo.accentColor ??
              invariantColors.defaultAccentColor
            }
          >
            {match(supportingDocumentCollection.projectInfo)
              .with({ name: P.string }, ({ name, logoUri }) => (
                <OnboardingHeader projectName={name} projectLogo={logoUri} />
              ))
              .otherwise(() => null)}

            {match(route)
              .with(Router.P.SupportingDocumentCollectionRoot(P._), () => {
                if (supportingDocumentCollection.statusInfo.status === "PendingReview") {
                  return (
                    <Box grow={1} alignItems="center" justifyContent="center">
                      <EmptyView
                        icon="lake-clock"
                        borderedIcon={true}
                        title={t("supportingDocumentCollection.pendingReview")}
                        subtitle={t("supportingDocumentCollection.pendingReview.subtitle")}
                      />
                    </Box>
                  );
                }
                if (supportingDocumentCollection.statusInfo.status !== "WaitingForDocument") {
                  return <NotFoundPage />;
                }
                return (
                  <OnboardingStepContent>
                    <ResponsiveContainer breakpoint={breakpoints.medium}>
                      {({ small }) => (
                        <>
                          {match(supportingDocumentCollection.type)
                            .with("Onboarding", () => (
                              <StepTitle>{t("supportingDocumentCollection.title")}</StepTitle>
                            ))
                            .with("Merchant", () => (
                              <StepTitle>
                                {t("supportingDocumentCollection.merchant.title")}
                              </StepTitle>
                            ))
                            .otherwise(() => null)}

                          <LakeText>
                            {match({ supportingDocumentCollection })
                              .with(
                                {
                                  supportingDocumentCollection: {
                                    type: "Onboarding",
                                    accountHolderName: P.nonNullable,
                                  },
                                },
                                ({ supportingDocumentCollection: { accountHolderName } }) => (
                                  <>
                                    <Space height={small ? 24 : 32} />
                                    <LakeText>
                                      {t("supportingDocumentCollection.onboarding.intro", {
                                        accountHolderName,
                                      })}
                                    </LakeText>
                                  </>
                                ),
                              )
                              .with(
                                {
                                  supportingDocumentCollection: {
                                    type: "Merchant",
                                    accountHolderName: P.nonNullable,
                                  },
                                },
                                ({ supportingDocumentCollection: { accountHolderName } }) => (
                                  <>
                                    <Space height={small ? 24 : 32} />
                                    <LakeText>
                                      {t("supportingDocumentCollection.merchant.intro", {
                                        accountHolderName,
                                      })}
                                    </LakeText>
                                  </>
                                ),
                              )
                              .otherwise(() => null)}
                          </LakeText>

                          <Space height={small ? 24 : 32} />

                          <DocumentsStepTile small={small}>
                            <SupportingDocumentCollection
                              ref={supportingDocumentCollectionRef}
                              documents={docs}
                              documentPurposes={toDocumentPurposes(
                                supportingDocumentCollection.requiredSupportingDocumentPurposes,
                              )}
                              generateUpload={generateUpload}
                              status={supportingDocumentCollection.statusInfo.status}
                              templateLanguage={locale.language}
                              onRemoveFile={onRemoveFile}
                            />
                          </DocumentsStepTile>
                        </>
                      )}
                    </ResponsiveContainer>

                    <OnboardingFooter
                      onNext={onPressNext}
                      nextLabel="common.submit"
                      loading={reviewRequest.isLoading()}
                    />
                  </OnboardingStepContent>
                );
              })
              .with(Router.P.SupportingDocumentCollectionSuccess(P._), () => (
                <SupportingDocumentCollectionSuccessPage />
              ))
              .with(P.nullish, () => <NotFoundPage />)
              .exhaustive()}
          </WithPartnerAccentColor>
        );
      },
    )
    .otherwise(() => <NotFoundPage />);
};
