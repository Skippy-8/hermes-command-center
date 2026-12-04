import type { Metadata } from "next"
import "./globals.css"
import { AppProvider } from "@/components/app-state"
import { AppShell } from "@/components/app-shell"
import { BotsProvider } from "@/components/bots-state"
import { TooltipProvider } from "@/components/ui/tooltip"
import { Toaster } from "@/components/ui/sonner"
export const metadata: Metadata = {
  title: "Hermes Command Center",
  description: "Local Hermes task supervision",
}
export default function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <html lang="en" className="dark">
      <body>
        <TooltipProvider>
          <AppProvider>
            <BotsProvider>
              <AppShell>{children}</AppShell>
            </BotsProvider>
          </AppProvider>
          <Toaster theme="dark" />
        </TooltipProvider>
      </body>
    </html>
  )
}
