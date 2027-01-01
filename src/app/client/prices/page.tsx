import { redirect } from 'next/navigation';
import { clientViewer } from '@/lib/clientPortal/access';
import { PriceMasterPage } from '@/components/priceMaster/PriceMasterPage';
import { Frame, Message } from '../Frame';

export const dynamic = 'force-dynamic';

/**
 * The brand's own prices and costs, and the P&L per SKU that follows from them (Vineeth, 1 Jan 2027: the KAM or the
 * client sets the selling prices at the start of each month). Like the cost per unit on the Amazon page, this is the
 * client's own figure to type in; nothing here changes anything on a platform.
 */
export default async function ClientPricesPage(props: { searchParams: Promise<{ as?: string }> }) {
  const sp = await props.searchParams;
  const { viewer, error } = await clientViewer(sp.as);
  if (error === 'signed-out') redirect('/login');
  if (error === 'forbidden') return <Message title="This page is for clients" text="Staff use the main portal. A client's account lead or an admin can preview it from that client's profile." />;
  if (!viewer) return <Message title="Nothing to show yet" text="This login is not linked to an active client. Please contact your Backbone account manager." />;
  return <Frame viewer={viewer} at="prices"><PriceMasterPage api={`/api/client/price-master${sp.as ? `?as=${encodeURIComponent(sp.as)}` : ''}`} title="Prices and profit" forClient /></Frame>;
}
