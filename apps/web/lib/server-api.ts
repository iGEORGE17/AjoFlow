import { getServerBaseUrl } from "./server-url";

export interface ServerHealth {
  status: "ok";
  service: string;
  uptime: number;
  timestamp: string;
}

export interface ServerInfo {
  name: string;
  service: string;
  status: "ok";
  timestamp: string;
}

export type ServerHealthResult =
  | { ok: true; data: ServerHealth }
  | { ok: false; error: string };

export async function fetchServerHealth(): Promise<ServerHealthResult> {
  try {
    const url = typeof window === "undefined"
      ? new URL("api/health", getServerBaseUrl())
      : "/api/health";
    const response = await fetch(url, { cache: "no-store" });
    if (!response.ok) {
      return {
        ok: false,
        error: `Server responded with HTTP ${response.status}`,
      };
    }
    const data = (await response.json()) as ServerHealth;
    return { ok: true, data };
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error
          ? error.message
          : "Unable to reach backend server",
    };
  }
}
