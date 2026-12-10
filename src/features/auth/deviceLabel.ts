export interface DeviceDescription {
  /** Short and readable, e.g. "Chrome on Windows"; "Unknown device" when nothing is recognised. */
  label: string;
  /** A phone or tablet (for the row's icon). */
  mobile: boolean;
}

// Order matters: Edge, Opera and Samsung Internet also say "Chrome", and Chrome also says "Safari".
const BROWSERS: ReadonlyArray<[RegExp, string]> = [
  [/Edg(e|A|iOS)?\//, "Edge"],
  [/OPR\/|Opera/, "Opera"],
  [/SamsungBrowser\//, "Samsung Internet"],
  [/Firefox\/|FxiOS\//, "Firefox"],
  [/Chrome\/|CriOS\//, "Chrome"],
  [/Version\/[\d.]+.*Safari\//, "Safari"],
];

// iPhone and iPad before macOS ("like Mac OS X"), Android before Linux, ChromeOS before Linux.
const SYSTEMS: ReadonlyArray<[RegExp, string, boolean]> = [
  [/iPhone/, "iPhone", true],
  [/iPad/, "iPad", true],
  [/Android/, "Android", true],
  [/Windows/, "Windows", false],
  [/CrOS/, "ChromeOS", false],
  [/Macintosh|Mac OS X/, "macOS", false],
  [/Linux/i, "Linux", false],
];

/** A device name from its user agent (only for display; never used for any decision). */
export function describeDevice(userAgent: string | null): DeviceDescription {
  const ua = userAgent ?? "";
  const browser = BROWSERS.find(([pattern]) => pattern.test(ua))?.[1];
  const system = SYSTEMS.find(([pattern]) => pattern.test(ua));
  const mobile = system?.[2] ?? false;
  if (browser && system) return { label: `${browser} on ${system[1]}`, mobile };
  if (browser) return { label: browser, mobile };
  if (system) return { label: `${system[1]} device`, mobile };
  return { label: "Unknown device", mobile: false };
}

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;
const RELATIVE_DAYS = 7;

const relative = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
const dateFormat = new Intl.DateTimeFormat("en", { day: "numeric", month: "short", year: "numeric" });

/** "Active just now", "Last active 5 minutes ago", "Last active yesterday"; a date after a week. */
export function lastActiveText(iso: string, now = Date.now()): string {
  const time = Date.parse(iso);
  if (Number.isNaN(time)) return "Last active: unknown";
  const elapsed = Math.max(0, now - time);
  if (elapsed < MINUTE_MS) return "Active just now";
  if (elapsed < HOUR_MS) return `Last active ${relative.format(-Math.floor(elapsed / MINUTE_MS), "minute")}`;
  if (elapsed < DAY_MS) return `Last active ${relative.format(-Math.floor(elapsed / HOUR_MS), "hour")}`;
  if (elapsed < RELATIVE_DAYS * DAY_MS) return `Last active ${relative.format(-Math.floor(elapsed / DAY_MS), "day")}`;
  return `Last active on ${dateFormat.format(time)}`;
}
