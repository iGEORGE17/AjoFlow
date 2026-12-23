import { NextResponse, type NextRequest } from "next/server";
import { getServerBaseUrl } from "./server-url";

const HOP_BY_HOP_HEADERS = new Set([
  "connection",
  "content-encoding",
  "content-length",
  "host",
  "keep-alive",
  "transfer-encoding",
]);
const ACCESS_TOKEN_COOKIE = "ajoflow_access_token";
const REFRESH_TOKEN_COOKIE = "ajoflow_refresh_token";
/** Endpoints that need to know the current session (its refresh token). */
const CURRENT_SESSION_ENDPOINTS = new Set([
  "v1/auth/password",
  "v1/auth/sessions",
  "v1/auth/sessions/sign-out-others",
  "v1/auth/deactivate",
]);

const AUTH_ENDPOINTS = new Set([
  "v1/auth/login",
  "v1/auth/register",
  "v1/auth/refresh",
  "v1/auth/logout",
]);

type AuthResponseBody = {
  success?: boolean;
  data?: {
    accessToken?: unknown;
    refreshToken?: unknown;
    [key: string]: unknown;
  };
  [key: string]: unknown;
};

function getTokens(body: unknown): { accessToken: string; refreshToken: string } | null {
  if (typeof body !== "object" || body === null || !("data" in body)) return null;
  const data = (body as AuthResponseBody).data;
  if (
    typeof data !== "object" ||
    data === null ||
    typeof data.accessToken !== "string" ||
    typeof data.refreshToken !== "string"
  ) {
    return null;
  }
  return { accessToken: data.accessToken, refreshToken: data.refreshToken };
}

function stripTokens(body: unknown): unknown {
  if (typeof body !== "object" || body === null || !("data" in body)) return body;
  const response = body as AuthResponseBody;
  if (typeof response.data !== "object" || response.data === null) return body;

  const { accessToken: _accessToken, refreshToken: _refreshToken, ...data } =
    response.data;
  return { ...response, data };
}

function setAuthCookies(
  response: NextResponse,
  tokens: { accessToken: string; refreshToken: string },
) {
  const secure = process.env.NODE_ENV === "production";
  response.cookies.set(ACCESS_TOKEN_COOKIE, tokens.accessToken, {
    httpOnly: true,
    secure,
    sameSite: "lax",
    path: "/",
    maxAge: 15 * 60,
  });
  response.cookies.set(REFRESH_TOKEN_COOKIE, tokens.refreshToken, {
    httpOnly: true,
    secure,
    sameSite: "lax",
    path: "/",
    maxAge: 30 * 24 * 60 * 60,
  });
}

function clearAuthCookies(response: NextResponse) {
  response.cookies.delete(ACCESS_TOKEN_COOKIE);
  response.cookies.delete(REFRESH_TOKEN_COOKIE);
}

/** An error in the API's own envelope, which the web client already reads. */
function proxyError(
  status: number,
  code: string,
  message: string,
  details?: Record<string, string | number>,
): NextResponse {
  console.error(`[api proxy] ${status} ${code}: ${message}`, details ?? "");
  return NextResponse.json(
    { success: false, error: { code, message, ...(details && { details }) } },
    { status },
  );
}

/** Describes a failed fetch, including the network error code (e.g. ECONNREFUSED). */
function describeFetchError(error: unknown): string {
  if (!(error instanceof Error)) return "Unable to reach the API server.";
  const cause = (error as { cause?: { code?: unknown } }).cause;
  return typeof cause?.code === "string" ? `${error.message} (${cause.code})` : error.message;
}

function isJsonResponse(response: Response): boolean {
  return response.headers.get("content-type")?.includes("application/json") ?? false;
}

/**
 * Reports an upstream response that isn't the API's JSON, typically a platform
 * error page because the server crashed or failed to start. Keeps the real
 * upstream status and whatever identifies the failure.
 */
async function upstreamError(upstream: Response): Promise<NextResponse> {
  const text = await upstream.text().catch(() => "");
  const vercelError = upstream.headers.get("x-vercel-error");
  const vercelId = upstream.headers.get("x-vercel-id");
  const contentType = upstream.headers.get("content-type") ?? "unknown";
  // Plain-text error pages are short and safe to show; HTML pages are not useful.
  const summary = contentType.startsWith("text/plain")
    ? text.replace(/\s+/g, " ").trim().slice(0, 200)
    : "";
  const message = [
    `The API server responded with HTTP ${upstream.status} (${contentType}) instead of JSON.`,
    vercelError && `Vercel error: ${vercelError}.`,
    summary && `Response: ${summary}`,
  ]
    .filter(Boolean)
    .join(" ");
  return proxyError(upstream.ok ? 502 : upstream.status, "UPSTREAM_ERROR", message, {
    upstreamStatus: upstream.status,
    ...(vercelError && { vercelError }),
    ...(vercelId && { vercelId }),
  });
}

export async function proxyToServer(
  request: NextRequest,
  pathSegments: string[] = [],
): Promise<Response> {
  const pathSuffix =
    pathSegments.length > 0 ? `/${pathSegments.join("/")}` : "";
  const endpoint = pathSegments.join("/");

  const headers = new Headers();
  request.headers.forEach((value, key) => {
    if (key.toLowerCase() !== "cookie" && !HOP_BY_HOP_HEADERS.has(key.toLowerCase())) {
      headers.set(key, value);
    }
  });

  const hasBody = request.method !== "GET" && request.method !== "HEAD";
  let body: BodyInit | undefined = hasBody ? await request.arrayBuffer() : undefined;
  const refreshToken = request.cookies.get(REFRESH_TOKEN_COOKIE)?.value;

  // The refresh token lives in an httpOnly cookie, so the browser can't send
  // it; these endpoints get it from the cookie instead.
  if ((endpoint === "v1/auth/logout" || endpoint === "v1/auth/refresh") && refreshToken) {
    headers.set("content-type", "application/json");
    body = JSON.stringify({ refreshToken });
  } else if (CURRENT_SESSION_ENDPOINTS.has(endpoint) && refreshToken && request.method === "POST") {
    // These act on "every session but this one", so the server needs to know
    // which session this is. Merged into the JSON the browser sent.
    let fields: Record<string, unknown> = {};
    try {
      const parsed: unknown = body ? JSON.parse(new TextDecoder().decode(body as ArrayBuffer)) : {};
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) fields = parsed as Record<string, unknown>;
    } catch {
      // Not JSON: send only the session token, and let the server validate.
    }
    headers.set("content-type", "application/json");
    body = JSON.stringify({ ...fields, refreshToken });
  }

  const accessToken = request.cookies.get(ACCESS_TOKEN_COOKIE)?.value;
  if (accessToken && !headers.has("authorization")) {
    headers.set("authorization", `Bearer ${accessToken}`);
  }

  let serverBaseUrl: URL;
  try {
    serverBaseUrl = getServerBaseUrl();
  } catch (error) {
    return proxyError(
      500,
      "SERVER_URL_NOT_CONFIGURED",
      error instanceof Error ? error.message : "The API server URL is not configured.",
    );
  }

  try {
    const targetUrl = new URL(
      `api${pathSuffix}${request.nextUrl.search}`,
      serverBaseUrl,
    );
    // Session renewal is left to the browser (lib/api-fetch.ts), which makes
    // concurrent requests share one refresh. Refreshing here, once per
    // request, raced: refresh tokens work once, so all but one failed.
    const upstream = await fetch(targetUrl, {
      method: request.method,
      headers,
      body,
      cache: "no-store",
    });

    // The API always answers in JSON. Anything else is a failure in front of
    // or around it (e.g. a crashed server), so report it instead of relaying a
    // body the client can't parse. Auth endpoints need JSON even on success.
    if (!isJsonResponse(upstream) && (!upstream.ok || AUTH_ENDPOINTS.has(endpoint))) {
      return upstreamError(upstream);
    }

    const responseHeaders = new Headers();
    upstream.headers.forEach((value, key) => {
      if (!HOP_BY_HOP_HEADERS.has(key.toLowerCase())) {
        responseHeaders.set(key, value);
      }
    });

    const responseBody = AUTH_ENDPOINTS.has(endpoint)
      ? ((await upstream.json()) as unknown)
      : undefined;
    const tokens = getTokens(responseBody);
    const safeBody =
      endpoint === "v1/auth/logout" && upstream.ok
        ? { success: true, data: { loggedOut: true }, meta: null }
        : stripTokens(responseBody);
    if (AUTH_ENDPOINTS.has(endpoint)) {
      const response = NextResponse.json(safeBody, {
          status: upstream.status,
          headers: responseHeaders,
      });
      if (tokens) setAuthCookies(response, tokens);
      if (endpoint === "v1/auth/logout" && upstream.ok) clearAuthCookies(response);
      return response;
    }

    return new Response(upstream.body, {
      status: upstream.status,
      statusText: upstream.statusText,
      headers: responseHeaders,
    });
  } catch (error) {
    return proxyError(
      502,
      "SERVER_UNREACHABLE",
      `Unable to reach the API server: ${describeFetchError(error)}`,
    );
  }
}
