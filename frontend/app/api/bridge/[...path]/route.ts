import { NextResponse, type NextRequest } from "next/server"

import { BridgeUnavailable, bridgeFetch } from "@/lib/bridge"

// Only these bridge routes are reachable from the browser.
const ALLOWED = [
  /^health$/,
  /^audit$/,
  /^skills$/,
  /^skills\/[a-f0-9]{16}$/,
  /^archive\/claude-code\/(scan|sessions|import)$/,
  /^archive\/claude-code\/sessions\/[a-f0-9]{20}$/,
  /^projects$/,
  /^bots$/,
  /^bots\/instantiate$/,
  /^bots\/jobs\/[a-f0-9]{12}\/(pause|resume|trigger|delete|runs)$/,
  /^bots\/native\/model-sweep$/,
  /^inbox$/,
  /^inbox\/(cron%3A[a-f0-9]{12}%3A[\w-]{1,40}|local%3A[a-f0-9]{12})\/(read|dismiss)$/,
  /^state\/(status|sessions)$/,
  /^state\/sessions\/[\w.:-]+\/messages$/,
  /^memory\/(projects|handoffs|query|page)$/,
  /^memory\/handoffs\/[\w-]+\/(accept|cancel)$/,
  /^models$/,
  /^models\/(ping|default|tool-test)$/,
  /^runs$/,
  /^runs\/[a-f0-9]{12}$/,
  /^runs\/[a-f0-9]{12}\/(events|messages|cancel|close)$/,
  /^runs\/[a-f0-9]{12}\/approvals\/[a-f0-9]{10}$/,
]
const MAX_BODY = 256 * 1024

type Ctx = { params: Promise<{ path: string[] }> }

async function forward(request: NextRequest, ctx: Ctx, method: "GET" | "POST") {
  const { path } = await ctx.params
  const bridgePath = path.map(encodeURIComponent).join("/")
  if (!ALLOWED.some((re) => re.test(bridgePath))) {
    return NextResponse.json({ error: "not_found" }, { status: 404 })
  }
  let body: string | undefined
  if (method === "POST") {
    body = await request.text()
    if (body.length > MAX_BODY)
      return NextResponse.json({ error: "too_large" }, { status: 413 })
    if (!body) body = "{}"
  }
  const query = request.nextUrl.search
  try {
    const upstream = await bridgeFetch(bridgePath + query, {
      method,
      body,
      lastEventId: request.headers.get("last-event-id"),
      signal: request.signal,
    })
    const type = upstream.headers.get("content-type") ?? "application/json"
    // Pass the body through (SSE streams stay streams); copy no upstream headers but the type.
    return new Response(upstream.body, {
      status: upstream.status,
      headers: {
        "Content-Type": type,
        "Cache-Control": "no-cache, no-transform",
        ...(type.startsWith("text/event-stream")
          ? { "X-Accel-Buffering": "no" }
          : {}),
      },
    })
  } catch (e) {
    if (e instanceof BridgeUnavailable) {
      return NextResponse.json(
        { error: "bridge_unavailable", message: e.message },
        { status: 502 }
      )
    }
    if (request.signal.aborted) return new Response(null, { status: 499 })
    return NextResponse.json({ error: "bridge_error" }, { status: 502 })
  }
}

export function GET(request: NextRequest, ctx: Ctx) {
  return forward(request, ctx, "GET")
}

export function POST(request: NextRequest, ctx: Ctx) {
  return forward(request, ctx, "POST")
}
