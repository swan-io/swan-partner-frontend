import { Future, Result } from "@bloodyowl/boxed";
import { Client, ClientContext, ClientError } from "@bloodyowl/graphql-client";
import { ToastStack } from "@swan-io/shared-business/src/components/ToastStack";
import { hideToast, useToasts } from "@swan-io/shared-business/src/state/toasts";
import { act, render } from "@testing-library/react";
import { GraphQLError } from "graphql";
import { ReactElement } from "react";
import { afterEach } from "vitest";
import partnerSchemaConfig from "../../../../../scripts/graphql/dist/partner-schema-config.json";
import { AccountMembershipPermissionsFragment } from "../../graphql/partner";

type Handler = (variables: Record<string, unknown>) => Result<unknown, ClientError>;

export type MockHandlers = Record<string, Handler>;

const missingHandlers = new Set<string>();

// An operation without a handler would only render the error view, letting a test pass for the
// wrong reason: fail the test instead
afterEach(() => {
  const operationNames = [...missingHandlers];
  missingHandlers.clear();

  if (operationNames.length > 0) {
    throw new Error(`No mock handler for operation(s): ${operationNames.join(", ")}`);
  }
});

type SchemaConfig = ConstructorParameters<typeof Client>[0]["schemaConfig"];

// A fake backend: answers each GraphQL operation (by name) with its handler. Handlers should
// respond from the variables they receive, so tests assert what the user sees, never the requests.
// Pass the schema config of the client the screen uses, so fragments on unions match
export const createMockClient = (
  handlers: MockHandlers,
  schemaConfig: SchemaConfig = partnerSchemaConfig,
) =>
  new Client({
    url: "/mock",
    schemaConfig,
    makeRequest: ({ operationName, variables }) => {
      const handler = Object.hasOwn(handlers, operationName) ? handlers[operationName] : undefined;

      if (handler == null) {
        missingHandlers.add(operationName);
      }

      const result =
        handler != null
          ? handler(variables)
          : Result.Error([new GraphQLError(`No mock handler for operation "${operationName}"`)]);

      // Resolve asynchronously like a real network call: useQuery's reload() relies on it
      return Future.make(resolve => {
        const timeout = setTimeout(() => resolve(result), 0);
        return () => clearTimeout(timeout);
      });
    },
  });

// Toasts live in a global store: without this, a toast shown by a test is still visible in the next
let shownToasts: { uid: string }[] = [];

const Toasts = () => {
  shownToasts = useToasts();
  return <ToastStack />;
};

afterEach(() => {
  shownToasts.forEach(({ uid }) => hideToast(uid));
  shownToasts = [];
});

type Options = {
  client: Client;
};

export const renderWithProviders = (ui: ReactElement, { client }: Options) =>
  render(
    <ClientContext.Provider value={client}>
      {ui}
      <Toasts />
    </ClientContext.Provider>,
  );

// jsdom moves through history asynchronously: waiting for the move inside `act` lets the page
// follow the new URL before the test reads it, however slow the machine
export const goThroughHistory = (move: "back" | "forward") =>
  act(async () => {
    const moved = new Promise(resolve =>
      window.addEventListener("popstate", resolve, { once: true }),
    );
    if (move === "back") {
      window.history.back();
    } else {
      window.history.forward();
    }
    await moved;
  });

export const ME = "membership-me";

export type Rights = Pick<
  AccountMembershipPermissionsFragment,
  "canViewAccount" | "canManageAccountMembership" | "canManageCards" | "canInitiatePayments"
> & { cardCount?: number };

// May report any card payment and any transfer
export const MEMBER_MANAGER: Rights = {
  canViewAccount: true,
  canManageAccountMembership: true,
  canManageCards: true,
  canInitiatePayments: true,
};

// A cardholder with no other right: they may report their own card payments only
export const OWN_CARD_ONLY: Rights = {
  canViewAccount: false,
  canManageAccountMembership: false,
  canManageCards: false,
  canInitiatePayments: false,
  cardCount: 1,
};

// May report the transfers they made, no card payment
export const OWN_TRANSFER_ONLY: Rights = {
  canViewAccount: true,
  canManageAccountMembership: false,
  canManageCards: false,
  canInitiatePayments: true,
};

export const NO_FRAUD_REPORT_RIGHTS: Rights = {
  canViewAccount: true,
  canManageAccountMembership: false,
  canManageCards: false,
  canInitiatePayments: false,
};

export const permissions = ({
  cardCount = 0,
  ...rights
}: Rights): AccountMembershipPermissionsFragment => ({
  __typename: "AccountMembership",
  id: ME,
  canManageBeneficiaries: false,
  legalRepresentative: false,
  ...rights,
  statusInfo: { __typename: "AccountMembershipEnabledStatusInfo", status: "Enabled" },
  allCards: { __typename: "CardConnection", totalCount: cardCount },
  account: {
    __typename: "Account",
    id: "account-1",
    statusInfo: { __typename: "AccountOpenedStatus", status: "Opened" },
    paymentLevel: "Unlimited",
    merchantProfiles: { __typename: "MerchantProfileConnection", totalCount: 0 },
  },
});
