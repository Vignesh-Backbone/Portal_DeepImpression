import { redirect } from 'next/navigation';

/**
 * The Command Centre is now part of My Brands (28 Dec 2026): its sales view is the "Sales by period" section there and
 * its Marketplace POs the "Marketplace POs" section. Old links and bookmarks land on the matching section.
 * (/command-centre/pages, the admin page for the full dashboards, stays where it is.)
 */
export default async function CommandCentrePage(props: { searchParams: Promise<{ view?: string }> }) {
  const { view } = await props.searchParams;
  redirect(view === 'pos' ? '/my-brands?view=pos' : '/my-brands?view=sales');
}
