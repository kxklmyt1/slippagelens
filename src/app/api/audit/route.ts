import { NextRequest, NextResponse } from 'next/server';
import { auditSolanaWallet, isValidSolanaAddress } from '@/lib/audit-service';
import { CoinGeckoApiError, ServerConfigError } from '@/lib/coingecko';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_REQUESTS = 30;
const ipHits = new Map<string, number[]>();

function getClientIp(request: NextRequest): string {
  const forwarded = request.headers.get('x-forwarded-for');
  if (forwarded) return forwarded.split(',')[0].trim();
  const realIp = request.headers.get('x-real-ip');
  if (realIp) return realIp.trim();
  return 'local';
}

function isRateLimited(ip: string): boolean {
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
    const oldestIp = ipHits.keys().next().value;
    if (oldestIp !== undefined) ipHits.delete(oldestIp);
  }
  return false;
}

export async function GET(request: NextRequest) {
  const ip = getClientIp(request);
  if (isRateLimited(ip)) {
    return NextResponse.json(
      { error: 'Too many requests. Please wait a minute before auditing again.' },
      {
        status: 429,
        headers: {
          'Retry-After': '60',
          'Cache-Control': 'no-store',
        },
      },
    );
  }

  const wallet = request.nextUrl.searchParams.get('wallet')?.trim() ?? '';
  const limitParam = request.nextUrl.searchParams.get('limit');
  const refresh = request.nextUrl.searchParams.get('refresh') === '1';

  if (!wallet) {
    return NextResponse.json(
      { error: 'Missing required query parameter: wallet' },
      { status: 400, headers: { 'Cache-Control': 'no-store' } },
    );
  }

  if (!isValidSolanaAddress(wallet)) {
    return NextResponse.json(
      {
        error:
          'Invalid Solana wallet address. Provide a valid Base58 public key (32-44 chars).',
      },
      { status: 400, headers: { 'Cache-Control': 'no-store' } },
    );
  }

  const parsedLimit = limitParam ? Number(limitParam) : 25;
  const limit = Number.isFinite(parsedLimit)
    ? Math.min(Math.max(Math.floor(parsedLimit), 1), 50)
    : 25;

  try {
    const audit = await auditSolanaWallet(wallet, {
      limit,
      bypassCache: refresh,
    });
    const cacheHeader =
      refresh || audit.warnings.length > 0
        ? 'no-store'
        : 'public, s-maxage=60, stale-while-revalidate=120';

    return NextResponse.json(audit, {
      status: 200,
      headers: { 'Cache-Control': cacheHeader },
    });
  } catch (err) {
    if (err instanceof ServerConfigError) {
      console.error('[audit] Server configuration error:', err.message);
      return NextResponse.json(
        { error: 'Server configuration error. Please contact the deployment owner.' },
        { status: 500, headers: { 'Cache-Control': 'no-store' } },
      );
    }

    if (err instanceof CoinGeckoApiError) {
      const status =
        err.status === 429
          ? 429
          : err.status === 401 || err.status === 403
            ? 502
            : err.status >= 400 && err.status < 500
              ? err.status
              : 502;
      return NextResponse.json(
        {
          error:
            err.status === 429
              ? 'CoinGecko API rate limit reached. Retry in a few seconds.'
              : `Upstream CoinGecko API error (${err.status}).`,
        },
        { status, headers: { 'Cache-Control': 'no-store' } },
      );
    }

    console.error('[audit] Unexpected error:', err);
    return NextResponse.json(
      { error: 'Unexpected server error while auditing swaps.' },
      { status: 500, headers: { 'Cache-Control': 'no-store' } },
    );
  }
}
