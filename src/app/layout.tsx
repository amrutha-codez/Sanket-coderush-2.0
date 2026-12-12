import type { Metadata, Viewport } from "next";
import { Atkinson_Hyperlegible_Next, Noto_Sans_Devanagari } from "next/font/google";
import "./globals.css";

const font = Atkinson_Hyperlegible_Next({ subsets: ["latin"], weight: ["400", "700", "800"], variable: "--font" });
// Atkinson has no Devanagari: Hindi text falls through to this face.
const hindi = Noto_Sans_Devanagari({ subsets: ["devanagari"], weight: ["400", "700"], variable: "--font-hi" });

export const metadata: Metadata = {
  title: "SANKET",
  description: "Railway announcements as Indian Sign Language alerts",
  appleWebApp: { capable: true, title: "SANKET", statusBarStyle: "default" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#ffffff",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${font.variable} ${hindi.variable}`}>
      <body>{children}</body>
    </html>
  );
}
