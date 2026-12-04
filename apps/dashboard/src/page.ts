// Single self-contained page: no external assets, updates through /events (SSE).
export const PAGE = `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>CareerOps</title>
<style>
:root{--bg:#f5f6f8;--card:#fff;--fg:#1b1f24;--mut:#667;--bd:#dde1e6;--ok:#1a7f37;--bad:#c62828;--acc:#0b5fff}
@media(prefers-color-scheme:dark){:root{--bg:#0e1116;--card:#171b22;--fg:#e6e9ee;--mut:#98a2b3;--bd:#2a313b;--ok:#3fb950;--bad:#f85149;--acc:#6aa1ff}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--fg);font:15px/1.4 system-ui,sans-serif;padding:12px;max-width:960px;margin-inline:auto}
h1{font-size:18px;margin:4px 0}h2{font-size:14px;margin:0 0 8px;color:var(--mut);text-transform:uppercase;letter-spacing:.04em}
.card{background:var(--card);border:1px solid var(--bd);border-radius:10px;padding:12px;margin:10px 0}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(130px,1fr));gap:8px}
.k{display:flex;justify-content:space-between;gap:8px;padding:4px 0;border-bottom:1px solid var(--bd)}.k:last-child{border:0}
.pill{display:inline-block;padding:1px 8px;border-radius:99px;border:1px solid var(--bd);font-size:12px}
.ok{color:var(--ok)}.bad{color:var(--bad)}.mut{color:var(--mut);font-size:13px}
.app{padding:8px 0;border-bottom:1px solid var(--bd);cursor:pointer}.app:last-child{border:0}
pre{white-space:pre-wrap;word-break:break-word;font-size:12px;margin:6px 0 0}
</style></head><body>
<h1>CareerOps <span id="conn" class="pill">conectando</span> <form method="post" action="/logout" style="display:inline;float:right"><button class="pill" style="background:none;color:inherit;cursor:pointer">sair</button></form></h1>
<div class="card"><h2>Saúde</h2><div id="hb"></div></div>
<div class="grid"><div class="card"><h2>Funil</h2><div id="funnel"></div></div>
<div class="card"><h2>Fontes</h2><div id="src"></div></div>
<div class="card"><h2>Fila de ações</h2><div id="queue"></div></div></div>
<div class="card" id="errc" hidden><h2>Falhas</h2><div id="err"></div></div>
<div class="card"><h2>Vagas recentes</h2><div id="apps"></div></div>
<div class="card" id="detc" hidden><h2>Detalhe</h2><div id="det"></div></div>
<div class="card"><h2>Linha do tempo</h2><div id="ev"></div></div>
<script>
const $=id=>document.getElementById(id);
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const kv=o=>Object.entries(o||{}).map(([k,v])=>'<div class="k"><span>'+esc(k)+'</span><b>'+esc(v)+'</b></div>').join("")||'<span class="mut">vazio</span>';
let data,at=Date.now(),open;
function render(){
 const d=data;if(!d)return;const el=(Date.now()-at)/1000;
 $("hb").innerHTML=d.heartbeats.map(h=>{const a=Math.round(h.ageSeconds+el),s=a>300;
  return '<div class="k"><span>'+esc(h.component)+'</span><span class="'+(s?"bad":"ok")+'">'+a+' s'+(s?" (parado)":"")+'</span></div>'}).join("")||'<span class="bad">sem heartbeat</span>';
 $("funnel").innerHTML=kv(d.funnel);$("src").innerHTML=kv(d.bySource);$("queue").innerHTML=kv(d.queue);
 $("errc").hidden=!d.errors.length;
 $("err").innerHTML=d.errors.map(e=>'<div class="k"><span>'+esc(e.applicationId)+'</span><span class="bad">'+esc(e.error)+'</span></div>').join("");
 $("apps").innerHTML=d.applications.map(a=>'<div class="app" data-id="'+esc(a.id)+'"><b>'+esc(a.title)+'</b> <span class="mut">'+esc(a.company)+' · '+esc(a.source)+'</span><br>'
  +'<span class="pill">'+esc(a.status)+'</span> '+(a.score==null?"":'score '+esc(a.score)+' ')
  +(a.gaps.length?'<span class="mut">lacunas: '+esc(a.gaps.join(", "))+'</span> ':"")
  +a.artifacts.map(x=>'<span class="pill">'+esc(x.kind)+' v'+x.version+' '+esc(x.sha)+'</span>').join(" ")+'</div>').join("");
 $("ev").innerHTML=d.events.map(e=>'<div class="k"><span>'+esc(e.title)+' <span class="mut">'+esc(e.from||"-")+' → '+esc(e.to)+' ('+esc(e.actor)+')</span></span><span class="mut">'+esc(e.at.slice(5,19).replace("T"," "))+'</span></div>').join("");
}
async function showDetail(id){
 open=id;const r=await fetch("/api/applications/"+encodeURIComponent(id));if(!r.ok)return;const a=await r.json();
 $("detc").hidden=false;
 $("det").innerHTML='<b>'+esc(a.title)+'</b> <span class="mut">'+esc(a.company)+'</span><br><span class="pill">'+esc(a.status)+'</span> score '+esc(a.score)
  +'<pre>'+esc(a.criteria.map(c=>c.name+" "+c.value+" (peso "+c.weight+"): "+c.justification).join("\\n"))+'</pre>'
  +'<h2>Aprovações</h2>'+(a.approvals.map(p=>'<div class="k"><span>'+esc(p.status)+'</span><span class="mut">expira '+esc(p.expiresAt)+'</span></div>').join("")||'<span class="mut">nenhuma</span>')
  +'<h2>Ações</h2>'+(a.actions.map(p=>'<div class="k"><span>'+esc(p.status)+(p.dryRun?" (dry-run)":"")+' → '+esc(p.destination)+'</span><span class="bad">'+esc(p.error||"")+'</span></div>').join("")||'<span class="mut">nenhuma</span>')
  +'<h2>Artefatos</h2>'+(a.artifacts.map(p=>'<div class="k"><span>'+esc(p.kind)+' v'+p.version+'</span><span class="mut">'+esc(p.sha)+' '+esc(p.createdAt)+'</span></div>').join("")||'<span class="mut">nenhum</span>');
}
$("apps").onclick=e=>{const n=e.target.closest(".app");if(n)showDetail(n.dataset.id)};
const es=new EventSource("/events");
es.onopen=()=>{$("conn").textContent="ao vivo"};
es.onerror=()=>{$("conn").textContent="reconectando"};
es.addEventListener("update",e=>{data=JSON.parse(e.data);at=Date.now();render();if(open)showDetail(open)});
setInterval(render,1000);
// Fallback when a proxy holds the SSE stream: fetch now and every 4 s (CA-06 < 5 s).
const pull=()=>fetch("/api/summary").then(r=>r.ok?r.json():null).then(d=>{if(d){data=d;at=Date.now();render()}}).catch(()=>{});
pull();setInterval(pull,4000);
</script></body></html>`;

export const loginPage = (error = false) => `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>CareerOps · entrar</title>
<style>
:root{--bg:#f5f6f8;--card:#fff;--fg:#1b1f24;--mut:#667;--bd:#dde1e6;--bad:#c62828;--acc:#0b5fff}
@media(prefers-color-scheme:dark){:root{--bg:#0e1116;--card:#171b22;--fg:#e6e9ee;--mut:#98a2b3;--bd:#2a313b;--bad:#f85149;--acc:#6aa1ff}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--fg);font:15px/1.4 system-ui,sans-serif;padding:12px;max-width:380px;margin:12vh auto 0}
h1{font-size:18px;margin:4px 0 12px}.card{background:var(--card);border:1px solid var(--bd);border-radius:10px;padding:16px}
label{display:block;font-size:13px;color:var(--mut);margin:10px 0 4px}
input{width:100%;padding:10px;font:inherit;color:var(--fg);background:var(--bg);border:1px solid var(--bd);border-radius:8px}
button{width:100%;margin-top:16px;padding:10px;font:inherit;border:0;border-radius:8px;background:var(--acc);color:#fff;cursor:pointer}
.bad{color:var(--bad);margin:10px 0 0}
</style></head><body><div class="card"><h1>CareerOps</h1>
<form method="post" action="/login">
<label for="u">usuário</label><input id="u" name="usuario" autocomplete="username" autocapitalize="none" required>
<label for="p">senha</label><input id="p" name="senha" type="password" autocomplete="current-password" required>
${error ? '<p class="bad" role="alert">usuário ou senha inválidos</p>' : ""}
<button>entrar</button></form></div></body></html>`;
