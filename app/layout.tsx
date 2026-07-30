import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "The Penske Place",
  description:
    "A private, cloud-synced family and teaching command center for the Penske family.",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
