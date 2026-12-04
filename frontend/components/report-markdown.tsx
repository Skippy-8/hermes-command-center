"use client"
import Markdown from "react-markdown"
import remarkGfm from "remark-gfm"

/**
 * Bot reports are untrusted Markdown. react-markdown never renders raw HTML; images are dropped so
 * a report can't make the browser fetch anything, and links open in a new tab without a referrer.
 */
export function ReportMarkdown({ children }: { children: string }) {
  return (
    <div className="report-md">
      <Markdown
        remarkPlugins={[remarkGfm]}
        disallowedElements={["img"]}
        unwrapDisallowed
        components={{
          a: ({ href, children }) => (
            <a href={href} target="_blank" rel="noreferrer noopener">
              {children}
            </a>
          ),
        }}
      >
        {children}
      </Markdown>
    </div>
  )
}
