import { AsyncData, Result } from "@bloodyowl/boxed";
import { useQuery } from "@bloodyowl/graphql-client";
import { LoadingView } from "@swan-io/lake/src/components/LoadingView";
import { match, P } from "ts-pattern";
import { AccountFraudReportLinkDocument } from "../graphql/partner";
import { getPermissionMatrix } from "../hooks/usePermissions";
import { NotFoundPage } from "../pages/NotFoundPage";
import { hasFraudReportPermission } from "../utils/fraudReport";
import { Router } from "../utils/routes";
import { ErrorView } from "./ErrorView";
import { Redirect } from "./Redirect";

type Props = {
  accountId: string;
};

export const AccountFraudReportRedirect = ({ accountId }: Props) => {
  const [data] = useQuery(AccountFraudReportLinkDocument, { accountId });

  return match(data)
    .with(AsyncData.P.NotAsked, AsyncData.P.Loading, () => <LoadingView />)
    .with(AsyncData.P.Done(Result.P.Error(P.select())), error => <ErrorView error={error} />)
    .with(AsyncData.P.Done(Result.P.Ok(P.select())), ({ projectInfo, user }) => {
      const accountMembership = user?.accountMemberships.edges[0]?.node;

      if (accountMembership == null) {
        return <NotFoundPage />;
      }

      const accountMembershipId = accountMembership.id;

      // The fraudReporting flag is checked by the fraud report page: here the flag client only
      // knows the project, as AccountArea sets the user, email and country
      const canReport = hasFraudReportPermission(
        getPermissionMatrix({ accountMembership, settings: projectInfo.webBankingSettings }),
      );

      return (
        <Redirect
          to={
            canReport
              ? Router.AccountFraudReportRoot({ accountMembershipId })
              : Router.AccountRoot({ accountMembershipId })
          }
        />
      );
    })
    .exhaustive();
};
