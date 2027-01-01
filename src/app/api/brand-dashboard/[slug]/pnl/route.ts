import { NextRequest } from 'next/server';
import { pnlGet, pnlPost } from '@/lib/brandPageRoutes';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

// "Profit and loss" of a private brand (HAMMER), for the people the page names (signed in to Desk).
export async function GET(req: NextRequest, props: { params: Promise<{ slug: string }> }) { return pnlGet(req, (await props.params).slug, 'staff'); }
export async function POST(req: NextRequest, props: { params: Promise<{ slug: string }> }) { return pnlPost(req, (await props.params).slug, 'staff'); }
