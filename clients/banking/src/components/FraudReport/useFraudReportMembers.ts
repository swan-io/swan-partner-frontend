import { AsyncData, Option, Result } from "@bloodyowl/boxed";
import { ClientError, useForwardAsyncDataPagination, useQuery } from "@bloodyowl/graphql-client";
import { FraudReportAccountMembership } from "@swan-io/shared-business/src/utils/fraudReport/victim";
import { useEffect } from "react";
import {
  AccountMembershipStatus,
  FraudReportAccountMembershipFragment,
  FraudReportCurrentMemberDocument,
  FraudReportMembersDocument,
} from "../../graphql/partner";
import { getMemberContact } from "../../utils/accountMembership";

// The API's maximum page size
const PAGE_SIZE = 100;

// The back end only takes a victim in these statuses, including a member disabled before joining
const VICTIM_STATUSES: AccountMembershipStatus[] = ["Enabled", "Suspended", "Disabled"];

export type FraudReportMembers = {
  currentAccountMembership: Option<FraudReportAccountMembership>;
  accountMemberships: FraudReportAccountMembership[];
};

const toFraudReportAccountMembership = (
  accountMembership: FraudReportAccountMembershipFragment,
): FraudReportAccountMembership => {
  const { name } = getMemberContact(accountMembership);

  return {
    id: accountMembership.id,
    name,
    email: name === accountMembership.email ? undefined : accountMembership.email,
  };
};

// Loads every page: the victim step searches the members it gets, so a partial list would hide some
export const useFraudReportMembers = ({
  accountId,
  accountMembershipId,
}: {
  accountId: string;
  accountMembershipId: string;
}): AsyncData<Result<FraudReportMembers, ClientError>> => {
  const [current] = useQuery(FraudReportCurrentMemberDocument, { accountMembershipId });

  const [data, { setVariables }] = useQuery(FraudReportMembersDocument, {
    accountId,
    first: PAGE_SIZE,
    status: VICTIM_STATUSES,
  });

  const connection = useForwardAsyncDataPagination(
    data.mapOk(({ accountMemberships }) => accountMemberships),
  );

  const nextCursor = connection
    .toOption()
    .flatMap(result => result.toOption())
    .flatMap(({ pageInfo }) =>
      pageInfo.hasNextPage === true ? Option.fromNullable(pageInfo.endCursor) : Option.None(),
    )
    .toUndefined();

  useEffect(() => {
    if (nextCursor != null) {
      setVariables({ after: nextCursor });
    }
  }, [nextCursor, setVariables]);

  if (nextCursor != null) {
    return AsyncData.Loading();
  }

  return current.flatMapOk(({ accountMembership }) =>
    connection.mapOk(({ edges }) => ({
      currentAccountMembership: Option.fromNullable(accountMembership).map(
        toFraudReportAccountMembership,
      ),
      accountMemberships: edges.map(({ node }) => toFraudReportAccountMembership(node)),
    })),
  );
};
