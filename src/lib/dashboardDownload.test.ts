import { describe, expect, it } from 'vitest';
import { downloadName, sheetNames, withDownloads } from './dashboardDownload';

describe('withDownloads', () => {
  it('adds the button before </body>, with the workbooks first', () => {
    const out = withDownloads('<html><body><p>x</p></body></html>', [{ label: 'Ads <Excel>', href: '/a/file/0?as=1&b=2' }], 'Double Horse Noon');
    expect(out.indexOf('id="bbdl"')).toBeLessThan(out.indexOf('</body>'));
    expect(out).toContain('href="/a/file/0?as=1&amp;b=2" download>Ads &lt;Excel&gt;</a>');
    expect(out.indexOf('Ads &lt;Excel&gt;')).toBeLessThan(out.indexOf('All tables on this page'));
    expect(out).toContain('Save as PDF');
  });
  it('works on a page with no </body>', () => {
    expect(withDownloads('<p>x</p>', [], 'T')).toMatch(/^<p>x<\/p>[\s\S]*id="bbdl"/);
  });
  it('keeps the page script parseable', () => {
    const out = withDownloads('<body></body>', [], 'A "quoted" </script> title');
    const js = out.slice(out.indexOf('<script>') + 8, out.lastIndexOf('</script>'));
    expect(() => new Function(js)).not.toThrow();
    expect(js).not.toContain('</script>');
  });
});

describe('names', () => {
  it('makes a clean file name with the day', () => {
    expect(downloadName('Double Horse · Noon / UAE', new Date('2026-12-14T08:00:00Z'))).toBe('Double Horse Noon UAE 2026-12-14');
  });
  it('makes Excel-safe, unique sheet names', () => {
    expect(sheetNames(['Campaigns', 'campaigns', 'A/B: test?', '', 'x'.repeat(40)])).toEqual(['Campaigns', 'campaigns (2)', 'A B test', 'Table 4', 'x'.repeat(31)]);
  });
});
