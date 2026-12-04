import { Button } from "./ui/button"
import { Empty, EmptyHeader, EmptyTitle, EmptyDescription } from "./ui/empty"
import { Skeleton } from "./ui/skeleton"
export function PageLoading() {
  return (
    <div className="flex flex-col gap-4 p-4" role="status" aria-label="Loading">
      <Skeleton className="h-10 w-full" />
      <Skeleton className="h-24 w-full" />
      <Skeleton className="h-24 w-full" />
    </div>
  )
}
export function PageError({
  error,
  retry,
}: {
  error: string
  retry: () => void
}) {
  return (
    <Empty>
      <EmptyHeader>
        <EmptyTitle>Could not load this view</EmptyTitle>
        <EmptyDescription>{error}</EmptyDescription>
      </EmptyHeader>
      <Button variant="outline" onClick={retry}>
        Try again
      </Button>
    </Empty>
  )
}
export function NoResults({
  title,
  description,
}: {
  title: string
  description: string
}) {
  return (
    <Empty>
      <EmptyHeader>
        <EmptyTitle>{title}</EmptyTitle>
        <EmptyDescription>{description}</EmptyDescription>
      </EmptyHeader>
    </Empty>
  )
}
