import { AsyncData, Option, Result } from "@bloodyowl/boxed";
import { ClientContext, ClientError } from "@bloodyowl/graphql-client";
import { FraudReportAccountMembership } from "@swan-io/shared-business/src/utils/fraudReport/victim";
import { renderHook, waitFor } from "@testing-library/react";
import { GraphQLError } from "graphql";
import { ReactNode } from "react";
import { describe, expect, it } from "vitest";
import { AccountMembershipStatus } from "../../../graphql/partner";
import { createMockClient, MockHandlers } from "../../../utils/__tests__/testing";
import { FraudReportMembers, useFraudReportMembers } from "../useFraudReportMembers";

const member = (
  id: string,
  fullName: string,
  mobilePhoneNumber: string | null,
  status: AccountMembershipStatus = "Enabled",
) => ({
  __typename: "AccountMembership",
  id,
  email: `${id}@example.com`,
  status,
  user: { __typename: "User", id: `user-${id}`, fullName, mobilePhoneNumber },
});

const withoutUser = (id: string, status: AccountMembershipStatus) => ({
  ...member(id, "", null, status),
  user: null,
});

type Node = ReturnType<typeof member> | ReturnType<typeof withoutUser>;

// Answers from the variables: each page holds the members after the `after` cursor, in the asked statuses
const members = (pages: Node[][]) => (variables: Record<string, unknown>) => {
  const index = variables.after == null ? 0 : Number(variables.after);
  const statuses = Array.isArray(variables.status) ? variables.status : [];
  const page = (pages[index] ?? []).filter(node => statuses.includes(node.status));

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

const me = member("membership-me", "Ada Lovelace", "+33612345678");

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
  it("returns the current membership and the account's members", async () => {
    const { result } = renderMembers({
      FraudReportMembers: members([
        [
          member("membership-2", "Grace Hopper", "+33698765432"),
          member("membership-suspended", "Alan Turing", "", "Suspended"),
          withoutUser("membership-never-joined", "Disabled"),
        ],
      ]),
    });

    await waitFor(() => expect(result.current.isDone()).toBe(true));

    const expected: FraudReportMembers = {
      currentAccountMembership: Option.Some({
        id: "membership-me",
        name: "Ada Lovelace",
        email: "membership-me@example.com",
      }),
      accountMemberships: [
        { id: "membership-2", name: "Grace Hopper", email: "membership-2@example.com" },
        {
          id: "membership-suspended",
          name: "Alan Turing",
          email: "membership-suspended@example.com",
        },
        // Disabled before anyone joined: no user, so the email stands in for the name, once
        { id: "membership-never-joined", name: "membership-never-joined@example.com" },
      ] satisfies FraudReportAccountMembership[],
    };

    expect(result.current).toEqual(AsyncData.Done(Result.Ok(expected)));
  });

  it("leaves out members who haven't joined the account", async () => {
    const { result } = renderMembers({
      FraudReportMembers: members([
        [
          member("membership-enabled", "Ada Lovelace", null),
          member("membership-suspended", "Alan Turing", null, "Suspended"),
          member("membership-disabled", "Grace Hopper", null, "Disabled"),
          withoutUser("membership-invited", "InvitationSent"),
          withoutUser("membership-consent", "ConsentPending"),
          withoutUser("membership-binding", "BindingUserError"),
        ],
      ]),
    });

    await waitFor(() => expect(result.current.isDone()).toBe(true));

    const ids = result.current
      .toOption()
      .flatMap(result => result.toOption())
      .map(({ accountMemberships }) => accountMemberships.map(({ id }) => id));

    expect(ids).toEqual(
      Option.Some(["membership-enabled", "membership-suspended", "membership-disabled"]),
    );
  });

  it("loads every page before returning the members", async () => {
    const { result, states } = renderMembers({
      FraudReportMembers: members([
        [me, member("membership-2", "Member Two", null)],
        [member("membership-3", "Member Three", null)],
        [member("membership-4", "Member Four", null)],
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
    const firstPage = members([[me], [member("membership-2", "Member Two", null)]]);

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
