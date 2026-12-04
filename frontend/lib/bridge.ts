import "server-only"

import { readFile } from "node:fs/promises"
import path from "node:path"

// The bridge mints a fresh token on every launch into <repo>/.hcc/bridge-token (0600).
// It is read here, per request, and only ever sent to the bridge on loopback.
const TOKEN_FILE = path.resolve(process.cwd(), "..", ".hcc", "bridge-token")
export const BRIDGE_ORIGIN = "http://127.0.0.1:49500"

export class BridgeUnavailable extends Error {}

async function readToken(): Promise<string> {
  try {
    return (await readFile(TOKEN_FILE, "utf8")).trim()
  } catch {
    throw new BridgeUnavailable("bridge token not found; is the bridge running?")
  }
}

export async function bridgeFetch(
  bridgePath: string,
  init: { method: "GET" | "POST"; body?: string; lastEventId?: string | null; signal?: AbortSignal }
): Promise<Response> {
  const headers: Record<string, string> = {
    "X-HCC-Token": await readToken(),
    Accept: "application/json, text/event-stream",
  }
  if (init.body !== undefined) headers["Content-Type"] = "application/json"
  if (init.lastEventId) headers["Last-Event-ID"] = init.lastEventId
  try {
    return await fetch(`${BRIDGE_ORIGIN}/${bridgePath}`, {
      method: init.method,
      headers,
      body: init.body,
      signal: init.signal,
      cache: "no-store",
    })
  } catch (e) {
    if (init.signal?.aborted) throw e
    throw new BridgeUnavailable("bridge is not reachable on 127.0.0.1:49500")
  }
}
