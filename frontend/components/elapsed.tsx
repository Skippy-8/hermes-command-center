"use client"
import { useEffect, useState } from "react"

/** m:ss since an epoch-seconds start. Isolated so its per-second tick re-renders only itself. */
export function ElapsedSince({ seconds }: { seconds: number }) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [])
  const s = Math.max(0, Math.floor(now / 1000 - seconds))
  return (
    <span className="tabular-nums">
      {Math.floor(s / 60)}:{String(s % 60).padStart(2, "0")}
    </span>
  )
}

/** "3 min ago" style label for an epoch-seconds time, refreshed every 30 s. */
export function Ago({ seconds }: { seconds: number }) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30000)
    return () => clearInterval(t)
  }, [])
  const s = Math.max(0, now / 1000 - seconds)
  const text =
    s < 60 ? "just now" : s < 3600 ? `${Math.floor(s / 60)} min ago` : s < 86400 ? `${Math.floor(s / 3600)} h ago` : `${Math.floor(s / 86400)} d ago`
  return <time dateTime={new Date(seconds * 1000).toISOString()}>{text}</time>
}
