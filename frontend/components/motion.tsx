"use client"
import { useEffect, useRef, useState } from "react"

/** Departure-board text: only the characters that changed flip. Nothing animates on first render. */
export function SplitFlap({ value, label }: { value: string; label?: string }) {
  const [shown, setShown] = useState({ value, before: value })
  useEffect(() => {
    // Remember the value the flip animates away from.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setShown((s) => (s.value === value ? s : { value, before: s.value }))
  }, [value])
  return (
    <span className="flap" aria-label={label ?? value}>
      {[...shown.value].map((ch, i) => {
        const changed = shown.before !== shown.value && shown.before[i] !== ch
        return (
          <span
            key={`${i}-${ch}-${changed ? shown.before : ""}`}
            className={changed ? "flip" : undefined}
            style={changed ? { animationDelay: `${i * 30}ms` } : undefined}
            aria-hidden="true"
          >
            {ch === " " ? " " : ch}
          </span>
        )
      })}
    </span>
  )
}

/** A count that pops when it goes up (new work arrived), and stays still otherwise. */
export function PopCount({ value }: { value: number }) {
  const [bumps, setBumps] = useState(0)
  const last = useRef(value)
  useEffect(() => {
    // Count increases are the event this animates.
    if (value > last.current) setBumps((b) => b + 1)
    last.current = value
  }, [value])
  return (
    <span key={bumps} className={bumps ? "count-pop" : undefined}>
      {value}
    </span>
  )
}
