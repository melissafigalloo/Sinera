"use client";

import { useQuery } from "convex/react";
import { api } from "../convex/_generated/api";

export default function Home() {
  const health = useQuery(api.health.check);

  return (
    <main>
      <h1>SINERA</h1>
      <p>AI Business Scenario Intelligence</p>
      <p>Status: {health ? health.status : "Loading..."}</p>
    </main>
  );
}