import { screen } from "@testing-library/react";
import { describe, expect, test } from "vitest";
import {
  createMockClient,
  MockHandlers,
  renderWithProviders,
} from "../../../../../banking/src/utils/__tests__/testing";
import { CompanyOnboardingFragment, IndividualOnboardingFragment } from "../../../graphql/partner";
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
import { OnboardingCompanyDocuments } from "../company/OnboardingCompanyDocuments";
import { OnboardingIndividualDocuments } from "../individual/OnboardingIndividualDocuments";

stubUploadStorage();

const onboardingId = "onboarding-id";

const UPLOAD = "generatePublicOnboardingSupportingDocumentUploadUrl";
const DELETE = "deletePublicOnboardingSupportingDocument";

type Collection = NonNullable<CompanyOnboardingFragment["supportingDocumentCollection"]> &
  NonNullable<IndividualOnboardingFragment["supportingDocumentCollection"]>;

const collection = (supportingDocuments: UploadedDocument[]) =>
  ({
    id: "collection-id",
    statusInfo: { status: "WaitingForDocument" },
    requiredSupportingDocumentPurposes: [proofOfIdentity],
    supportingDocuments,
  }) as unknown as Collection;

const steps = [
  {
    name: "OnboardingCompanyDocuments",
    render: (supportingDocuments: UploadedDocument[]) => (
      <OnboardingCompanyDocuments
        onboarding={{ id: onboardingId } as unknown as NonNullable<CompanyOnboardingFragment>}
        previousStep="Activity"
        templateLanguage="en"
        finalized={false}
        supportingDocumentCollection={collection(supportingDocuments)}
      />
    ),
  },
  {
    name: "OnboardingIndividualDocuments",
    render: (supportingDocuments: UploadedDocument[]) => (
      <OnboardingIndividualDocuments
        onboarding={{ id: onboardingId } as unknown as NonNullable<IndividualOnboardingFragment>}
        previousStep="Activity"
        templateLanguage="en"
        finalized={false}
        supportingDocumentCollection={collection(supportingDocuments)}
      />
    ),
  },
];

describe.each(steps)("$name", ({ render }) => {
  const renderStep = (handlers: MockHandlers, supportingDocuments: UploadedDocument[] = []) =>
    renderWithProviders(render(supportingDocuments), { client: createMockClient(handlers) });

  test("uploads a document to the onboarding", async () => {
    renderStep({
      GeneratePublicOnboardingSupportingDocumentUploadUrl: ({ input }) => {
        const {
          onboardingId: id,
          filename,
          supportingDocumentPurpose,
        } = input as Record<string, unknown>;
        return id === onboardingId &&
          filename === "passport.pdf" &&
          supportingDocumentPurpose === "ProofOfIdentity"
          ? answer(UPLOAD, {
              __typename: "GeneratePublicOnboardingSupportingDocumentUploadUrlSuccessPayload",
              supportingDocumentId: "new-document-id",
              upload: { __typename: "SupportingDocumentUploadInfo", url: uploadUrl, fields: [] },
            })
          : rejection(UPLOAD, "OnboardingNotFoundRejection");
      },
    });

    await uploadFile("passport.pdf");

    // Only an uploaded document can be removed
    expect(await screen.findByRole("button", { name: "Remove" })).toBeTruthy();
    expect(screen.getByText("passport.pdf")).toBeTruthy();
    expect(screen.queryByText("We couldn't upload this file. Try again.")).toBeNull();
  });

  test("shows an error when the project doesn't allow public onboarding updates", async () => {
    renderStep({
      GeneratePublicOnboardingSupportingDocumentUploadUrl: () =>
        rejection(UPLOAD, "PublicOnboardingDisabledRejection"),
    });

    await uploadFile("passport.pdf");

    expect(await screen.findByText("Public onboarding deactivated")).toBeTruthy();
    expect(screen.getByText("We couldn't upload this file. Try again.")).toBeTruthy();
  });

  test("removes an uploaded document from the onboarding", async () => {
    renderStep(
      {
        DeletePublicOnboardingSupportingDocument: ({ input }) => {
          const { onboardingId: id, supportingDocumentId } = input as Record<string, unknown>;
          return id === onboardingId && supportingDocumentId === "document-id"
            ? answer(DELETE, {
                __typename: "DeletePublicOnboardingSupportingDocumentSuccessPayload",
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
        DeletePublicOnboardingSupportingDocument: () =>
          rejection(DELETE, "PublicOnboardingDisabledRejection"),
      },
      [uploadedDocument],
    );

    await removeFile();

    expect(await screen.findByText("Public onboarding deactivated")).toBeTruthy();
    expect(screen.getByText("passport.pdf")).toBeTruthy();
  });
});
