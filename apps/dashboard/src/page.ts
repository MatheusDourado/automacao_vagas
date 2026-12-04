import { LABELS } from "./labels.ts";

// Single self-contained page: no external assets, updates through /events (SSE).
const LJSON = JSON.stringify(LABELS).replace(/</g, "\\u003c");
export const PAGE = `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>CareerOps</title>
<style>
:root{--bg:#f5f6f8;--card:#fff;--fg:#1b1f24;--mut:#667;--bd:#dde1e6;--ok:#1a7f37;--bad:#c62828;--acc:#0b5fff}
@media(prefers-color-scheme:dark){:root{--bg:#0e1116;--card:#171b22;--fg:#e6e9ee;--mut:#98a2b3;--bd:#2a313b;--ok:#3fb950;--bad:#f85149;--acc:#6aa1ff}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--fg);font:15px/1.4 system-ui,sans-serif;padding:12px;max-width:960px;margin-inline:auto}
h1{font-size:18px;margin:4px 0}h2{font-size:14px;margin:12px 0 8px;color:var(--mut);text-transform:uppercase;letter-spacing:.04em}
.card{background:var(--card);border:1px solid var(--bd);border-radius:10px;padding:12px;margin:10px 0}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(130px,1fr));gap:8px}
.k{display:flex;justify-content:space-between;gap:8px;padding:4px 0;border-bottom:1px solid var(--bd)}.k:last-child{border:0}
.pill{display:inline-block;padding:1px 8px;border-radius:99px;border:1px solid var(--bd);font-size:12px}
.ok{color:var(--ok)}.bad{color:var(--bad)}.mut{color:var(--mut);font-size:13px}
.app{padding:10px 0;border-bottom:1px solid var(--bd);cursor:pointer}.app:last-child{border:0}
.tabs{display:flex;gap:8px;margin:8px 0}.tabs button,.btn{flex:1;padding:10px;font:inherit;color:var(--fg);background:var(--card);border:1px solid var(--bd);border-radius:8px;cursor:pointer}
.tabs button.on{background:var(--acc);color:#fff;border-color:var(--acc)}
.f{display:grid;grid-template-columns:1fr 1fr;gap:8px}.f input[type=search]{grid-column:1/-1}
.f input,.f select{width:100%;padding:9px;font:inherit;color:var(--fg);background:var(--bg);border:1px solid var(--bd);border-radius:8px}
.f label{display:flex;gap:6px;align-items:center;font-size:14px}
.bar{height:6px;background:var(--bd);border-radius:3px;overflow:hidden;margin:4px 0}.bar i{display:block;height:100%;background:var(--acc)}
.sheet{position:fixed;inset:0;background:var(--bg);overflow:auto;padding:12px;z-index:5}.sheet>div{max-width:960px;margin-inline:auto}
.txt{white-space:pre-wrap;word-break:break-word;font-size:14px;margin:6px 0}.clip{max-height:12em;overflow:hidden}
a{color:var(--acc)}
</style></head><body>
<h1>CareerOps <span id="conn" class="pill">conectando</span> <form method="post" action="/logout" style="display:inline;float:right"><button class="pill" style="background:none;color:inherit;cursor:pointer">sair</button></form></h1>
<div class="tabs"><button id="t-dash" class="on">Painel</button><button id="t-jobs">Vagas</button></div>
<div id="v-dash">
<div class="card"><h2>Saúde</h2><div id="hb"></div></div>
<div class="grid"><div class="card"><h2>Funil</h2><div id="funnel"></div></div>
<div class="card"><h2>Fontes</h2><div id="src"></div></div>
<div class="card"><h2>Fila de ações</h2><div id="queue"></div></div></div>
<div class="card" id="errc" hidden><h2>Falhas</h2><div id="err"></div></div>
<div class="card"><h2>Atividade recente</h2><div id="apps"></div></div>
<div class="card"><h2>Linha do tempo</h2><div id="ev"></div></div>
</div>
<div id="v-jobs" hidden>
<div class="card f">
<input type="search" id="q" placeholder="Buscar por título ou empresa" maxlength="100">
<select id="fs"></select><select id="fo"></select><select id="fm"></select>
<label><input type="checkbox" id="fb"> só Brasil</label><label><input type="checkbox" id="fw"> abaixo do corte</label>
</div>
<div class="card"><div id="jl"></div><div id="jc" class="mut"></div><button class="btn" id="more" hidden>Carregar mais</button></div>
</div>
<div class="sheet" id="sheet" hidden><div><button class="btn" id="back" style="width:100%">← Voltar</button><div id="det"></div></div></div>
<script>
const L=${LJSON};
const $=id=>document.getElementById(id);
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const lb=(g,k)=>(L[g]&&L[g][k])||k;
const num=(n,d=2)=>Number(n).toLocaleString("pt-BR",{maximumFractionDigits:d});
const dfmt=new Intl.DateTimeFormat("pt-BR",{timeZone:"America/Sao_Paulo",day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit",hour12:false});
const dt=s=>{const d=new Date(s);if(isNaN(d))return "";const p=Object.fromEntries(dfmt.formatToParts(d).map(x=>[x.type,x.value]));return p.day+"/"+p.month+" "+p.hour+":"+p.minute};
const kv=(o,g)=>Object.entries(o||{}).map(([k,v])=>'<div class="k"><span>'+esc(g?lb(g,k):k)+'</span><b>'+esc(num(v))+'</b></div>').join("")||'<span class="mut">vazio</span>';
const pct=v=>'<div class="bar"><i style="width:'+Math.round(Math.max(0,Math.min(1,v))*100)+'%"></i></div>';
const card=a=>'<div class="app" data-id="'+esc(a.id)+'"><b>'+esc(a.title)+'</b> <span class="mut">'+esc(a.company)+' · '+esc(lb("source",a.source))+'</span><br>'
  +'<span class="pill">'+esc(lb("status",a.status))+'</span> '+(a.score==null?"":'<b>'+esc(num(a.score))+'</b> ')
  +(a.mode?'<span class="pill">'+esc(lb("mode",a.mode))+'</span> ':"")+(a.location?'<span class="mut">'+esc(a.location)+'</span> ':"")
  +(a.gaps&&a.gaps.length?'<span class="mut">lacunas: '+esc(a.gaps.map(g=>lb("criterion",g)).join(", "))+'</span> ':"")
  +(a.artifacts||[]).map(x=>'<span class="pill">'+esc(lb("artifact",x.kind))+' v'+x.version+'</span>').join(" ")+'</div>';
let data,at=Date.now(),open;
function render(){
 const d=data;if(!d)return;const el=(Date.now()-at)/1000;
 $("hb").innerHTML=d.heartbeats.map(h=>{const a=Math.round(h.ageSeconds+el),s=a>300;
  return '<div class="k"><span>'+esc(lb("component",h.component))+'</span><span class="'+(s?"bad":"ok")+'">há '+(a<90?a+" s":Math.round(a/60)+" min")+(s?" (parado)":"")+'</span></div>'}).join("")||'<span class="bad">sem sinal de vida</span>';
 $("funnel").innerHTML=kv(d.funnel,"status");$("src").innerHTML=kv(d.bySource,"source");$("queue").innerHTML=kv(d.queue,"queue");
 $("errc").hidden=!d.errors.length;
 $("err").innerHTML=d.errors.map(e=>'<div class="k"><span>'+esc(e.applicationId)+'</span><span class="bad">'+esc(e.error)+'</span></div>').join("");
 $("apps").innerHTML=d.applications.map(card).join("");
 $("ev").innerHTML=d.events.map(e=>'<div class="k"><span>'+esc(e.title)+' <span class="mut">'+esc(e.from?lb("status",e.from):"-")+' → '+esc(lb("status",e.to))+' ('+esc(lb("actor",e.actor))+')</span></span><span class="mut">'+esc(dt(e.at))+'</span></div>').join("");
}
function fold(t,id){const long=String(t||"").length>800;
 return '<div class="txt'+(long?" clip":"")+'" id="'+id+'">'+esc(t)+'</div>'+(long?'<button class="btn" data-fold="'+id+'">Mostrar tudo</button>':"")}
const sec=(h,b)=>'<h2>'+h+'</h2>'+b;
async function showDetail(id){
 open=id;const r=await fetch("/api/applications/"+encodeURIComponent(id));if(!r.ok)return;const a=await r.json();
 const f=a.facts||{},sal=f.salaryMax?num(f.salaryMax.amount,0)+" "+esc(f.salaryMax.currency)+(f.salaryMax.period==="month"?"/mês":"/ano"):"";
 const link=/^https?:[/][/]/.test(a.url)?'<a href="'+esc(a.url)+'" target="_blank" rel="noopener noreferrer">Abrir vaga original</a>':"";
 const row=(k,v)=>v?'<div class="k"><span class="mut">'+k+'</span><span>'+esc(v)+'</span></div>':"";
 let h='<h1>'+esc(a.title)+'</h1><div>'+esc(a.company)+'</div><div style="margin:6px 0"><span class="pill">'+esc(lb("status",a.status))+'</span> '+(a.score==null?"":'<b>'+esc(num(a.score))+'</b>')+'</div>'
  +row("Local",f.location)+row("Modalidade",f.workMode&&lb("mode",f.workMode))+row("Senioridade",f.seniority&&lb("seniority",f.seniority))
  +(sal?'<div class="k"><span class="mut">Salário</span><span>'+sal+'</span></div>':"")+row("Fonte",lb("source",a.source))+row("Publicada",f.postedAt&&dt(f.postedAt))+row("Atualizada",dt(a.updatedAt))
  +'<p>'+link+'</p>';
 h+=sec("Pontuação",a.criteria.map(c=>'<div><b>'+esc(lb("criterion",c.name))+'</b> <span class="mut">'+esc(num(c.value))+' · peso '+esc(num(c.weight))+'</span>'+pct(c.value)+'<div class="mut">'+esc(c.justification)+'</div></div>').join("")||'<span class="mut">sem pontuação</span>');
 if(a.gaps.length)h+=sec("Lacunas",'<div>'+esc(a.gaps.map(g=>lb("criterion",g)).join(", "))+'</div>');
 h+=sec("Descrição",fold(a.description,"dd"));
 h+=sec("Histórico",a.events.map(e=>'<div class="k"><span>'+esc(e.from?lb("status",e.from):"-")+' → '+esc(lb("status",e.to))+' <span class="mut">('+esc(lb("actor",e.actor))+')</span></span><span class="mut">'+esc(dt(e.at))+'</span></div>').join(""));
 h+=sec("Aprovações",a.approvals.map(p=>'<div class="k"><span>'+esc(lb("approval",p.status))+'</span><span class="mut">expira '+esc(dt(p.expiresAt))+'</span></div>').join("")||'<span class="mut">nenhuma</span>');
 h+=sec("Ações",a.actions.map(p=>'<div class="k"><span>'+esc(lb("queue",p.status))+(p.dryRun?" (simulação)":"")+' → '+esc(p.destination)+'</span><span class="bad">'+esc(p.error||"")+'</span></div>').join("")||'<span class="mut">nenhuma</span>');
 if(a.email)h+=sec("E-mail",'<b>'+esc(a.email.subject)+'</b>'+fold(a.email.body,"de"));
 if(a.cv)h+=sec("Currículo"+(a.cv.lang?" ("+esc(a.cv.lang)+")":""),fold(a.cv.summary,"dc")
  +a.cv.experiences.map(e=>'<div><b>'+esc(e.title)+'</b> <span class="mut">'+esc(e.company)+'</span><ul>'+e.bullets.map(b=>'<li>'+esc(b)+'</li>').join("")+'</ul></div>').join("")
  +(a.cv.skills.length?'<div class="mut">'+esc(a.cv.skills.join(", "))+'</div>':""));
 h+=sec("Versões",a.artifacts.map(p=>'<div class="k"><span>'+esc(lb("artifact",p.kind))+' v'+p.version+'</span><span class="mut">'+esc(dt(p.createdAt))+'</span></div>').join("")||'<span class="mut">nenhuma</span>');
 const keep=$("sheet").scrollTop;$("det").innerHTML=h;$("sheet").hidden=false;$("sheet").scrollTop=keep;
}
document.body.onclick=e=>{
 const b=e.target.closest("[data-fold]");if(b){$(b.dataset.fold).classList.remove("clip");b.remove();return}
 const n=e.target.closest(".app");if(n)showDetail(n.dataset.id)};
$("back").onclick=()=>{open=null;$("sheet").hidden=true};
function tab(j){$("v-dash").hidden=j;$("v-jobs").hidden=!j;$("t-dash").className=j?"":"on";$("t-jobs").className=j?"on":"";if(j&&!$("jl").innerHTML)loadJobs(true)}
$("t-dash").onclick=()=>tab(false);$("t-jobs").onclick=()=>tab(true);
const opts=(el,first,g)=>{el.innerHTML='<option value="">'+first+'</option>'+Object.keys(L[g]).map(k=>'<option value="'+esc(k)+'">'+esc(L[g][k])+'</option>').join("")};
opts($("fs"),"Todos os status","status");opts($("fo"),"Todas as fontes","source");opts($("fm"),"Qualquer modalidade","mode");
let off=0,seq=0;
async function loadJobs(reset){
 if(reset){off=0;$("jl").innerHTML=""}const my=++seq;
 const p=new URLSearchParams({query:$("q").value.trim(),status:$("fs").value,source:$("fo").value,mode:$("fm").value,br:$("fb").checked?1:0,below:$("fw").checked?1:0,offset:off,limit:30});
 let r;try{r=await fetch("/api/jobs?"+p)}catch{return}if(!r.ok||my!==seq)return;const d=await r.json();if(my!==seq)return;
 $("jl").insertAdjacentHTML("beforeend",d.items.map(card).join(""));off+=d.items.length;
 $("jc").textContent=d.total?off+" de "+d.total+" vagas":"Nenhuma vaga encontrada";$("more").hidden=off>=d.total;
}
let tm;$("q").oninput=()=>{clearTimeout(tm);tm=setTimeout(()=>loadJobs(true),300)};
for(const id of ["fs","fo","fm","fb","fw"])$(id).onchange=()=>loadJobs(true);
$("more").onclick=()=>loadJobs(false);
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
