import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "折价雷达 · 股票跨市场监控",
  description: "A 股按 6.66 折算，美股按美元独立估值，比较正股与 CEX、DEX 合约的价差、容量和成本情景。",
  icons: {
    icon: "/favicon.svg",
    shortcut: "/favicon.svg",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="zh-CN">
      <body className="antialiased">{children}</body>
    </html>
  );
}
