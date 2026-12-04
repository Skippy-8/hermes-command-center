import { NextResponse, type NextRequest } from "next/server"

// The app is only ever served to this machine. Anything else is DNS rebinding or a
// cross-site request riding the user's browser, and is refused before it reaches a route.
const HOSTS = new Set(["127.0.0.1:49502", "localhost:49502"])
const ORIGINS = new Set(["http://127.0.0.1:49502", "http://localhost:49502"])

function forbid(reason: string) {
  return NextResponse.json({ error: "forbidden", reason }, { status: 403 })
}

export function proxy(request: NextRequest) {
  if (!HOSTS.has(request.headers.get("host") ?? "")) return forbid("host")

  if (request.nextUrl.pathname.startsWith("/api/")) {
    const site = request.headers.get("sec-fetch-site")
    if (site && site !== "same-origin" && site !== "none") return forbid("cross-site")
    const origin = request.headers.get("origin")
    const safe = request.method === "GET" || request.method === "HEAD"
    if (!safe && (!origin || !ORIGINS.has(origin))) return forbid("origin")
    if (origin && !ORIGINS.has(origin)) return forbid("origin")
  }
  return NextResponse.next()
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
}
