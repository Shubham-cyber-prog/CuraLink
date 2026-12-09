"use client";

import dynamic from "next/dynamic";
import { ThemeProvider } from "@/components/providers/ThemeProvider";
import { InitialSiteLoader } from "@/components/layout/InitialSiteLoader";

const LazyAIChatWidget = dynamic(
  () => import("@/components/ai/AIChatWidget").then((mod) => mod.AIChatWidget),
  { ssr: false }
);

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <ThemeProvider
      attribute="class"
      defaultTheme="light"
      enableSystem={true}
      storageKey="curalink_theme"
      disableTransitionOnChange={false}
    >
      <InitialSiteLoader />
      {children}
      <LazyAIChatWidget />
    </ThemeProvider>
  );
}
