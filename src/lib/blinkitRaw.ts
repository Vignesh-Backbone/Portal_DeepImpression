/**
 * A brand's Blinkit reports, as saved to Google Drive each day, turned into the data tabs of the Marketplace
 * Dashboard page (see marketDashboard.ts). Used for brands with no dashboard engine of their own (Shrikrishna Sweets).
 *
 *   <Brand>_Blinkit_Sales_01-21-Dec-2026.csv     sales per product, city and day; month to date or a single day
 *   <Brand>_Blinkit_Inventory_22-Dec-2026.csv    stock per product and feeder warehouse on that day
 *
 * In the sales file `mrp` is the value of the line (units x MRP), not the price of one unit. File names are read by
 * rawFile in flipkartRaw.ts. Nothing here touches the network: the caller hands in the rows of each sheet.
 */
import type { Tabs } from '@/lib/marketDashboard';
import { KAM_HEAD, PRODUCTS_HEAD, dayOf, num, type RawFile } from '@/lib/flipkartRaw';

export const BLINKIT = 'Blinkit';
type Cells = Record<string, unknown>;
export interface BlinkitFile { file: RawFile; rows: Cells[] }
/** `sales` in the order they were saved. */
export interface BlinkitParsed { sales: BlinkitFile[]; inventory: BlinkitFile | null }

export const CITY_HEAD = ['date', 'portal', 'sku', 'city', 'units', 'revenue'];
export const FEEDER_HEAD = ['date', 'portal', 'sku', 'product', 'warehouse', 'backend', 'frontend'];

const id = (v: unknown) => String(v ?? '').trim().replace(/\.0+$/, '');
const text = (v: unknown) => String(v ?? '').trim();
const money = (v: number) => Math.round(v * 100) / 100;

interface Sale { date: string; sku: string; product: string; category: string; city: string; units: number; value: number }

/**
 * Every sale once. The files overlap (each is month to date), so a day is taken whole from the file that runs
 * furthest, and between two that end on the same day, from the one saved last. A file with no rows changes nothing.
 */
export function blinkitSales(files: BlinkitFile[]): Sale[] {
  const byDay = new Map<string, Sale[]>();
  const ordered = files.map((f, i) => ({ f, i })).sort((a, b) => a.f.file.to.localeCompare(b.f.file.to) || a.i - b.i);
  for (const { f } of ordered) {
    const mine = new Map<string, Sale[]>();
    for (const r of f.rows) {
      const date = dayOf(r.date), sku = id(r.item_id);
      if (!date || !sku) continue;
      const s = { date, sku, product: text(r.item_name) || sku, category: text(r.category) || 'Other', city: text(r.city_name) || 'Not stated', units: num(r.qty_sold), value: num(r.mrp) };
      mine.set(date, [...(mine.get(date) ?? []), s]);
    }
    if (!mine.size) continue;
    for (const d of [...byDay.keys()]) if (d >= f.file.from && d <= f.file.to) byDay.delete(d);
    for (const [d, rows] of mine) byDay.set(d, rows);
  }
  return [...byDay.keys()].sort().flatMap((d) => byDay.get(d)!);
}

/**
 * `daily` is laid over the page like a daily file; `replace` holds the product list and the city and warehouse
 * figures, which are taken whole. Stock (backend + frontend, all feeder warehouses) is put on the last day with
 * sales, so a stock file that is a day ahead of the sales file does not add an empty day to the page.
 */
export function blinkitTabs(p: BlinkitParsed): { daily: Tabs; replace: Tabs } {
  const sales = blinkitSales(p.sales);
  const lines = new Map<string, { date: string; sku: string; product: string; units: number; value: number; stock: number | null }>();
  const cities = new Map<string, unknown[]>(), products = new Map<string, { product: string; category: string }>();
  for (const s of sales) {
    const k = `${s.date}|${s.sku}`, l = lines.get(k) ?? { date: s.date, sku: s.sku, product: s.product, units: 0, value: 0, stock: null };
    l.units += s.units; l.value += s.value;
    lines.set(k, l);
    const ck = `${k}|${s.city}`, c = cities.get(ck) ?? [s.date, BLINKIT, s.sku, s.city, 0, 0];
    c[4] = (c[4] as number) + s.units; c[5] = money((c[5] as number) + s.value);
    cities.set(ck, c);
    products.set(s.sku, { product: s.product, category: s.category });
  }

  const feeders: unknown[][] = [], stock = new Map<string, number>();
  for (const r of p.inventory?.rows ?? []) {
    const sku = id(r.item_id);
    if (!sku) continue;
    const back = num(r.backend_inv_qty), front = num(r.frontend_inv_qty), name = text(r.item_name) || sku;
    stock.set(sku, (stock.get(sku) ?? 0) + back + front);
    if (!products.has(sku)) products.set(sku, { product: name, category: 'Other' });
    feeders.push([dayOf(r.created_at) || p.inventory!.file.to, BLINKIT, sku, name, text(r.backend_facility_name).replace(/\s*-\s*Feeder Warehouse$/i, '') || 'Not stated', back, front]);
  }
  const on = sales.at(-1)?.date ?? p.inventory?.file.to ?? '';
  for (const [sku, units] of stock) {
    const k = `${on}|${sku}`, l = lines.get(k) ?? { date: on, sku, product: products.get(sku)!.product, units: 0, value: 0, stock: null };
    l.stock = units;
    lines.set(k, l);
  }

  const kam = [...lines.values()].sort((a, b) => a.date.localeCompare(b.date) || a.sku.localeCompare(b.sku))
    .map((l) => [l.date, BLINKIT, l.sku, l.product, l.units, money(l.value), 0, 0, 0, l.stock]);
  const daily: Tabs = {}, replace: Tabs = {};
  if (kam.length) {
    daily.KAM_Upload = [KAM_HEAD, ...kam];
    replace.DB_Products = [PRODUCTS_HEAD, ...[...products].map(([sku, v]) => [BLINKIT, sku, '', v.product, v.category, null, 'blinkit_report'])];
  }
  if (cities.size) replace.DB_CityDaily = [CITY_HEAD, ...cities.values()];
  if (feeders.length) replace.DB_FeederStock = [FEEDER_HEAD, ...feeders];
  return { daily, replace };
}

/**
 * The page with two more tables on its first screen, "Sales by city" and "Stock by feeder warehouse". They use the
 * page's own table and filters, so dates, platform, category, product and search all apply. The page comes back
 * unchanged when it has no such figures.
 */
export function withQuickCommerce(html: string, tabs: Tabs): string {
  if (!tabs.DB_CityDaily && !tabs.DB_FeederStock) return html;
  const script = `<script>(function(){
if(typeof SNAPSHOT==='undefined'||typeof table!=='function'||typeof render!=='function')return;
var T=SNAPSHOT.tabs||{};
function objs(t){if(!t||!t.length)return[];return t.slice(1).map(function(r){var o={};t[0].forEach(function(h,i){o[h]=r[i];});return o;});}
var city=objs(T.DB_CityDaily),feed=objs(T.DB_FeederStock);
function card(id,title,csvId){return '<div class="card c6"><div class="chead"><div><h3>'+title+'</h3><div class="hint" id="'+id+'Hint"></div></div><button class="btn" id="'+csvId+'">Download CSV</button></div><div class="tw"><table id="'+id+'"></table></div></div>';}
var g=document.createElement('div');g.className='grid';g.id='qcGrid';g.style.marginTop='12px';
g.innerHTML=(city.length?card('tCity','Sales by city','csvCity'):'')+(feed.length?card('tFeed','Stock by feeder warehouse','csvFeed'):'');
var inv=document.getElementById('s-inv');if(!inv)return;
g.dataset.page='sales';if(inv.classList.contains('pg-off'))g.classList.add('pg-off');
inv.parentElement.insertBefore(g,inv);
function ok(r){var k=keyOf(r.portal,String(r.sku)),p=RAW.P.get(k);return prodOk({portal:r.portal,key:k,sku:String(r.sku),category:p?p.category:UNCAT,brand:p?p.brand:'',product:p?p.product:'',asin:''});}
function draw(){if(!RAW)return;var b=(META.brand||'brand').replace(/\\s+/g,'_');
 if(city.length){var by={},u=0,v=0;city.filter(function(r){return inRange(r)&&ok(r);}).forEach(function(r){var c=by[r.city]||(by[r.city]={city:r.city,units:0,revenue:0});c.units+=n(r.units);c.revenue+=n(r.revenue);u+=n(r.units);v+=n(r.revenue);});
  var L=Object.keys(by).map(function(k){var c=by[k];c.share=v?c.revenue/v:0;return c;});
  var cols=[{k:'city',label:'City',cls:'t'},{k:'units',label:'Units',fmt:function(x){return num(x);}},{k:'revenue',label:'Sales (MRP)',fmt:inr},{k:'share',label:'Share',fmt:function(x){return (x*100).toFixed(1)+'%';}}];
  var s=table('tCity',cols,L,{sort:'revenue',total:{units:u,revenue:v,share:v?1:0}});
  document.getElementById('tCityHint').textContent=L.length+' cit'+(L.length===1?'y':'ies')+' · selected dates and products';
  document.getElementById('csvCity').onclick=function(){csv(b+'_sales_by_city_'+F.from+'_'+F.to+'.csv',cols,s.map(function(x){return Object.assign({},x,{share:Math.round(x.share*1000)/10+'%'});}));};}
 if(feed.length){var R=feed.filter(ok),tb=0,tf=0,out=0;R=R.map(function(r){var a=n(r.backend),f=n(r.frontend);tb+=a;tf+=f;if(!(a+f))out++;return{warehouse:r.warehouse,product:r.product,backend:a,frontend:f,total:a+f};});
  var fc=[{k:'warehouse',label:'Warehouse',cls:'t'},{k:'product',label:'Product',cls:'t w'},{k:'backend',label:'Backend',fmt:function(x){return num(x);}},{k:'frontend',label:'Dark stores',fmt:function(x){return num(x);}},{k:'total',label:'Total',html:function(r){return r._tot||r.total?num(r.total):'<span class="tag b">Out of stock</span>';}}];
  var fs=table('tFeed',fc,R,{sort:'total',dir:1,total:{backend:tb,frontend:tf,total:tb+tf}});
  document.getElementById('tFeedHint').textContent='Stock on '+dfull(String(feed[0].date))+' (does not follow the dates) · '+out+' of '+R.length+' product and warehouse lines are out of stock';
  document.getElementById('csvFeed').onclick=function(){csv(b+'_stock_by_warehouse_'+feed[0].date+'.csv',fc,fs);};}
}
var r0=render;render=function(){var o=r0.apply(this,arguments);try{draw();}catch(e){console.error(e);}return o;};
try{draw();}catch(e){console.error(e);}
})();</script>`;
  const end = html.lastIndexOf('</body>');
  return end >= 0 ? html.slice(0, end) + script + html.slice(end) : html + script;
}
