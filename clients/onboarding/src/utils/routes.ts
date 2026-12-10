import { Option } from "@bloodyowl/boxed";
import { createGroup, createRouter } from "@zoontek/chicane";
import { match, P } from "ts-pattern";
import { projectConfiguration } from "./projectId";

const routes = {
  ...createGroup(
    "SupportingDocumentCollection",
    "/supporting-document-collection/:supportingDocumentCollectionId",
    {
      Area: "/*",
      Root: "/",
      Success: "/success",
    },
  ),

  ...createGroup("ChangeAdmin", "/change-account-admin/:requestId", {
    Area: "/*",
    Root: "/",
    Context1: "/context-1",
    Context2: "/context-2",
    Requester: "/requester",
    NewAdmin: "/new-admin",
    Documents: "/documents",
    Confirm: "/confirm",
  }),

  ...createGroup("", "/onboardings/:onboardingId", {
    Root: "/",
    Area: "/*",
    Email: "/email",
    Address: "/address",
    Location: "/location",
    Details: "/details",
    Activity: "/activity",
    Presentation: "/presentation",
    Registration: "/registration",
    Organisation: "/organisation",
    Organisation1: "/organisation-1",
    Organisation2: "/organisation-2",
    Ownership: "/ownership",
    Documents: "/documents",
    Finalize: "/finalize",
    AgeNotEligible: "/age-not-eligible?:minimumAge",
  }),
} as const;

export const changeAdminRoutes = [
  "ChangeAdminRoot",
  "ChangeAdminContext1",
  "ChangeAdminContext2",
  "ChangeAdminRequester",
  "ChangeAdminNewAdmin",
  "ChangeAdminDocuments",
  "ChangeAdminConfirm",
] as const;

export type ChangeAdminRoute = (typeof changeAdminRoutes)[number];

export const individualOnboardingRoutes = [
  "Root",
  "Email",
  "Location",
  "Details",
  "Finalize",
] as const;

export type IndividualOnboardingRoute = (typeof individualOnboardingRoutes)[number];

export const individualOnboardingRoutesV2 = ["Root", "Activity", "Documents", "Finalize"] as const;

export type IndividualOnboardingRouteV2 = (typeof individualOnboardingRoutesV2)[number];

export const companyOnboardingRoutes = [
  "Root",
  "Presentation",
  "Registration",
  "Organisation1",
  "Organisation2",
  "Ownership",
  "Documents",
  "Finalize",
] as const;

export type CompanyOnboardingRoute = (typeof companyOnboardingRoutes)[number];

export const companyOnboardingRoutesV2 = [
  "Root",
  "Details",
  "Organisation",
  "Activity",
  "Ownership",
  "Documents",
  "Finalize",
] as const;

export type CompanyOnboardingRouteV2 = (typeof companyOnboardingRoutesV2)[number];

export const Router = createRouter(routes, {
  basePath: match(projectConfiguration)
    .with(
      Option.P.Some({ projectId: P.select(), mode: "MultiProject" }),
      projectId => `/projects/${projectId}`,
    )
    .otherwise(() => undefined),
});
