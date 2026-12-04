import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  reactStrictMode: true,
  webpack: (config) => {
    // Silence optional native dependencies pulled in by @solana/web3.js
    config.externals = [...(Array.isArray(config.externals) ? config.externals : []), 'pino-pretty', 'lokijs', 'encoding'];
    return config;
  },
};

export default nextConfig;
