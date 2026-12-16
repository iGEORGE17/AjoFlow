import path from "node:path";
import nextEnv from "@next/env";
import { PHASE_DEVELOPMENT_SERVER } from "next/constants.js";

/** @type {(phase: string) => import('next').NextConfig} */
export default function nextConfig(phase) {
  // The whole monorepo shares one .env file at the repo root. Next.js only
  // loads .env files from this app's folder, so load the root one here, with
  // the same loader Next uses. Variables already in the environment (e.g.
  // Vercel's) win.
  nextEnv.loadEnvConfig(
    path.resolve(import.meta.dirname, "../.."),
    phase === PHASE_DEVELOPMENT_SERVER,
  );

  return {};
}
