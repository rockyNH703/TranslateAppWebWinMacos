import { describe, expect, it } from "vitest";
import { describeDevice, lastActiveText } from "@/features/auth/deviceLabel";

const UA = {
  chromeWindows: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  edgeWindows: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0",
  firefoxLinux: "Mozilla/5.0 (X11; Linux x86_64; rv:135.0) Gecko/20100101 Firefox/135.0",
  safariMac: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Safari/605.1.15",
  safariIphone: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1",
  chromeIphone: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1",
  chromeAndroid: "Mozilla/5.0 (Linux; Android 15; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36",
  samsungAndroid:
    "Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/27.0 Chrome/125.0.0.0 Mobile Safari/537.36",
  operaMac: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 OPR/116.0.0.0",
  chromeOs: "Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  ipad: "Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1",
};

describe("device label", () => {
  it.each([
    [UA.chromeWindows, "Chrome on Windows", false],
    [UA.edgeWindows, "Edge on Windows", false],
    [UA.firefoxLinux, "Firefox on Linux", false],
    [UA.safariMac, "Safari on macOS", false],
    [UA.safariIphone, "Safari on iPhone", true],
    [UA.chromeIphone, "Chrome on iPhone", true],
    [UA.chromeAndroid, "Chrome on Android", true],
    [UA.samsungAndroid, "Samsung Internet on Android", true],
    [UA.operaMac, "Opera on macOS", false],
    [UA.chromeOs, "Chrome on ChromeOS", false],
    [UA.ipad, "Safari on iPad", true],
  ])("%s -> %s", (userAgent, label, mobile) => {
    expect(describeDevice(userAgent)).toEqual({ label, mobile });
  });

  it("says Unknown device when there is no user agent or nothing is recognised", () => {
    expect(describeDevice(null)).toEqual({ label: "Unknown device", mobile: false });
    expect(describeDevice("")).toEqual({ label: "Unknown device", mobile: false });
    expect(describeDevice("curl/8.5.0")).toEqual({ label: "Unknown device", mobile: false });
  });

  it("names whatever part it recognises", () => {
    expect(describeDevice("SomeApp/1.0 (Windows NT 10.0)").label).toBe("Windows device");
    expect(describeDevice("Firefox/135.0").label).toBe("Firefox");
  });
});

describe("last active text", () => {
  const now = Date.parse("2026-12-10T12:00:00Z");
  it.each([
    ["2026-12-10T11:59:40Z", "Active just now"],
    ["2026-12-10T11:55:00Z", "Last active 5 minutes ago"],
    ["2026-12-10T09:00:00Z", "Last active 3 hours ago"],
    ["2026-12-09T12:00:00Z", "Last active yesterday"],
    ["2026-12-06T12:00:00Z", "Last active 4 days ago"],
  ])("%s -> %s", (iso, expected) => {
    expect(lastActiveText(iso, now)).toBe(expected);
  });

  it("shows a date for older activity and copes with a bad date", () => {
    expect(lastActiveText("2026-10-01T12:00:00Z", now)).toMatch(/^Last active on .*2026/);
    expect(lastActiveText("not a date", now)).toBe("Last active: unknown");
  });
});
