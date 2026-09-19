"use client";

import { useQuery } from "convex/react";
import { api } from "../../convex/_generated/api";

/**
 * Compact backend status indicator. Uses the existing read-only health query
 * so the shell keeps a live connection indicator without adding business
 * logic.
 */
export default function StatusIndicator() {
  const health = useQuery(api.health.check);
  const status = health?.status ?? "Loading...";
  const dotClass =
    health === undefined ? "status-dot loading" : health.status === "ok" ? "status-dot" : "status-dot offline";
  const label = health === undefined ? "Connecting" : health.status === "ok" ? "Online" : "Degraded";

  return (
    <span className="status-chip" role="status">
      <span className={dotClass} aria-hidden="true" />
      {label} · {status}
    </span>
  );
}