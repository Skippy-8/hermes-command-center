import type { Project } from "./api"
export function matchProject(cwd: string | null, projects: Project[]) {
  if (!cwd) return undefined
  return [...projects]
    .sort((a, b) => b.path.length - a.path.length)
    .find((p) => {
      const suffix = p.path.replace(/^~\//, "/"),
        path = cwd.replace(/\/$/, "").replace(/^~\//, "/")
      return (
        path === suffix || path.endsWith(suffix) || path.includes(`${suffix}/`)
      )
    })
}
