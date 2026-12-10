import "./globals.css";
import type { Metadata } from "next";

export const metadata: Metadata = { title: "Greenwashing Detector", description: "Tests whether a company's ESG claims are backed by its own reported numbers." };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <header className="top"><a href="/" className="brand">Greenwashing Detector</a><nav><a href="/">Tool</a><a href="/method">Method</a></nav></header>
        <main>{children}</main>
      </body>
    </html>
  );
}
