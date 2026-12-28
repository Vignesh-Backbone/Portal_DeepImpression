/**
 * The brand's purchase orders, from PO to payment, as a "Purchase orders" tab on its full Marketplace Dashboard
 * (Vineeth, 28 Dec 2026: "marketplace PO dashboard has to be visible on their dashboard also"). The same rows as the
 * client's Orders page: only POs the team has checked, with the money of each invoice and none of Backbone's notes.
 *
 * The dashboard page is built by its own engine, so this adds to it from outside: a tab button beside the page's own,
 * and a panel that takes the place of the page's sections while it is open. It reads nothing of the page's own code.
 * Nothing here touches the network or the database.
 */
import { PLATFORMS, PLATFORM_KEYS, clientTotals, type ClientPoRow } from './rules';

type Totals = { pos: number; poValue: number; invoiced: number; grnValue: number; received: number; pending: number; overdue: number };

const esc = (v: unknown) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const rs = (v: number | null | undefined) => (v == null ? '—' : `₹${v.toLocaleString('en-IN', { maximumFractionDigits: 0 })}`);
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const day = (iso: string | null | undefined) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso ?? ''); return m ? `${Number(m[3])} ${MON[Number(m[2]) - 1]} ${m[1]}` : '—'; };
const chip = (text: string, tone: string) => `<span class="bbpo-chip bbpo-${esc(tone)}">${esc(text)}</span>`;

/**
 * The panel's own HTML: a chooser of marketplaces (Vineeth, 28 Dec 2026: Blinkit, Flipkart Minutes and First Club, "give
 * an option to choose between these platforms"), six figures and one table, a line per invoice under its PO. The figures
 * of every choice are written into the page, so choosing needs no call.
 */
export function poPanelHtml(rows: ClientPoRow[], t: Totals, ordersHref: string | null): string {
  const tilesOf = (key: string, x: Totals, shown: boolean) => {
    const tiles: [string, string, string, boolean?][] = [
      ['Ordered', rs(x.poValue), `${x.pos} purchase order${x.pos === 1 ? '' : 's'}`], ['Invoiced', rs(x.invoiced), 'against the POs'], ['Received by the marketplace', rs(x.grnValue), 'GRN value'],
      ['Paid to you', rs(x.received), 'so far'], ['Pending', rs(x.pending), 'on received goods'], ['Overdue', rs(x.overdue), 'past the due date', x.overdue > 0],
    ];
    return `<div class="bbpo-tiles" data-bbpo-set="${key}"${shown ? '' : ' hidden'}>${tiles.map(([l, v, s, bad]) => `<div class="bbpo-tile${bad ? ' bbpo-bad' : ''}"><span>${esc(l)}</span><b>${v}</b><small>${esc(s)}</small></div>`).join('')}</div>`;
  };
  const picks = [['ALL', 'All platforms', rows.length] as const, ...PLATFORM_KEYS.map((k) => [k, PLATFORMS[k].name, rows.filter((r) => r.platform === k).length] as const)];
  const body = rows.map((r) => {
    const at = ` data-bbpo-p="${r.platform}"`;
    const head = `<tr class="bbpo-po"${at}><td><strong>${esc(r.poNo)}</strong><small>${esc(PLATFORMS[r.platform].name)}</small></td><td>${day(r.poDate)}</td><td class="n">${rs(r.poValue)}</td><td>${day(r.deliveryDate)}</td>`;
    if (!r.invoices.length) return `${head}<td colspan="6" class="bbpo-none">No invoice yet</td><td>${chip(r.status, r.tone)}</td></tr>`;
    return r.invoices.map((i, n) => `${n ? `<tr${at}><td colspan="4"></td>` : head}<td>${esc(i.no)}<small>${day(i.date)}</small></td><td class="n">${rs(i.value)}</td><td>${i.grnDate ? `${day(i.grnDate)}${i.grnNo ? `<small>${esc(i.grnNo)}</small>` : ''}` : '—'}</td><td class="n">${rs(i.grnValue)}</td><td>${day(i.dueOn)}</td><td class="n">${rs(i.received)}${i.pending > 0 ? `<small>${rs(i.pending)} pending</small>` : ''}</td><td>${chip(i.status, i.tone)}</td></tr>`).join('');
  }).join('');
  return `<div id="bbpo" class="bbpo" hidden>
<div class="bbpo-top"><h2>Purchase orders to payment</h2><span>Each PO, its delivery, the invoice, the GRN, the payment due date and what has been paid.</span>${ordersHref ? `<a href="${esc(ordersHref)}">Open the Orders page</a>` : ''}</div>
<div class="bbpo-pick" role="group" aria-label="Platform">${picks.map(([k, name, n]) => `<button type="button" data-bbpo-pick="${k}" aria-pressed="${k === 'ALL'}">${esc(name)}<i>${n}</i></button>`).join('')}</div>
${tilesOf('ALL', t, true)}${PLATFORM_KEYS.map((k) => tilesOf(k, clientTotals(rows.filter((r) => r.platform === k)), false)).join('')}
${rows.length ? `<div class="bbpo-card" data-bbpo-table><table><thead><tr><th>PO</th><th>PO date</th><th class="n">PO value</th><th>Delivery</th><th>Invoice</th><th class="n">Invoice value</th><th>GRN</th><th class="n">GRN value</th><th>Payment due</th><th class="n">Paid</th><th>Status</th></tr></thead><tbody>${body}</tbody></table></div>` : ''}
<div class="bbpo-card bbpo-none" data-bbpo-empty${rows.length ? ' hidden' : ''}>No purchase order yet. Each one shows here once the team has checked it.</div>
</div>`;
}

const CSS = `<style>
.bbpo-hide{display:none!important}
[data-bbpo].bbpo-on{box-shadow:inset 0 -3px 0 var(--bb-orange,#f2a93b)}
.bbpo{margin:18px 0 8px;font-family:inherit;color:var(--text,#1f1b3a)}
.bbpo-top{display:flex;flex-wrap:wrap;align-items:baseline;gap:6px 12px}
.bbpo-top h2{margin:0;font-size:17px;color:var(--bb-blue,#2B236C)}
.bbpo-top span{font-size:12px;color:var(--text-3,#6b6788);flex:1;min-width:220px}
.bbpo-top a{font-size:13px;font-weight:600;color:var(--bb-blue,#2B236C)}
.bbpo-pick{display:flex;flex-wrap:wrap;gap:8px;margin:12px 0 0}
.bbpo-pick button{font:inherit;font-size:13px;font-weight:600;cursor:pointer;border:1px solid var(--line,#e3e1ef);background:var(--surface,#fff);color:var(--bb-blue,#2B236C);border-radius:999px;padding:6px 14px}
.bbpo-pick button[aria-pressed=true]{background:var(--bb-blue,#2B236C);border-color:var(--bb-blue,#2B236C);color:#fff}
.bbpo-pick i{font-style:normal;font-weight:500;opacity:.7;margin-left:6px}
.bbpo-tiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:10px;margin:12px 0}
.bbpo-tiles[hidden],.bbpo [hidden]{display:none}
.bbpo-tile{background:var(--surface,#fff);border:1px solid var(--line,#e3e1ef);border-top:3px solid var(--bb-orange,#f2a93b);border-radius:12px;padding:12px 14px}
.bbpo-tile span{display:block;font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:.04em;color:var(--text-3,#6b6788)}
.bbpo-tile{min-width:0}
.bbpo-tile b{display:block;font-size:clamp(17px,1.6vw,22px);line-height:1.25;margin:4px 0 2px;color:var(--bb-blue,#2B236C);white-space:nowrap;font-variant-numeric:tabular-nums}
.bbpo-bad b{color:#b42318}
.bbpo-tile small,.bbpo td small{display:block;font-size:11px;color:var(--text-3,#6b6788)}
.bbpo-card{background:var(--surface,#fff);border:1px solid var(--line,#e3e1ef);border-radius:12px;padding:6px 10px;overflow-x:auto}
.bbpo table{width:100%;border-collapse:collapse;font-size:13px}
.bbpo th{text-align:left;font-size:11px;text-transform:uppercase;letter-spacing:.04em;color:var(--text-3,#6b6788);padding:8px;white-space:nowrap}
.bbpo td{padding:8px;border-top:1px solid var(--line,#e3e1ef);vertical-align:top;white-space:nowrap}
.bbpo .n{text-align:right}
.bbpo-none{color:var(--text-3,#6b6788);font-size:13px;padding:14px 8px}
.bbpo-chip{display:inline-block;border-radius:999px;padding:2px 9px;font-size:11px;font-weight:600;background:#eef0f4;color:#4a4f5c}
.bbpo-done{background:#dcf5e6;color:#12623a}.bbpo-late{background:#fde2e2;color:#9b1c1c}.bbpo-due{background:#fff0d1;color:#8a5a00}.bbpo-off{background:#eee;color:#777}
</style>`;

/**
 * The tab's behaviour. The button is a copy of the page's own first tab button, so it looks the same. Opening it hides
 * the page's sections below the tab row (the header, filters and tab row stay) and shows the panel; pressing any of
 * the page's own tabs puts everything back before the page handles the press. `#orders` in the address opens it.
 */
const SCRIPT = `<script>(function(){
var panel=document.getElementById('bbpo'),nav=document.querySelector('.navrow');if(!panel||!nav)return;
var first=nav.querySelector('button,a');if(!first)return;
var own=[].slice.call(first.parentElement.children).filter(function(x){return x.tagName===first.tagName;});
var counts={};own.forEach(function(o){counts[o.className]=(counts[o.className]||0)+1;});
var lit=own.length>2?own.filter(function(o){return counts[o.className]===1;})[0]||null:null;
var onCls=lit?lit.className:first.className,offCls=(own.filter(function(x){return x!==lit;})[0]||first).className;
var b=first.cloneNode(false);b.removeAttribute('id');b.removeAttribute('onclick');b.removeAttribute('href');[].slice.call(b.attributes).forEach(function(a){if(a.name.indexOf('data-')===0)b.removeAttribute(a.name);});
b.textContent='Purchase orders';b.className=offCls;b.setAttribute('data-bbpo','1');first.parentElement.appendChild(b);
nav.parentElement.insertBefore(panel,nav.nextSibling);
var hidden=[],was=null;
function open(){if(!panel.hidden)return;var x=panel.nextElementSibling;while(x){if(x.tagName!=='FOOTER'&&x.tagName!=='SCRIPT'&&x.tagName!=='STYLE'){x.classList.add('bbpo-hide');hidden.push(x);}x=x.nextElementSibling;}
was=own.filter(function(o){return o.className===onCls&&onCls!==offCls;})[0]||null;if(was)was.className=offCls;b.className=onCls;b.classList.add('bbpo-on');panel.hidden=false;try{history.replaceState(null,'','#orders');}catch(e){}}
function close(){if(panel.hidden)return;hidden.forEach(function(x){x.classList.remove('bbpo-hide');});hidden=[];panel.hidden=true;b.className=offCls;if(was)was.className=onCls;was=null;}
b.addEventListener('click',function(e){e.preventDefault();e.stopPropagation();open();});
own.forEach(function(o){o.addEventListener('click',close,true);});
var picks=[].slice.call(panel.querySelectorAll('[data-bbpo-pick]')),tbl=panel.querySelector('[data-bbpo-table]'),none=panel.querySelector('[data-bbpo-empty]');
function pick(k){var n=0;picks.forEach(function(x){x.setAttribute('aria-pressed',String(x.getAttribute('data-bbpo-pick')===k));});
[].slice.call(panel.querySelectorAll('[data-bbpo-set]')).forEach(function(x){x.hidden=x.getAttribute('data-bbpo-set')!==k;});
[].slice.call(panel.querySelectorAll('tr[data-bbpo-p]')).forEach(function(x){var on=k==='ALL'||x.getAttribute('data-bbpo-p')===k;x.hidden=!on;if(on)n++;});
if(tbl)tbl.hidden=!n;if(none){none.hidden=!!n;if(!n){var b=picks.filter(function(x){return x.getAttribute('data-bbpo-pick')===k;})[0];none.textContent=k==='ALL'||!b?'No purchase order yet. Each one shows here once the team has checked it.':'No '+b.firstChild.nodeValue+' purchase order yet. Each one shows here once the team has checked it.';}}}
picks.forEach(function(x){x.addEventListener('click',function(){pick(x.getAttribute('data-bbpo-pick'));});});
if(location.hash==='#orders')open();
})();</script>`;

/** The dashboard page with the "Purchase orders" tab. A page without the engine's tab row is returned as it is. */
export function withPoPanel(html: string, rows: ClientPoRow[], totals: Totals, ordersHref: string | null): string {
  if (!html.includes('navrow')) return html;
  const head = html.lastIndexOf('</head>'), withCss = head >= 0 ? html.slice(0, head) + CSS + html.slice(head) : CSS + html;
  const end = withCss.lastIndexOf('</body>'), add = poPanelHtml(rows, totals, ordersHref) + SCRIPT;
  return end >= 0 ? withCss.slice(0, end) + add + withCss.slice(end) : withCss + add;
}
