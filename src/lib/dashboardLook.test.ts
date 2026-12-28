import { describe, expect, it } from 'vitest';
import { hasLook, tileKind, withLook } from './dashboardLook';

const PAGE = '<html><head><title>T</title></head><body><div class="kpis" id="kpis"></div><script>const kpiHTML = L => L.map(k => `<div class="kpi"><div class="l">${k[0]}</div></div>`).join(\'\');</script></body></html>';

describe('withLook', () => {
  it('adds the style in the head and the script before </body>', () => {
    const out = withLook(PAGE);
    expect(out.indexOf('id="bblook"')).toBeGreaterThan(0);
    expect(out.indexOf('id="bblook"')).toBeLessThan(out.indexOf('</head>'));
    expect(out.lastIndexOf('__bbLook')).toBeLessThan(out.lastIndexOf('</body>'));
    expect(out.replace(/<style id="bblook">[\s\S]*?<\/style>/, '').replace(/<script>\(function\(\)\{\nif\(window\.__bbLook\)[\s\S]*?<\/script>/, '')).toBe(PAGE);
  });
  it('leaves a page that already has the look, or has no tiles, as it is', () => {
    const built = PAGE.replace('<div class="l">', '<span class="ki"></span><div class="l">');
    expect(withLook(built)).toBe(built);
    expect(withLook(withLook(PAGE))).toBe(withLook(PAGE));
    expect(withLook('<html><body><p>No figures</p></body></html>')).toBe('<html><body><p>No figures</p></body></html>');
    expect(hasLook(PAGE)).toBe(false);
  });
  it('works on a page with no head or body tags', () => {
    const out = withLook('<div class="kpi empty"><div class="l">Sales</div></div>');
    expect(out).toMatch(/^<style id="bblook">[\s\S]*<div class="kpi empty">[\s\S]*__bbLook/);
  });
  it('keeps the added script parseable and free of a closing script tag', () => {
    const out = withLook(PAGE);
    const js = out.slice(out.lastIndexOf('<script>') + 8, out.lastIndexOf('</script>'));
    expect(js).toContain('__bbLook');
    expect(() => new Function(js)).not.toThrow();
    expect(js.toLowerCase()).not.toContain('</script');
  });
});

describe('tileKind', () => {
  it('picks the icon and colour from what the tile is about', () => {
    expect(tileKind('Sales').icon).toBe('money');
    expect(tileKind('Sold qty').icon).toBe('box');
    expect(tileKind('Ad spend').icon).toBe('ads');
    expect(tileKind('ACoS').icon).toBe('pct');
    expect(tileKind('Return on ad spend').icon).toBe('target');
    expect(tileKind('Returns').icon).toBe('ret');
    expect(tileKind('Out of stock').icon).toBe('alert');
    expect(tileKind('Open PO').icon).toBe('truck');
    expect(tileKind('Units to refill').icon).toBe('clock');
    expect(tileKind('Net profit').icon).toBe('money');
    expect(tileKind('CVR (ad orders ÷ clicks)').icon).toBe('pct');
    expect(tileKind('Organic SOV').icon).toBe('pct');
    expect(tileKind('Blinkit OSA').icon).toBe('box');
  });
  it('gives returns and advertising different colours, and falls back to a chart', () => {
    expect(tileKind('Returns').colour).not.toBe(tileKind('Ad sales').colour);
    expect(tileKind('Other platforms')).toEqual({ icon: 'chart', colour: '#4A40A8' });
  });
});
