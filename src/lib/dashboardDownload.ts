/**
 * A "Download" button added to every full dashboard Desk serves (client portal and staff). It offers:
 *  - the engine's own workbooks for that dashboard, when it saves any on Drive (Double Horse Noon: two Excel files);
 *  - every table on the page as one Excel file (one sheet per table), as the page shows it with its filters applied;
 *  - the page as a PDF, through the browser's print dialog.
 * Pure: it only rewrites the page's HTML. The Excel writer (SheetJS) is fetched from cdnjs when first clicked; the
 * dashboards already load their chart code from the same CDN.
 */
export interface DownloadFile { label: string; href: string }

const SHEETJS = 'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** A file name from the dashboard's title and today's date: "Double Horse Noon 2026-12-14". */
export function downloadName(title: string, day = new Date()): string {
  const clean = title.replace(/[^\p{L}\p{N} &()-]+/gu, ' ').replace(/\s+/g, ' ').trim() || 'Dashboard';
  return `${clean} ${day.toISOString().slice(0, 10)}`;
}

/** Sheet names for the tables: Excel allows 31 characters, no []:*?/\ and no two the same. */
export function sheetNames(raw: string[]): string[] {
  const used = new Set<string>();
  return raw.map((r, i) => {
    const base = (r.replace(/[[\]:*?/\\]+/g, ' ').replace(/\s+/g, ' ').trim() || `Table ${i + 1}`).slice(0, 31);
    let name = base, n = 2;
    while (used.has(name.toLowerCase())) { const tail = ` (${n++})`; name = base.slice(0, 31 - tail.length) + tail; }
    used.add(name.toLowerCase());
    return name;
  });
}

export function withDownloads(html: string, files: DownloadFile[], title: string): string {
  const items = [
    ...files.map((f) => `<a class="bbdl-i" href="${esc(f.href)}" download>${esc(f.label)}</a>`),
    `<button type="button" class="bbdl-i" data-bbdl="xlsx">All tables on this page (Excel)</button>`,
    `<button type="button" class="bbdl-i" data-bbdl="pdf">Save as PDF</button>`,
  ].join('');
  const block = `
<style>
#bbdl{position:fixed;right:18px;bottom:18px;z-index:2147483000;font:500 14px/1.3 system-ui,-apple-system,Segoe UI,sans-serif}
#bbdl>button{display:flex;align-items:center;gap:6px;border:0;border-radius:999px;padding:10px 16px;background:#2B246D;color:#fff;cursor:pointer;box-shadow:0 6px 20px rgba(0,0,0,.22)}
#bbdl>button:hover{background:#3a3290}
#bbdl .bbdl-m{position:absolute;right:0;bottom:48px;min-width:260px;background:#fff;color:#1f2937;border:1px solid #e5e7eb;border-radius:12px;box-shadow:0 12px 32px rgba(0,0,0,.18);padding:6px;display:none}
#bbdl.open .bbdl-m{display:block}
#bbdl .bbdl-i{display:block;width:100%;text-align:left;border:0;background:none;padding:9px 12px;border-radius:8px;color:inherit;text-decoration:none;font:inherit;cursor:pointer}
#bbdl .bbdl-i:hover{background:#f3f2fb;color:#2B246D}
#bbdl .bbdl-s{padding:6px 12px 2px;font-size:12px;color:#6b7280}
@media print{#bbdl{display:none!important}}
</style>
<div id="bbdl"><div class="bbdl-m" role="menu">${items}<div class="bbdl-s" hidden></div></div><button type="button" aria-haspopup="menu">&#8681; Download</button></div>
<script>
(function(){
  var box=document.getElementById('bbdl'),say=box.querySelector('.bbdl-s');
  var NAME=${JSON.stringify(downloadName(title))},SHEETJS=${JSON.stringify(SHEETJS)};
  box.lastElementChild.onclick=function(e){e.stopPropagation();box.classList.toggle('open');};
  document.addEventListener('click',function(e){if(!box.contains(e.target))box.classList.remove('open');});
  function note(t){say.hidden=!t;say.textContent=t||'';}
  function lib(){return window.XLSX?Promise.resolve(window.XLSX):new Promise(function(ok,no){var s=document.createElement('script');s.src=SHEETJS;s.onload=function(){ok(window.XLSX)};s.onerror=no;document.head.appendChild(s);});}
  function label(t){var el=t;for(var i=0;i<8&&el;i++){var p=el.previousElementSibling;while(p){if(/^H[1-4]$/.test(p.tagName)&&p.textContent.trim())return p.textContent.trim();var h=p.querySelector&&p.querySelector('h1,h2,h3,h4');if(h&&h.textContent.trim())return h.textContent.trim();p=p.previousElementSibling;}el=el.parentElement;}return t.id||'';}
  function names(raw){var used={};return raw.map(function(r,i){var b=(r.replace(/[\\[\\]:*?\\/\\\\]+/g,' ').replace(/\\s+/g,' ').trim()||('Table '+(i+1))).slice(0,31),n=b,k=2;while(used[n.toLowerCase()]){var t=' ('+(k++)+')';n=b.slice(0,31-t.length)+t;}used[n.toLowerCase()]=1;return n;});}
  box.querySelector('[data-bbdl=pdf]').onclick=function(){box.classList.remove('open');setTimeout(function(){window.print();},50);};
  box.querySelector('[data-bbdl=xlsx]').onclick=function(){
    var tables=[].slice.call(document.querySelectorAll('table')).filter(function(t){return t.rows.length>1&&!box.contains(t);});
    if(!tables.length){note('There are no tables on this page.');return;}
    note('Preparing the Excel file…');
    lib().then(function(X){
      var wb=X.utils.book_new(),sn=names(tables.map(label));
      tables.forEach(function(t,i){X.utils.book_append_sheet(wb,X.utils.table_to_sheet(t,{raw:false,display:false}),sn[i]);});
      X.writeFile(wb,NAME+'.xlsx');note('');box.classList.remove('open');
    }).catch(function(){note('Could not load the Excel writer. Check the internet connection and try again.');});
  };
})();
</script>
`;
  const at = html.lastIndexOf('</body>');
  return at === -1 ? html + block : html.slice(0, at) + block + html.slice(at);
}
