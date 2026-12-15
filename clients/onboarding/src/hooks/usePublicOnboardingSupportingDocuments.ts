import { Client, ClientContext } from "@bloodyowl/graphql-client";
import { filterRejectionsToResult } from "@swan-io/lake/src/utils/gql";
import { showToast } from "@swan-io/shared-business/src/state/toasts";
import { SwanFile } from "@swan-io/shared-business/src/utils/SwanFile";
import { useCallback, useContext } from "react";
import {
  DeletePublicOnboardingSupportingDocumentDocument,
  GeneratePublicOnboardingSupportingDocumentUploadUrlDocument,
  SupportingDocumentPurposeEnum,
} from "../graphql/partner";
import { getUpdateOnboardingError, OnboardingMutationError } from "../utils/templateTranslations";

const showError = (error: OnboardingMutationError) =>
  showToast({ variant: "error", error, ...getUpdateOnboardingError(error) });

// These mutations only exist on the partner API: pass `client` when the screen is rendered under
// another client
export const usePublicOnboardingSupportingDocuments = ({
  onboardingId,
  client,
}: {
  onboardingId: string;
  client?: Client;
}) => {
  const contextClient = useContext(ClientContext);
  const partnerClient = client ?? contextClient;

  const generateUpload = useCallback(
    ({ fileName, purpose }: { fileName: string; purpose: SupportingDocumentPurposeEnum }) =>
      partnerClient
        .commitMutation(GeneratePublicOnboardingSupportingDocumentUploadUrlDocument, {
          input: { onboardingId, supportingDocumentPurpose: purpose, filename: fileName },
        })
        .mapOk(data => data.generatePublicOnboardingSupportingDocumentUploadUrl)
        .mapOkToResult(filterRejectionsToResult)
        .mapOk(({ upload, supportingDocumentId }) => ({ upload, id: supportingDocumentId }))
        .tapError(showError),
    [partnerClient, onboardingId],
  );

  const onRemoveFile = useCallback(
    (file: SwanFile) =>
      partnerClient
        .commitMutation(DeletePublicOnboardingSupportingDocumentDocument, {
          input: { onboardingId, supportingDocumentId: file.id },
        })
        .mapOk(data => data.deletePublicOnboardingSupportingDocument)
        .mapOkToResult(filterRejectionsToResult)
        .tapError(showError),
    [partnerClient, onboardingId],
  );

  return { generateUpload, onRemoveFile };
};
