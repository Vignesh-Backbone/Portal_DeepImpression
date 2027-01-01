import { describe, expect, it } from 'vitest';
import { dashboardAskUser, dashboardBeebiOn, withBeebi } from './dashboardBeebi';

describe('dashboardBeebiOn', () => {
  it('is off for everyone until a client is named', () => {
    expect(dashboardBeebiOn('Double Horse', undefined)).toBe(false);
    expect(dashboardBeebiOn('Double Horse', '')).toBe(false);
    expect(dashboardBeebiOn('', '*')).toBe(true);
    expect(dashboardBeebiOn('', 'Double Horse')).toBe(false);
  });
  it('matches the named clients whatever the spacing and case', () => {
    expect(dashboardBeebiOn('Double Horse', ' double-horse , boAt')).toBe(true);
    expect(dashboardBeebiOn('boAt', 'double horse,Boat')).toBe(true);
    expect(dashboardBeebiOn('Fulva', 'double horse,Boat')).toBe(false);
    expect(dashboardBeebiOn('Fulva', '*')).toBe(true);
  });

  it('keeps a ":preview" client to staff previewing it', () => {
    expect(dashboardBeebiOn('Boat', 'Boat:preview')).toBe(false);
    expect(dashboardBeebiOn('Boat', 'Boat:preview', true)).toBe(true);
    expect(dashboardBeebiOn('Boat', 'Double Horse, boat : Preview', true)).toBe(true);
    expect(dashboardBeebiOn('Double Horse', 'Double Horse, Boat:preview')).toBe(true);
    expect(dashboardBeebiOn('Fulva', '*:preview')).toBe(false);
    expect(dashboardBeebiOn('Fulva', '*:preview', true)).toBe(true);
    expect(dashboardBeebiOn('Boat', 'Boat', true)).toBe(true);
  });
});

describe('withBeebi', () => {
  it('adds the panel before </body>, pointing at the dashboard\'s own ask address', () => {
    const out = withBeebi('<html><body><p>x</p></body></html>', '/api/client/dashboard/dh-noon/ask?as=c1', 'Double Horse Noon');
    expect(out).toMatch(/id="bbq-b"[\s\S]*<\/body><\/html>$/);
    expect(out).toMatch(/id="bbq-b"[^>]*><svg viewBox="0 0 48 48"/); // Beebi's face is on the button
    expect(out).toContain('"/api/client/dashboard/dh-noon/ask?as=c1"');
    expect(withBeebi('<p>x</p>', '/a', 'T')).toMatch(/^<p>x<\/p>[\s\S]*id="bbq"/);
  });
  it('cannot be broken out of by a title', () => {
    const out = withBeebi('<body></body>', '/a', 'A "quoted" </script><b> title');
    expect(out).not.toContain('</script><b>');
  });
  it('counts a client under its own name in the usage table', () => {
    expect(dashboardAskUser('c1')).toBe('client-dashboard:c1');
  });
});
