'use client';

/**
 * Every marketplace PO on one page. It has no sidebar entry (Vineeth, 23 Dec 2026): the tracker sits on the client's own
 * page, as its "Marketplace POs" tab. This page stays for a PO that is not linked to a client yet.
 */
import { PoTracker } from '@/components/flipkartPo/PoTracker';

export default function Page() { return <PoTracker />; }
