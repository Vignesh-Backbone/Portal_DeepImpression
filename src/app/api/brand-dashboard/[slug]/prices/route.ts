import { NextRequest } from 'next/server';
import { pricesGet, pricesPost } from '@/lib/brandPageRoutes';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

// "Prices and costs" of a private brand (HAMMER), for the people the page names (signed in to Desk).
export async function GET(req: NextRequest, props: { params: Promise<{ slug: string }> }) { return pricesGet(req, (await props.params).slug, 'staff'); }
export async function POST(req: NextRequest, props: { params: Promise<{ slug: string }> }) { return pricesPost(req, (await props.params).slug, 'staff'); }
