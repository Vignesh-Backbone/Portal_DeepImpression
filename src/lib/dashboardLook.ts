/**
 * The shared look of the figure tiles on every full dashboard Desk serves (client portal and staff): a small icon and a
 * faint colour wash per tile, chosen from the tile's own label (sales, advertising, stock, returns, ratios), and a short
 * orange marker before each card title. It is the look the boAt and Double Horse Noon engines now build into their own
 * pages; a page that already carries it is sent as it is.
 * Pure: it only adds a style block and a small script to the page's HTML. No figure, label or table is changed. The
 * script dresses each tile when it appears, so tiles redrawn by the page's own filters keep the look.
 */

const CSS = `<style id="bblook">
.kpi{--ac:#4A40A8;border-top:1px solid var(--line,#dddbe9)!important;background:linear-gradient(155deg,color-mix(in srgb,var(--ac) 8%,var(--surface,#fff)),var(--surface,#fff) 58%)!important}
.kpi.empty{--ac:#8a86a6!important}
.kpi>.kh{display:flex;align-items:center;gap:8px;min-width:0}
.kpi>.kh>.ki{flex:none;width:26px;height:26px;border-radius:8px;display:grid;place-items:center;color:var(--ac);background:color-mix(in srgb,var(--ac) 14%,var(--surface,#fff))}
.kpi>.kh>.ki svg{width:15px;height:15px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
.kpi>.kh>.l{font-weight:600;min-width:0}
.kpi>.kh+.v{margin-top:6px}
.card h3::before{content:"";display:inline-block;width:4px;height:14px;border-radius:2px;background:var(--bb-orange,#FAA41A);margin-right:8px;vertical-align:-2px}
@media print{.kpi{background:var(--surface,#fff)!important}}
</style>`;

/** Icon drawings (24 by 24, stroked). */
const ICONS: Record<string, string> = {
  money: '<rect x="3" y="6.5" width="18" height="11" rx="2"/><circle cx="12" cy="12" r="2.6"/><path d="M6.5 10v4M17.5 10v4"/>',
  ads: '<path d="M4 10v4a1 1 0 0 0 1 1h2l6 4V5L7 9H5a1 1 0 0 0-1 1z"/><path d="M16.5 9.5a4 4 0 0 1 0 5M19 7a8 8 0 0 1 0 10"/>',
  box: '<path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z"/><path d="M4 7.5l8 4.5 8-4.5M12 12v9"/>',
  truck: '<path d="M3 6.5h11V16H3zM14 10h3.5l3.5 3.2V16h-7z"/><circle cx="7.5" cy="17.5" r="1.8"/><circle cx="17" cy="17.5" r="1.8"/>',
  tag: '<path d="M3.5 12.2V4.5h7.7l9.3 9.3-7.7 7.7z"/><circle cx="8" cy="9" r="1.4"/>',
  ret: '<path d="M8 5L4 9l4 4"/><path d="M4 9h10a5.5 5.5 0 0 1 0 11h-4"/>',
  x: '<circle cx="12" cy="12" r="8.5"/><path d="M9 9l6 6M15 9l-6 6"/>',
  pct: '<path d="M6 18L18 6"/><circle cx="7.5" cy="7.5" r="2.5"/><circle cx="16.5" cy="16.5" r="2.5"/>',
  target: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.5"/><circle cx="12" cy="12" r="1"/>',
  click: '<path d="M6 4l12 6.5-5 1.7L11 18z"/><path d="M14 14l4.5 4.5"/>',
  cart: '<path d="M3 4h2.5l2.2 10.5h10l2-7.5H6.6"/><circle cx="9.5" cy="18.5" r="1.4"/><circle cx="16.5" cy="18.5" r="1.4"/>',
  alert: '<path d="M12 4l9 15.5H3z"/><path d="M12 10v4.5M12 17v.2"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  chart: '<path d="M3 20h18M6 20v-8M11 20V5M16 20v-6"/>',
};

const INDIGO = '#4A40A8', AMBER = '#C97A00', TEAL = '#008C7A', ROSE = '#C2415B', VIOLET = '#7A4FC4', BLUE = '#2E78C7';

/** What a tile is about, from its label: the first rule that fits wins. Colour by meaning, not by position. */
const KINDS: [RegExp, string, string][] = [
  [/roas|return on ad/i, 'target', VIOLET],
  [/return|refund/i, 'ret', ROSE],
  [/cancel/i, 'x', ROSE],
  [/missing|critical|stock.?out|out of stock|unsellable|under \d+ days|damag|reject/i, 'alert', ROSE],
  [/acos|tacos|margin|share|sov|ctr|cvr|conversion|rate|%/i, 'pct', VIOLET],
  [/cpc|click|impression|session|view/i, 'click', BLUE],
  [/ad orders|po requirement/i, 'cart', AMBER],
  [/^ads? |ad spend|ad sales|ad revenue|advertis|new-to-brand/i, 'ads', AMBER],
  [/deliver|open po|appointment|shipment|dispatch|in transit/i, 'truck', TEAL],
  [/order value|price|aov|asp/i, 'tag', BLUE],
  [/days of cover|cover|drr|aged|overstock|refill|replenish|slow moving|pending|elapsed|days left/i, 'clock', AMBER],
  [/profit|payout|fee|cost|spend/i, 'money', INDIGO],
  [/order/i, 'cart', INDIGO],
  [/value|revenue/i, 'money', INDIGO],
  [/unit|stock|inventory|available|\bosa\b|booked|on hand|sell-out|sell-in|sku|product|qty|quantity/i, 'box', TEAL],
  [/sales|gmv/i, 'money', INDIGO],
];

/** The icon and colour for a tile label; a bar chart in indigo when nothing fits. */
export function tileKind(label: string): { icon: string; colour: string } {
  const k = KINDS.find(([test]) => test.test(label.trim()));
  return k ? { icon: k[1], colour: k[2] } : { icon: 'chart', colour: INDIGO };
}

const SCRIPT = `<script>(function(){
if(window.__bbLook)return;window.__bbLook=1;
var I=${JSON.stringify(ICONS).replace(/</g, '\\u003c')};
var K=[${KINDS.map(([re, icon, colour]) => `[${re.toString()},${JSON.stringify(icon)},${JSON.stringify(colour)}]`).join(',')}];
function deco(t){
  if(!t||t.nodeType!==1||!t.classList||!t.classList.contains('kpi'))return;
  var l=null,c=t.children;for(var i=0;i<c.length;i++){if(c[i].classList.contains('kh'))return;if(!l&&c[i].classList.contains('l'))l=c[i];}
  if(!l)return;
  var s=(l.textContent||'').trim(),k=null;
  for(var j=0;j<K.length;j++)if(K[j][0].test(s)){k=K[j];break;}
  if(!k)k=[0,'chart',${JSON.stringify(INDIGO)}];
  t.style.setProperty('--ac',k[2]);
  var h=document.createElement('div');h.className='kh';
  h.innerHTML='<span class="ki"><svg viewBox="0 0 24 24" aria-hidden="true">'+I[k[1]]+'</svg></span>';
  t.insertBefore(h,l);h.appendChild(l);
}
function all(r){var n=(r||document).querySelectorAll('.kpi');for(var i=0;i<n.length;i++)deco(n[i]);}
function go(){
  all();
  if(!window.MutationObserver)return;
  new MutationObserver(function(ms){for(var i=0;i<ms.length;i++){var a=ms[i].addedNodes;for(var j=0;j<a.length;j++){var n=a[j];if(n.nodeType!==1)continue;if(n.classList.contains('kpi'))deco(n);else if(n.querySelector)all(n);}}})
    .observe(document.body,{childList:true,subtree:true});
}
if(document.body)go();else document.addEventListener('DOMContentLoaded',go);
})();</script>`;

/** Does the page already carry the look (built in by its engine, or added here)? */
export const hasLook = (html: string) => /class="ki"|id="bblook"/.test(html);

/** The page with the shared tile look. A page with no figure tiles, or one that already has the look, is returned as it is. */
export function withLook(html: string): string {
  if (hasLook(html) || !/class="kpi[ "$]/.test(html)) return html;
  const head = html.lastIndexOf('</head>');
  const withCss = head >= 0 ? html.slice(0, head) + CSS + html.slice(head) : CSS + html;
  const end = withCss.lastIndexOf('</body>');
  return end >= 0 ? withCss.slice(0, end) + SCRIPT + withCss.slice(end) : withCss + SCRIPT;
}
