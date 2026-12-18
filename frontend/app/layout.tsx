import type { Metadata } from "next";
import "@fontsource-variable/hanken-grotesk";
import "@fontsource-variable/jetbrains-mono";
import "./globals.css";

const base = process.env.NEXT_PUBLIC_BASE_PATH || "";

export const metadata: Metadata = {
  title: "NexusAgent — work with a crew of AI agents, together",
  description:
    "Shared workspaces where people and a crew of AI agents (Planner, Researcher, Coder, Reviewer) work on a goal together, live.",
  icons: { icon: [{ url: `${base}/favicon.svg`, type: "image/svg+xml" }] },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="min-h-full">{children}</body>
    </html>
  );
}
