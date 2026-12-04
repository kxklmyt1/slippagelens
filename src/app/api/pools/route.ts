import { NextRequest, NextResponse } from 'next/server';
import { isValidSolanaAddress } from '@/lib/audit-service';
import {
  CoinGeckoApiError,
  fetchTokenTopPools,
  ServerConfigError,
} from '@/lib/coingecko';
import { compareCrossPoolLiquidity } from '@/lib/execution-math';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 30;

const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_REQUESTS = 45;
const ipHits = new Map<string, number[]>();

function isRateLimited(request: NextRequest): boolean {
  const forwarded = request.headers.get('x-forwarded-for');
  const ip = forwarded
    ? forwarded.split(',')[0].trim()
    : (request.headers.get('x-real-ip')?.trim() ?? 'local');
  const now = Date.now();
  const cutoff = now - RATE_LIMIT_WINDOW_MS;
  const recent = (ipHits.get(ip) ?? []).filter((ts) => ts > cutoff);
  if (recent.length >= RATE_LIMIT_MAX_REQUESTS) {
    ipHits.set(ip, recent);
    return true;
  }
  recent.push(now);
  ipHits.set(ip, recent);
  if (ipHits.size > 500) {
    const oldest = ipHits.keys().next().value;
    if (oldest !== undefined) ipHits.delete(oldest);
  }
  return false;
}

export async function GET(request: NextRequest) {
  if (isRateLimited(request)) {
    return NextResponse.json(
      { error: 'Too many pool lookup requests. Retry in a minute.' },
      { status: 429, headers: { 'Retry-After': '60', 'Cache-Control': 'no-store' } },
    );
  }

  const token = request.nextUrl.searchParams.get('token')?.trim() ?? '';
  const currentPool = request.nextUrl.searchParams.get('currentPool')?.trim() || null;
  const reserveParam = request.nextUrl.searchParams.get('currentReserveUsd');
  const currentReserveUsd =
    reserveParam !== null && reserveParam !== '' && Number.isFinite(Number(reserveParam))
      ? Number(reserveParam)
      : null;

  if (!token || !isValidSolanaAddress(token)) {
    return NextResponse.json(
      { error: 'Invalid Solana token mint address.' },
      { status: 400, headers: { 'Cache-Control': 'no-store' } },
    );
  }

  if (currentPool && !isValidSolanaAddress(currentPool)) {
    return NextResponse.json(
      { error: 'Invalid Solana pool address.' },
      { status: 400, headers: { 'Cache-Control': 'no-store' } },
    );
  }

  try {
    const pools = await fetchTokenTopPools(token);
    const comparison = compareCrossPoolLiquidity(
      token,
      currentPool,
      currentReserveUsd,
      pools,
    );
    return NextResponse.json(comparison, {
      status: 200,
      headers: {
        'Cache-Control': 'public, s-maxage=120, stale-while-revalidate=240',
      },
    });
  } catch (err) {
    if (err instanceof ServerConfigError) {
      console.error('[pools] Server configuration error:', err.message);
      return NextResponse.json(
        { error: 'Server configuration error.' },
        { status: 500, headers: { 'Cache-Control': 'no-store' } },
      );
    }
    if (err instanceof CoinGeckoApiError) {
      const status = err.status === 429 ? 429 : 502;
      return NextResponse.json(
        { error: `CoinGecko pool lookup failed (${err.status}).` },
        { status, headers: { 'Cache-Control': 'no-store' } },
      );
    }
    console.error('[pools] Unexpected error:', err);
    return NextResponse.json(
      { error: 'Failed to load Solana pool comparison.' },
      { status: 500, headers: { 'Cache-Control': 'no-store' } },
    );
  }
}
