import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "折价雷达 · A股跨市场监控",
  description: "以 6.66 折算 A 股价格，比较 CEX 与 DEX 的盘口价差、容量和成本情景。",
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
