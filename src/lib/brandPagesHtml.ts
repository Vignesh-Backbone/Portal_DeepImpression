/**
 * The two extra pages of a dashboards-only brand (HAMMER), each one self-contained HTML like the dashboard itself:
 * "Prices and costs", where the brand's team enters the invoice price of products no invoice gives one for, and
 * "Account reconciliation". Pure text in, text out: who may open them is decided by the routes.
 */
import type { PriceRow } from '@/lib/brandPriceRules';
import type { Reco } from '@/lib/brandReco';

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);
/** Data for a script tag: nothing in it can close the tag or break the line. */
const data = (v: unknown) => JSON.stringify(v).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');

const STYLE = `*{box-sizing:border-box}body{margin:0;font:14px/1.45 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:#1f2433;background:#f5f6fa}
header{background:#fff;border-bottom:1px solid #e3e5ee;padding:12px 20px;display:flex;align-items:center;gap:14px;flex-wrap:wrap}
header img{height:30px;width:auto;max-width:150px;object-fit:contain}header h1{font-size:18px;margin:0;color:#2B246D;flex:1;min-width:200px}
a.btn,button.btn,label.btn{display:inline-block;border:1px solid #cfd3e3;background:#fff;color:#2B246D;border-radius:8px;padding:7px 12px;font:inherit;font-weight:600;text-decoration:none;cursor:pointer}
button.pri{background:#2B246D;color:#fff;border-color:#2B246D}button:disabled{opacity:.5;cursor:default}
main{max-width:1280px;margin:0 auto;padding:18px 20px 60px}.card{background:#fff;border:1px solid #e3e5ee;border-radius:12px;padding:14px 16px;margin-top:14px}
h2{font-size:15px;margin:0 0 2px;color:#2B246D}.hint{color:#667;font-size:12.5px}.bar{display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-top:10px}
select,input[type=search],input[type=number]{font:inherit;border:1px solid #cfd3e3;border-radius:8px;padding:6px 8px;background:#fff;color:inherit}
input[type=number]{width:110px;text-align:right}.tw{overflow:auto;margin-top:10px;max-height:70vh}table{border-collapse:collapse;width:100%}
th,td{padding:7px 9px;border-bottom:1px solid #eef0f5;text-align:right;white-space:nowrap}th{position:sticky;top:0;background:#fafbfe;font-size:12px;color:#556;text-transform:uppercase;letter-spacing:.03em;cursor:default}
td.t,th.t{text-align:left}td.w{white-space:normal;min-width:240px}tr.head td{font-weight:700;background:#fafbfe;color:#334}tr.sub td:first-child{padding-left:26px;color:#556}tr.note td{white-space:normal;color:#556;text-align:left}
.tiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:12px;margin-top:14px}.tile{background:#fff;border:1px solid #e3e5ee;border-radius:12px;padding:12px 14px}
.tile b{display:block;font-size:20px;color:#2B246D;margin-top:2px}.tile span{font-size:12.5px;color:#667}.tile small{display:block;color:#889;margin-top:2px}
.tabs{display:flex;gap:8px;flex-wrap:wrap;margin-top:14px}.tabs button{border:1px solid #cfd3e3;background:#fff;border-radius:999px;padding:6px 14px;font:inherit;font-weight:600;color:#445;cursor:pointer}.tabs button.on{background:#2B246D;color:#fff;border-color:#2B246D}
.ok{color:#137333}.bad{color:#b42318}.pill{display:inline-block;border-radius:999px;padding:1px 8px;font-size:12px;background:#eef0f5;color:#445}.pill.miss{background:#fdecea;color:#b42318}.muted{color:#889}
@media(max-width:700px){main{padding:12px}th,td{padding:6px 7px}}`;

const shell = (title: string, label: string, logo: string | null, back: string, body: string) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${esc(label)} ${esc(title)}</title><style>${STYLE}</style></head><body>
<header>${logo ? `<img src="${esc(logo)}" alt="${esc(label)}">` : ''}<h1>${esc(label)} · ${esc(title)}</h1>${back}</header><main>${body}</main></body></html>`;
const link = (href: string, text: string) => `<a class="btn" href="${esc(href)}">${esc(text)}</a>`;

const PRICES_JS = String.raw`(function(){
var rows=DATA.rows,$=function(id){return document.getElementById(id);},shown=[];
function inr(x){return x==null||x===''?'':'\u20B9'+Number(x).toLocaleString('en-IN',{maximumFractionDigits:2});}
function num(x){return x==null?'':Number(x).toLocaleString('en-IN');}
function has(r){return r.filePrice||r.enteredPrice;}
var plats=[];rows.forEach(function(r){if(plats.indexOf(r.platform)<0)plats.push(r.platform);r.p=r.enteredPrice==null?'':String(r.enteredPrice);r.c=r.cogs==null?'':String(r.cogs);r.p0=r.p;r.c0=r.c;});
plats.forEach(function(p){var o=document.createElement('option');o.value=p;o.textContent=p;$('plat').appendChild(o);});
var used=plats.filter(function(p){return rows.some(function(r){return r.platform===p&&r.filePrice;})&&rows.some(function(r){return r.platform===p&&!r.filePrice;});})[0];
if(DATA.platform&&plats.indexOf(DATA.platform)>=0)$('plat').value=DATA.platform;else if(used)$('plat').value=used;
$('miss').checked=rows.some(function(r){return !has(r)&&(!$('plat').value||r.platform===$('plat').value);});
function changed(){return rows.filter(function(r){return r.p!==r.p0||r.c!==r.c0;});}
function status(){var n=changed().length;$('save').disabled=!n;$('save').textContent=n?'Save '+n+' change'+(n===1?'':'s'):'Save';}
function td(tr,txt,cls){var d=document.createElement('td');if(cls)d.className=cls;d.textContent=txt;tr.appendChild(d);return d;}
function box(r,k){var i=document.createElement('input');i.type='number';i.min='0';i.step='0.01';i.value=r[k];i.placeholder='\u20B9';i.setAttribute('aria-label',(k==='p'?'Invoice price for ':'Cost for ')+r.product);i.oninput=function(){r[k]=i.value.trim();status();};return i;}
function draw(){var p=$('plat').value,q=$('q').value.trim().toLowerCase(),m=$('miss').checked,tb=$('rows');tb.textContent='';
 shown=rows.filter(function(r){return(!p||r.platform===p)&&(!m||!r.filePrice)&&(!q||(r.product+' '+r.sku+' '+r.code).toLowerCase().indexOf(q)>=0);});
 shown.forEach(function(r){var tr=document.createElement('tr');var a=td(tr,'','t w');var b=document.createElement('div');b.textContent=r.product;a.appendChild(b);var s=document.createElement('div');s.className='muted';s.textContent=r.sku+(r.code&&r.code!==r.sku&&r.code.length<20?' \u00B7 '+r.code:'');a.appendChild(s);
  td(tr,r.platform,'t');td(tr,inr(r.mrp));td(tr,num(r.units));
  var c=td(tr,'');if(r.filePrice){c.textContent=inr(r.filePrice)+' ';var g=document.createElement('span');g.className='pill';g.textContent='from invoices';c.appendChild(g);}else c.appendChild(box(r,'p'));
  td(tr,'').appendChild(box(r,'c'));td(tr,r.by?r.by+(r.at?' \u00B7 '+String(r.at).slice(0,10):''):'','t');tb.appendChild(tr);});
 var left=rows.filter(function(r){return !has(r)&&(!p||r.platform===p);}).length;
 $('count').innerHTML='';$('count').textContent=shown.length+' product'+(shown.length===1?'':'s')+' shown \u00B7 ';var k=document.createElement('span');k.className='pill'+(left?' miss':'');k.textContent=left?left+' without an invoice price':'every product has an invoice price';$('count').appendChild(k);
 $('none').style.display=shown.length?'none':'';status();}
['plat','q','miss'].forEach(function(id){$(id).oninput=draw;$(id).onchange=draw;});
function say(t,bad){$('msg').textContent=t;$('msg').className=bad?'bad':'ok';}
$('save').onclick=function(){var ch=changed();if(!ch.length)return;
 var items=ch.map(function(r){var o={platform:r.platform,sku:r.sku};if(r.p!==r.p0)o.invoicePrice=r.p===''?null:Number(r.p);if(r.c!==r.c0)o.cogs=r.c===''?null:Number(r.c);return o;});
 $('save').disabled=true;say('Saving\u2026');
 fetch(DATA.api,{method:'POST',headers:{'Content-Type':'application/json'},credentials:'same-origin',body:JSON.stringify({items:items})}).then(function(res){return res.json().then(function(j){return{ok:res.ok,j:j};});}).then(function(x){
  if(!x.ok){say(x.j&&x.j.error||'Could not save. Try again.',true);status();return;}
  ch.forEach(function(r){r.p0=r.p;r.c0=r.c;r.enteredPrice=r.p===''?null:Number(r.p);r.by=DATA.me;r.at=new Date().toISOString();});draw();say('Saved '+x.j.saved+' line'+(x.j.saved===1?'':'s')+'. The dashboard uses the new prices within 15 minutes.');
 }).catch(function(){say('Could not save. Check the connection and try again.',true);status();});};
function q(v){v=String(v==null?'':v);return /[",\n]/.test(v)?'"'+v.replace(/"/g,'""')+'"':v;}
$('tmpl').onclick=function(){var L=[['Platform','Product ID','Product','MRP','Invoice price (per unit)','COGS (per unit)']];shown.forEach(function(r){L.push([r.platform,r.sku,r.product,r.mrp==null?'':r.mrp,r.filePrice||r.p,r.c]);});
 var a=document.createElement('a');a.href=URL.createObjectURL(new Blob(['\uFEFF'+L.map(function(l){return l.map(q).join(',');}).join('\r\n')],{type:'text/csv'}));a.download=DATA.file;a.click();};
function parse(t){var out=[],row=[],v='',inq=false;for(var i=0;i<t.length;i++){var c=t[i];if(inq){if(c==='"'){if(t[i+1]==='"'){v+='"';i++;}else inq=false;}else v+=c;}else if(c==='"')inq=true;else if(c===','||c==='\t'){row.push(v);v='';}else if(c==='\n'||c==='\r'){if(c==='\r'&&t[i+1]==='\n')i++;row.push(v);v='';out.push(row);row=[];}else v+=c;}
 if(v!==''||row.length){row.push(v);out.push(row);}return out;}
function amt(s){s=String(s||'').replace(/[\u20B9,\s]|rs\.?/gi,'');if(s==='')return null;var n=Number(s);return isFinite(n)&&n>0?String(Math.round(n*100)/100):null;}
$('file').onchange=function(){var f=$('file').files[0];if(!f)return;var rd=new FileReader();rd.onload=function(){
 var L=parse(String(rd.result).replace(/^\uFEFF/,'')),h=(L[0]||[]).map(function(x){return String(x).trim().toLowerCase();});
 var ci=function(t){for(var i=0;i<h.length;i++)if(t(h[i]))return i;return -1;},iId=ci(function(x){return x==='product id'||x==='ean'||x==='item id'||x==='sku'||x==='sku code'||x==='upc / ean';}),iP=ci(function(x){return x.indexOf('invoice')>=0;}),iC=ci(function(x){return x.indexOf('cogs')===0||x.indexOf('cost')===0;}),iPl=ci(function(x){return x==='platform';});
 if(iId<0||(iP<0&&iC<0)){say('This file needs a "Product ID" column and an "Invoice price" or "COGS" column. Use "Download this list" for the layout.',true);$('file').value='';return;}
 var by={};rows.forEach(function(r){(by[String(r.sku).toLowerCase()]=by[String(r.sku).toLowerCase()]||[]).push(r);if(r.code)(by[String(r.code).toLowerCase()]=by[String(r.code).toLowerCase()]||[]).push(r);});
 var hit=0,miss=0,fixed=0;L.slice(1).forEach(function(l){var id=String(l[iId]||'').trim().replace(/\.0+$/,'').toLowerCase();if(!id)return;var pl=iPl>=0?String(l[iPl]||'').trim().toLowerCase():'';
  var m=(by[id]||[]).filter(function(r){return !pl||r.platform.toLowerCase()===pl;});if(!m.length){miss++;return;}
  m.forEach(function(r){var p=iP>=0?amt(l[iP]):null,c=iC>=0?amt(l[iC]):null,did=false;if(p!=null){if(r.filePrice)fixed++;else{r.p=p;did=true;}}if(c!=null){r.c=c;did=true;}if(did)hit++;});});
 $('miss').checked=false;draw();say('Filled '+hit+' product'+(hit===1?'':'s')+' from the file'+(miss?'; '+miss+' line'+(miss===1?'':'s')+' did not match a product':'')+(fixed?'; '+fixed+' already have a price from the invoices and were left':'')+'. Check them, then press Save.',!hit);$('file').value='';};rd.readAsText(f);};
window.onbeforeunload=function(){return changed().length?'You have prices that are not saved.':undefined;};
draw();})();`;

/** "Prices and costs": the products of each platform's price master, with boxes for what is missing. */
export function pricesPage(o: { label: string; logo: string | null; rows: PriceRow[]; api: string; back: string; reco: string; me: string; platform?: string }): string {
  const body = `<div class="card"><h2>Invoice price and cost per product</h2>
<div class="hint">Invoice price: what ${esc(o.label)} invoices the platform for one unit, with GST. Prices taken from the invoices cannot be changed here; fill the ones that are missing. COGS: your cost of one unit, optional, kept for the profit and break-even workings.</div>
<div class="bar"><select id="plat" aria-label="Platform"><option value="">All platforms</option></select><input type="search" id="q" placeholder="Search product, EAN or code" aria-label="Search"><label><input type="checkbox" id="miss"> Only products without a price from invoices</label></div>
<div class="bar"><button class="btn pri" id="save" disabled>Save</button><label class="btn" style="cursor:pointer">Upload a CSV file<input type="file" id="file" accept=".csv,text/csv" hidden></label><button class="btn" id="tmpl">Download this list</button><span id="msg" role="status"></span></div>
<div class="hint" id="count" style="margin-top:10px"></div>
<div class="tw"><table><thead><tr><th class="t">Product</th><th class="t">Platform</th><th>MRP</th><th>Units sold</th><th>Invoice price (per unit)</th><th>COGS (per unit)</th><th class="t">Entered by</th></tr></thead><tbody id="rows"></tbody></table><p id="none" class="hint" style="display:none;padding:14px 4px">Nothing to show with these filters.</p></div></div>
<script>var DATA=${data({ rows: o.rows, api: o.api, me: o.me, platform: o.platform ?? '', file: `${o.label.replace(/\W+/g, '_')}_prices.csv` })};</script><script>${PRICES_JS}</script>`;
  return shell('Prices and costs', o.label, o.logo, link(o.reco, 'Account reconciliation') + link(o.back, 'Back to the dashboard'), body);
}

const RECO_JS = String.raw`(function(){
var R=DATA.recos,$=function(id){return document.getElementById(id);},cur=0,PAGE=100;
function f(v,h){if(v==null)return '';if(typeof v!=='number')return String(v);if(/rate|fill|%/i.test(h||'')&&Math.abs(v)<=5)return (v*100).toFixed(1)+'%';var a=Math.abs(v);return (a>=100&&v%1!==0?Math.round(v):v).toLocaleString('en-IN',{maximumFractionDigits:2});}
function el(t,c,x){var e=document.createElement(t);if(c)e.className=c;if(x!=null)e.textContent=x;return e;}
function q(v){v=String(v==null?'':v);return /[",\n]/.test(v)?'"'+v.replace(/"/g,'""')+'"':v;}
function tableOf(T,box){var st={q:'',f:'',sort:T.sort,desc:true,n:PAGE};
 var bar=el('div','bar'),s=el('input');s.type='search';s.placeholder='Search';s.setAttribute('aria-label','Search '+T.title);bar.appendChild(s);
 var sel=null;if(T.filter>=0){sel=el('select');sel.setAttribute('aria-label',T.head[T.filter]);var c={};T.rows.forEach(function(r){var k=r[T.filter]==null?'':String(r[T.filter]);c[k]=(c[k]||0)+1;});var ks=Object.keys(c).filter(function(k){return k;});
  if(ks.length>1&&ks.length<=40){sel.appendChild(new Option('All ('+T.rows.length+')',''));ks.sort(function(a,b){return c[b]-c[a];}).forEach(function(k){sel.appendChild(new Option(k+' ('+c[k]+')',k));});bar.appendChild(sel);}else sel=null;}
 var dl=el('button','btn','Download CSV');bar.appendChild(dl);var cnt=el('span','hint');bar.appendChild(cnt);box.appendChild(bar);
 var tw=el('div','tw'),tb=el('table'),th=el('thead'),hr=el('tr'),body=el('tbody');T.show.forEach(function(i){var h=el('th','',T.head[i]);h.style.cursor='pointer';h.onclick=function(){if(st.sort===i)st.desc=!st.desc;else{st.sort=i;st.desc=true;}draw();};hr.appendChild(h);});th.appendChild(hr);tb.appendChild(th);tb.appendChild(body);tw.appendChild(tb);box.appendChild(tw);
 var more=el('button','btn','Show more');more.style.marginTop='10px';box.appendChild(more);var rows=[];
 function draw(){var qq=st.q.toLowerCase();rows=T.rows.filter(function(r){return(!st.f||String(r[T.filter])===st.f)&&(!qq||r.join(' ').toLowerCase().indexOf(qq)>=0);});
  if(st.sort>=0)rows.sort(function(a,b){var x=a[st.sort],y=b[st.sort],d=x==null?(y==null?0:1):y==null?-1:typeof x==='number'&&typeof y==='number'?(st.desc?y-x:x-y):(st.desc?-1:1)*String(x).localeCompare(String(y));return d;});
  body.textContent='';rows.slice(0,st.n).forEach(function(r){var tr=el('tr');T.show.forEach(function(i){var v=r[i],d=el('td',typeof v==='number'?'':'t',f(v,T.head[i]));if(typeof v==='string'&&v.length>46){d.className='t w';}tr.appendChild(d);});body.appendChild(tr);});
  [].forEach.call(hr.children,function(h,k){var i=T.show[k];h.textContent=T.head[i]+(st.sort===i?(st.desc?' \u25BC':' \u25B2'):'');h.className=T.rows.length&&typeof(T.rows.find(function(r){return r[i]!=null;})||[])[i]==='number'?'':'t';});
  cnt.textContent=rows.length+' of '+T.rows.length+' line'+(T.rows.length===1?'':'s');more.style.display=rows.length>st.n?'':'none';more.textContent='Show more ('+(rows.length-st.n)+' left)';}
 s.oninput=function(){st.q=s.value.trim();st.n=PAGE;draw();};if(sel)sel.onchange=function(){st.f=sel.value;st.n=PAGE;draw();};more.onclick=function(){st.n+=PAGE*3;draw();};
 dl.onclick=function(){var L=[T.head].concat(rows),a=document.createElement('a');a.href=URL.createObjectURL(new Blob(['\uFEFF'+L.map(function(l){return l.map(q).join(',');}).join('\r\n')],{type:'text/csv'}));a.download=(DATA.brand+'_'+R[cur].platform+'_'+T.key+'_reco.csv').replace(/\s+/g,'_');a.click();};
 draw();}
function show(i){cur=i;var r=R[i],m=$('reco');m.textContent='';[].forEach.call($('tabs').children,function(b,k){b.className=k===i?'on':'';});
 var top=el('div','card');top.appendChild(el('h2','',r.title));if(r.about)top.appendChild(el('div','hint',r.about));top.appendChild(el('div','hint','From the file '+r.file+', saved '+String(r.saved).slice(0,10)+'. Amounts are in rupees; the figures are the file\u2019s own.'));m.appendChild(top);
 if(r.tiles.length){var g=el('div','tiles');r.tiles.forEach(function(t){var d=el('div','tile');d.appendChild(el('span','',t.label));d.appendChild(el('b','','\u20B9'+Math.round(t.value).toLocaleString('en-IN')));if(t.note)d.appendChild(el('small','',t.note));g.appendChild(d);});m.appendChild(g);}
 r.sections.forEach(function(s){var c=el('div','card');c.appendChild(el('h2','',s.title.replace(/^\d+\.\s*/,'')));var tw=el('div','tw'),tb=el('table'),b=el('tbody'),w=0,hd=[];s.rows.forEach(function(x){if(x.kind!=='note')w=Math.max(w,x.cells.length);});
  s.rows.forEach(function(x){var tr=el('tr',x.kind==='row'?'':x.kind);if(x.kind==='head')hd=x.cells;if(x.kind==='note'){var d=el('td','t',x.cells[0]);d.colSpan=w||1;tr.appendChild(d);}else for(var k=0;k<w;k++){var v=x.cells[k];tr.appendChild(el('td',typeof v==='number'?'':'t'+(k===0||typeof v==='string'&&v.length>40?' w':''),f(v,typeof hd[k]==='string'?hd[k]:'')));}b.appendChild(tr);});
  tb.appendChild(b);tw.style.maxHeight='none';tw.appendChild(tb);c.appendChild(tw);m.appendChild(c);});
 r.tables.forEach(function(T){var c=el('div','card');c.appendChild(el('h2','',T.title));c.appendChild(el('div','hint',T.hint));tableOf(T,c);m.appendChild(c);});
 if(r.notes.length){var c=el('div','card');c.appendChild(el('h2','','How this was put together'));var tw=el('div','tw'),tb=el('table'),b=el('tbody');r.notes.forEach(function(n){var tr=el('tr');tr.appendChild(el('td','t',n[0]));var d=el('td','t w',n[1]);tr.appendChild(d);b.appendChild(tr);});tb.appendChild(b);tw.style.maxHeight='none';tw.appendChild(tb);c.appendChild(tw);m.appendChild(c);}}
R.forEach(function(r,i){var b=el('button','',r.platform);b.onclick=function(){show(i);};$('tabs').appendChild(b);});
if(R.length)show(0);})();`;

/** "Account reconciliation": one tab per platform that has a reconciliation workbook. */
export function recoPage(o: { label: string; logo: string | null; recos: Reco[]; back: string; prices?: string; backLabel?: string }): string {
  const body = o.recos.length
    ? `<div class="hint" style="margin-top:4px">Against each PO: the invoice raised, the GRN and the payment received, with deductions and what is still open. A platform shows here once its reconciliation file is in the brand's "Account Reco" folder on Drive.</div><div class="tabs" id="tabs"></div><div id="reco"></div>
<script>var DATA=${data({ brand: o.label, recos: o.recos })};</script><script>${RECO_JS}</script>`
    : `<div class="card"><h2>No reconciliation yet</h2><div class="hint">A platform shows here once its file, named like "Brand_Platform_Account_Reco_Oct-Dec-2026.xlsx", is in the brand's "Account Reco" folder on Drive.</div></div>`;
  return shell('Account reconciliation', o.label, o.logo, (o.prices ? link(o.prices, 'Prices and costs') : '') + link(o.back, o.backLabel ?? 'Back to the dashboard'), body);
}

/** The dashboard with its two side pages one click away: a small bar at the bottom left (Beebi sits at the bottom right). */
export function withBrandLinks(html: string, links: { label: string; href: string }[]): string {
  const bar = `<div style="position:fixed;left:14px;bottom:14px;z-index:50;display:flex;gap:8px;flex-wrap:wrap;font:600 13px system-ui,sans-serif" data-brand-links>${links.map((l) => `<a href="${esc(l.href)}" style="background:#fff;color:#2B246D;border:1px solid #cfd3e3;border-radius:999px;padding:7px 13px;text-decoration:none;box-shadow:0 2px 8px rgba(20,20,60,.12)">${esc(l.label)}</a>`).join('')}</div>`;
  const at = html.lastIndexOf('</body>');
  return at < 0 ? html + bar : html.slice(0, at) + bar + html.slice(at);
}
