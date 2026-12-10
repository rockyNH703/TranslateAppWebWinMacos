import { describe, expect, it } from "vitest";
import { groupSecret, secretFromOtpauth } from "@/features/auth/otpauth";

describe("secretFromOtpauth", () => {
  it("reads the secret of a TOTP address, upper-cased and without padding", () => {
    expect(secretFromOtpauth("otpauth://totp/Verba:ada%40example.com?secret=jbswy3dpehpk3pxp&issuer=Verba")).toBe("JBSWY3DPEHPK3PXP");
    expect(secretFromOtpauth("otpauth://totp/Verba?issuer=Verba&secret=JBSWY3DPEHPK3PXP%3D%3D")).toBe("JBSWY3DPEHPK3PXP");
  });

  it.each([
    ["not a URL", "nonsense"],
    ["another scheme", "https://example.com/?secret=JBSWY3DPEHPK3PXP"],
    ["HOTP", "otpauth://hotp/Verba?secret=JBSWY3DPEHPK3PXP"],
    ["no secret", "otpauth://totp/Verba?issuer=Verba"],
    ["a secret outside base32", "otpauth://totp/Verba?secret=NOT-BASE32!"],
  ])("returns null for %s", (_, uri) => {
    expect(secretFromOtpauth(uri)).toBeNull();
  });
});

describe("groupSecret", () => {
  it("splits the secret into groups of 4", () => {
    expect(groupSecret("JBSWY3DPEHPK3PXP")).toBe("JBSW Y3DP EHPK 3PXP");
    expect(groupSecret("ABCDEF")).toBe("ABCD EF");
  });
});
