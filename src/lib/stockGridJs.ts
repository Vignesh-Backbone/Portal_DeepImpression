/**
 * The browser code of "Stock by product and location" on a quick-commerce dashboard (Vineeth, 1 Jan 2027: "we need a
 * better layout for SKU wise stock level at dark stores"). A grid per platform, a product a line and a location a
 * column, coloured by what needs doing; and the same lines as a list that sorts. A location is what the platform's
 * stock file reports: a Blinkit feeder warehouse with its dark stores, a Zepto city. Runs inside withQuickCommerce's
 * script, which gives it the page's own helpers (n, num, table, csv, dfull, META).
 */
export const STOCK_GRID_JS = String.raw`
var SF={view:'grid',status:'all',q:''},SFL={out:'Out of stock',low:'Low: under 7 days',wh:'In warehouse only',idle:'No sales in 30 days',ok:'Healthy',none:'Not stocked'},
 SFC={out:['#fde3e1','#a1211d'],low:['#fff0d1','#8a5a00'],wh:['#e4ecff','#1f4fb3'],idle:['#eceaf3','#56527f'],ok:['#dcf5e6','#12623a']},SFdraw=null;
function sfEsc(v){return String(v==null?'':v).replace(/[&<>"]/g,function(c){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c];});}
function stockCard(){return '<div class="card c6" style="grid-column:1/-1"><div class="chead"><div><h3>Stock by product and location</h3><div class="hint" id="tFeedHint"></div></div><button class="btn" id="csvFeed">Download CSV</button></div>'
 +'<div id="sfTiles" style="display:flex;flex-wrap:wrap;gap:8px;margin:10px 0"></div>'
 +'<div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-bottom:8px"><span id="sfView" style="display:inline-flex;gap:4px"></span><span id="sfChips" style="display:flex;flex-wrap:wrap;gap:6px"></span>'
 +'<input id="sfQ" type="search" placeholder="Search location" aria-label="Search location" style="font:inherit;border:1px solid var(--line);border-radius:8px;padding:5px 9px;background:var(--surface);color:inherit;min-width:170px"></div>'
 +'<div id="sfGrid"></div><div class="tw" id="sfList" style="display:none"><table id="tFeed"></table></div><div class="hint" id="sfKey" style="margin-top:8px;white-space:normal"></div></div>';}
function sfBind(){var q=document.getElementById('sfQ');if(!q||q.dataset.on)return;q.dataset.on='1';
 q.oninput=function(){SF.q=q.value.trim().toLowerCase();if(SFdraw)SFdraw();};
 document.getElementById('sfChips').onclick=function(ev){var b=ev.target.closest('button[data-st]');if(b){SF.status=b.dataset.st;if(SFdraw)SFdraw();}};
 document.getElementById('sfView').onclick=function(ev){var b=ev.target.closest('button[data-v]');if(b){SF.view=b.dataset.v;if(SFdraw)SFdraw();}};}
function drawStock(feed,ok){sfBind();
 var MON=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
 var utc=function(d){var m=/^(\d{4})-(\d{2})-(\d{2})/.exec(d);return m?Date.UTC(+m[1],+m[2]-1,+m[3]):NaN;},addD=function(d,k){var t=utc(d);return isNaN(t)?'':new Date(t+k*864e5).toISOString().slice(0,10);},gap=function(a,b){return Math.round((utc(b)-utc(a))/864e5);},sd2=function(d){var m=/^(\d{4})-(\d{2})-(\d{2})/.exec(d);return m?(+m[3])+' '+MON[+m[2]-1]:'';};
 var today=new Date(Date.now()+19800000).toISOString().slice(0,10),aged=feed.some(function(r){return r.received||r.shelf_days;}),all=[];
 feed.filter(ok).forEach(function(r){var a=n(r.backend),f=n(r.frontend),w=String(r.warehouse),c=w.replace(/\s+[A-Za-z]{0,2}\d+$/,'')||w,s=r.sold30==null||r.sold30===''?null:n(r.sold30);
  var rc=r.received?String(r.received).slice(0,10):'',sd=n(r.shelf_days),ex=rc&&sd?addD(rc,sd):'',left=ex?gap(today,ex):null,tot=a+f,cover=s>0?Math.round(tot/(s/30)):null;
  var st=!tot?(s===0?'none':'out'):!f?'wh':cover!=null&&cover<7?'low':s===0?'idle':'ok';
  all.push({key:r.portal+'|'+r.sku,product:r.product,portal:r.portal,warehouse:w,lk:r.portal+'|'+w,city:c,backend:a,frontend:f,total:tot,sold30:s,cover:cover,st:st,status:SFL[st],received:rc,shelf_days:sd||'',est_expiry:tot>0?ex:'',days_left:tot>0&&left!=null?left:'',left:tot>0?left:null,ex:tot>0?ex:''});});
 var L=SF.q?all.filter(function(x){return (x.warehouse+' '+x.city).toLowerCase().indexOf(SF.q)>=0;}):all;
 var cnt={out:0,low:0,wh:0,idle:0,ok:0,none:0},tf=0,tb=0,locs={},live={},prods={},sold=false,back=false;
 L.forEach(function(x){cnt[x.st]++;tf+=x.frontend;tb+=x.backend;locs[x.lk]=1;if(x.frontend>0)live[x.lk]=1;prods[x.key]=1;if(x.sold30!=null)sold=true;if(x.backend>0)back=true;});
 if(!cnt[SF.status]&&SF.status!=='all')SF.status='all';
 var tile=function(label,val,col){return '<div style="border:1px solid var(--line);border-radius:10px;padding:8px 12px;min-width:120px"><div style="font-size:12px;color:var(--text-3)">'+label+'</div><div style="font-size:18px;font-weight:700'+(col?';color:'+col:'')+'">'+val+'</div></div>';};
 var nl=Object.keys(locs).length;
 document.getElementById('sfTiles').innerHTML=tile('Units in dark stores',num(tf))+(back?tile('Units at feeder warehouses',num(tb)):'')+tile('Locations with stock',num(Object.keys(live).length)+' of '+num(nl))
  +tile('Out of stock',num(cnt.out),cnt.out?'#a1211d':'')+(sold?tile('Low: under 7 days',num(cnt.low),cnt.low?'#8a5a00':''):'')+(back?tile('In warehouse only',num(cnt.wh),cnt.wh?'#1f4fb3':''):'')+(sold?tile('No sales in 30 days',num(cnt.idle)):'');
 var vb=function(v,t){var on=SF.view===v;return '<button class="btn'+(on?' primary':'')+'" data-v="'+v+'" aria-pressed="'+on+'">'+t+'</button>';};
 document.getElementById('sfView').innerHTML=vb('grid','Grid')+vb('list','List');
 document.getElementById('sfChips').innerHTML=['all','out','low','wh','idle','ok'].filter(function(k){return k==='all'||cnt[k];}).map(function(k){var on=SF.status===k,c=SFC[k]||['var(--surface-2)','inherit'];
  return '<button data-st="'+k+'" aria-pressed="'+on+'" style="font:inherit;font-size:12px;font-weight:600;cursor:pointer;border-radius:999px;padding:4px 11px;background:'+c[0]+';color:'+c[1]+';border:2px solid '+(on?'currentColor':'transparent')+'">'+(k==='all'?'All':SFL[k]+' · '+num(cnt[k]))+'</button>';}).join('');
 var pick=SF.status==='all'?L:L.filter(function(x){return x.st===SF.status;});
 var G=document.getElementById('sfGrid'),LW=document.getElementById('sfList');G.style.display=SF.view==='grid'?'':'none';LW.style.display=SF.view==='list'?'':'none';
 var day=dfull(String(feed[0].date));
 document.getElementById('tFeedHint').textContent='Stock on '+day+' (does not follow the dates) · '+Object.keys(prods).length+' product'+(Object.keys(prods).length===1?'':'s')+' · '+nl+' location'+(nl===1?'':'s')+(SF.status!=='all'?' · showing: '+SFL[SF.status]:'');
 document.getElementById('sfKey').textContent='Each cell is the units in dark stores at that location. Red: out of stock. '+(sold?'Amber: less than 7 days of cover, on the sales of the last 30 days there. ':'')+(back?'Blue: none in dark stores, stock waiting at the feeder warehouse. ':'')+(sold?'Grey: stock but no sales in 30 days. ':'')+'Green: healthy. Blank: not stocked there.'+(aged?' Red outline: estimated expiry in 7 days or less.':'')+' A location is what the platform reports: a Blinkit feeder warehouse with its dark stores, a Zepto city.';
 var fc=[{k:'product',label:'Product',cls:'t w'},{k:'portal',label:'Platform',cls:'t'},{k:'warehouse',label:'Location',cls:'t'},{k:'city',label:'City',cls:'t'},{k:'frontend',label:'Dark stores',fmt:function(x){return num(x);}}]
  .concat(back?[{k:'backend',label:'Feeder warehouse',fmt:function(x){return num(x);}}]:[]).concat(sold?[{k:'sold30',label:'Sold in 30 days',fmt:function(x){return x==null?'\u2014':num(x);}},{k:'cover',label:'Days of cover',fmt:function(x){return x==null?'\u2014':num(x);}}]:[])
  .concat([{k:'status',label:'Status',cls:'t',html:function(r){var c=SFC[r.st]||['transparent','inherit'];return '<span style="display:inline-block;padding:2px 9px;border-radius:999px;font-size:12px;font-weight:600;background:'+c[0]+';color:'+c[1]+'">'+sfEsc(r.status)+'</span>';}}]).concat(aged?[{k:'received',label:'Last received (GRN)',cls:'t'},{k:'shelf_days',label:'Days from GRN to expiry'},{k:'est_expiry',label:'Estimated expiry',cls:'t'},{k:'days_left',label:'Days left'}]:[]);
 var shown=pick.filter(function(x){return SF.status!=='all'||x.st!=='none';});
 document.getElementById('csvFeed').onclick=function(){csv((META.brand||'brand').replace(/\s+/g,'_')+'_stock_by_product_and_location_'+feed[0].date+'.csv',fc,shown.slice().sort(function(x,y){return String(x.product).localeCompare(String(y.product))||y.total-x.total;}));};
 if(SF.view==='list'){table('tFeed',fc,shown,{sort:'frontend'});return;}
 // a product's own figures count every location, whatever the filter shows
 var PT={};L.forEach(function(x){var p=PT[x.key]||(PT[x.key]={product:x.product,cells:{},f:0,a:0,s:0,out:0,live:0,n:0,ex:null});p.f+=x.frontend;p.a+=x.backend;p.s+=x.sold30||0;if(x.st!=='none')p.n++;if(x.st==='out')p.out++;if(x.frontend>0)p.live++;if(x.ex&&(!p.ex||x.ex<p.ex.ex))p.ex=x;});
 var by={};pick.forEach(function(x){(by[x.portal]||(by[x.portal]=[])).push(x);});
 var th='position:sticky;top:0;z-index:2;background:var(--surface-2);',html=Object.keys(by).sort().map(function(portal){var P={},C={},back=by[portal].some(function(x){return x.backend>0;}),sold=by[portal].some(function(x){return x.sold30!=null;});
  by[portal].forEach(function(x){var p=P[x.key]||(P[x.key]=PT[x.key]);p.cells[x.lk]=x;
   var c=C[x.lk]||(C[x.lk]={lk:x.lk,name:x.warehouse,total:0,out:0});c.total+=x.total;if(x.st==='out')c.out++;});
  var cols=Object.keys(C).map(function(k){return C[k];}).sort(function(x,y){return y.total-x.total||x.name.localeCompare(y.name);});
  var rows=Object.keys(P).map(function(k){return P[k];}).sort(function(x,y){return (y.f+y.a)-(x.f+x.a)||String(x.product).localeCompare(String(y.product));});
  var head='<tr><th class="t" style="'+th+'left:0;z-index:3;min-width:240px;max-width:300px;text-align:left;vertical-align:bottom">Product</th><th style="'+th+'vertical-align:bottom">Stocked in</th><th style="'+th+'vertical-align:bottom">Out of stock in</th><th style="'+th+'vertical-align:bottom">Dark stores</th>'
   +(back?'<th style="'+th+'vertical-align:bottom">Feeder</th>':'')+(sold?'<th style="'+th+'vertical-align:bottom">Sold 30 days</th><th style="'+th+'vertical-align:bottom">Days of cover</th>':'')+(aged?'<th class="t" style="'+th+'vertical-align:bottom">Earliest est. expiry</th>':'')
   +cols.map(function(c){return '<th title="'+sfEsc(c.name)+'" style="'+th+'padding:6px 2px;vertical-align:bottom;min-width:34px"><div style="writing-mode:vertical-rl;transform:rotate(180deg);white-space:nowrap;max-height:130px;overflow:hidden;text-overflow:ellipsis;font-weight:600;margin:0 auto">'+sfEsc(c.name)+'</div></th>';}).join('')+'</tr>';
  var body=rows.map(function(p){var cov=p.s>0?Math.round((p.f+p.a)/(p.s/30)):null,k=p.ex;
   return '<tr><td class="t" style="position:sticky;left:0;z-index:1;background:var(--surface);min-width:240px;max-width:300px;white-space:normal;text-align:left"><b>'+sfEsc(p.product)+'</b></td><td style="white-space:nowrap">'+p.live+' of '+p.n+'</td><td'+(p.out?' style="color:#a1211d;font-weight:700"':'')+'>'+(p.out||'\u2014')+'</td><td><b>'+num(p.f)+'</b></td>'
    +(back?'<td>'+num(p.a)+'</td>':'')+(sold?'<td>'+num(p.s)+'</td><td'+(cov!=null&&cov<7?' style="color:#8a5a00;font-weight:700"':'')+'>'+(cov==null?'\u2014':num(cov))+'</td>':'')
    +(aged?'<td class="t" style="white-space:nowrap">'+(k?'<b'+(k.left<=7?' style="color:#b42318"':'')+'>'+sd2(k.ex)+'</b> <span style="font-size:12px;opacity:.7">'+sfEsc(k.warehouse)+'</span>':'\u2014')+'</td>':'')
    +cols.map(function(c){var x=p.cells[c.lk];if(!x||x.st==='none')return '<td></td>';var col=SFC[x.st],soon=x.left!=null&&x.left<=7;
     return '<td title="'+sfEsc(x.warehouse+': '+num(x.frontend)+' in dark stores'+(back?', '+num(x.backend)+' at the feeder warehouse':'')+(x.sold30!=null?', '+num(x.sold30)+' sold in 30 days':'')+(x.cover!=null?', '+x.cover+' days of cover':'')+(x.ex?', estimated expiry '+sd2(x.ex):'')+' \u00b7 '+x.status)+'" style="text-align:center;padding:4px 3px;font-weight:600;background:'+col[0]+';color:'+col[1]+(soon?';box-shadow:inset 0 0 0 2px #d92d20':'')+'">'+num(x.frontend)+'</td>';}).join('')+'</tr>';}).join('');
  return '<div style="font-weight:700;margin:10px 0 6px">'+sfEsc(portal)+' <span style="font-weight:400;color:var(--text-3)">\u00b7 '+rows.length+' product'+(rows.length===1?'':'s')+' \u00b7 '+cols.length+' location'+(cols.length===1?'':'s')+'</span></div><div style="overflow:auto;max-height:560px;border:1px solid var(--line);border-radius:10px"><table style="border-collapse:separate;border-spacing:0;width:max-content;min-width:100%"><thead>'+head+'</thead><tbody>'+body+'</tbody></table></div>';}).join('');
 G.innerHTML=html||'<p class="hint" style="padding:12px 2px">Nothing to show with these filters.</p>';}
`;
