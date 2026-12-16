/** Looks up an environment variable (ConfigService in Nest, process.env elsewhere). */
type EnvLookup = (key: string) => string | undefined;

/** Fallback for local development only. Never accepted in a deployed environment. */
export const DEVELOPMENT_JWT_SECRET = "ajoflow-development-secret";

export const MIN_JWT_SECRET_LENGTH = 32;

const GENERATE_HINT = "Generate one with: openssl rand -base64 48";

/**
 * True for Vercel production and preview deployments and anything run with
 * NODE_ENV=production. Previews count: they serve real traffic at public URLs.
 */
export function isDeployedEnvironment(env: EnvLookup): boolean {
  const vercelEnv = env("VERCEL_ENV");
  return (
    env("NODE_ENV") === "production" ||
    vercelEnv === "production" ||
    vercelEnv === "preview"
  );
}

/**
 * Returns the secret used to sign and verify access tokens.
 *
 * In a deployed environment, throws unless JWT_SECRET is set to a strong value,
 * so the server refuses to start rather than signing tokens with a secret that
 * is published in this repository. Locally, falls back to a development secret.
 */
export function resolveJwtSecret(env: EnvLookup): string {
  const secret = env("JWT_SECRET");
  const isSet = secret !== undefined && secret.trim() !== "";

  if (!isDeployedEnvironment(env)) {
    return isSet ? secret : DEVELOPMENT_JWT_SECRET;
  }

  if (!isSet) {
    throw new Error(
      `JWT_SECRET is not set. It is required in production. ${GENERATE_HINT}`,
    );
  }
  if (secret === DEVELOPMENT_JWT_SECRET) {
    throw new Error(
      `JWT_SECRET is set to the public development secret. Use a private value. ${GENERATE_HINT}`,
    );
  }
  if (secret.length < MIN_JWT_SECRET_LENGTH) {
    throw new Error(
      `JWT_SECRET is too short (${secret.length} characters, minimum ${MIN_JWT_SECRET_LENGTH}). ${GENERATE_HINT}`,
    );
  }
  return secret;
}
