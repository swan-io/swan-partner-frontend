import { AsyncData, Option, Result } from "@bloodyowl/boxed";
import { ClientContext, ClientError } from "@bloodyowl/graphql-client";
import { FraudReportAccountMembership } from "@swan-io/shared-business/src/utils/fraudReport/victim";
import { renderHook, waitFor } from "@testing-library/react";
import { GraphQLError } from "graphql";
import { ReactNode } from "react";
import { describe, expect, it } from "vitest";
import { createMockClient, MockHandlers } from "../../../utils/__tests__/testing";
import { FraudReportMembers, useFraudReportMembers } from "../useFraudReportMembers";

const enabled = (id: string, fullName: string, mobilePhoneNumber: string | null) => ({
  __typename: "AccountMembership",
  id,
  email: `${id}@example.com`,
  statusInfo: { __typename: "AccountMembershipEnabledStatusInfo" },
  user: { __typename: "User", id: `user-${id}`, fullName, mobilePhoneNumber },
});

const invited = (id: string, firstName: string, lastName: string, phoneNumber: string | null) => ({
  __typename: "AccountMembership",
  id,
  email: `${id}@example.com`,
  statusInfo: {
    __typename: "AccountMembershipInvitationSentStatusInfo",
    restrictedTo: { __typename: "RestrictedTo", firstName, lastName, phoneNumber },
  },
  user: null,
});

const disabled = (id: string, fullName: string) => ({
  ...enabled(id, fullName, null),
  statusInfo: { __typename: "AccountMembershipDisabledStatusInfo" },
});

type Node = ReturnType<typeof enabled> | ReturnType<typeof invited>;

// Answers from the `after` variable: each page holds the members after that cursor
const members = (pages: Node[][]) => (variables: Record<string, unknown>) => {
  const index = variables.after == null ? 0 : Number(variables.after);
  const page = pages[index] ?? [];

  return Result.Ok({
    __typename: "Query",
    accountMemberships: {
      __typename: "AccountMembershipConnection",
      pageInfo: {
        __typename: "PageInfo",
        endCursor: String(index + 1),
        hasNextPage: index + 1 < pages.length,
      },
      edges: page.map(node => ({
        __typename: "AccountMembershipEdge",
        cursor: node.id,
        node,
      })),
    },
  });
};

const me = enabled("membership-me", "Ada Lovelace", "+33612345678");

const currentMember = (node: Node) => () =>
  Result.Ok({ __typename: "Query", accountMembership: node });

const renderMembers = (handlers: MockHandlers) => {
  const client = createMockClient({ FraudReportCurrentMember: currentMember(me), ...handlers });
  const states: AsyncData<Result<FraudReportMembers, ClientError>>[] = [];

  const { result } = renderHook(
    () => {
      const state = useFraudReportMembers({
        accountId: "account-1",
        accountMembershipId: "membership-me",
      });
      states.push(state);
      return state;
    },
    {
      wrapper: ({ children }: { children: ReactNode }) => (
        <ClientContext.Provider value={client}>{children}</ClientContext.Provider>
      ),
    },
  );

  return { result, states };
};

describe("useFraudReportMembers", () => {
  it("returns the current membership and the account's members in any status", async () => {
    const { result } = renderMembers({
      FraudReportMembers: members([
        [
          invited("membership-invited", "Grace", "Hopper", "+33698765432"),
          disabled("membership-disabled", "Alan Turing"),
        ],
      ]),
    });

    await waitFor(() => expect(result.current.isDone()).toBe(true));

    const expected: FraudReportMembers = {
      currentAccountMembership: Option.Some({
        id: "membership-me",
        name: "Ada Lovelace",
        phoneNumber: "+33612345678",
      }),
      accountMemberships: [
        { id: "membership-invited", name: "Grace Hopper", phoneNumber: "+33698765432" },
        { id: "membership-disabled", name: "Alan Turing", phoneNumber: undefined },
      ] satisfies FraudReportAccountMembership[],
    };

    expect(result.current).toEqual(AsyncData.Done(Result.Ok(expected)));
  });

  it("loads every page before returning the members", async () => {
    const { result, states } = renderMembers({
      FraudReportMembers: members([
        [me, enabled("membership-2", "Member Two", null)],
        [enabled("membership-3", "Member Three", null)],
        [enabled("membership-4", "Member Four", null)],
      ]),
    });

    await waitFor(() => expect(result.current.isDone()).toBe(true));

    const ids = result.current
      .toOption()
      .flatMap(result => result.toOption())
      .map(({ accountMemberships }) => accountMemberships.map(({ id }) => id));

    expect(ids).toEqual(
      Option.Some(["membership-me", "membership-2", "membership-3", "membership-4"]),
    );

    // A partial list would let the user search members that aren't loaded yet
    const doneCounts = states
      .filter(state => state.isDone())
      .map(state =>
        state
          .toOption()
          .flatMap(result => result.toOption())
          .map(({ accountMemberships }) => accountMemberships.length)
          .getOr(0),
      );

    expect(new Set(doneCounts)).toEqual(new Set([4]));
  });

  it("returns the error when the members can't be loaded", async () => {
    const { result } = renderMembers({
      FraudReportMembers: () => Result.Error([new GraphQLError("Forbidden")]),
    });

    await waitFor(() => expect(result.current.isDone()).toBe(true));

    expect(result.current.toOption().map(result => result.isError())).toEqual(Option.Some(true));
  });

  it("returns the error when a later page can't be loaded", async () => {
    const firstPage = members([[me], [enabled("membership-2", "Member Two", null)]]);

    const { result } = renderMembers({
      FraudReportMembers: variables =>
        variables.after == null
          ? firstPage(variables)
          : Result.Error([new GraphQLError("Internal server error")]),
    });

    await waitFor(() => expect(result.current.isDone()).toBe(true));

    expect(result.current.toOption().map(result => result.isError())).toEqual(Option.Some(true));
  });
});
