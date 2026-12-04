import type { DemoWalletProfile } from './types';

export const DEMO_WALLETS: DemoWalletProfile[] = [
  {
    address: 'Hg6xLWjinafN9UWitaVVRoGDw5rQhpwiPfHwmAjQcpeJ',
    label: 'Long-Tail Rotator',
    tag: 'Meme Flow · Multi-Hop',
    description:
      'Active long-tail wallet routing across Pump-fun, Raydium, and Orca pools.',
  },
  {
    address: '836MiUm4Ci5xBK2wj3S5e9N4K6Vx4UndUgNdE31RfQ2n',
    label: 'Thin-Pool Trader',
    tag: 'Low-Liq Pool Focus',
    description:
      'Repeated fills in thin-liquidity Solana pools with noticeable price impact.',
  },
  {
    address: '7dr5Lhv7jKB1iMfgiBVa7HtYp6oR6FvScsGxQumkkeEy',
    label: 'Deep-Pool Contrast',
    tag: 'SOL / USDC Deep Pool',
    description:
      'Large-size Orca SOL/USDC trader for side-by-side comparison against long-tail drag.',
  },
];
