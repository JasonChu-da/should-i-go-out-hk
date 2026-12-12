import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { PwaClient } from "@/components/PwaClient";
import "./crossing.css";

export const metadata: Metadata = {
  title: "香港現在適合出門嗎？",
  description: "以街燈看香港天氣、空氣和外出準備。",
  manifest: "/manifest.webmanifest",
  icons: {
    icon: "/icons/crossing-192.png",
    apple: [
      {
        url: "/icons/crossing-180.png",
        sizes: "180x180",
        type: "image/png",
      },
    ],
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: "black",
    title: "香港出門",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#061827" },
    { media: "(prefers-color-scheme: dark)", color: "#061827" },
  ],
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="zh-Hant-HK">
      <body>
        {children}
        <PwaClient />
      </body>
    </html>
  );
}
