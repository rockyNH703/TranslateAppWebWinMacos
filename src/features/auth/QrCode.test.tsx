import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { QrCode } from "@/features/auth/QrCode";

it("draws a labelled QR code of a real-length otpauth address, dark on white", () => {
  const uri = `otpauth://totp/Verba:${encodeURIComponent("a.very.long.name@example.com")}?secret=${"JBSWY3DPEHPK3PXP".repeat(2)}&issuer=Verba&digits=6&period=30`;
  render(<QrCode value={uri} label="QR code for your authenticator app" />);
  const svg = screen.getByRole("img", { name: "QR code for your authenticator app" });
  const size = Number(svg.getAttribute("viewBox")?.split(" ")[2]);
  expect(size).toBeGreaterThanOrEqual(21 + 4); // version 1 is 21 modules, plus a 2-module quiet zone each side
  expect(svg.querySelector("rect")).toHaveAttribute("fill", "#ffffff");
  expect(svg.querySelector("path")?.getAttribute("d")?.length).toBeGreaterThan(100);
});
