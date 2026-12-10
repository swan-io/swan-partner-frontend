import { AsyncData, Result } from "@bloodyowl/boxed";
import { ClientContext } from "@bloodyowl/graphql-client";
import { ErrorBoundary } from "@swan-io/lake/src/components/ErrorBoundary";
import { LakeSelect } from "@swan-io/lake/src/components/LakeSelect";
import { LakeText } from "@swan-io/lake/src/components/LakeText";
import { LoadingView } from "@swan-io/lake/src/components/LoadingView";
import { Space } from "@swan-io/lake/src/components/Space";
import { SwanLogo } from "@swan-io/lake/src/components/SwanLogo";
import { WithPartnerAccentColor } from "@swan-io/lake/src/components/WithPartnerAccentColor";
import { commonStyles } from "@swan-io/lake/src/constants/commonStyles";
import { backgroundColor } from "@swan-io/lake/src/constants/design";
import { FraudReport } from "@swan-io/shared-business/src/components/FraudReport/FraudReport";
import { TransactionPicker } from "@swan-io/shared-business/src/components/FraudReport/TransactionPicker";
import { FraudReportTransactionPickerProps } from "@swan-io/shared-business/src/components/FraudReport/TransactionsStep";
import { useFraudReportFlow } from "@swan-io/shared-business/src/hooks/useFraudReportFlow";
import { showToast } from "@swan-io/shared-business/src/state/toasts";
import { toFraudReportAnalyticsEvent } from "@swan-io/shared-business/src/utils/fraudReport/analytics";
import { translateError } from "@swan-io/shared-business/src/utils/i18n";
import { useContext, useEffect, useMemo } from "react";
import { StyleSheet, View } from "react-native";
import { match, P } from "ts-pattern";
import { usePermissions } from "../../hooks/usePermissions";
import { NotFoundPage } from "../../pages/NotFoundPage";
import { useFlag } from "../../utils/flags";
import { createFraudReportApi } from "../../utils/fraudReportApi";
import { languages, locale, setPreferredLanguage, t } from "../../utils/i18n";
import { posthogLogger } from "../../utils/logger";
import { Router } from "../../utils/routes";
import { logger } from "../../utils/tracing";
import { ErrorView } from "../ErrorView";
import { WizardLayout } from "../WizardLayout";
import { useFraudReportMembers } from "./useFraudReportMembers";
import { useFraudReportTransactions } from "./useFraudReportTransactions";

const styles = StyleSheet.create({
  container: {
    ...commonStyles.fill,
    backgroundColor: backgroundColor.default,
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

  const flow = useFraudReportFlow({
    api,
    canReportForOthers: canReportFraudForOtherMember,
    onExit: () =>
      canReadTransaction
        ? Router.push("AccountTransactionsListRoot", { accountMembershipId })
        : Router.push("AccountRoot", { accountMembershipId }),
    // Product analytics only: these events aren't needed in Faro, so not through logger.event
    onEvent: event => {
      const { name, properties } = toFraudReportAnalyticsEvent(event);
      posthogLogger.event(name, properties);
    },
  });

  return (
    <WithPartnerAccentColor color={accentColor}>
      <View style={styles.container}>
        <WizardLayout
          title={projectName}
          logoUri={projectLogo}
          onPressClose={() => flow.cancel()}
          // Changing the language reloads the page, which would lose the answers given so far
          headerEnd={
            flow.step === "Intro" ? (
              <LakeSelect
                value={locale.language}
                items={languageOptions}
                hideErrors={true}
                mode="borderless"
                style={styles.languagesSelect}
                onValueChange={setPreferredLanguage}
              />
            ) : null
          }
        >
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

          <Space height={32} />

          <LakeText variant="smallRegular" style={styles.partnership}>
            {t("login.partnership")} <SwanLogo style={styles.swanPartnershipLogo} />
          </LakeText>
        </WizardLayout>
      </View>
    </WithPartnerAccentColor>
  );
};

export const FraudReportArea = (props: Props) => {
  const isFraudReportingActive = useFlag("fraudReporting");
  const route = Router.useRoute(["AccountFraudReportRoot"]);
  const {
    canReportAnyCardFraud,
    canReportOwnCardFraud,
    canReportAnyTransferFraud,
    canReportOwnTransferFraud,
  } = usePermissions();

  const canReportFraud =
    canReportAnyCardFraud ||
    canReportOwnCardFraud ||
    canReportAnyTransferFraud ||
    canReportOwnTransferFraud;

  return isFraudReportingActive && canReportFraud && route?.name === "AccountFraudReportRoot" ? (
    <FraudReportPage {...props} />
  ) : (
    <NotFoundPage />
  );
};
