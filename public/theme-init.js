// Apply the saved theme before the first paint so there is no light flash in dark mode.
// Failure is harmless (falls back to the light theme), so errors are deliberately ignored.
(function () {
  try {
    var saved = JSON.parse(localStorage.getItem("verba.settings") || "{}");
    var theme = (saved.state && saved.state.theme) || "system";
    var dark = theme === "dark" || (theme === "system" && matchMedia("(prefers-color-scheme: dark)").matches);
    document.documentElement.classList.toggle("dark", dark);
  } catch (e) {}
})();
