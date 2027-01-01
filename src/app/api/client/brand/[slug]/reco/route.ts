import { NextRequest } from 'next/server';
import { recoGet } from '@/lib/brandPageRoutes';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

// "Account reconciliation" of a private brand (HAMMER), for the brand's own logins.
export async function GET(_req: NextRequest, props: { params: Promise<{ slug: string }> }) { return recoGet((await props.params).slug, 'brand'); }
