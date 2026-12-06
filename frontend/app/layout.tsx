import type { Metadata } from "next";
import "./globals.css";
import { Sidebar } from "@/components/Sidebar";
import { MotionShell } from "@/components/MotionShell";

export const metadata: Metadata = {
  title: "sentinel. — Autonomous Voice Agent Safety & Compliance",
  description:
    "Continuous safety monitoring, deterministic invariant verification, and formal compliance auditing for autonomous voice agents.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark">
      <body className="bg-[#090D15] text-[#F1F5F9] antialiased overflow-x-hidden">
        <MotionShell>
          <div className="flex min-h-screen">
            <Sidebar />
            <main className="flex-1 min-w-0 pt-16 lg:pt-6 px-4 sm:px-6 lg:px-8 pb-6 overflow-y-auto">
              {children}
            </main>
          </div>
        </MotionShell>
      </body>
    </html>
  );
}
