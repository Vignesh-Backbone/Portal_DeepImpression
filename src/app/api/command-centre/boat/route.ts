import { NextRequest, NextResponse } from 'next/server';

/** Old address of the boAt dashboard; it now lives with the other full dashboards. */
export function GET(req: NextRequest) {
  return NextResponse.redirect(new URL(`/api/command-centre/dashboard/boat${req.nextUrl.search}`, req.url));
}
