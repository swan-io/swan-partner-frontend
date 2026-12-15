import { Result } from "@bloodyowl/boxed";
import { ClientContext } from "@bloodyowl/graphql-client";
import { renderHook } from "@testing-library/react";
import { ReactNode } from "react";
import { describe, expect, test } from "vitest";
import { createMockClient } from "../../../../banking/src/utils/__tests__/testing";
import { usePublicOnboardingSupportingDocuments } from "../usePublicOnboardingSupportingDocuments";

const UPLOAD = "generatePublicOnboardingSupportingDocumentUploadUrl";
const DELETE = "deletePublicOnboardingSupportingDocument";

const answer = (field: string, __typename: string, payload: Record<string, unknown> = {}) =>
  Result.Ok({ [field]: { __typename, message: __typename, ...payload } });

// Stands for a client of another API: these mutations don't exist there
const contextClient = createMockClient({
  GeneratePublicOnboardingSupportingDocumentUploadUrl: () =>
    answer(UPLOAD, "OnboardingNotFoundRejection"),
  DeletePublicOnboardingSupportingDocument: () => answer(DELETE, "OnboardingNotFoundRejection"),
});

const partnerClient = createMockClient({
  GeneratePublicOnboardingSupportingDocumentUploadUrl: () =>
    answer(UPLOAD, "GeneratePublicOnboardingSupportingDocumentUploadUrlSuccessPayload", {
      supportingDocumentId: "document-id",
      upload: {
        __typename: "SupportingDocumentUploadInfo",
        url: "https://upload.example/",
        fields: [],
      },
    }),
  DeletePublicOnboardingSupportingDocument: () =>
    answer(DELETE, "DeletePublicOnboardingSupportingDocumentSuccessPayload", { id: "document-id" }),
});

const wrapper = ({ children }: { children: ReactNode }) => (
  <ClientContext.Provider value={contextClient}>{children}</ClientContext.Provider>
);

describe("usePublicOnboardingSupportingDocuments", () => {
  test("sends upload and delete to the client it is given rather than the context one", async () => {
    const { result } = renderHook(
      () =>
        usePublicOnboardingSupportingDocuments({
          onboardingId: "onboarding-id",
          client: partnerClient,
        }),
      { wrapper },
    );

    const upload = await result.current
      .generateUpload({ fileName: "passport.pdf", purpose: "ProofOfIdentity" })
      .toPromise();
    expect(upload.map(({ id }) => id)).toEqual(Result.Ok("document-id"));

    const removal = await result.current
      .onRemoveFile({ id: "document-id", name: "passport.pdf", statusInfo: { status: "Uploaded" } })
      .toPromise();
    expect(removal.isOk()).toBe(true);
  });
});
