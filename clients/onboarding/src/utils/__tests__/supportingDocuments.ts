import { Result } from "@bloodyowl/boxed";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, assert, beforeEach, vi } from "vitest";

export const uploadUrl = "https://upload.example/";

export const answer = (field: string, payload: Record<string, unknown> | null) =>
  Result.Ok({ [field]: payload });

export const rejection = (field: string, __typename: string) =>
  answer(field, { __typename, message: `${__typename} message` });

export const uploadedDocument = {
  __typename: "SupportingDocument",
  id: "document-id",
  purpose: { __typename: "SupportingDocumentPurpose", name: "ProofOfIdentity" },
  supportingDocumentType: null,
  updatedAt: "2026-12-01T00:00:00.000Z",
  statusInfo: {
    __typename: "SupportingDocumentUploadedStatusInfo",
    status: "Uploaded",
    filename: "passport.pdf",
  },
};

export type UploadedDocument = typeof uploadedDocument;

export const proofOfIdentity = {
  __typename: "SupportingDocumentPurpose",
  name: "ProofOfIdentity",
  label: "Proof of identity",
  description: "Passport or ID card",
  purposeDetails: null,
};

// The file itself goes straight to the storage URL returned by the API, outside GraphQL
export const stubUploadStorage = () => {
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
};

export const uploadFile = async (name: string) => {
  const user = userEvent.setup();
  const input = await waitFor(() => {
    const input = document.querySelector<HTMLInputElement>('input[type="file"]');
    assert(input != null);
    return input;
  });
  await user.upload(input, new File(["%PDF"], name, { type: "application/pdf" }));
};

export const removeFile = async () => {
  const user = userEvent.setup();
  await user.click(await screen.findByRole("button", { name: "Remove" }));
  const modal = (await screen.findByText("Are you sure you want to delete this document?")).closest(
    "[role=dialog]",
  );
  assert(modal instanceof HTMLElement);
  await user.click(within(modal).getByRole("button", { name: "Delete" }));
};
