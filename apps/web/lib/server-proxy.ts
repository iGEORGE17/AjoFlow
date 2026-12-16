import { NextResponse, type NextRequest } from "next/server";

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

function getServerBaseUrl(): URL {
  const configuredUrl = process.env.SERVER_URL;
  if (configuredUrl) {
    return new URL(configuredUrl.endsWith("/") ? configuredUrl : `${configuredUrl}/`);
  }
  if (process.env.NODE_ENV !== "production") {
    return new URL("http://localhost:4000/");
  }
  throw new Error("Missing required SERVER_URL service binding.");
}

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

  if (endpoint === "v1/auth/logout" && refreshToken) {
    headers.set("content-type", "application/json");
    body = JSON.stringify({ refreshToken });
  }

  const accessToken = request.cookies.get(ACCESS_TOKEN_COOKIE)?.value;
  if (accessToken && !headers.has("authorization")) {
    headers.set("authorization", `Bearer ${accessToken}`);
  }

  try {
    const serverBaseUrl = getServerBaseUrl();
    const targetUrl = new URL(
      `api${pathSuffix}${request.nextUrl.search}`,
      serverBaseUrl,
    );
    const fetchUpstream = (authHeaders: Headers) =>
      fetch(targetUrl, {
        method: request.method,
        headers: authHeaders,
        body,
        cache: "no-store",
      });

    let upstream = await fetchUpstream(headers);
    let rotatedTokens: { accessToken: string; refreshToken: string } | null = null;

    if (
      upstream.status === 401 &&
      refreshToken &&
      !AUTH_ENDPOINTS.has(endpoint)
    ) {
      const refreshResponse = await fetch(new URL("api/v1/auth/refresh", serverBaseUrl), {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ refreshToken }),
        cache: "no-store",
      });
      if (refreshResponse.ok) {
        const refreshBody: unknown = await refreshResponse.json();
        rotatedTokens = getTokens(refreshBody);
        if (rotatedTokens) {
          headers.set("authorization", `Bearer ${rotatedTokens.accessToken}`);
          upstream = await fetchUpstream(headers);
        }
      }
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
    const tokens = getTokens(responseBody) ?? rotatedTokens;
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

    if (tokens) {
      const response = new NextResponse(upstream.body, {
          status: upstream.status,
          statusText: upstream.statusText,
          headers: responseHeaders,
      });
      setAuthCookies(response, tokens);
      return response;
    }

    return new Response(upstream.body, {
      status: upstream.status,
      statusText: upstream.statusText,
      headers: responseHeaders,
    });
  } catch (error) {
    return NextResponse.json(
      {
        status: "error",
        message:
          error instanceof Error
            ? error.message
            : "Unable to reach backend server",
      },
      { status: 502 },
    );
  }
}
