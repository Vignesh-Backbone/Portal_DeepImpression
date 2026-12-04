'use client';

import { useRef, useState, useEffect } from 'react';
import { Loader2, ImagePlus, X } from 'lucide-react';
import { toast } from 'sonner';
import { SkeletonCard } from '@/components/shared/SkeletonCard';
import { LEAVE_RULE_LINES } from '@/lib/leavePolicy';
import { useCompanySettings, useUpdateCompanySettings } from '@/hooks/useCompanySettings';
import { errBody } from '@/lib/errBody';
import { IC } from './shared';
import { QuotesSection } from './QuotesSection';

// ── Company Settings tab (ADMIN only) ─────────────────────────────────────────

export function CompanyTab() {
  const { data: settings, isLoading } = useCompanySettings();
  const update = useUpdateCompanySettings();
  const logoRef = useRef<HTMLInputElement>(null);

  const [name,           setName]           = useState('');
  const [address,        setAddress]        = useState('');
  const [payslipFooter,  setPayslipFooter]  = useState('');
  const [legalName,      setLegalName]      = useState('');
  const [gstin,          setGstin]          = useState('');
  const [officeAddress,  setOfficeAddress]  = useState('');
  const [phone,          setPhone]          = useState('');
  const [website,        setWebsite]        = useState('');
  const [logoPreview,    setLogoPreview]    = useState<string | null>(null);
  const [pendingLogoUrl, setPendingLogoUrl] = useState<string | null | undefined>(undefined);
  const [uploadingLogo,  setUploadingLogo]  = useState(false);

  // Seed local state once settings load
  useEffect(() => {
    if (settings && name === '') {
      setName(settings.name);
      setAddress(settings.address ?? '');
      setLegalName(settings.legalName ?? '');
      setGstin(settings.gstin ?? '');
      setOfficeAddress(settings.officeAddress ?? '');
      setPhone(settings.phone ?? '');
      setWebsite(settings.website ?? '');
      setPayslipFooter(settings.payslipFooter ?? `Powered by ${settings.name} Payroll`);
    }
  }, [settings]); // eslint-disable-line react-hooks/exhaustive-deps

  async function handleLogoChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) { toast.error('Only JPG, PNG, or WebP allowed.'); return; }
    if (file.size > 5 * 1024 * 1024) { toast.error('Max 5 MB.'); return; }

    const reader = new FileReader();
    reader.onload = (ev) => setLogoPreview(ev.target?.result as string);
    reader.readAsDataURL(file);

    setUploadingLogo(true);
    try {
      const form = new FormData();
      form.append('file',    file);
      form.append('purpose', 'company-logo');
      const res = await fetch('/api/upload', { method: 'POST', body: form });
      if (!res.ok) { const err = await errBody(res); throw new Error(err.error); }
      const json = await res.json() as { data: { url: string } };
      setPendingLogoUrl(json.data.url);
      toast.success('Logo uploaded — click Save to apply.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Upload failed');
      setLogoPreview(null);
      setPendingLogoUrl(undefined);
    } finally {
      setUploadingLogo(false);
      if (logoRef.current) logoRef.current.value = '';
    }
  }

  function handleRemoveLogo() {
    setLogoPreview(null);
    setPendingLogoUrl(null); // null = explicitly clear
  }

  function handleSave() {
    const payload: Parameters<typeof update.mutate>[0] = {};
    if (legalName !== (settings?.legalName ?? ''))                   payload.legalName     = legalName || null;
    if (gstin !== (settings?.gstin ?? ''))                           payload.gstin         = gstin || null;
    if (officeAddress !== (settings?.officeAddress ?? ''))           payload.officeAddress = officeAddress || null;
    if (phone !== (settings?.phone ?? ''))                           payload.phone         = phone || null;
    if (website !== (settings?.website ?? ''))                       payload.website       = website || null;
    if (name !== settings?.name)                                     payload.name          = name;
    if (address !== (settings?.address ?? ''))                       payload.address       = address || null;
    if (payslipFooter !== (settings?.payslipFooter ?? ''))           payload.payslipFooter = payslipFooter || null;
    if (pendingLogoUrl !== undefined)                                payload.logoUrl       = pendingLogoUrl;
    if (Object.keys(payload).length === 0) { toast.info('No changes to save.'); return; }
    update.mutate(payload, {
      onSuccess: () => {
        setPendingLogoUrl(undefined);
        setLogoPreview(null);
      },
    });
  }

  if (isLoading || !settings) return <SkeletonCard className="h-48" />;

  const displayLogo = logoPreview ?? settings.logoUrl;
  const isDirty     = name !== settings.name
    || pendingLogoUrl !== undefined
    || address !== (settings.address ?? '')
    || legalName !== (settings.legalName ?? '')
    || gstin !== (settings.gstin ?? '')
    || officeAddress !== (settings.officeAddress ?? '')
    || phone !== (settings.phone ?? '')
    || website !== (settings.website ?? '')
    || payslipFooter !== (settings.payslipFooter ?? '');

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-sm font-semibold text-gray-900 dark:text-white mb-4">Company Information</h2>
        <div className="max-w-sm space-y-5">
          {/* Logo upload */}
          <div>
            <label className="text-xs font-medium text-gray-500 dark:text-violet-300/55 uppercase tracking-wider mb-2 block">Company Logo</label>
            <div className="flex items-center gap-4">
              <div className="relative w-16 h-16 rounded-xl border-2 border-dashed border-gray-200 dark:border-violet-900/40 bg-gray-50 dark:bg-surface-dark-3 flex items-center justify-center overflow-hidden shrink-0">
                {displayLogo
                  ? <img src={displayLogo} alt="Company logo" className="w-full h-full object-contain p-1" />
                  : <ImagePlus className="w-6 h-6 text-gray-300 dark:text-violet-400/35" />}
                {uploadingLogo && (
                  <div className="absolute inset-0 bg-black/40 flex items-center justify-center rounded-xl">
                    <Loader2 className="w-5 h-5 text-white animate-spin" />
                  </div>
                )}
              </div>
              <div className="flex flex-col gap-2">
                <button type="button" onClick={() => logoRef.current?.click()} disabled={uploadingLogo} className="flex items-center gap-2 px-3 py-1.5 text-sm font-medium border border-gray-200 dark:border-violet-900/40 rounded-lg text-gray-700 dark:text-violet-200/70 hover:bg-gray-50 dark:hover:bg-surface-dark-3 disabled:opacity-60 transition-colors duration-150">
                  <ImagePlus className="w-4 h-4" /> {displayLogo ? 'Change logo' : 'Upload logo'}
                </button>
                {displayLogo && (
                  <button type="button" onClick={handleRemoveLogo} className="flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium text-status-absent hover:bg-red-50 dark:hover:bg-red-950/30 rounded-lg transition-colors duration-150">
                    <X className="w-3.5 h-3.5" /> Remove
                  </button>
                )}
              </div>
              <input ref={logoRef} type="file" accept=".jpg,.jpeg,.png,.webp" className="hidden" onChange={handleLogoChange} />
            </div>
            <p className="text-xs text-gray-400 dark:text-violet-300/45 mt-2">JPG, PNG or WebP · Max 5 MB · Stored on AWS S3</p>
          </div>

          {/* Company name */}
          <div>
            <label className="text-xs font-medium text-gray-500 dark:text-violet-300/55 uppercase tracking-wider mb-1 block">Company Name</label>
            <input value={name} onChange={(e) => setName(e.target.value)} className={IC} />
          </div>
        </div>
      </div>

      {/* ── Payroll Settings ── */}
      <div className="border-t border-gray-100 dark:border-violet-900/40 pt-6">
        <h2 className="text-sm font-semibold text-gray-900 dark:text-white mb-1">Payroll Settings</h2>
        <p className="text-xs text-gray-400 dark:text-violet-300/45 mb-4">These details appear on employee payslips.</p>
        <div className="max-w-md space-y-4">
          {/* Legal name */}
          <div>
            <label className="text-xs font-medium text-gray-500 dark:text-violet-300/55 uppercase tracking-wider mb-1 block">Legal / Trade Name</label>
            <input value={legalName} onChange={(e) => setLegalName(e.target.value)} placeholder="Deep Impression Marketing Systems" className={IC} />
            <p className="text-xs text-gray-400 dark:text-violet-300/45 mt-1">As written on the GST registration. Shown in the payslip header.</p>
          </div>

          {/* Registered address */}
          <div>
            <label className="text-xs font-medium text-gray-500 dark:text-violet-300/55 uppercase tracking-wider mb-1 block">Registered Address</label>
            <textarea
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              rows={3}
              placeholder="Principal place of business from the GST certificate"
              className={`${IC} resize-none`}
            />
            <p className="text-xs text-gray-400 dark:text-violet-300/45 mt-1">Shown in the payslip header.</p>
          </div>

          {/* GSTIN */}
          <div>
            <label className="text-xs font-medium text-gray-500 dark:text-violet-300/55 uppercase tracking-wider mb-1 block">GSTIN</label>
            <input value={gstin} onChange={(e) => setGstin(e.target.value.toUpperCase())} placeholder="33AXGPV9637F2Z0" maxLength={15} className={`${IC} font-mono`} />
          </div>

          {/* Office address */}
          <div>
            <label className="text-xs font-medium text-gray-500 dark:text-violet-300/55 uppercase tracking-wider mb-1 block">Office Address</label>
            <textarea
              value={officeAddress}
              onChange={(e) => setOfficeAddress(e.target.value)}
              rows={3}
              placeholder="Where the team works (as on Google Business)"
              className={`${IC} resize-none`}
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-medium text-gray-500 dark:text-violet-300/55 uppercase tracking-wider mb-1 block">Phone</label>
              <input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+91 97156 42022" className={IC} />
            </div>
            <div>
              <label className="text-xs font-medium text-gray-500 dark:text-violet-300/55 uppercase tracking-wider mb-1 block">Website</label>
              <input value={website} onChange={(e) => setWebsite(e.target.value)} placeholder="https://deepimpression.in" className={IC} />
            </div>
          </div>

          {/* Payslip footer */}
          <div>
            <label className="text-xs font-medium text-gray-500 dark:text-violet-300/55 uppercase tracking-wider mb-1 block">Payslip Footer Text</label>
            <input
              value={payslipFooter}
              onChange={(e) => setPayslipFooter(e.target.value)}
              placeholder={`Powered by ${name || 'Deep Impression'} Payroll`}
              className={IC}
            />
          </div>

          {/* Working days — display only */}
          <div className="bg-gray-50 dark:bg-surface-dark-3/50 rounded-lg p-4 space-y-2">
            <p className="text-xs font-medium text-gray-500 dark:text-violet-300/55 uppercase tracking-wider">Business Rules (Fixed)</p>
            <div className="flex justify-between text-sm">
              <span className="text-gray-600 dark:text-violet-200/70">Working Days</span>
              <span className="font-medium text-gray-900 dark:text-white">Monday to Saturday</span>
            </div>
            <div className="flex justify-between text-sm">
              <span className="text-gray-600 dark:text-violet-200/70">Holiday</span>
              <span className="font-medium text-gray-900 dark:text-white">Sunday only</span>
            </div>
            <div className="flex justify-between text-sm">
              <span className="text-gray-600 dark:text-violet-200/70">Leave</span>
              <span className="font-medium text-gray-900 dark:text-white">1.5 days per month</span>
            </div>
          </div>
        </div>
      </div>

      <div className="border-t border-gray-100 dark:border-violet-900/40 pt-6">
        <h2 className="text-sm font-semibold text-gray-900 dark:text-white mb-4">Leave Policy</h2>
        <div className="bg-white dark:bg-surface-dark-3 rounded-xl border border-gray-200 dark:border-violet-900/40 divide-y divide-gray-50 dark:divide-violet-900/25">
          {LEAVE_RULE_LINES.map(([label, value]) => (
            <div key={label} className="flex items-start justify-between gap-6 px-5 py-3 text-sm">
              <span className="text-gray-600 dark:text-violet-200/70">{label}</span>
              <span className="text-right font-medium text-gray-900 dark:text-white max-w-md">{value}</span>
            </div>
          ))}
        </div>
        <p className="text-xs text-gray-400 dark:text-violet-300/45 mt-2">The year-end carry forward and cash-out is done from Payroll → Year-end leave.</p>
      </div>

      <button onClick={handleSave} disabled={update.isPending || !isDirty} className="flex items-center gap-2 px-4 py-2 text-sm font-medium bg-brand text-white rounded-lg hover:bg-brand-hover disabled:opacity-60 transition-colors duration-150 active:scale-[0.98]">
        {update.isPending && <Loader2 className="w-3.5 h-3.5 animate-spin" />} Save Settings
      </button>

      {/* ── Motivational Quotes ── */}
      <QuotesSection />
    </div>
  );
}
