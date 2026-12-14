import { redirect } from 'next/navigation';

// The performance view comes with the daily data (step 2). Until then the section opens on its Accounts screen.
export default function AmazonAdsPage() {
  redirect('/amazon-ads/accounts');
}
