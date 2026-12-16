import { screen } from "@testing-library/react";
import { describe, expect, test } from "vitest";
import {
  createMockClient,
  MockHandlers,
  renderWithProviders,
} from "../../../../../banking/src/utils/__tests__/testing";
import { AccountAdminChangeInfoFragment } from "../../../graphql/partner";
import {
  answer,
  proofOfIdentity,
  rejection,
  removeFile,
  stubUploadStorage,
  UploadedDocument,
  uploadedDocument,
  uploadFile,
  uploadUrl,
} from "../../../utils/__tests__/supportingDocuments";
import { ChangeAdminDocuments } from "../ChangeAdminDocuments";

stubUploadStorage();

const collectionId = "collection-id";

const UPLOAD = "generatePublicPortalSupportingDocumentUploadUrl";
const DELETE = "deletePublicPortalSupportingDocument";

const collection = (supportingDocuments: UploadedDocument[]) =>
  ({
    id: collectionId,
    statusInfo: { status: "WaitingForDocument" },
    requiredSupportingDocumentPurposes: [proofOfIdentity],
    supportingDocuments,
  }) as unknown as AccountAdminChangeInfoFragment["supportingDocumentCollection"];

const renderStep = (handlers: MockHandlers, supportingDocuments: UploadedDocument[] = []) =>
  renderWithProviders(
    <ChangeAdminDocuments
      supportingDocumentCollection={collection(supportingDocuments)}
      templateLanguage="en"
      changeAdminRequestId="request-id"
      previousStep="ChangeAdminNewAdmin"
      nextStep="ChangeAdminConfirm"
    />,
    { client: createMockClient(handlers) },
  );

describe("ChangeAdminDocuments", () => {
  test("uploads a document to the collection", async () => {
    renderStep({
      GeneratePublicPortalSupportingDocumentUploadUrl: ({ input }) => {
        const { supportingDocumentCollectionId, filename, supportingDocumentPurpose } =
          input as Record<string, unknown>;
        return supportingDocumentCollectionId === collectionId &&
          filename === "passport.pdf" &&
          supportingDocumentPurpose === "ProofOfIdentity"
          ? answer(UPLOAD, {
              __typename: "GeneratePublicPortalSupportingDocumentUploadUrlSuccessPayload",
              supportingDocumentId: "new-document-id",
              upload: { __typename: "SupportingDocumentUploadInfo", url: uploadUrl, fields: [] },
            })
          : rejection(UPLOAD, "SupportingDocumentCollectionNotFoundRejection");
      },
    });

    await uploadFile("passport.pdf");

    // Only an uploaded document can be removed
    expect(await screen.findByRole("button", { name: "Remove" })).toBeTruthy();
    expect(screen.getByText("passport.pdf")).toBeTruthy();
    expect(screen.queryByText("We couldn't upload this file. Try again.")).toBeNull();
  });

  test("shows an error when the upload is refused", async () => {
    renderStep({
      GeneratePublicPortalSupportingDocumentUploadUrl: () =>
        rejection(UPLOAD, "SupportingDocumentUploadNotAllowedRejection"),
    });

    await uploadFile("passport.pdf");

    expect(await screen.findByText("Document upload not allowed")).toBeTruthy();
    expect(screen.getByText("We couldn't upload this file. Try again.")).toBeTruthy();
  });

  test("removes an uploaded document from the collection", async () => {
    renderStep(
      {
        DeletePublicPortalSupportingDocument: ({ input }) => {
          const { supportingDocumentCollectionId, supportingDocumentId } = input as Record<
            string,
            unknown
          >;
          return supportingDocumentCollectionId === collectionId &&
            supportingDocumentId === "document-id"
            ? answer(DELETE, {
                __typename: "DeletePublicPortalSupportingDocumentSuccessPayload",
                id: "document-id",
              })
            : rejection(DELETE, "SupportingDocumentNotFoundRejection");
        },
      },
      [uploadedDocument],
    );

    await removeFile();

    await expect.poll(() => screen.queryByText("passport.pdf")).toBeNull();
  });

  test("shows an error and keeps the document when the deletion is refused", async () => {
    renderStep(
      {
        DeletePublicPortalSupportingDocument: () =>
          rejection(DELETE, "SupportingDocumentStatusDoesNotAllowDeletionRejection"),
      },
      [uploadedDocument],
    );

    await removeFile();

    expect(await screen.findByText("Document status doesn't allow deletion")).toBeTruthy();
    expect(screen.getByText("passport.pdf")).toBeTruthy();
  });
});
