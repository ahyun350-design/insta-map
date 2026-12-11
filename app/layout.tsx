import "./globals.css";
import type { Metadata, Viewport } from "next";
import Providers from "@/components/Providers";
import DebugBoxLoader from "@/components/DebugBoxLoader";
import KeyboardAccessoryBarInit from "@/components/KeyboardAccessoryBarInit";

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL?.trim() || "https://pindmap.com"),
  title: "PindMap — 인스타에서 본 그곳, 지도 위에서 다시 만나다",
  description:
    "Instagram에서 발견한 맛집·카페·여행지를 지도에 핀으로 저장하고 친구들과 공유하세요.",
  applicationName: "PindMap",
  manifest: "/manifest.json",
};

export const viewport: Viewport = {
  themeColor: "#1a2a7a",
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  viewportFit: "cover",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="ko">
      <head>
        <link
          rel="preconnect"
          href="https://kr.object.ncloudstorage.com"
          crossOrigin="anonymous"
        />
        <link rel="dns-prefetch" href="https://kr.object.ncloudstorage.com" />
        <link
          rel="preconnect"
          href="https://tiles.openfreemap.org"
          crossOrigin="anonymous"
        />
        <link rel="dns-prefetch" href="https://tiles.openfreemap.org" />
      </head>
      <body>
        <DebugBoxLoader />
        <KeyboardAccessoryBarInit />
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}