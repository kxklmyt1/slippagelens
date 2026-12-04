'use client';

import React, { useMemo } from 'react';
import { ConnectionProvider, WalletProvider } from '@solana/wallet-adapter-react';
import { WalletModalProvider } from '@solana/wallet-adapter-react-ui';
import { PhantomWalletAdapter } from '@solana/wallet-adapter-phantom';
import { SolflareWalletAdapter } from '@solana/wallet-adapter-solflare';
import type { Adapter } from '@solana/wallet-adapter-base';

const SOLANA_MAINNET_RPC = 'https://api.mainnet-beta.solana.com';

export default function SolanaWalletProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const wallets = useMemo<Adapter[]>(() => {
    const list: Adapter[] = [];
    // Skip explicit Phantom adapter when Phantom is already exposed via Wallet Standard
    const hasInjectedPhantom =
      typeof window !== 'undefined' &&
      Boolean((window as unknown as { phantom?: { solana?: unknown } }).phantom?.solana);
    if (!hasInjectedPhantom) {
      list.push(new PhantomWalletAdapter());
    }
    list.push(new SolflareWalletAdapter());
    return list;
  }, []);

  return (
    <ConnectionProvider endpoint={SOLANA_MAINNET_RPC}>
      <WalletProvider wallets={wallets} autoConnect={false}>
        <WalletModalProvider>{children}</WalletModalProvider>
      </WalletProvider>
    </ConnectionProvider>
  );
}
