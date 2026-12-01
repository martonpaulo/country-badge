// The footer's «Report a bug» link opens the shared bug form (bench-setup's
// report shortcut, #42). Its href in index.html holds the repository, the
// template and the title prefix, so it works without scripts; this adds the
// one field the page knows: the browser and system, from the user agent.
// The user agent names no person; the reporter reviews the form first.

export const SYSTEM_FIELD = "system";

export function withSystem(reportUrl, system) {
  const url = new URL(reportUrl);
  const value = (system ?? "").trim();

  if (value) {
    url.searchParams.set(SYSTEM_FIELD, value);
  }

  return url.href;
}
