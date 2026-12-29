import { Array, Future, Option, Result } from "@bloodyowl/boxed";
import { Client, ClientError } from "@bloodyowl/graphql-client";
import { filterRejectionsToResult } from "@swan-io/lake/src/utils/gql";
import { FraudReportApi } from "@swan-io/shared-business/src/utils/fraudReport/api";
import { getTransactionRail } from "@swan-io/shared-business/src/utils/fraudReport/rail";
import {
  DisputeCaseStatusInfo,
  FraudReportCase,
  FraudReportTransaction,
} from "@swan-io/shared-business/src/utils/fraudReport/types";
import { match } from "ts-pattern";
import {
  DeleteSupportingDocumentDocument,
  DraftFraudDisputeCaseDocument,
  FraudDisputeCaseFragment,
  FraudReportCaseDocument,
  FraudReportCaseQuery,
  GenerateSupportingDocumentUploadUrlDocument,
  SubmitDisputeCaseDocument,
  UpdateDraftFraudDisputeCaseDocument,
} from "../graphql/partner";
import { isReportableType } from "./fraudReport";
import { partnerClient } from "./gql";
import { logger } from "./tracing";

const toStatusInfo = (statusInfo: FraudDisputeCaseFragment["statusInfo"]): DisputeCaseStatusInfo =>
  match(statusInfo)
    .returnType<DisputeCaseStatusInfo>()
    .with({ __typename: "DisputeCaseDraftStatusInfo" }, ({ expiresAt }) => ({
      status: "Draft",
      expiresAt,
    }))
    .with({ __typename: "DisputeCaseExpiredStatusInfo" }, ({ expiredAt }) => ({
      status: "Expired",
      expiredAt,
    }))
    .with({ __typename: "DisputeCaseCanceledStatusInfo" }, ({ canceledAt }) => ({
      status: "Canceled",
      canceledAt,
    }))
    .with({ __typename: "DisputeCaseSubmittedStatusInfo" }, ({ submittedAt }) => ({
      status: "Submitted",
      submittedAt,
    }))
    .exhaustive();

type ReadCase = Extract<
  NonNullable<FraudReportCaseQuery["disputeCase"]>,
  { __typename: "FraudDisputeCase" }
>;

type ReportedTransactions = NonNullable<ReadCase["reportedTransactions"]>;

// The case already holds these transactions: unlike the picker, no check on their status or date
const toFraudReportTransaction = ({
  id,
  type,
  executionDate,
  counterparty,
  amount,
}: ReportedTransactions["edges"][number]["node"]): Option<FraudReportTransaction> =>
  isReportableType(type)
    ? getTransactionRail(type).map(rail => ({
        id,
        rail,
        type,
        executionDate,
        counterparty,
        amount: { value: amount.value, currency: amount.currency },
      }))
    : Option.None();

const toFraudReportCase = ({
  id,
  account,
  statusInfo,
  fraudDetails,
  fraudCardDetails,
  fraudTransferDetails,
  victimAccountMembership,
  hasVictim,
  externalReference,
  supportingDocumentCollection,
  createdAt,
  updatedAt,
}: FraudDisputeCaseFragment): FraudReportCase => ({
  id,
  accountId: account.id,
  statusInfo: toStatusInfo(statusInfo),
  // Only getCase reads them: Lake doesn't need them after a save
  transactions: [],
  fraudDetails:
    fraudDetails == null
      ? null
      : {
          reportedReason: fraudDetails.reportedReason,
          reportedTypology: fraudDetails.reportedTypology,
          description: fraudDetails.description,
          discoveredAt: fraudDetails.discoveredAt,
          discoveryDetails: fraudDetails.discoveryDetails,
          fraudsterChannels: fraudDetails.fraudsterChannels,
          sharedInformationWithFraudster: fraudDetails.sharedInformationWithFraudster,
          hasFiledPoliceComplaint: fraudDetails.hasFiledPoliceComplaint,
        },
  fraudCardDetails:
    fraudCardDetails == null
      ? null
      : {
          isLostOrStolen: fraudCardDetails.isLostOrStolen,
          lostOrStolenNoticedAt: fraudCardDetails.lostOrStolenNoticedAt,
          hasContactedMerchant: fraudCardDetails.hasContactedMerchant,
        },
  fraudTransferDetails:
    fraudTransferDetails == null
      ? null
      : { hasContactedBankOrBeneficiary: fraudTransferDetails.hasContactedBankOrBeneficiary },
  victimAccountMembershipId: victimAccountMembership?.id ?? null,
  hasVictim,
  externalReference,
  supportingDocumentCollection: {
    id: supportingDocumentCollection.id,
    status: supportingDocumentCollection.statusInfo.status,
  },
  createdAt,
  updatedAt,
});

type CasePayload =
  | { __typename: `${string}Rejection` }
  | { __typename: `${string}SuccessPayload`; disputeCase: FraudDisputeCaseFragment };

const toCaseResult = <Payload extends CasePayload>(request: Future<Result<Payload, ClientError>>) =>
  request
    .mapError(error => ({ kind: "error" as const, error }))
    .mapOkToResult(payload =>
      filterRejectionsToResult(payload)
        .map(({ disputeCase }) => toFraudReportCase(disputeCase))
        .mapError(rejection => ({ kind: "rejection" as const, rejection })),
    );

// On the case itself only: when just its transactions are refused, the case exists
const isCaseForbidden = (error: ClientError) =>
  ClientError.toArray(error).some(item =>
    match(item)
      .with({ path: ["disputeCase"], extensions: { code: "Forbidden" } }, () => true)
      .otherwise(() => false),
  );

const toReadCase = (
  disputeCase: FraudReportCaseQuery["disputeCase"],
): Result<Option<FraudReportCase>, { kind: "error"; error: unknown }> =>
  match(disputeCase)
    .with({ __typename: "FraudDisputeCase" }, ({ reportedTransactions, ...item }) => {
      // One page holds them all: a case takes at most 100, the API's maximum page size
      const transactions = Array.filterMap(reportedTransactions?.edges ?? [], ({ node }) =>
        toFraudReportTransaction(node),
      );

      // A case always has some: the API gives an empty list to a caller who can't view them.
      // Opened without them, a draft would ask for new ones and replace them. A closed case only shows
      // its status page
      if (
        transactions.length === 0 &&
        item.statusInfo.__typename === "DisputeCaseDraftStatusInfo"
      ) {
        const error = new Error("The draft's transactions are missing");
        // Lake shows a load error without the cause, and the request itself succeeded
        logger.warn(error.message, { source: "FraudReportApi.getCase" });
        return Result.Error({ kind: "error" as const, error });
      }

      return Result.Ok(Option.Some({ ...toFraudReportCase(item), transactions }));
    })
    .otherwise(() => Result.Ok(Option.None()));

// The return type ties each payload's rejections to Lake's: a rejection added to the schema
// fails the build here until Lake knows it. Without uploadFile, Lake uploads with
// its own default
export type WebBankingFraudReportApi = Omit<FraudReportApi, "uploadFile">;

export const createFraudReportApi = (client: Client = partnerClient): WebBankingFraudReportApi => ({
  draft: input =>
    toCaseResult(
      client
        .commitMutation(DraftFraudDisputeCaseDocument, { input })
        .mapOk(data => data.draftFraudDisputeCase),
    ),
  update: input =>
    toCaseResult(
      client
        .commitMutation(UpdateDraftFraudDisputeCaseDocument, { input })
        .mapOk(data => data.updateDraftFraudDisputeCase),
    ),
  submit: input =>
    toCaseResult(
      client
        .commitMutation(SubmitDisputeCaseDocument, { input })
        .mapOk(data => data.submitDisputeCase),
    ),
  // An unknown or malformed ID gets null from the API
  getCase: ({ disputeCaseId }) =>
    client.query(FraudReportCaseDocument, { disputeCaseId }).map(result =>
      result.match({
        Ok: ({ disputeCase }) => toReadCase(disputeCase),
        Error: error =>
          isCaseForbidden(error)
            ? Result.Ok(Option.None())
            : Result.Error({ kind: "error" as const, error }),
      }),
    ),
  // Until the API ships them, as Lake's fraud report rules say: no cancel, so Lake cancels without
  // a call, and findDrafts finds nothing (FRONT-2575)
  findDrafts: () => Future.value(Result.Ok([])),
  generateUpload: ({ supportingDocumentCollectionId, fileName, purpose }) =>
    client
      .commitMutation(GenerateSupportingDocumentUploadUrlDocument, {
        input: {
          supportingDocumentCollectionId,
          filename: fileName,
          supportingDocumentPurpose: purpose,
        },
      })
      .mapOk(data => data.generateSupportingDocumentUploadUrl)
      .mapOkToResult(filterRejectionsToResult)
      .mapOk(({ supportingDocumentId, upload }) => ({ id: supportingDocumentId, upload })),
  removeFile: file =>
    client
      .commitMutation(DeleteSupportingDocumentDocument, { input: { id: file.id } })
      .mapOk(data => data.deleteSupportingDocument)
      .mapOkToResult(filterRejectionsToResult),
});
