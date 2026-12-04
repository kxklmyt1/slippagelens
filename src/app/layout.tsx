import type { Metadata } from 'next';
import { Inter, JetBrains_Mono } from 'next/font/google';
import './globals.css';
import '@solana/wallet-adapter-react-ui/styles.css';

const inter = Inter({
  subsets: ['latin'],
  variable: '--font-inter',
  display: 'swap',
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ['latin'],
  variable: '--font-mono',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'SlippageLens — Solana Swap Execution-Quality Audit',
  description:
    'Audit recent Solana DEX swaps against historical 1s/1m pool benchmarks to quantify hidden slippage (bps & USD), liquidity risk, and execution drag.',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`${inter.variable} ${jetbrainsMono.variable} dark`}>
      <body className="min-h-screen bg-[#090c10] font-sans text-[#eef2f6] antialiased">
        {children}
      </body>
    </html>
  );
}
