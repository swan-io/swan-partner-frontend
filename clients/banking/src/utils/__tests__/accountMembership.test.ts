import { describe, expect, it } from "vitest";
import { getMemberContact, isMembershipTaxIdRequired } from "../accountMembership";

describe("isMembershipTaxIdRequired", () => {
  it("never requires a tax id for German accounts", () => {
    expect(
      isMembershipTaxIdRequired({
        accountCountry: "DEU",
        residencyCountry: "DEU",
        canInitiatePayments: false,
      }),
    ).toBe(false);

    expect(
      isMembershipTaxIdRequired({
        accountCountry: "DEU",
        residencyCountry: "DEU",
        canInitiatePayments: true,
      }),
    ).toBe(false);
  });

  it("requires a tax id for Italian accounts with an Italian residency allowed to initiate payments", () => {
    expect(
      isMembershipTaxIdRequired({
        accountCountry: "ITA",
        residencyCountry: "ITA",
        canInitiatePayments: true,
      }),
    ).toBe(true);
  });

  it("doesn't require a tax id for Italian accounts without the payment permission", () => {
    expect(
      isMembershipTaxIdRequired({
        accountCountry: "ITA",
        residencyCountry: "ITA",
        canInitiatePayments: false,
      }),
    ).toBe(false);
  });

  it("doesn't require a tax id when the residency country doesn't match the account country", () => {
    expect(
      isMembershipTaxIdRequired({
        accountCountry: "ITA",
        residencyCountry: "FRA",
        canInitiatePayments: true,
      }),
    ).toBe(false);
  });

  it("doesn't require a tax id for other account countries", () => {
    expect(
      isMembershipTaxIdRequired({
        accountCountry: "FRA",
        residencyCountry: "FRA",
        canInitiatePayments: true,
      }),
    ).toBe(false);

    expect(
      isMembershipTaxIdRequired({
        accountCountry: "ESP",
        residencyCountry: "ESP",
        canInitiatePayments: true,
      }),
    ).toBe(false);

    expect(
      isMembershipTaxIdRequired({
        accountCountry: "NLD",
        residencyCountry: "NLD",
        canInitiatePayments: true,
      }),
    ).toBe(false);

    expect(
      isMembershipTaxIdRequired({
        accountCountry: "BEL",
        residencyCountry: "BEL",
        canInitiatePayments: true,
      }),
    ).toBe(false);
  });
});

describe("getMemberContact", () => {
  it("takes the name and phone number from the user", () => {
    expect(
      getMemberContact({
        email: "ada@example.com",
        user: { fullName: "Ada Lovelace", mobilePhoneNumber: "+33612345678" },
      }),
    ).toEqual({ name: "Ada Lovelace", phoneNumber: "+33612345678" });
  });

  it("leaves out a missing or empty phone number", () => {
    expect(
      getMemberContact({
        email: "alan@example.com",
        user: { fullName: "Alan Turing", mobilePhoneNumber: "" },
      }),
    ).toEqual({ name: "Alan Turing", phoneNumber: undefined });

    expect(
      getMemberContact({
        email: "alan@example.com",
        user: { fullName: "Alan Turing", mobilePhoneNumber: null },
      }),
    ).toEqual({ name: "Alan Turing", phoneNumber: undefined });
  });

  it("shows the email for a membership disabled before anyone joined", () => {
    expect(getMemberContact({ email: "left@example.com", user: null })).toEqual({
      name: "left@example.com",
      phoneNumber: undefined,
    });
  });
});
