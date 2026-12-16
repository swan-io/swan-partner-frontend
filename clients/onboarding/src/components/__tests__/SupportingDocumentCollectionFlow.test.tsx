import { act, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, test } from "vitest";
import {
  createMockClient,
  MockHandlers,
  renderWithProviders,
} from "../../../../banking/src/utils/__tests__/testing";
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
} from "../../utils/__tests__/supportingDocuments";
import { Router } from "../../utils/routes";
import { SupportingDocumentCollectionFlow } from "../SupportingDocumentCollectionFlow";

stubUploadStorage();

const collectionId = "collection-id";
const UPLOAD = "generatePublicPortalSupportingDocumentUploadUrl";
const DELETE = "deletePublicPortalSupportingDocument";
const REVIEW = "requestPublicPortalSupportingDocumentCollectionReview";

const collection = (type: string, supportingDocuments: UploadedDocument[]) => ({
  __typename: "PublicSupportingDocumentCollection",
  id: collectionId,
  type,
  accountHolderName: "Acme",
  requiredSupportingDocumentPurposes: [proofOfIdentity],
  statusInfo: {
    __typename: "SupportingDocumentCollectionWaitingForDocumentStatusInfo",
    status: "WaitingForDocument",
  },
  supportingDocuments,
  projectInfo: {
    __typename: "ProjectInfo",
    id: "project-id",
    accentColor: null,
    name: "Partner",
    logoUri: null,
  },
});

beforeEach(() => {
  Router.replace("SupportingDocumentCollectionRoot", {
    supportingDocumentCollectionId: collectionId,
  });
});

const submit = async () => {
  const user = userEvent.setup();
  await user.click(await screen.findByRole("button", { name: "Submit" }));
};

const renderFlow = (
  type: string,
  handlers: MockHandlers,
  supportingDocuments: UploadedDocument[] = [],
) =>
  renderWithProviders(
    <SupportingDocumentCollectionFlow supportingDocumentCollectionId={collectionId} />,
    {
      client: createMockClient({
        PublicSupportingDocumentCollection: ({ supportingDocumentCollectionId }) =>
          answer(
            "publicSupportingDocumentCollection",
            supportingDocumentCollectionId === collectionId
              ? collection(type, supportingDocuments)
              : null,
          ),
        ...handlers,
      }),
    },
  );

test.each([
  { type: "Onboarding", intro: /finalizing the opening for your account "Acme"/ },
  { type: "Merchant", intro: /accept payments for your Acme account/ },
])("shows the account holder name of a $type collection", async ({ type, intro }) => {
  renderFlow(type, {});

  expect(await screen.findByText(intro)).toBeTruthy();
});

describe.each(["Onboarding", "Merchant", "AccountAdminChange"])("%s collection", type => {
  const renderTypedFlow = (handlers: MockHandlers, supportingDocuments: UploadedDocument[] = []) =>
    renderFlow(type, handlers, supportingDocuments);

  test("uploads a document to the collection", async () => {
    renderTypedFlow({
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
    renderTypedFlow({
      GeneratePublicPortalSupportingDocumentUploadUrl: () =>
        rejection(UPLOAD, "SupportingDocumentUploadNotAllowedRejection"),
    });

    await uploadFile("passport.pdf");

    expect(await screen.findByText("Document upload not allowed")).toBeTruthy();
    expect(screen.getByText("We couldn't upload this file. Try again.")).toBeTruthy();
  });

  test("removes an uploaded document from the collection", async () => {
    renderTypedFlow(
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
    renderTypedFlow(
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

  test("asks for a review and shows the success page", async () => {
    renderTypedFlow(
      {
        RequestPublicPortalSupportingDocumentCollectionReview: ({ input }) => {
          const { supportingDocumentCollectionId } = input as Record<string, unknown>;
          return supportingDocumentCollectionId === collectionId
            ? answer(REVIEW, {
                __typename: "RequestPublicPortalSupportingDocumentCollectionReviewSuccessPayload",
                supportingDocumentCollection: {
                  __typename: "PublicSupportingDocumentCollection",
                  id: collectionId,
                  statusInfo: {
                    __typename: "SupportingDocumentCollectionPendingReviewStatusInfo",
                    status: "PendingReview",
                  },
                },
              })
            : rejection(REVIEW, "SupportingDocumentCollectionNotFoundRejection");
        },
      },
      [uploadedDocument],
    );

    await submit();

    expect(await screen.findByText("Thanks!")).toBeTruthy();

    act(() => {
      Router.replace("SupportingDocumentCollectionRoot", {
        supportingDocumentCollectionId: collectionId,
      });
    });

    expect(await screen.findByText("We've received your documents")).toBeTruthy();
  });

  test("shows an error and stays on the page when the review is refused", async () => {
    renderTypedFlow(
      {
        RequestPublicPortalSupportingDocumentCollectionReview: () =>
          rejection(REVIEW, "SupportingDocumentCollectionStatusNotAllowedRejection"),
      },
      [uploadedDocument],
    );

    await submit();

    expect(await screen.findByText("Document collection status not allowed")).toBeTruthy();
    expect(screen.queryByText("Thanks!")).toBeNull();
  });
});

test("shows the not found page for an unknown collection", async () => {
  renderWithProviders(
    <SupportingDocumentCollectionFlow supportingDocumentCollectionId="unknown" />,
    {
      client: createMockClient({
        PublicSupportingDocumentCollection: () =>
          answer("publicSupportingDocumentCollection", null),
      }),
    },
  );

  expect(await screen.findByText("Page not found")).toBeTruthy();
});
