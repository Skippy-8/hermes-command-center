"use client"
import { useEffect, useState } from "react"
import { get } from "./api"

export function useBridgeQuery<T>(path: string | null) {
  const [revision, setRevision] = useState(0)
  const [snapshot, setSnapshot] = useState<{
    path: string
    revision: number
    data?: T
    error?: string
  } | null>(null)
  useEffect(() => {
    if (path === null) return
    const controller = new AbortController()
    get<T>(path, controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) setSnapshot({ path, revision, data })
      })
      .catch((e) => {
        if (!controller.signal.aborted)
          setSnapshot({
            path,
            revision,
            error: e instanceof Error ? e.message : "Request failed",
          })
      })
    return () => controller.abort()
  }, [path, revision])
  const current =
    snapshot?.path === path && snapshot.revision === revision ? snapshot : null
  return {
    data: current?.data,
    error: current?.error,
    loading: path !== null && !current,
    reload: () => setRevision((v) => v + 1),
  }
}
