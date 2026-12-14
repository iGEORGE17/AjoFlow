"use client";

import { useState } from "react";
import {
  fetchServerHealth,
  type ServerHealthResult,
} from "../lib/server-api";
import styles from "./page.module.css";

interface ServerStatusProps {
  initialResult: ServerHealthResult;
}

export function ServerStatus({ initialResult }: ServerStatusProps) {
  const [result, setResult] = useState<ServerHealthResult>(initialResult);
  const [isChecking, setIsChecking] = useState(false);

  async function handleRefresh() {
    setIsChecking(true);
    try {
      const nextResult = await fetchServerHealth();
      setResult(nextResult);
    } finally {
      setIsChecking(false);
    }
  }

  return (
    <section
      className={styles.serverCard}
      aria-labelledby="server-status-heading"
      aria-live="polite"
    >
      <div className={styles.serverCardHeader}>
        <h2 id="server-status-heading" className={styles.serverCardTitle}>
          Backend Connection
        </h2>
        <span
          className={
            result.ok ? styles.statusBadgeOnline : styles.statusBadgeOffline
          }
        >
          {result.ok ? "Connected" : "Offline"}
        </span>
      </div>

      {result.ok ? (
        <dl className={styles.serverMeta}>
          <div>
            <dt>Service</dt>
            <dd>{result.data.service}</dd>
          </div>
          <div>
            <dt>Uptime</dt>
            <dd>{result.data.uptime}s</dd>
          </div>
          <div>
            <dt>Endpoint</dt>
            <dd>
              <code>/api/health</code>
            </dd>
          </div>
        </dl>
      ) : (
        <p className={styles.serverError}>
          {result.error}. Run <code>pnpm dev</code> to start both{" "}
          <code>web</code> and <code>server</code>.
        </p>
      )}

      <button
        type="button"
        className={styles.secondary}
        onClick={handleRefresh}
        disabled={isChecking}
        aria-busy={isChecking}
      >
        {isChecking ? "Checking..." : "Ping Server"}
      </button>
    </section>
  );
}
