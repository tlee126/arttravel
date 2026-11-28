import type { Metadata } from "next";
import "./globals.css";
import { LoadingProvider } from "./components/loading-provider";

export const metadata: Metadata = {
  title: "ArtTravel",
  description: "Khám phá tour có lịch khởi hành và quản lý danh mục ArtTravel.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="vi" className="h-full antialiased">
      <body className="min-h-full">
        <link rel="preload" as="image" href="/loading/dragon.webp" />
        <link rel="preload" as="image" href="/loading/cloud.webp" fetchPriority="low" />
        <LoadingProvider>{children}</LoadingProvider>
      </body>
    </html>
  );
}
