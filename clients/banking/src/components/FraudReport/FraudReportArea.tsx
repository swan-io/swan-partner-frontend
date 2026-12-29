import { AsyncData, Result } from "@bloodyowl/boxed";
import { ClientContext } from "@bloodyowl/graphql-client";
import { AutoWidthImage } from "@swan-io/lake/src/components/AutoWidthImage";
import { ErrorBoundary } from "@swan-io/lake/src/components/ErrorBoundary";
import { Fill } from "@swan-io/lake/src/components/Fill";
import { LakeButton } from "@swan-io/lake/src/components/LakeButton";
import { LakeHeading } from "@swan-io/lake/src/components/LakeHeading";
import { LakeSelect } from "@swan-io/lake/src/components/LakeSelect";
import { LakeText } from "@swan-io/lake/src/components/LakeText";
import { LoadingView } from "@swan-io/lake/src/components/LoadingView";
import { ResponsiveContainer } from "@swan-io/lake/src/components/ResponsiveContainer";
import { ScrollView } from "@swan-io/lake/src/components/ScrollView";
import { Space } from "@swan-io/lake/src/components/Space";
import { SwanLogo } from "@swan-io/lake/src/components/SwanLogo";
import { WithPartnerAccentColor } from "@swan-io/lake/src/components/WithPartnerAccentColor";
import { commonStyles } from "@swan-io/lake/src/constants/commonStyles";
import {
  backgroundColor,
  breakpoints,
  negativeSpacings,
  spacings,
} from "@swan-io/lake/src/constants/design";
import { isNotNullish } from "@swan-io/lake/src/utils/nullish";
import {
  FraudReport,
  FraudReportStepUrl,
} from "@swan-io/shared-business/src/components/FraudReport/FraudReport";
import { TransactionPicker } from "@swan-io/shared-business/src/components/FraudReport/TransactionPicker";
import { FraudReportTransactionPickerProps } from "@swan-io/shared-business/src/components/FraudReport/TransactionsStep";
import { useFraudReportFlow } from "@swan-io/shared-business/src/hooks/useFraudReportFlow";
import { showToast } from "@swan-io/shared-business/src/state/toasts";
import { toFraudReportAnalyticsEvent } from "@swan-io/shared-business/src/utils/fraudReport/analytics";
import { parseFraudReportUrlPath } from "@swan-io/shared-business/src/utils/fraudReport/routing";
import { translateError } from "@swan-io/shared-business/src/utils/i18n";
import { useContext, useEffect, useMemo } from "react";
import { StyleSheet, View } from "react-native";
import { match, P } from "ts-pattern";
import { usePermissions } from "../../hooks/usePermissions";
import { NotFoundPage } from "../../pages/NotFoundPage";
import { useFlag } from "../../utils/flags";
import { hasFraudReportPermission } from "../../utils/fraudReport";
import { createFraudReportApi } from "../../utils/fraudReportApi";
import { languages, locale, setPreferredLanguage, t } from "../../utils/i18n";
import { posthogLogger } from "../../utils/logger";
import { fraudReportRoutes, Router } from "../../utils/routes";
import { logger } from "../../utils/tracing";
import { ErrorView } from "../ErrorView";
import { useFraudReportMembers } from "./useFraudReportMembers";
import { useFraudReportTransactions } from "./useFraudReportTransactions";

const styles = StyleSheet.create({
  container: {
    ...commonStyles.fill,
    backgroundColor: backgroundColor.default,
  },
  page: {
    flexGrow: 1,
    paddingHorizontal: spacings[24],
    paddingTop: spacings[12],
    paddingBottom: spacings[24],
  },
  pageDesktop: {
    paddingHorizontal: spacings[96],
    paddingTop: spacings[32],
    paddingBottom: spacings[40],
  },
  column: {
    flexGrow: 1,
    width: "100%",
    maxWidth: 912,
    marginHorizontal: "auto",
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
  },
  headerDesktop: {
    marginLeft: `calc(${negativeSpacings[48]} + ${negativeSpacings[32]})`,
  },
  brand: {
    ...commonStyles.fill,
  },
  languages: {
    marginRight: negativeSpacings[16],
  },
  languagesSelect: {
    alignItems: "flex-end",
  },
  partnership: {
    marginHorizontal: "auto",
    display: "flex",
    flexDirection: "row",
    alignItems: "baseline",
  },
  swanPartnershipLogo: {
    height: 9,
  },
});

const languageOptions = languages.map(country => ({
  name: country.native,
  value: country.id,
}));

type PickerProps = FraudReportTransactionPickerProps & {
  accountId: string;
  victimAccountMembershipId: string | undefined;
};

// Mounted by the transactions step only: the transactions load when the user gets there
const FraudReportTransactionPicker = ({
  accountId,
  victimAccountMembershipId,
  ...props
}: PickerProps) => {
  const { canReportAnyCardFraud, canReportOwnCardFraud } = usePermissions();
  // A card row needs its card's member to be listed for the victim. The API leaves out the cards
  // the user can't see, so a reporter asks for them without the right to read others' cards
  const { error, ...transactions } = useFraudReportTransactions({
    accountId,
    canQueryCardOnTransaction: canReportAnyCardFraud || canReportOwnCardFraud,
  });

  const clientError = error.toUndefined();

  useEffect(() => {
    if (clientError != null) {
      showToast({ variant: "error", title: translateError(clientError), error: clientError });
    }
  }, [clientError]);

  return (
    <TransactionPicker
      {...props}
      {...transactions}
      victimAccountMembershipId={victimAccountMembershipId}
    />
  );
};

type Props = {
  accountMembershipId: string;
  accountId: string;
  projectName: string;
  projectLogo: string | undefined;
  accentColor: string;
};

const FraudReportPage = ({
  accountMembershipId,
  accountId,
  projectName,
  projectLogo,
  accentColor,
}: Props) => {
  const client = useContext(ClientContext);
  const api = useMemo(() => createFraudReportApi(client), [client]);
  const { canReportFraudForOtherMember, canReadTransaction } = usePermissions();
  const members = useFraudReportMembers({ accountId, accountMembershipId });
  const route = Router.useRoute(fraudReportRoutes);

  const { disputeCaseId: urlCaseId, urlStep } = parseFraudReportUrlPath(
    match(route)
      .with({ name: "AccountFraudReportSegment" }, ({ params }) => [params.segment])
      .with({ name: "AccountFraudReportCaseStep" }, ({ params }) => [
        params.disputeCaseId,
        params.step,
      ])
      .otherwise(() => []),
  );

  const flow = useFraudReportFlow({
    api,
    // Read once, when the page loads: a reload or a saved link reopens its report
    openCase: urlCaseId != null ? { accountId, disputeCaseId: urlCaseId, urlStep } : undefined,
    canReportForOthers: canReportFraudForOtherMember,
    // When Back leaves the report, the URL has already moved: a push would let a second Back reopen it
    onExit: () =>
      canReadTransaction
        ? Router.replace("AccountTransactionsListRoot", { accountMembershipId })
        : Router.replace("AccountRoot", { accountMembershipId }),
    // Product analytics only: these events aren't needed in Faro, so not through logger.event
    onEvent: event => {
      const { name, properties } = toFraudReportAnalyticsEvent(event);
      posthogLogger.event(name, properties);
    },
  });

  const stepUrl: FraudReportStepUrl = {
    disputeCaseId: urlCaseId,
    urlStep,
    getStepUrl: (step, disputeCaseId) =>
      match({ step, disputeCaseId })
        .with({ step: P.string, disputeCaseId: P.string }, ({ step, disputeCaseId }) =>
          Router.AccountFraudReportCaseStep({ accountMembershipId, disputeCaseId, step }),
        )
        .with({ step: P.string }, ({ step }) =>
          Router.AccountFraudReportSegment({ accountMembershipId, segment: step }),
        )
        // Lake reads a lone segment that names no step as a case ID
        .with({ disputeCaseId: P.string }, ({ disputeCaseId }) =>
          Router.AccountFraudReportSegment({ accountMembershipId, segment: disputeCaseId }),
        )
        .otherwise(() => Router.AccountFraudReportRoot({ accountMembershipId })),
  };

  return (
    <WithPartnerAccentColor color={accentColor}>
      <ResponsiveContainer style={styles.container} breakpoint={breakpoints.medium}>
        {({ large }) => (
          <ScrollView contentContainerStyle={[styles.page, large && styles.pageDesktop]}>
            <View style={styles.column}>
              <View style={[styles.header, large && styles.headerDesktop]}>
                <LakeButton
                  ariaLabel={t("common.closeButton")}
                  mode="tertiary"
                  icon="dismiss-regular"
                  onPress={() => flow.cancel()}
                />

                <Space width={large ? 32 : 8} />

                <View style={styles.brand}>
                  {isNotNullish(projectLogo) ? (
                    <AutoWidthImage
                      ariaLabel={projectName}
                      sourceUri={projectLogo}
                      height={20}
                      resizeMode="contain"
                    />
                  ) : (
                    <LakeHeading level={2} variant="h3">
                      {projectName}
                    </LakeHeading>
                  )}
                </View>

                <View style={styles.languages}>
                  <LakeSelect
                    value={locale.language}
                    items={languageOptions}
                    hideErrors={true}
                    mode="borderless"
                    style={styles.languagesSelect}
                    disabled={flow.saving || flow.uploading}
                    onValueChange={language => {
                      if (language !== locale.language) {
                        setPreferredLanguage(language);
                      }
                    }}
                  />
                </View>
              </View>

              <Space height={large ? 48 : 24} />

              <ErrorBoundary
                onError={error => logger.error(error, { source: "FraudReportArea.ErrorBoundary" })}
                fallback={() => <ErrorView />}
              >
                {match(members)
                  .with(AsyncData.P.NotAsked, AsyncData.P.Loading, () => <LoadingView />)
                  .with(AsyncData.P.Done(Result.P.Error(P.select())), error => (
                    <ErrorView error={error} />
                  ))
                  .with(
                    AsyncData.P.Done(Result.P.Ok(P.select())),
                    ({ accountMemberships, currentAccountMembership }) => (
                      <FraudReport
                        flow={flow}
                        api={api}
                        accountMemberships={accountMemberships}
                        currentAccountMembership={currentAccountMembership}
                        stepUrl={stepUrl}
                        renderPicker={props => (
                          <FraudReportTransactionPicker
                            {...props}
                            accountId={accountId}
                            victimAccountMembershipId={flow.values.victimAccountMembershipId}
                          />
                        )}
                      />
                    ),
                  )
                  .exhaustive()}
              </ErrorBoundary>

              <Fill minHeight={32} />

              <LakeText variant="smallRegular" style={styles.partnership}>
                {t("login.partnership")} <SwanLogo style={styles.swanPartnershipLogo} />
              </LakeText>
            </View>
          </ScrollView>
        )}
      </ResponsiveContainer>
    </WithPartnerAccentColor>
  );
};

export const FraudReportArea = (props: Props) => {
  const isFraudReportingActive = useFlag("fraudReporting");
  const route = Router.useRoute(fraudReportRoutes);
  const permissions = usePermissions();

  return isFraudReportingActive && hasFraudReportPermission(permissions) && route != null ? (
    <FraudReportPage {...props} />
  ) : (
    <NotFoundPage />
  );
};
