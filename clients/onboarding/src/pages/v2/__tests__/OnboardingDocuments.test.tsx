import { Result } from "@bloodyowl/boxed";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, assert, beforeEach, describe, expect, test, vi } from "vitest";
import {
  createMockClient,
  MockHandlers,
  renderWithProviders,
} from "../../../../../banking/src/utils/__tests__/testing";
import { CompanyOnboardingFragment, IndividualOnboardingFragment } from "../../../graphql/partner";
import { OnboardingCompanyDocuments } from "../company/OnboardingCompanyDocuments";
import { OnboardingIndividualDocuments } from "../individual/OnboardingIndividualDocuments";

const onboardingId = "onboarding-id";
const uploadUrl = "https://upload.example/";

const UPLOAD = "generatePublicOnboardingSupportingDocumentUploadUrl";
const DELETE = "deletePublicOnboardingSupportingDocument";

const answer = (field: string, payload: Record<string, unknown>) => Result.Ok({ [field]: payload });

const rejection = (field: string, __typename: string) =>
  answer(field, { __typename, message: `${__typename} message` });

const uploadedDocument = {
  __typename: "SupportingDocument",
  id: "document-id",
  supportingDocumentPurpose: "ProofOfIdentity",
  supportingDocumentType: null,
  createdAt: "2026-12-01T00:00:00.000Z",
  updatedAt: "2026-12-01T00:00:00.000Z",
  purpose: { name: "ProofOfIdentity" },
  statusInfo: {
    __typename: "SupportingDocumentUploadedStatusInfo",
    status: "Uploaded",
    filename: "passport.pdf",
  },
};

type Collection = NonNullable<CompanyOnboardingFragment["supportingDocumentCollection"]> &
  NonNullable<IndividualOnboardingFragment["supportingDocumentCollection"]>;

const collection = (supportingDocuments: (typeof uploadedDocument)[]) =>
  ({
    id: "collection-id",
    statusInfo: { status: "WaitingForDocument" },
    requiredSupportingDocumentPurposes: [
      {
        name: "ProofOfIdentity",
        label: "Proof of identity",
        description: "Passport or ID card",
        purposeDetails: null,
      },
    ],
    supportingDocuments,
  }) as unknown as Collection;

const steps = [
  {
    name: "OnboardingCompanyDocuments",
    render: (supportingDocuments: (typeof uploadedDocument)[]) => (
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
    render: (supportingDocuments: (typeof uploadedDocument)[]) => (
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

// The file itself goes straight to the storage URL returned by the API, outside GraphQL
beforeEach(() => {
  vi.stubGlobal(
    "fetch",
    vi.fn((url: string) =>
      Promise.resolve(
        url === uploadUrl
          ? new Response(null, { status: 204 })
          : new Response(null, { status: 404 }),
      ),
    ),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const uploadFile = async (name: string) => {
  const user = userEvent.setup();
  const input = document.querySelector<HTMLInputElement>('input[type="file"]');
  assert(input != null);
  await user.upload(input, new File(["%PDF"], name, { type: "application/pdf" }));
};

const removeFile = async () => {
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: "Remove" }));
  const modal = (await screen.findByText("Are you sure you want to delete this document?")).closest(
    "[role=dialog]",
  );
  assert(modal instanceof HTMLElement);
  await user.click(within(modal).getByRole("button", { name: "Delete" }));
};

describe.each(steps)("$name", ({ render }) => {
  const renderStep = (
    handlers: MockHandlers,
    supportingDocuments: (typeof uploadedDocument)[] = [],
  ) => renderWithProviders(render(supportingDocuments), { client: createMockClient(handlers) });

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
