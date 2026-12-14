import { NextResponse, type NextRequest } from "next/server";

const PUBLIC_PATHS = new Set(["/"]);

export function proxy(request: NextRequest) {
  if (PUBLIC_PATHS.has(request.nextUrl.pathname)) {
    return NextResponse.next();
  }

  const hasSession =
    request.cookies.has("ajoflow_access_token") ||
    request.cookies.has("ajoflow_refresh_token");
  if (hasSession) return NextResponse.next();

  return NextResponse.redirect(new URL("/", request.url));
}

export const config = {
  matcher: ["/((?!api|_next/static|_next/image|favicon.ico|.*\\..*).*)"],
};
