import { ClientContext } from "@bloodyowl/graphql-client";
import { filterRejectionsToResult } from "@swan-io/lake/src/utils/gql";
import { SwanFile } from "@swan-io/shared-business/src/utils/SwanFile";
import { useCallback, useContext } from "react";
import {
  DeletePublicPortalSupportingDocumentDocument,
  GeneratePublicPortalSupportingDocumentUploadUrlDocument,
  SupportingDocumentPurposeEnum,
} from "../graphql/partner";
import { showOnboardingMutationError } from "../utils/templateTranslations";

export const usePublicPortalSupportingDocuments = ({
  supportingDocumentCollectionId,
}: {
  supportingDocumentCollectionId: string;
}) => {
  const client = useContext(ClientContext);

  const generateUpload = useCallback(
    ({ fileName, purpose }: { fileName: string; purpose: SupportingDocumentPurposeEnum }) =>
      client
        .commitMutation(GeneratePublicPortalSupportingDocumentUploadUrlDocument, {
          input: {
            supportingDocumentCollectionId,
            supportingDocumentPurpose: purpose,
            filename: fileName,
          },
        })
        .mapOk(data => data.generatePublicPortalSupportingDocumentUploadUrl)
        .mapOkToResult(filterRejectionsToResult)
        .mapOk(({ upload, supportingDocumentId }) => ({ upload, id: supportingDocumentId }))
        .tapError(showOnboardingMutationError),
    [client, supportingDocumentCollectionId],
  );

  const onRemoveFile = useCallback(
    (file: SwanFile) =>
      client
        .commitMutation(DeletePublicPortalSupportingDocumentDocument, {
          input: { supportingDocumentCollectionId, supportingDocumentId: file.id },
        })
        .mapOk(data => data.deletePublicPortalSupportingDocument)
        .mapOkToResult(filterRejectionsToResult)
        .tapError(showOnboardingMutationError),
    [client, supportingDocumentCollectionId],
  );

  return { generateUpload, onRemoveFile };
};
