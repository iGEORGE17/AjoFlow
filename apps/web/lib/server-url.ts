export function getServerBaseUrl(): URL {
  const configuredUrl =
    process.env.SERVER_URL_PRODUCTION ??
    (process.env.NODE_ENV !== "production"
      ? process.env.SERVER_URL_LOCAL
      : undefined);

  if (configuredUrl) {
    return new URL(configuredUrl.endsWith("/") ? configuredUrl : `${configuredUrl}/`);
  }
  if (process.env.NODE_ENV !== "production") {
    return new URL("http://localhost:4000/");
  }
  throw new Error("Missing required SERVER_URL_PRODUCTION service binding.");
}
