/**
 * Calls the AjoFlow API through the web app's proxy, renewing the session when
 * the access token has run out.
 *
 * Refresh tokens work once only, so concurrent requests must not each try to
 * refresh: all but the first would be refused and the user signed out. Every
 * request that gets a 401 here waits on the same refresh and then retries once.
 */

const AUTH_PATHS = ["/api/v1/auth/login", "/api/v1/auth/register", "/api/v1/auth/refresh", "/api/v1/auth/logout"];

let refreshInFlight: Promise<void> | null = null;

function refreshSession(): Promise<void> {
  refreshInFlight ??= fetch("/api/v1/auth/refresh", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{}",
    credentials: "same-origin",
    cache: "no-store",
  })
    // A failed refresh needs no handling here: the retry below either works
    // (another tab already renewed the session) or returns the 401.
    .then(() => undefined, () => undefined)
    .finally(() => {
      refreshInFlight = null;
    });
  return refreshInFlight;
}

export async function apiFetch(path: string, init?: RequestInit): Promise<Response> {
  const options: RequestInit = { credentials: "same-origin", cache: "no-store", ...init };
  const response = await fetch(path, options);
  if (response.status !== 401 || AUTH_PATHS.some((authPath) => path.startsWith(authPath))) {
    return response;
  }
  await refreshSession();
  return fetch(path, options);
}
