export { COOKIE_NAME, ONE_YEAR_MS } from "@shared/const";

// Start the app sign-in flow. A failed or cancelled sign-in returns to
// `/?login_error=<reason>`: access_denied, provider_disabled, server_error
// or open_in_new_tab.
//
// The reason a sign-in just failed with, from the URL it returned to. While it
// is set, App shows it and nothing restarts the sign-in on its own.
// open_in_new_tab holds only inside a frame: the tab opened from the Preview
// keeps the reason in its URL, and there the sign-in works.
export const loginError = () => {
  const reason = new URLSearchParams(window.location.search).get("login_error");
  return reason === "open_in_new_tab" && window.self === window.top ? null : reason;
};

const LOGIN_ERROR_MESSAGES: Record<string, string> = {
  access_denied: "Sign-in was cancelled.",
  provider_disabled: "This sign-in method is not available on this site.",
  server_error: "Sign-in failed. Please try again.",
  open_in_new_tab: "This sign-in can't open inside this preview. Open the preview in a new tab and sign in there.",
};

// What to tell the visitor about that reason, or null when no sign-in failed.
// Use it wherever the application shows the failure itself.
export const loginErrorMessage = () => {
  const reason = loginError();
  return reason ? LOGIN_ERROR_MESSAGES[Object.hasOwn(LOGIN_ERROR_MESSAGES, reason) ? reason : "server_error"] : null;
};

// Google, Microsoft and GitHub refuse to show their sign-in page inside a
// frame, which is what the embedded Preview is, and a tab opened from that
// frame cannot reach the Preview either. So in a frame these sign-ins do not
// start: the page returns with open_in_new_tab, which asks for a new tab.
export const startLogin = (provider?: "google" | "microsoft" | "github") => {
  window.location.href =
    window.self === window.top
      ? provider
        ? `/api/oauth/start?provider=${provider}`
        : "/api/oauth/start"
      : "/?login_error=open_in_new_tab";
};
