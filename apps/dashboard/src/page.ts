import { LABELS } from "./labels.ts";

// Single self-contained page (plain HTML/CSS/JS, inline): updates through /events (SSE) + 4 s polling.
const LJSON = JSON.stringify(LABELS).replace(/</g, "\\u003c");

// Same brand colours as the manifest (theme_color follows the OS scheme).
const HEAD = (title: string) => `<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>${title}</title>
<link rel="manifest" href="/manifest.webmanifest">
<link rel="icon" href="/icons/icon-192.png">
<link rel="apple-touch-icon" href="/icons/icon-192.png">
<meta name="theme-color" content="#0e1116" media="(prefers-color-scheme: dark)">
<meta name="theme-color" content="#f4f6fa" media="(prefers-color-scheme: light)">
<meta name="color-scheme" content="dark light">`;

const REGISTER = `if("serviceWorker" in navigator)navigator.serviceWorker.register("/sw.js").catch(()=>{});`;

// Dark by default; light through prefers-color-scheme.
const TOKENS = `:root{--bg:#0e1116;--sf:#171b22;--sf2:#1f252e;--fg:#e8ebf0;--mut:#9aa4b2;--bd:#2a313b;--acc:#5b8cff;--on:#fff;--ok:#3fb950;--warn:#e3a008;--bad:#f85149;--gray:#6b7480;--r:14px}
@media(prefers-color-scheme:light){:root{--bg:#f4f6fa;--sf:#fff;--sf2:#eef1f6;--fg:#1b1f24;--mut:#5b6573;--bd:#dde1e6;--acc:#1f5fff;--ok:#1a7f37;--warn:#9a6700;--bad:#c62828;--gray:#7b8491}}
*{box-sizing:border-box}html{-webkit-text-size-adjust:100%}
body{margin:0;background:var(--bg);color:var(--fg);font:16px/1.45 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;overflow-x:hidden}
:focus-visible{outline:3px solid var(--acc);outline-offset:2px}
a{color:var(--acc)}`;

export const PAGE = `<!doctype html>
<html lang="pt-BR"><head>${HEAD("CareerOps")}
<style>
${TOKENS}
body{padding:0 16px calc(76px + env(safe-area-inset-bottom));max-width:720px;margin-inline:auto}
header{display:flex;align-items:center;gap:8px;padding:calc(12px + env(safe-area-inset-top)) 0 8px}
header h1{font-size:20px;margin:0;flex:1}
.chip{display:inline-flex;align-items:center;gap:6px;min-height:28px;padding:2px 10px;border-radius:99px;background:var(--sf2);border:1px solid var(--bd);font-size:13px;color:var(--fg);white-space:nowrap}
.chip::before{content:"";width:8px;height:8px;border-radius:50%;background:var(--gray);display:none}
.chip.ok::before,.chip.warn::before,.chip.bad::before{display:block}
.chip.ok::before{background:var(--ok)}.chip.warn::before{background:var(--warn)}.chip.bad::before{background:var(--bad)}
button,.btn{font:inherit;color:var(--fg);min-height:44px;padding:0 16px;border-radius:12px;border:1px solid var(--bd);background:var(--sf);cursor:pointer;display:inline-flex;align-items:center;justify-content:center;text-decoration:none}
.primary{background:var(--acc);border-color:var(--acc);color:var(--on);font-weight:600}
h2{font-size:13px;margin:20px 0 8px;color:var(--mut);text-transform:uppercase;letter-spacing:.06em}
.card{background:var(--sf);border:1px solid var(--bd);border-radius:var(--r);padding:12px 14px;margin:10px 0}
.kpis{display:grid;grid-template-columns:1fr 1fr;gap:10px}
.kpi{background:var(--sf);border:1px solid var(--bd);border-radius:var(--r);padding:12px 14px}
.kpi b{display:block;font-size:34px;line-height:1.1;font-variant-numeric:tabular-nums}.kpi span{font-size:13px;color:var(--mut)}
.kpi.bad b{color:var(--bad)}
.row{display:flex;justify-content:space-between;align-items:center;gap:8px;min-height:36px;padding:4px 0;border-bottom:1px solid var(--bd)}.row:last-child{border:0}
.mut{color:var(--mut);font-size:14px}.bad{color:var(--bad)}.ok{color:var(--ok)}
.fn{display:grid;grid-template-columns:minmax(96px,38%) 1fr auto;gap:8px;align-items:center;min-height:30px;font-size:14px}
.fn i{display:block;height:10px;border-radius:5px;background:var(--acc);min-width:4px}.fn b{font-variant-numeric:tabular-nums}
.bar{height:8px;background:var(--sf2);border-radius:4px;overflow:hidden;margin:4px 0}.bar i{display:block;height:100%;background:var(--acc)}
.job{display:flex;gap:12px;align-items:flex-start;width:100%;text-align:left;padding:12px;margin:8px 0;height:auto;min-height:64px;background:var(--sf);border-radius:var(--r)}
.job>div{min-width:0;flex:1}.job .t{font-weight:600;display:block;overflow-wrap:anywhere}.job .c{color:var(--mut);font-size:14px;display:block;overflow-wrap:anywhere}
.chips{display:flex;flex-wrap:wrap;gap:6px;margin-top:6px}
.score{flex:none;min-width:52px;text-align:center;padding:6px 0;border-radius:10px;font-weight:700;font-variant-numeric:tabular-nums;color:#fff;background:var(--gray)}
.score.hi{background:#1a7f37}.score.mid{background:#b7791f}
.filters{display:flex;gap:8px;overflow-x:auto;padding:4px 0 8px;scrollbar-width:none}.filters button{flex:none;min-height:44px;border-radius:99px}
.filters button[aria-pressed=true]{background:var(--acc);border-color:var(--acc);color:var(--on)}
input[type=search],select{width:100%;min-height:44px;padding:0 12px;font:inherit;color:var(--fg);background:var(--sf);border:1px solid var(--bd);border-radius:12px}
details.more{margin:6px 0}details.more summary{min-height:44px;display:flex;align-items:center;color:var(--mut);cursor:pointer}details.more select{margin:4px 0}
nav{position:fixed;left:0;right:0;bottom:0;display:flex;background:var(--sf);border-top:1px solid var(--bd);padding-bottom:env(safe-area-inset-bottom);z-index:4}
nav button{flex:1;min-height:60px;border:0;border-radius:0;background:none;flex-direction:column;gap:2px;font-size:13px;color:var(--mut)}
nav button svg{width:24px;height:24px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
nav button[aria-current=page]{color:var(--acc);font-weight:600}
.sheet{position:fixed;inset:0;background:var(--bg);overflow:auto;z-index:6;overscroll-behavior:contain}
.sheet header{position:sticky;top:0;background:var(--bg);border-bottom:1px solid var(--bd);padding:calc(8px + env(safe-area-inset-top)) 16px 8px;z-index:1;margin:0}
.sheet header h1{font-size:17px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.sheet .in{max-width:720px;margin-inline:auto;padding:0 16px calc(24px + env(safe-area-inset-bottom))}
.txt{white-space:pre-wrap;overflow-wrap:anywhere;font-size:15px;margin:6px 0}
details.d summary{min-height:44px;display:flex;align-items:center;color:var(--acc);cursor:pointer}
.sk{height:64px;border-radius:var(--r);margin:8px 0;background:linear-gradient(90deg,var(--sf) 25%,var(--sf2) 50%,var(--sf) 75%);background-size:200% 100%;animation:sh 1.2s infinite}
@keyframes sh{to{background-position:-200% 0}}
@media(prefers-reduced-motion:reduce){.sk{animation:none}}
.empty{text-align:center;color:var(--mut);padding:24px 8px}
[hidden]{display:none!important}
</style></head><body>
<header><h1>CareerOps</h1><span id="upd" class="chip" aria-live="off">conectando…</span>
<form method="post" action="/logout" style="margin:0"><button aria-label="Sair">Sair</button></form></header>
<main>
<section id="v-dash">
<div id="sk-dash"><div class="sk"></div><div class="sk"></div><div class="sk"></div></div>
<div id="dash" hidden>
<div class="kpis"><div class="kpi"><b id="k-new">0</b><span>Vagas novas hoje</span></div>
<div class="kpi"><b id="k-wait">0</b><span>Aguardando aprovação</span></div>
<div class="kpi"><b id="k-sent">0</b><span>Enviadas</span></div>
<div class="kpi" id="k-failc"><b id="k-fail">0</b><span>Falhas</span></div></div>
<div class="card" style="display:flex;gap:8px;align-items:center;flex-wrap:wrap"><span id="sweep" class="mut" style="flex:1"></span><span id="chips" style="display:flex;gap:6px;flex-wrap:wrap"></span></div>
<h2>Funil</h2><div class="card" id="funnel"></div>
<h2>Atividade recente</h2><div id="apps"></div>
</div></section>
<section id="v-jobs" hidden>
<h2 style="margin-top:12px">Vagas</h2>
<input type="search" id="q" placeholder="Buscar por título ou empresa" maxlength="100" aria-label="Buscar vagas">
<div class="filters" role="group" aria-label="Filtros"><button id="fb" aria-pressed="false">Só Brasil</button><button id="fm-remote" data-mode="remote" aria-pressed="false">Remoto</button><button id="fm-hybrid" data-mode="hybrid" aria-pressed="false">Híbrido</button><button id="fm-onsite" data-mode="onsite" aria-pressed="false">Presencial</button><button id="fw" aria-pressed="false">Abaixo do corte</button></div>
<details class="more"><summary>Mais filtros</summary><select id="fs" aria-label="Status"></select><select id="fo" aria-label="Fonte"></select></details>
<div id="jl"><div class="sk"></div><div class="sk"></div><div class="sk"></div></div><div id="jc" class="mut"></div><button class="btn" id="more" hidden style="width:100%">Carregar mais</button>
</section>
<section id="v-health" hidden>
<h2 style="margin-top:12px">Serviços</h2><div class="card" id="hb"></div>
<div id="errc" hidden><h2>Falhas</h2><div class="card" id="err"></div></div>
<h2>Fila de ações</h2><div class="card" id="queue"></div>
<h2>Fontes</h2><div class="card" id="src"></div>
<h2>Linha do tempo</h2><div class="card" id="ev"></div>
</section></main>
<nav aria-label="Navegação"><button id="t-dash" aria-current="page"><svg viewBox="0 0 24 24"><rect x="3" y="3" width="7" height="9"/><rect x="14" y="3" width="7" height="5"/><rect x="14" y="12" width="7" height="9"/><rect x="3" y="16" width="7" height="5"/></svg>Painel</button>
<button id="t-jobs"><svg viewBox="0 0 24 24"><rect x="3" y="7" width="18" height="13" rx="2"/><path d="M9 7V5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2"/></svg>Vagas</button>
<button id="t-health"><svg viewBox="0 0 24 24"><path d="M3 12h4l3-8 4 16 3-8h4"/></svg>Saúde</button></nav>
<div class="sheet" id="sheet" hidden role="dialog" aria-modal="true" aria-labelledby="st"><header><button id="back" aria-label="Voltar">←</button><h1 id="st"></h1></header><div class="in" id="det"></div></div>
<script>
${REGISTER}
const L=${LJSON};
const $=id=>document.getElementById(id);
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const lb=(g,k)=>(L[g]&&L[g][k])||k;
const num=(n,d=2)=>Number(n).toLocaleString("pt-BR",{maximumFractionDigits:d,minimumFractionDigits:d===2?2:0});
const int=n=>Number(n||0).toLocaleString("pt-BR");
const dfmt=new Intl.DateTimeFormat("pt-BR",{timeZone:"America/Sao_Paulo",day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit",hour12:false});
const dt=s=>{const d=new Date(s);if(isNaN(d))return "";const p=Object.fromEntries(dfmt.formatToParts(d).map(x=>[x.type,x.value]));return p.day+"/"+p.month+" "+p.hour+":"+p.minute};
const ago=a=>a<90?a+" s":a<5400?Math.round(a/60)+" min":Math.round(a/3600)+" h";
const chip=(t,c)=>'<span class="chip'+(c?" "+c:"")+'">'+esc(t)+'</span>';
const kv=(o,g)=>Object.entries(o||{}).map(([k,v])=>'<div class="row"><span>'+esc(g?lb(g,k):k)+'</span><b>'+esc(int(v))+'</b></div>').join("")||'<div class="empty">Nada por aqui ainda.</div>';
const pct=v=>'<div class="bar"><i style="width:'+Math.round(Math.max(0,Math.min(1,v))*100)+'%"></i></div>';
const sc=s=>s==null?"":'<span class="score '+(s>=0.75?"hi":s>=0.6?"mid":"")+'" aria-label="pontuação '+esc(num(s))+'">'+esc(num(s))+'</span>';
const job=a=>'<button class="job" data-id="'+esc(a.id)+'">'+sc(a.score)+'<div><span class="t">'+esc(a.title)+'</span><span class="c">'+esc(a.company)+(a.location?' · '+esc(a.location):'')+'</span><span class="chips">'
  +chip(lb("status",a.status))+(a.mode?chip(lb("mode",a.mode)):"")+(a.seniority&&a.seniority!=="unknown"?chip(lb("seniority",a.seniority)):"")+chip(lb("source",a.source))+'</span></div></button>';
let data,at=Date.now(),open,openAt,view="dash";
const FAIL=["draft_failed","action_failed"];
function render(){
 const d=data;if(!d)return;const el=(Date.now()-at)/1000;
 $("sk-dash").hidden=true;$("dash").hidden=false;
 $("upd").textContent="Atualizado há "+Math.round(el)+" s";$("upd").className="chip "+(el<15?"ok":el<60?"warn":"bad");
 const f=d.funnel||{},fails=FAIL.reduce((n,k)=>n+(f[k]||0),0);
 $("k-new").textContent=int(d.newToday);$("k-wait").textContent=int(f.pending_approval);$("k-sent").textContent=int(f.sent);$("k-fail").textContent=int(fails);$("k-failc").className="kpi"+(fails?" bad":"");
 const hbs=d.heartbeats.map(h=>({...h,a:Math.round(h.ageSeconds+el)}));
 const w=hbs.find(h=>h.component==="worker");
 $("sweep").textContent=w?"Última varredura há "+ago(w.a):"Sem varredura registrada";
 $("chips").innerHTML=hbs.map(h=>chip(lb("component",h.component),h.a>300?"bad":h.a>120?"warn":"ok")).join("");
 $("hb").innerHTML=hbs.map(h=>'<div class="row"><span>'+chip(lb("component",h.component),h.a>300?"bad":h.a>120?"warn":"ok")+'</span><span class="'+(h.a>300?"bad":"mut")+'">há '+ago(h.a)+(h.a>300?" (parado)":"")+'</span></div>').join("")||'<span class="bad">Sem sinal de vida.</span>';
 const ent=Object.entries(f),max=Math.max(1,...ent.map(e=>e[1]));
 $("funnel").innerHTML=ent.map(([k,v])=>'<div class="fn"><span>'+esc(lb("status",k))+'</span><i style="width:'+Math.round(v/max*100)+'%"></i><b>'+esc(int(v))+'</b></div>').join("")||'<div class="empty">Nenhuma candidatura ainda.</div>';
 $("src").innerHTML=kv(d.bySource,"source");$("queue").innerHTML=kv(d.queue,"queue");
 $("errc").hidden=!d.errors.length;
 $("err").innerHTML=d.errors.map(e=>'<div class="row"><span>'+esc(e.applicationId)+'</span><span class="bad">'+esc(e.error)+'</span></div>').join("");
 $("apps").innerHTML=d.applications.slice(0,15).map(job).join("")||'<div class="empty">Nenhuma atividade recente.</div>';
 $("ev").innerHTML=d.events.map(e=>'<div class="row"><span>'+esc(e.title)+' <span class="mut">'+esc(e.from?lb("status",e.from):"-")+' → '+esc(lb("status",e.to))+' ('+esc(lb("actor",e.actor))+')</span></span><span class="mut">'+esc(dt(e.at))+'</span></div>').join("")||'<div class="empty">Sem eventos.</div>';
}
function fold(t,id){const s=String(t||"");if(!s)return '<span class="mut">vazio</span>';
 return s.length>800?'<details class="d"><summary>Mostrar texto</summary><div class="txt">'+esc(s)+'</div></details>':'<div class="txt">'+esc(s)+'</div>'}
const sec=(h,b)=>'<h2>'+h+'</h2>'+b;
const STATE={drafting:"Preparando o rascunho… o cartão chega no Telegram.",pending_approval:"Rascunho pronto: aprove ou ajuste no Telegram.",submitted_manually:"Candidatura feita manualmente na plataforma."};
const act=a=>(a.status==="scored"||a.status==="below_threshold"?'<button class="btn primary" id="prep" style="width:100%;margin-bottom:12px" data-id="'+esc(a.id)+'">📨 Preparar candidatura</button>':"")
  +(STATE[a.status]?'<div class="card" id="prepmsg" style="margin-bottom:12px">'+esc(STATE[a.status])+'</div>':'<div id="prepmsg" class="mut" role="status"></div>');
async function prepare(b){b.disabled=true;const m=$("prepmsg");m.textContent="Enviando pedido…";
 try{const r=await fetch("/api/applications/"+encodeURIComponent(b.dataset.id)+"/prepare",{method:"POST"});
  if(r.ok){m.textContent="Pedido enviado: preparando o rascunho. O cartão chega no Telegram.";b.hidden=true}
  else{m.textContent=r.status===409?"Esta candidatura não está mais disponível para preparo.":"Não foi possível pedir agora.";b.disabled=false}}
 catch{m.textContent="Falha de rede. Tente de novo.";b.disabled=false}}
async function showDetail(id,quiet){
 let r;try{r=await fetch("/api/applications/"+encodeURIComponent(id))}catch{return}if(!r.ok)return;const a=await r.json();
 open=id;openAt=a.updatedAt;
 const f=a.facts||{},sal=f.salaryMax?num(f.salaryMax.amount,0)+" "+esc(f.salaryMax.currency)+(f.salaryMax.period==="month"?"/mês":"/ano"):"";
 const link=/^https?:[/][/]/.test(a.url)?'<a class="btn primary" style="width:100%" href="'+esc(a.url)+'" target="_blank" rel="noopener noreferrer">Abrir vaga original</a>':"";
 const row=(k,v)=>v?'<div class="row"><span class="mut">'+k+'</span><span>'+esc(v)+'</span></div>':"";
 let h='<div style="padding-top:12px"><div class="mut">'+esc(a.company)+'</div><div class="chips" style="margin:8px 0">'+sc(a.score)+chip(lb("status",a.status))+(f.workMode?chip(lb("mode",f.workMode)):"")+(f.seniority?chip(lb("seniority",f.seniority)):"")+chip(lb("source",a.source))+'</div></div>'
  +'<div style="margin:12px 0">'+link+'</div>'+act(a)+'<div class="card">'
  +row("Local",f.location)+(sal?'<div class="row"><span class="mut">Salário</span><span>'+sal+'</span></div>':"")+row("Publicada",f.postedAt&&dt(f.postedAt))+row("Atualizada",dt(a.updatedAt))+'</div>';
 h+=sec("Pontuação",'<div class="card">'+(a.criteria.map(c=>'<div style="padding:6px 0"><b>'+esc(lb("criterion",c.name))+'</b> <span class="mut">'+esc(num(c.value))+' · peso '+esc(num(c.weight))+'</span>'+pct(c.value)+'<div class="mut">'+esc(c.justification)+'</div></div>').join("")||'<span class="mut">Sem pontuação.</span>')+'</div>');
 if(a.gaps.length)h+=sec("Lacunas",'<div class="chips">'+a.gaps.map(g=>chip(lb("criterion",g),"warn")).join("")+'</div>');
 h+=sec("Descrição",fold(a.description));
 if(a.email)h+=sec("E-mail",'<b>'+esc(a.email.subject)+'</b>'+fold(a.email.body));
 if(a.cv)h+=sec("Currículo"+(a.cv.lang?" ("+esc(a.cv.lang)+")":""),fold(a.cv.summary)
  +a.cv.experiences.map(e=>'<div style="margin-top:8px"><b>'+esc(e.title)+'</b> <span class="mut">'+esc(e.company)+'</span><ul>'+e.bullets.map(b=>'<li>'+esc(b)+'</li>').join("")+'</ul></div>').join("")
  +(a.cv.skills.length?'<div class="mut">'+esc(a.cv.skills.join(", "))+'</div>':""));
 h+=sec("Linha do tempo",'<div class="card">'+(a.events.map(e=>'<div class="row"><span>'+esc(e.from?lb("status",e.from):"-")+' → '+esc(lb("status",e.to))+' <span class="mut">('+esc(lb("actor",e.actor))+')</span></span><span class="mut">'+esc(dt(e.at))+'</span></div>').join("")||'<span class="mut">Sem eventos.</span>')+'</div>');
 h+=sec("Aprovações",'<div class="card">'+(a.approvals.map(p=>'<div class="row"><span>'+esc(lb("approval",p.status))+'</span><span class="mut">expira '+esc(dt(p.expiresAt))+'</span></div>').join("")||'<span class="mut">Nenhuma.</span>')+'</div>');
 h+=sec("Ações",'<div class="card">'+(a.actions.map(p=>'<div class="row"><span>'+esc(lb("queue",p.status))+(p.dryRun?" (simulação)":"")+' → '+esc(p.destination)+'</span><span class="bad">'+esc(p.error||"")+'</span></div>').join("")||'<span class="mut">Nenhuma.</span>')+'</div>');
 h+=sec("Versões",'<div class="card">'+(a.artifacts.map(p=>'<div class="row"><span>'+esc(lb("artifact",p.kind))+' v'+p.version+'</span><span class="mut">'+esc(dt(p.createdAt))+'</span></div>').join("")||'<span class="mut">Nenhuma.</span>')+'</div>');
 const keep=$("sheet").scrollTop,was=$("sheet").hidden;$("st").textContent=a.title;$("det").innerHTML=h;$("sheet").hidden=false;$("sheet").scrollTop=keep;
 if(was){$("back").focus();document.body.style.overflow="hidden"}
}
function closeSheet(){open=null;$("sheet").hidden=true;document.body.style.overflow=""}
document.body.onclick=e=>{const p=e.target.closest("#prep");if(p)return void prepare(p);const n=e.target.closest(".job");if(n)showDetail(n.dataset.id)};
$("back").onclick=closeSheet;
document.addEventListener("keydown",e=>{if(e.key==="Escape"&&open)closeSheet()});
function tab(v){view=v;for(const x of ["dash","jobs","health"]){$("v-"+x).hidden=x!==v;if(x===v)$("t-"+x).setAttribute("aria-current","page");else $("t-"+x).removeAttribute("aria-current")}
 scrollTo(0,0);if(v==="jobs"&&!loaded)loadJobs(true)}
for(const x of ["dash","jobs","health"])$("t-"+x).onclick=()=>tab(x);
const opts=(el,first,g)=>{el.innerHTML='<option value="">'+first+'</option>'+Object.keys(L[g]).map(k=>'<option value="'+esc(k)+'">'+esc(L[g][k])+'</option>').join("")};
opts($("fs"),"Todos os status","status");opts($("fo"),"Todas as fontes","source");
let off=0,seq=0,loaded=false,mode="";
async function loadJobs(reset){
 loaded=true;if(reset){off=0;$("jl").innerHTML='<div class="sk"></div><div class="sk"></div><div class="sk"></div>'}const my=++seq;
 const p=new URLSearchParams({query:$("q").value.trim(),status:$("fs").value,source:$("fo").value,mode,br:$("fb").getAttribute("aria-pressed")==="true"?1:0,below:$("fw").getAttribute("aria-pressed")==="true"?1:0,offset:off,limit:30});
 let r;try{r=await fetch("/api/jobs?"+p)}catch{$("jl").innerHTML='<div class="empty">Falha ao carregar. Tente de novo.</div>';return}
 if(my!==seq)return;if(!r.ok){$("jl").innerHTML='<div class="empty">Falha ao carregar. Tente de novo.</div>';return}const d=await r.json();if(my!==seq)return;
 if(reset)$("jl").innerHTML="";
 $("jl").insertAdjacentHTML("beforeend",d.items.map(job).join(""));off+=d.items.length;
 if(!d.total)$("jl").innerHTML='<div class="empty">Nenhuma vaga encontrada com esses filtros.</div>';
 $("jc").textContent=d.total?off+" de "+d.total+" vagas":"";$("more").hidden=off>=d.total;
}
let tm;$("q").oninput=()=>{clearTimeout(tm);tm=setTimeout(()=>loadJobs(true),300)};
for(const id of ["fs","fo"])$(id).onchange=()=>loadJobs(true);
for(const id of ["fb","fw"])$(id).onclick=()=>{$(id).setAttribute("aria-pressed",$(id).getAttribute("aria-pressed")!=="true");loadJobs(true)};
for(const b of document.querySelectorAll("[data-mode]"))b.onclick=()=>{const on=b.getAttribute("aria-pressed")==="true";
 for(const o of document.querySelectorAll("[data-mode]"))o.setAttribute("aria-pressed","false");b.setAttribute("aria-pressed",!on);mode=on?"":b.dataset.mode;loadJobs(true)};
$("more").onclick=()=>loadJobs(false);
const apply=d=>{data=d;at=Date.now();render();
 const a=open&&d.applications.find(x=>x.id===open);if(a&&a.updatedAt!==openAt)showDetail(open)};
const es=new EventSource("/events");
es.addEventListener("update",e=>apply(JSON.parse(e.data)));
setInterval(render,1000);
// Fallback when a proxy holds the SSE stream: fetch now and every 4 s (CA-06 < 5 s).
const pull=()=>fetch("/api/summary").then(r=>r.ok?r.json():null).then(d=>{if(d)apply(d)}).catch(()=>{});
pull();setInterval(pull,4000);
</script></body></html>`;

export const loginPage = (error = false) => `<!doctype html>
<html lang="pt-BR"><head>${HEAD("CareerOps · entrar")}
<style>
${TOKENS}
body{padding:16px;max-width:400px;margin:0 auto;min-height:100vh;display:flex;flex-direction:column;justify-content:center}
img{width:72px;height:72px;border-radius:18px;display:block;margin:0 auto 12px}
h1{font-size:22px;margin:0 0 16px;text-align:center}.card{background:var(--sf);border:1px solid var(--bd);border-radius:var(--r);padding:16px}
label{display:block;font-size:14px;color:var(--mut);margin:12px 0 4px}
input{width:100%;min-height:44px;padding:0 12px;font:inherit;color:var(--fg);background:var(--bg);border:1px solid var(--bd);border-radius:12px}
button{width:100%;margin-top:20px;min-height:48px;font:inherit;font-weight:600;border:0;border-radius:12px;background:var(--acc);color:var(--on);cursor:pointer}
.bad{color:var(--bad);margin:12px 0 0}
</style></head><body><img src="/icons/icon-192.png" alt=""><h1>CareerOps</h1><div class="card">
<form method="post" action="/login">
<label for="u">Usuário</label><input id="u" name="usuario" autocomplete="username" autocapitalize="none" required>
<label for="p">Senha</label><input id="p" name="senha" type="password" autocomplete="current-password" required>
${error ? '<p class="bad" role="alert">usuário ou senha inválidos</p>' : ""}
<button>Entrar</button></form></div><script>${REGISTER}</script></body></html>`;
