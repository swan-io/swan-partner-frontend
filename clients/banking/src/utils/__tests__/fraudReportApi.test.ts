import { Option, Result } from "@bloodyowl/boxed";
import { NetworkError } from "@bloodyowl/request";
import { FraudDetailsInput } from "@swan-io/shared-business/src/utils/fraudReport/types";
import { GraphQLError } from "graphql";
import { describe, expect, it } from "vitest";
import { createFraudReportApi } from "../fraudReportApi";
import { createMockClient, MockHandlers } from "./testing";

const input = (variables: Record<string, unknown>) => variables.input as Record<string, unknown>;

const reportedTransaction = (overrides: Record<string, unknown> = {}) => ({
  __typename: "TransactionEdge",
  node: {
    __typename: "CardTransaction",
    id: "card-1",
    type: "CardOutDebit",
    executionDate: "2026-11-18T10:00:00.000Z",
    counterparty: "Merchant",
    amount: { __typename: "Amount", value: "12.50", currency: "EUR" },
    ...overrides,
  },
});

const reportedTransactions = (edges: ReturnType<typeof reportedTransaction>[]) => ({
  __typename: "TransactionConnection",
  edges,
});

const disputeCase = (overrides: Record<string, unknown> = {}) => ({
  __typename: "FraudDisputeCase",
  id: "case-1",
  account: { __typename: "Account", id: "account-1" },
  statusInfo: {
    __typename: "DisputeCaseDraftStatusInfo",
    expiresAt: "2026-12-24T10:00:00.000Z",
  },
  fraudDetails: null,
  fraudCardDetails: null,
  fraudTransferDetails: null,
  victimAccountMembership: null,
  hasVictim: false,
  externalReference: null,
  supportingDocumentCollection: {
    __typename: "SupportingDocumentCollection",
    id: "collection-1",
    statusInfo: {
      __typename: "SupportingDocumentCollectionWaitingForDocumentStatusInfo",
      status: "WaitingForDocument",
    },
  },
  createdAt: "2026-11-24T10:00:00.000Z",
  updatedAt: "2026-11-24T10:00:00.000Z",
  ...overrides,
});

const caseResult = {
  id: "case-1",
  accountId: "account-1",
  statusInfo: { status: "Draft", expiresAt: "2026-12-24T10:00:00.000Z" },
  transactions: [],
  fraudDetails: null,
  fraudCardDetails: null,
  fraudTransferDetails: null,
  victimAccountMembershipId: null,
  hasVictim: false,
  externalReference: null,
  supportingDocumentCollection: {
    id: "collection-1",
    status: "WaitingForDocument",
  },
  createdAt: "2026-11-24T10:00:00.000Z",
  updatedAt: "2026-11-24T10:00:00.000Z",
};

const fraudDetails: FraudDetailsInput = {
  reportedReason: "Manipulated",
  reportedTypology: "FakeAdvisor",
  description: "A fake advisor called me",
  discoveredAt: "2026-11-20",
  discoveryDetails: null,
  fraudsterChannels: ["Phone"],
  sharedInformationWithFraudster: ["VerificationCode"],
  hasFiledPoliceComplaint: true,
};

const policeReport = {
  supportingDocumentCollectionId: "collection-1",
  fileName: "police-report.pdf",
  purpose: "PoliceReport" as const,
};

const uploadedFile = {
  id: "document-1",
  name: "police-report.pdf",
  statusInfo: { status: "Uploaded" as const },
};

const api = (handlers: MockHandlers) => createFraudReportApi(createMockClient(handlers));

describe("fraud report adapter: draft", () => {
  it("creates a draft from the input and returns the case", async () => {
    const result = await api({
      DraftFraudDisputeCase: variables =>
        Result.Ok({
          draftFraudDisputeCase: {
            __typename: "DraftFraudDisputeCaseSuccessPayload",
            disputeCase: disputeCase({
              victimAccountMembership: {
                __typename: "AccountMembership",
                id: input(variables).victimAccountMembershipId,
              },
              hasVictim: true,
              fraudTransferDetails: {
                __typename: "FraudTransferDetails",
                hasContactedBankOrBeneficiary: null,
              },
            }),
          },
        }),
    }).draft({
      transactionIds: ["transfer-1"],
      victimAccountMembershipId: "membership-2",
    });

    expect(result).toEqual(
      Result.Ok({
        ...caseResult,
        victimAccountMembershipId: "membership-2",
        hasVictim: true,
        fraudTransferDetails: { hasContactedBankOrBeneficiary: null },
      }),
    );
  });

  it("returns a rejection with its typename and fields", async () => {
    const result = await api({
      DraftFraudDisputeCase: variables =>
        Result.Ok({
          draftFraudDisputeCase: {
            __typename: "DisputeCaseTransactionsNotReportableRejection",
            message: "Not reportable",
            transactions: (input(variables).transactionIds as string[]).map(transactionId => ({
              __typename: "DisputeCaseNotReportableTransaction",
              transactionId,
              reason: "TransactionStatusNotReportable",
            })),
          },
        }),
    }).draft({ transactionIds: ["card-1"] });

    expect(result).toMatchObject(
      Result.Error({
        kind: "rejection",
        rejection: {
          __typename: "DisputeCaseTransactionsNotReportableRejection",
          message: "Not reportable",
          transactions: [
            {
              transactionId: "card-1",
              reason: "TransactionStatusNotReportable",
            },
          ],
        },
      }),
    );
  });

  it("returns a GraphQL error as an error, not a rejection", async () => {
    const result = await api({
      DraftFraudDisputeCase: () =>
        Result.Error([new GraphQLError("Forbidden", { extensions: { code: "FORBIDDEN" } })]),
    }).draft({ transactionIds: ["card-1"] });

    expect(result).toMatchObject(Result.Error({ kind: "error" }));
  });

  it("returns a network error as an error", async () => {
    const result = await api({
      DraftFraudDisputeCase: () => Result.Error(new NetworkError("/mock")),
    }).draft({ transactionIds: ["card-1"] });

    expect(result).toMatchObject(Result.Error({ kind: "error" }));
  });
});

describe("fraud report adapter: update", () => {
  it("updates the draft and returns the stored details", async () => {
    const result = await api({
      UpdateDraftFraudDisputeCase: variables =>
        Result.Ok({
          updateDraftFraudDisputeCase: {
            __typename: "UpdateDraftFraudDisputeCaseSuccessPayload",
            disputeCase: disputeCase({
              id: input(variables).disputeCaseId,
              fraudDetails: {
                __typename: "FraudDetails",
                ...(input(variables).fraudDetails as object),
              },
              fraudCardDetails: {
                __typename: "FraudCardDetails",
                isLostOrStolen: true,
                lostOrStolenNoticedAt: "2026-11-19",
                hasContactedMerchant: false,
              },
            }),
          },
        }),
    }).update({ disputeCaseId: "case-1", fraudDetails });

    expect(result).toEqual(
      Result.Ok({
        ...caseResult,
        fraudDetails,
        fraudCardDetails: {
          isLostOrStolen: true,
          lostOrStolenNoticedAt: "2026-11-19",
          hasContactedMerchant: false,
        },
      }),
    );
  });

  it("returns a wrong status rejection", async () => {
    const result = await api({
      UpdateDraftFraudDisputeCase: variables =>
        Result.Ok({
          updateDraftFraudDisputeCase: {
            __typename: "DisputeCaseWrongStatusRejection",
            message: "Wrong status",
            disputeCaseId: input(variables).disputeCaseId,
            currentStatus: "Submitted",
            expectedStatuses: ["Draft"],
          },
        }),
    }).update({ disputeCaseId: "case-1", externalReference: null });

    expect(result).toMatchObject(
      Result.Error({
        kind: "rejection",
        rejection: {
          __typename: "DisputeCaseWrongStatusRejection",
          disputeCaseId: "case-1",
          currentStatus: "Submitted",
          expectedStatuses: ["Draft"],
        },
      }),
    );
  });

  it("returns a BAD_USER_INPUT error as an error", async () => {
    const result = await api({
      UpdateDraftFraudDisputeCase: () =>
        Result.Error([
          new GraphQLError("Bad input", {
            extensions: { code: "BAD_USER_INPUT" },
          }),
        ]),
    }).update({ disputeCaseId: "case-1" });

    expect(result).toMatchObject(Result.Error({ kind: "error" }));
  });
});

describe("fraud report adapter: submit", () => {
  it("submits the case and returns its submitted status", async () => {
    const result = await api({
      SubmitDisputeCase: variables =>
        Result.Ok({
          submitDisputeCase: {
            __typename: "SubmitDisputeCaseSuccessPayload",
            disputeCase: disputeCase({
              id: input(variables).disputeCaseId,
              statusInfo: {
                __typename: "DisputeCaseSubmittedStatusInfo",
                submittedAt: "2026-11-24T11:00:00.000Z",
              },
            }),
          },
        }),
    }).submit({ disputeCaseId: "case-1" });

    expect(result).toEqual(
      Result.Ok({
        ...caseResult,
        statusInfo: {
          status: "Submitted",
          submittedAt: "2026-11-24T11:00:00.000Z",
        },
      }),
    );
  });

  it("returns an incomplete rejection with the missing fields", async () => {
    const result = await api({
      SubmitDisputeCase: () =>
        Result.Ok({
          submitDisputeCase: {
            __typename: "DisputeCaseIncompleteRejection",
            message: "Incomplete",
            missingFields: [{ __typename: "DisputeCaseFieldPath", path: ["fraudDetails"] }],
          },
        }),
    }).submit({ disputeCaseId: "case-1" });

    expect(result).toMatchObject(
      Result.Error({
        kind: "rejection",
        rejection: {
          __typename: "DisputeCaseIncompleteRejection",
          missingFields: [{ path: ["fraudDetails"] }],
        },
      }),
    );
  });

  it("returns an already reported rejection", async () => {
    const result = await api({
      SubmitDisputeCase: () =>
        Result.Ok({
          submitDisputeCase: {
            __typename: "DisputeCaseTransactionsAlreadyReportedRejection",
            message: "Already reported",
            transactions: [
              {
                __typename: "DisputeCaseAlreadyReportedTransaction",
                transactionId: "card-1",
                disputeCaseId: null,
              },
            ],
          },
        }),
    }).submit({ disputeCaseId: "case-1" });

    expect(result).toMatchObject(
      Result.Error({
        kind: "rejection",
        rejection: {
          __typename: "DisputeCaseTransactionsAlreadyReportedRejection",
          transactions: [{ transactionId: "card-1", disputeCaseId: null }],
        },
      }),
    );
  });
});

describe("fraud report adapter: getCase", () => {
  const caseId = "case-2";

  const storedTransactions = reportedTransactions([
    reportedTransaction(),
    reportedTransaction({
      __typename: "SEPACreditTransferTransaction",
      id: "transfer-1",
      type: "SepaCreditTransferOut",
      counterparty: "Beneficiary",
      amount: { __typename: "Amount", value: "100.00", currency: "EUR" },
    }),
  ]);

  const getCase = (answer: MockHandlers[string]) =>
    api({ FraudReportCase: answer }).getCase({ disputeCaseId: caseId });

  const getCaseWith = (connection: unknown) =>
    getCase(({ disputeCaseId }) =>
      Result.Ok({
        disputeCase: disputeCase({ id: disputeCaseId, reportedTransactions: connection }),
      }),
    );

  const refused = (code: string, path: string[]) => () =>
    Result.Error([new GraphQLError(code, { path, extensions: { code } })]);

  it("returns the case with its transactions and their rail", async () => {
    expect(await getCaseWith(storedTransactions)).toEqual(
      Result.Ok(
        Option.Some({
          ...caseResult,
          id: caseId,
          transactions: [
            {
              id: "card-1",
              rail: "Card",
              type: "CardOutDebit",
              executionDate: "2026-11-18T10:00:00.000Z",
              counterparty: "Merchant",
              amount: { value: "12.50", currency: "EUR" },
            },
            {
              id: "transfer-1",
              rail: "Transfer",
              type: "SepaCreditTransferOut",
              executionDate: "2026-11-18T10:00:00.000Z",
              counterparty: "Beneficiary",
              amount: { value: "100.00", currency: "EUR" },
            },
          ],
        }),
      ),
    );
  });

  it("keeps a transaction that is too old for a new report", async () => {
    const executionDate = "2020-01-01T10:00:00.000Z";
    const result = await getCaseWith(
      reportedTransactions([reportedTransaction({ executionDate })]),
    );

    expect(result).toMatchObject(
      Result.Ok(Option.Some({ transactions: [{ id: "card-1", rail: "Card", executionDate }] })),
    );
  });

  it("leaves out a transaction whose type can't be in a report", async () => {
    const result = await getCaseWith(
      reportedTransactions([
        reportedTransaction({ id: "fees-1", type: "FeesOut" }),
        reportedTransaction(),
      ]),
    );

    const ids = result
      .toOption()
      .flatMap(found => found)
      .map(({ transactions }) => transactions.map(({ id }) => id));

    expect(ids).toEqual(Option.Some(["card-1"]));
  });

  it("returns none when the case doesn't exist", async () => {
    expect(await getCase(() => Result.Ok({ disputeCase: null }))).toEqual(Result.Ok(Option.None()));
  });

  it("returns none when the caller can't read the case", async () => {
    expect(await getCase(refused("Forbidden", ["disputeCase"]))).toEqual(Result.Ok(Option.None()));
  });

  it.each([
    ["its transactions are refused", refused("Forbidden", ["disputeCase", "reportedTransactions"])],
    ["the API fails", refused("Technical", ["disputeCase"])],
    ["the network fails", () => Result.Error(new NetworkError("/mock"))],
  ])("returns an error when %s", async (_, answer) => {
    expect(await getCase(answer)).toMatchObject(Result.Error({ kind: "error" }));
  });

  it.each([
    ["no list", null],
    ["an empty list, as for a caller who can't view them", reportedTransactions([])],
  ])("returns an error rather than a draft without its transactions: %s", async (_, connection) => {
    expect(await getCaseWith(connection)).toMatchObject(Result.Error({ kind: "error" }));
  });

  it("returns a closed case without its transactions, as it can't be reopened", async () => {
    const result = await getCase(() =>
      Result.Ok({
        disputeCase: disputeCase({
          statusInfo: {
            __typename: "DisputeCaseSubmittedStatusInfo",
            submittedAt: "2026-11-24T11:00:00.000Z",
          },
          reportedTransactions: reportedTransactions([]),
        }),
      }),
    );

    expect(result).toMatchObject(
      Result.Ok(Option.Some({ statusInfo: { status: "Submitted" }, transactions: [] })),
    );
  });
});

// Until the API ships these calls (FRONT-2575), the adapter answers without the network
describe("fraud report adapter: calls the API doesn't have yet", () => {
  it("has no cancel, so Lake discards the report without a call", () => {
    expect(api({}).cancel).toBeUndefined();
  });

  it("finds no draft to resume", async () => {
    const result = await api({}).findDrafts({
      accountId: "account-1",
      transactionIds: ["card-1"],
    });

    expect(result).toEqual(Result.Ok([]));
  });
});

describe("fraud report adapter: generateUpload", () => {
  it("asks for an upload URL on the case's collection, with the file's name and purpose", async () => {
    const result = await api({
      GenerateSupportingDocumentUploadUrl: variables =>
        Result.Ok({
          generateSupportingDocumentUploadUrl: {
            __typename: "GenerateSupportingDocumentUploadUrlSuccessPayload",
            supportingDocumentId: `document-${input(variables).supportingDocumentPurpose}`,
            upload: {
              url: `https://upload.example/${input(variables).supportingDocumentCollectionId}`,
              fields: [{ key: "key", value: input(variables).filename }],
            },
          },
        }),
    }).generateUpload(policeReport);

    expect(result).toEqual(
      Result.Ok({
        id: "document-PoliceReport",
        upload: {
          url: "https://upload.example/collection-1",
          fields: [{ key: "key", value: "police-report.pdf" }],
        },
      }),
    );
  });

  it("returns a rejection as an error", async () => {
    const result = await api({
      GenerateSupportingDocumentUploadUrl: () =>
        Result.Ok({
          generateSupportingDocumentUploadUrl: {
            __typename: "SupportingDocumentUploadNotAllowedRejection",
          },
        }),
    }).generateUpload(policeReport);

    expect(result).toMatchObject(
      Result.Error({ __typename: "SupportingDocumentUploadNotAllowedRejection" }),
    );
  });

  it("returns a network error as an error", async () => {
    const result = await api({
      GenerateSupportingDocumentUploadUrl: () => Result.Error(new NetworkError("/mock")),
    }).generateUpload(policeReport);

    expect(result).toMatchObject(Result.Error(expect.any(NetworkError)));
  });
});

describe("fraud report adapter: removeFile", () => {
  it("deletes the file's supporting document", async () => {
    const result = await api({
      DeleteSupportingDocument: variables =>
        Result.Ok({
          deleteSupportingDocument: {
            __typename: "DeleteSupportingDocumentSuccessPayload",
            id: input(variables).id,
          },
        }),
    }).removeFile(uploadedFile);

    expect(result).toMatchObject(Result.Ok({ id: "document-1" }));
  });

  it("returns a rejection as an error", async () => {
    const result = await api({
      DeleteSupportingDocument: () =>
        Result.Ok({
          deleteSupportingDocument: {
            __typename: "SupportingDocumentStatusDoesNotAllowDeletionRejection",
            message: "Document can't be deleted",
          },
        }),
    }).removeFile(uploadedFile);

    expect(result).toMatchObject(
      Result.Error({ __typename: "SupportingDocumentStatusDoesNotAllowDeletionRejection" }),
    );
  });

  it("returns a network error as an error", async () => {
    const result = await api({
      DeleteSupportingDocument: () => Result.Error(new NetworkError("/mock")),
    }).removeFile(uploadedFile);

    expect(result).toMatchObject(Result.Error(expect.any(NetworkError)));
  });
});
