import { useEffect } from "react";
import { useSettingsStore } from "@/features/settings/settingsStore";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { setNativeTheme } from "@/platform/desktop";

export function useEffectiveTheme(): "light" | "dark" {
  const preference = useSettingsStore((s) => s.theme);
  const systemDark = useMediaQuery("(prefers-color-scheme: dark)");
  if (preference === "system") return systemDark ? "dark" : "light";
  return preference;
}

/** Keeps <html class="dark">, the browser UI colour and the native window theme in step with the setting. */
export function useApplyTheme(): void {
  const theme = useEffectiveTheme();
  const preference = useSettingsStore((s) => s.theme);

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle("dark", theme === "dark");
    root.style.colorScheme = theme;
  }, [theme]);

  useEffect(() => {
    void setNativeTheme(preference === "system" ? null : preference);
  }, [preference]);
}
