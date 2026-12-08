import { NextResponse } from 'next/server';
import { requireAuth } from '@/lib/requireAuth';
import { scopeOf } from '@/lib/commandCentreAccess';

/** For the sidebar: may this person open the Command Centre at all? */
export async function GET() {
  const { user, error } = await requireAuth();
  if (error) return error;
  const scope = await scopeOf(user);
  return NextResponse.json({ data: { allowed: scope.all || scope.names.length > 0, allBrands: scope.all } });
}
