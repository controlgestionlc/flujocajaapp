'use strict';
/* ===== Utilidades ===== */
const $=s=>document.querySelector(s), $$=s=>[...document.querySelectorAll(s)];
const h=t=>String(t??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const nf=new Intl.NumberFormat('es-CL',{maximumFractionDigits:0});
const $m=n=>{n=Math.round(n)||0;return (n<0?'-$':'$')+nf.format(Math.abs(n))};
const md=n=>`<span class="${n<0?'neg':''}">${$m(n)}</span>`;
const num=t=>{ // acepta 1.234.567, $1234, -500, 1.234,5
  if(typeof t==='number')return Math.round(t);
  let s=String(t??'').replace(/[$\s]/g,'');if(!s)return NaN;
  const par=/^\(.*\)$/.test(s);if(par)s=s.slice(1,-1);
  if(/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(s))s=s.replace(/,/g,'');
  else if(/^-?\d+\.\d{1,2}$/.test(s)){}
  else s=s.replace(/\./g,'').replace(',','.');
  const n=Number(s);return Number.isFinite(n)?Math.round(par?-n:n):NaN};
const iso=d=>`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
const hoy=()=>iso(new Date());
const utc=s=>{const[a,m,d]=s.split('-').map(Number);return Date.UTC(a,m-1,d)};
const mas=(s,n)=>new Date(utc(s)+n*864e5).toISOString().slice(0,10);
const masMes=(s,n)=>{const[a,m,d]=s.split('-').map(Number),u=new Date(Date.UTC(a,m-1+n+1,0));return new Date(Date.UTC(a,m-1+n,Math.min(d,u.getUTCDate()))).toISOString().slice(0,10)};
const ff=(s,o={day:'2-digit',month:'2-digit',year:'numeric'})=>s?new Intl.DateTimeFormat('es-CL',{timeZone:'UTC',...o}).format(utc(s)):'';
const corta=s=>ff(s,{day:'numeric',month:'short'});
const uid=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,8);
const lun=s=>mas(s,-((new Date(utc(s)).getUTCDay()+6)%7));
const norm=t=>String(t??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase().replace(/[^A-Z0-9]/g,'');
const esF=s=>/^\d{4}-\d\d-\d\d$/.test(s||'');

/* ===== Datos: Firebase si hay configuración, si no IndexedDB ===== */
const COL=['empresas','cuentas','docs','movs','saldos','plazos','ajustes'];
const S=Object.fromEntries(COL.map(c=>[c,{}]));
const RAIZ='tesoreria/app/'; // todo cuelga de aquí, para convivir con otras apps en la misma base
let nube=null,idb=null,usuario=null,pend=0;
const abre=()=>new Promise((ok,no)=>{const r=indexedDB.open('control-tesoreria',1);r.onupgradeneeded=()=>r.result.createObjectStore('kv');r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error)});
async function cargaLocal(){
  try{idb=await abre();await new Promise((ok,no)=>{const q=idb.transaction('kv').objectStore('kv').openCursor();q.onsuccess=()=>{const c=q.result;if(!c)return ok();const[k,...r]=c.key.split('/');if(S[k])S[k][r.join('/')]=c.value;c.continue()};q.onerror=()=>no(q.error)})}
  catch(e){toast('Este navegador no permite guardar. Los datos se perderán al cerrar.')}
}
/* ops: [colección, id, cambios | null para borrar]. Los cambios se mezclan con lo existente. */
function put(ops){
  const lim=o=>Object.fromEntries(Object.entries(o).filter(([,v])=>v!==undefined));
  ops=ops.map(([c,id,v])=>[c,id,v&&lim(nube?{...v,por:usuario?.email||'',ts:Date.now()}:v)]);
  for(const[c,id,v]of ops)if(v)S[c][id]={...S[c][id],...v};else delete S[c][id];
  if(nube){for(let i=0;i<ops.length;i+=400){const b=nube.batch();for(const[c,id,v]of ops.slice(i,i+400)){const r=nube.collection(RAIZ+c).doc(id);v?b.set(r,v,{merge:true}):b.delete(r)}
    b.commit().catch(e=>toast(e.code==='permission-denied'?'Tu usuario no tiene permiso para guardar. Revisa las reglas de Firebase.':'No se pudo guardar: '+e.message))}}
  else if(idb){const t=idb.transaction('kv','readwrite'),s=t.objectStore('kv');for(const[c,id,v]of ops)v?s.put(S[c][id],c+'/'+id):s.delete(c+'/'+id);t.onerror=t.onabort=()=>toast('No se pudo guardar en este equipo. Revisa el espacio disponible.')}
  indexa();render();
}
const script=u=>new Promise((ok,no)=>{const s=document.createElement('script');s.src=u;s.onload=ok;s.onerror=no;document.head.append(s)});
let offs=[];
async function iniciaNube(cfg){
  for(const l of['app','auth','firestore'])await script(`lib/firebase-${l}-compat.js`);
  firebase.initializeApp(cfg);const db=firebase.firestore();
  try{await db.enablePersistence({synchronizeTabs:true})}catch(e){console.warn('Sin modo offline',e.code)}
  firebase.auth().onAuthStateChanged(u=>{
    offs.forEach(f=>f());offs=[];COL.forEach(c=>S[c]={});usuario=u;nube=u?db:null;indexa();
    if(!u)return login();
    marco(true);render();
    for(const c of COL)offs.push(db.collection(RAIZ+c).onSnapshot(q=>{q.docChanges().forEach(x=>{if(x.type==='removed')delete S[c][x.doc.id];else S[c][x.doc.id]=x.doc.data()});remoto()},
      e=>{if(e.code==='permission-denied')avisa('Tu usuario no tiene acceso a los datos. Agrega tu correo en las reglas de Firestore.')}));
  });
}
function remoto(){clearTimeout(pend);pend=setTimeout(()=>{indexa();const a=document.activeElement;if(a&&a.closest('#v')&&/INPUT|SELECT/.test(a.tagName)&&a.type!=='checkbox'){a.addEventListener('blur',()=>setTimeout(render),{once:true})}else render()},80)}
function marco(si){$('#nav').hidden=!si;$('#emp').hidden=!si}
function login(){marco(false);$('#sel').hidden=true;$('#v').innerHTML=`<form id="login"><h1>Entrar</h1><label class="f">Correo<input name="u" type="email" autocomplete="username" required></label><label class="f">Contraseña<input name="p" type="password" autocomplete="current-password" required></label><button class="b p">Entrar</button><p id="le" class="neg"></p></form>`;
  $('#login').onsubmit=e=>{e.preventDefault();const f=e.target;firebase.auth().signInWithEmailAndPassword(f.u.value.trim(),f.p.value).catch(x=>$('#le').textContent=x.code==='auth/network-request-failed'?'No hay conexión a internet.':'Correo o contraseña incorrectos.')}}

/* ===== Cálculos ===== */
let pagos={},movCta={};
function indexa(){pagos={};movCta={};for(const[id,m]of Object.entries(S.movs)){m.id=id;if(m.docId)(pagos[m.docId]??=[]).push(m);(movCta[m.cuentaId]??=[]).push(m)}
  for(const c of['docs','cuentas','empresas'])for(const id in S[c])S[c][id].id=id}
const sg=d=>d.libro==='venta'?1:-1;
const bruto=d=>d.montoCaja??d.total;
const pagado=d=>(pagos[d.id]||[]).reduce((a,m)=>a+m.monto*sg(d),0);
const saldoDoc=d=>d.cerrado?0:bruto(d)-pagado(d);
const abierto=d=>Math.abs(saldoDoc(d))>=1;
let E='';// empresa elegida, '' = todas
const enE=x=>!E||x.empresaId===E;
const cuentas=()=>Object.values(S.cuentas).filter(enE);
/* saldoInicio es el saldo al comenzar el día fechaInicio */
const saldoCta=(c,f)=>c.saldoInicio+(movCta[c.id]||[]).reduce((a,m)=>a+(m.fecha>=c.fechaInicio&&m.fecha<=f?m.monto:0),0);
const saldoTot=f=>cuentas().reduce((a,c)=>a+saldoCta(c,f),0);
function conc(c,f){let enTr=0,ya=0;for(const m of movCta[c.id]||[]){if(m.fecha<c.fechaInicio||m.fecha>f)continue;if(m.conciliado&&m.conciliado<=f)ya+=m.monto;else enTr+=m.monto}
  const s=S.saldos[c.id+'_'+f];return{libro:c.saldoInicio+ya+enTr,enTr,esp:c.saldoInicio+ya,banco:s?.monto,dif:s?s.monto-(c.saldoInicio+ya):null}}
const plazo=(rut,libro)=>S.plazos[norm(rut)]?.dias??S.ajustes.general?.[libro==='venta'?'diasVenta':'diasCompra']??30;
/* Eventos reales y proyectados del alcance elegido */
function eventos(){const H=hoy(),r=[],p=[];
  for(const c of cuentas())for(const m of movCta[c.id]||[])if(m.fecha>=c.fechaInicio)(m.fecha<=H?r:p).push({f:m.fecha,n:m.monto,t:m.glosa});
  for(const d of Object.values(S.docs))if(enE(d)&&abierto(d))p.push({f:d.fechaPago<H?H:d.fechaPago,n:sg(d)*saldoDoc(d),t:d.razon+(d.folio?' '+d.folio:''),at:d.fechaPago<H,id:d.id});
  return{r,p}}

/* ===== Avisos y diálogos ===== */
let tt;function toast(t,accion,fn){const e=$('#toast');e.innerHTML=`<span>${h(t)}</span>${accion?`<button class="lk">${h(accion)}</button>`:''}`;e.hidden=false;if(accion)e.querySelector('button').onclick=()=>{e.hidden=true;fn()};clearTimeout(tt);tt=setTimeout(()=>e.hidden=true,accion?8000:4500)}
function avisa(t,b,fn){const a=$('#aviso');a.hidden=!t;a.innerHTML=h(t||'')+(b?` <button class="lk">${h(b)}</button>`:'');if(b)a.querySelector('button').onclick=fn}
function dlg(tit,cuerpo,ok,fn,extra=''){const d=$('#d');d.innerHTML=`<form><h2>${h(tit)}</h2>${cuerpo}<p class="neg" id="de"></p><div class="fin">${extra}<button type="button" class="b" data-x>${ok?'Cancelar':'Cerrar'}</button>${ok?`<button class="b p">${h(ok)}</button>`:''}</div></form>`;
  d.querySelector('[data-x]').onclick=()=>d.close();
  d.querySelector('form').onsubmit=e=>{e.preventDefault();if(!ok)return d.close();const err=fn(Object.fromEntries(new FormData(e.target)),e.target);if(err)$('#de').textContent=err;else d.close()};
  if(!d.open)d.showModal();return d}
const opt=(l,s)=>l.map(([v,t])=>`<option value="${h(v)}" ${v===s?'selected':''}>${h(t)}</option>`).join('');
const optCta=(e,s)=>opt(Object.values(S.cuentas).filter(c=>!e||c.empresaId===e).map(c=>[c.id,c.nombre+(e?'':' ('+(S.empresas[c.empresaId]?.sigla||'')+')')]),s);
const optEmp=s=>opt(Object.values(S.empresas).map(e=>[e.id,e.nombre]),s);

/* ===== Flujo ===== */
let gran='semana',abiertoPer=null;
function vFlujo(){
  if(!Object.keys(S.empresas).length)return`<h1>Partamos por tus empresas</h1><p>Agrega cada empresa y su cuenta bancaria con el saldo de hoy. Después importa los libros de Laudus.</p><p class="row"><button class="b p" data-a="mis4">Agregar mis 4 empresas</button><button class="b" data-a="nuevaEmp">Agregar otra empresa</button>${nube?'':'<button class="b" data-a="demo">Probar con datos de ejemplo</button>'}</p>`;
  const H=hoy(),cs=cuentas(),{r,p}=eventos(),S0=saldoTot(H);
  // serie diaria: 21 días atrás, 60 adelante
  const serie=[];const pd={};p.forEach(e=>pd[e.f]=(pd[e.f]||0)+e.n);let s=S0;
  for(let i=-21;i<=60;i++){const f=mas(H,i);if(i<=0)serie.push({f,s:i?saldoTot(f):S0+(pd[H]||0),real:i<0});if(i===0)s=S0+(pd[H]||0);if(i>0){s+=pd[f]||0;serie.push({f,s})}}
  const fut=serie.filter(x=>!x.real),min=fut.reduce((a,b)=>b.s<a.s?b:a);graf=serie;
  // períodos
  const K={dia:[f=>f,(f,n)=>mas(f,n),3,14],semana:[lun,(f,n)=>mas(f,7*n),4,9],mes:[f=>f.slice(0,8)+'01',(f,n)=>masMes(f,n),3,6]}[gran];
  const ini=K[0](H),filas=[];let antes=0;const desde=cs.length?cs.map(c=>c.fechaInicio).sort()[0]:H;
  for(let i=-K[2];i<=K[3];i++){const a=K[1](ini,i),z=mas(K[1](ini,i+1),-1);if(z<desde&&i<0)continue;
    const ev=[...r,...p].filter(e=>e.f>=a&&e.f<=z),ing=ev.reduce((x,e)=>x+(e.n>0?e.n:0),0),egr=ev.reduce((x,e)=>x+(e.n<0?e.n:0),0);
    const si=filas.length?filas.at(-1).sf:saldoTot(mas(a,-1));filas.push({a,z,ev,ing,egr,si,sf:si+ing+egr,hoy:a<=H&&z>=H});antes=z}
  const desp=p.filter(e=>e.f>antes).reduce((x,e)=>x+e.n,0),atr=p.filter(e=>e.at),atrN=atr.reduce((x,e)=>x+e.n,0);
  const nom=x=>gran==='dia'?ff(x.a,{weekday:'short',day:'numeric',month:'short'}):gran==='mes'?ff(x.a,{month:'long',year:'numeric'}):corta(x.a)+' al '+corta(x.z);
  const sinCta=!cs.length?`<p class="tag o">Falta la cuenta bancaria. <button class="lk" data-a="nuevaCta">Agregar cuenta</button></p>`:'';
  const dif=cs.map(c=>{const u=Object.keys(S.saldos).filter(k=>S.saldos[k].cuentaId===c.id).map(k=>S.saldos[k].fecha).sort().at(-1);return u?[c,u,conc(c,u).dif]:null}).filter(x=>x&&x[2]);
  return`<section class="banda"><div class="cif"><div><span>Saldo hoy</span><b>${$m(S0)}</b></div><div class="bajo"><span>Saldo más bajo en 60 días, ${corta(min.f)}</span><b>${$m(min.s)}</b></div></div>
  <svg id="gr" role="img" aria-label="Saldo diario real y proyectado"></svg><div id="tip">Línea continua: real. Punteada: proyectado según fecha de pago.</div></section>${sinCta}
  ${atr.length?`<p>${atr.length} documento${atr.length>1?'s':''} con fecha de pago pasada (${$m(atrN)}). Se proyecta${atr.length>1?'n':''} para hoy. <button class="lk" data-a="verAtr">Revisar</button></p>`:''}
  ${dif.map(([c,u,n])=>`<p class="neg">${h(c.nombre)} no cuadra al ${ff(u)}: diferencia ${$m(n)}. <button class="lk" data-a="irBanco" data-id="${c.id}" data-f="${u}">Conciliar</button></p>`).join('')}
  <div class="seg">${[['dia','Día'],['semana','Semana'],['mes','Mes']].map(([k,t])=>`<button data-a="gran" data-id="${k}" aria-pressed="${k===gran}">${t}</button>`).join('')}</div>
  <div class="cab"><span>Período</span><span class="n">Saldo inicial</span><span class="n">Ingresos</span><span class="n">Egresos</span><span class="n">Saldo final</span></div>
  ${filas.map(x=>`<button class="per ${x.hoy?'hoy':''}" data-a="per" data-id="${x.a}" aria-expanded="${abiertoPer===x.a}"><b>${nom(x)}</b><b class="n">${md(x.sf)}</b><i data-l="Inicial">${$m(x.si)}</i><span class="io"><span data-l="+">${$m(x.ing)}</span><span data-l="">${$m(x.egr)}</span></span></button>${abiertoPer===x.a?`<div class="det">${x.ev.sort((a,b)=>Math.abs(b.n)-Math.abs(a.n)).slice(0,60).map(e=>`<div><span>${corta(e.f)}, ${h(e.t)}${e.id?' <span class="tag">proyectado</span>':''}</span><b class="n">${md(e.n)}</b></div>`).join('')||'<p class="mut">Sin movimientos.</p>'}${x.ev.length>60?`<p class="mut">Se muestran los 60 mayores de ${x.ev.length}.</p>`:''}</div>`:''}`).join('')}
  ${desp?`<p class="mut">Después del ${ff(antes)} quedan ${$m(desp)} netos por mover.</p>`:''}`}
let graf=[];
function dibuja(){const g=$('#gr');if(!g||!graf.length)return;const W=g.clientWidth,A=g.clientHeight,P=[14,10,24,W<600?46:58];
  const ys=graf.map(x=>x.s),lo=Math.min(0,...ys),hi=Math.max(1,...ys),X=i=>P[3]+i*(W-P[3]-P[1])/(graf.length-1),Y=v=>P[0]+(hi-v)*(A-P[0]-P[2])/(hi-lo);
  const cp=n=>{const a=Math.abs(n);return(n<0?'-':'')+(a>=1e6?nf.format(a/1e6)+' MM':a>=1e3?nf.format(a/1e3)+' M':nf.format(a))};
  const paso=(a,b)=>{let d='';for(let i=a;i<=b;i++)d+=i===a?`M${X(i)},${Y(ys[i])}`:`H${X(i)}V${Y(ys[i])}`;return d};const k=graf.findIndex(x=>!x.real);
  const raw=(hi-lo)/3,pt=10**Math.floor(Math.log10(raw)),st=[1,2,5,10].map(m=>m*pt).find(m=>m>=raw)||raw,tk=[];for(let v=Math.ceil(lo/st)*st;v<=hi;v+=st)tk.push(v);
  const im=ys.indexOf(Math.min(...ys.slice(k)),k);
  g.innerHTML=tk.map(v=>`<line x1="${P[3]}" x2="${W-P[1]}" y1="${Y(v)}" y2="${Y(v)}" stroke="#fff" stroke-opacity="${Math.abs(v)<1?.6:.16}"/><text x="${P[3]-6}" y="${Y(v)+4}" text-anchor="end" fill="#cfe3d9" font-size="12">${cp(v)}</text>`).join('')+
  graf.map((x,i)=>i===k||(i-k)%(W<600?28:14)===0&&i>6?`<text x="${X(i)}" y="${A-6}" text-anchor="${i>graf.length-5?'end':'middle'}" fill="#cfe3d9" font-size="12">${i===k?'Hoy':corta(x.f)}</text>`:'').join('')+
  `<path d="${paso(0,k)}" fill="none" stroke="#fff" stroke-width="2"/><path d="${paso(k,graf.length-1)}" fill="none" stroke="#fff" stroke-width="2" stroke-dasharray="5 4"/><circle cx="${X(im)}" cy="${Y(ys[im])}" r="5" fill="#f3c552" stroke="#17463a" stroke-width="2"/><line id="cz" y1="${P[0]}" y2="${A-P[2]}" stroke="#f3c552" visibility="hidden"/>`;
  g.onpointermove=g.onpointerdown=e=>{const i=Math.max(0,Math.min(graf.length-1,Math.round((e.clientX-g.getBoundingClientRect().left-P[3])/(W-P[3]-P[1])*(graf.length-1)))),x=graf[i],c=$('#cz');c.setAttribute('x1',X(i));c.setAttribute('x2',X(i));c.setAttribute('visibility','visible');$('#tip').textContent=`${ff(x.f)}: ${$m(x.s)} ${x.real?'real':'proyectado'}`}}
addEventListener('resize',dibuja);

/* ===== Pagos y cobros ===== */
const P={libro:'compra',f:'todas',q:'',sel:new Set(),max:100};
function listaDocs(){const H=hoy(),q=norm(P.q),dom=mas(lun(H),6);
  return Object.values(S.docs).filter(d=>enE(d)&&d.libro===P.libro&&(P.f==='listas'?!abierto(d):abierto(d))&&(P.f!=='atrasadas'||d.fechaPago<H)&&(P.f!=='semana'||d.fechaPago<=dom)&&(!q||norm(d.razon+d.folio+d.rut+d.concepto).includes(q)))
  .sort((a,b)=>P.f==='listas'?(b.fechaPago>a.fechaPago?1:-1):(a.fechaPago<b.fechaPago?-1:a.fechaPago>b.fechaPago?1:a.razon.localeCompare(b.razon)))}
function vPagos(){const c=P.libro==='compra';
  return`<div class="seg"><button data-a="libro" data-id="compra" aria-pressed="${c}">Por pagar</button><button data-a="libro" data-id="venta" aria-pressed="${!c}">Por cobrar</button></div>
  <div class="row"><input id="q" type="search" placeholder="Buscar nombre, folio o RUT" value="${h(P.q)}" aria-label="Buscar" style="flex:1 1 240px;width:auto"><button class="b" data-a="ir" data-id="importar">Actualizar desde Laudus</button><button class="b" data-a="manual">${c?'Agregar otro pago':'Agregar otro ingreso'}</button>${window.DEMO?'':'<button class="b" data-a="excel">Exportar a Excel</button>'}</div>
  <div class="seg">${[['todas','Pendientes'],['atrasadas','Atrasadas'],['semana','Esta semana'],['listas',c?'Pagadas':'Cobradas']].map(([k,t])=>`<button data-a="filtro" data-id="${k}" aria-pressed="${k===P.f}">${t}</button>`).join('')}</div><div id="lista">${lista()}</div>`}
function lista(){const l=listaDocs(),H=hoy(),c=P.libro==='compra',fin=P.f==='listas';
  if(!l.length)return`<p>${P.q?'Nada coincide con tu búsqueda.':Object.keys(S.docs).length?'No hay documentos en este filtro.':'Aún no hay documentos. <button class="lk" data-a="ir" data-id="importar">Traer desde Laudus</button>'}</p>`;
  return`<p class="row"><span class="mut" style="flex:1">${l.length} documentos, ${$m(l.reduce((a,d)=>a+(fin?bruto(d):saldoDoc(d)),0))}</span>${fin?'':'<button class="lk" data-a="selTodo">Seleccionar lista</button>'}</p>`+l.slice(0,P.max).map(d=>{const at=!fin&&d.fechaPago<H,pg=pagado(d);
  return`<div class="doc">${fin?'<span></span>':`<input type="checkbox" data-s="${h(d.id)}" ${P.sel.has(d.id)?'checked':''} aria-label="Seleccionar ${h(d.razon)}">`}<button class="q" data-a="doc" data-id="${h(d.id)}"><b>${h(d.razon)}</b><span class="mut">${E?'':h(S.empresas[d.empresaId]?.sigla||'')+', '}${h(d.tipo)} ${h(d.folio)}${d.concepto?', '+h(d.concepto):''}${fin?'':'. Vence '+corta(d.vencimiento)}</span>${pg&&!fin?` <span class="tag o">Abonado ${$m(pg)}</span>`:''}${d.cerrado?` <span class="tag">${h(d.cerrado)}</span>`:''}</button><b class="n">${md(fin?bruto(d):saldoDoc(d))}</b>
  <div class="fe">${fin?`<span>${(pagos[d.id]||[]).map(m=>ff(m.fecha)).join(', ')}</span>`:`<label class="${at?'neg':''}">${c?'Pago':'Cobro'} <input type="date" data-fp="${h(d.id)}" value="${d.fechaPago}"></label>`}</div>${fin?'':`<button class="b" data-a="pagar" data-id="${h(d.id)}">${c?'Dar por pagada':'Dar por cobrada'}</button>`}</div>`}).join('')+(l.length>P.max?`<button class="b" data-a="mas">Mostrar más (${l.length-P.max})</button>`:'')}
function barra(){for(const i of P.sel)if(!S.docs[i]||!abierto(S.docs[i])||!enE(S.docs[i]))P.sel.delete(i);const e=$('#sel'),n=P.sel.size;e.hidden=vista!=='pagos'||!n;if(!n)return;const t=[...P.sel].reduce((a,i)=>a+saldoDoc(S.docs[i]),0);
  e.innerHTML=`<b>${n} seleccionada${n>1?'s':''}, ${$m(t)}</b><button class="b p" data-a="pagarSel">${P.libro==='compra'?'Dar por pagadas':'Dar por cobradas'}</button><button class="b" data-a="mover">Cambiar fecha</button><button class="b" data-a="cerrar">Cerrar sin banco</button><button class="b" data-a="limpia">Quitar</button>`}
function dPagar(ids){const ds=ids.map(i=>S.docs[i]).filter(d=>d&&abierto(d));if(!ds.length)return;
  const e0=ds[0].empresaId,c=ds[0].libro==='compra',v=c?'pagada':'cobrada';if(ds.some(d=>d.empresaId!==e0))return toast('Selecciona documentos de una sola empresa por pago.');
  const cs=Object.values(S.cuentas).filter(x=>x.empresaId===e0);if(!cs.length)return dCta(null,e0);
  const t=ds.reduce((a,d)=>a+saldoDoc(d),0),uno=ds.length===1;
  dlg(uno?ds[0].razon:`${ds.length} documentos`,`<p>${uno?h(ds[0].tipo+' '+ds[0].folio):h([...new Set(ds.map(d=>d.razon))].slice(0,4).join(', '))}</p>${uno?`<label class="f">Monto<input name="monto" inputmode="numeric" value="${nf.format(t)}"></label><p class="mut">Si anotas menos, el resto queda pendiente.</p>`:`<p><b>Total ${$m(t)}</b></p>`}<label class="f">Fecha real<input type="date" name="fecha" value="${hoy()}" required></label><label class="f">Cuenta<select name="cta">${optCta(e0)}</select></label>`,'Dar por '+v+(uno?'':'s'),f=>{
    const ct=S.cuentas[f.cta];if(!esF(f.fecha))return'Falta la fecha.';if(f.fecha<ct.fechaInicio)return`La cuenta parte el ${ff(ct.fechaInicio)}. Usa una fecha desde ese día, o ciérrala sin movimiento de banco.`;
    let m=null;if(uno){m=num(f.monto);if(!m)return'Escribe un monto válido.';if(Math.sign(m)!==Math.sign(t))return'El monto debe tener el mismo signo que el documento.';if(Math.abs(m)>Math.abs(t))return`El monto supera lo pendiente (${$m(t)}).`}
    const lote=uid(),ops=ds.map((d,i)=>['movs',lote+i,{empresaId:e0,cuentaId:f.cta,docId:d.id,fecha:f.fecha,monto:sg(d)*(m??saldoDoc(d)),glosa:d.razon+' '+d.folio,conciliado:null}]);
    P.sel.clear();put(ops);toast(uno?(m!==t?'Abono registrado':'Registrada como '+v):`${ds.length} registradas`,'Deshacer',()=>put(ops.map(o=>[o[0],o[1],null])))})}
function dDoc(id){const d=S.docs[id];if(!d)return;const ms=pagos[id]||[],c=d.libro==='compra';
  const x=dlg(d.razon,`<p class="mut">${h(S.empresas[d.empresaId]?.nombre)}. ${h(d.tipo)} ${h(d.folio)}. RUT ${h(d.rut||'sin dato')}</p><p>${h(d.concepto)}</p><p>Emitida el ${ff(d.fecha)}. Total ${$m(d.total)}. <b>Pendiente ${$m(saldoDoc(d))}</b></p>
  ${d.montoAuto!=null?`<p class="mut">Retención de ${$m(Math.abs(d.total-d.montoAuto))}, ya descontada del monto a pagar. Se paga aparte al SII.</p>`:''}
  <div class="g2"><label class="f">Vencimiento<input type="date" name="venc" value="${d.vencimiento}" required></label><label class="f">Fecha de ${c?'pago':'cobro'}<input type="date" name="fp" value="${d.fechaPago}" required></label><label class="f">Monto a ${c?'pagar':'cobrar'}<input name="mc" inputmode="numeric" value="${nf.format(bruto(d))}"></label>${d.rut?`<label class="f">Plazo habitual, en días<input name="pz" type="number" min="0" max="365" value="${plazo(d.rut,d.libro)}"></label>`:''}</div>
  <label class="f">Nota<input name="nota" value="${h(d.nota)}"></label>
  ${ms.length?'<h2>Pagos registrados</h2>'+ms.map(m=>`<div class="li"><span>${ff(m.fecha)}, ${h(S.cuentas[m.cuentaId]?.nombre)}${m.conciliado?' (conciliado)':''}</span><b>${$m(m.monto*sg(d))}</b>${m.conciliado?'':`<button type="button" class="lk" data-del="${m.id}">Deshacer</button>`}</div>`).join(''):''}`,'Guardar cambios',f=>{
    if(!esF(f.venc)||!esF(f.fp))return'Revisa las fechas.';const mc=num(f.mc);if(!mc)return'Revisa el monto.';
    const ch={vencimiento:f.venc,fechaPago:f.fp,nota:f.nota,montoCaja:mc===d.total&&d.montoAuto==null?null:mc};
    if(f.venc!==d.vencimiento){ch.vencManual=true;if(f.fp===d.fechaPago&&!d.fpManual)ch.fechaPago=f.venc}if(ch.fechaPago!==d.fechaPago&&f.fp!==d.fechaPago)ch.fpManual=true;
    const ops=[['docs',id,ch]];
    if(d.rut&&f.pz!==''&&+f.pz!==plazo(d.rut,d.libro)){const k=norm(d.rut),n=+f.pz;ops.push(['plazos',k,{rut:d.rut,nombre:d.razon,dias:n}]);
      for(const o of Object.values(S.docs))if(norm(o.rut)===k&&abierto(o)&&!o.vencManual&&!o.vencLaudus){const v=mas(o.fecha,n);if(o.id===id&&ch.vencManual)continue;ops.push(['docs',o.id,{vencimiento:v,...(o.fpManual||(o.id===id&&ch.fpManual)?{}:{fechaPago:v})}])}}
    put(ops);toast('Cambios guardados')},
  (d.cerrado?'<button type="button" class="b" data-re>Reabrir</button>':'')+(!ms.length?'<button type="button" class="b r" data-bo>Eliminar</button>':''));
  x.querySelectorAll('[data-del]').forEach(b=>b.onclick=()=>{put([['movs',b.dataset.del,null]]);dDoc(id)});
  const re=x.querySelector('[data-re]');if(re)re.onclick=()=>{put([['docs',id,{cerrado:null}]]);x.close()};
  const bo=x.querySelector('[data-bo]');if(bo)bo.onclick=()=>{const cp={...d};delete cp.id;put([['docs',id,null]]);x.close();toast('Documento eliminado','Deshacer',()=>put([['docs',id,cp]]))}}
function dManual(){const c=P.libro==='compra';dlg(c?'Otro pago':'Otro ingreso',`<p class="mut">Para lo que no viene en el libro: ${c?'sueldos, impuestos, cuotas de crédito, arriendos':'préstamos, aportes, devoluciones'}.</p><label class="f">Empresa<select name="e">${optEmp(E)}</select></label><label class="f">Detalle<input name="r" required maxlength="80"></label><label class="f">Monto<input name="m" inputmode="numeric" required></label><div class="g2"><label class="f">Fecha de ${c?'pago':'cobro'}<input type="date" name="f" value="${hoy()}" required></label><label class="f">Repetir cada mes, veces<input name="n" type="number" min="1" max="60" value="1"></label></div>`,'Agregar',f=>{
  const m=num(f.m);if(!f.e)return'Primero agrega una empresa.';if(!(m>0))return'Escribe un monto mayor que cero.';const g=uid(),n=Math.max(1,Math.min(60,+f.n||1));
  put(Array.from({length:n},(_,i)=>{const v=masMes(f.f,i);return['docs','man_'+g+'_'+i,{empresaId:f.e,libro:P.libro,origen:'manual',tipo:n>1?`Cuota ${i+1} de ${n}`:'Otro',folio:'',rut:'',razon:f.r.trim(),concepto:'',fecha:hoy(),total:m,vencimiento:v,fechaPago:v,vencManual:true}]}));toast('Agregado')})}
function excel(){const l=listaDocs().map(d=>({Empresa:S.empresas[d.empresaId]?.nombre,Tipo:d.tipo,Folio:d.folio,RUT:d.rut,'Razón social':d.razon,Concepto:d.concepto,Emisión:ff(d.fecha),Vencimiento:ff(d.vencimiento),'Fecha de pago':ff(d.fechaPago),Total:d.total,Pendiente:saldoDoc(d),Nota:d.nota||''}));
  const w=XLSX.utils.book_new();XLSX.utils.book_append_sheet(w,XLSX.utils.json_to_sheet(l),P.libro==='compra'?'Por pagar':'Por cobrar');XLSX.writeFile(w,`${P.libro==='compra'?'Pagos':'Cobros'} ${hoy()}.xlsx`)}

/* ===== Banco ===== */
const B={c:'',f:''};
function vBanco(){const cs=cuentas();if(!cs.length)return`<h1>Banco</h1><p>Agrega una cuenta con su saldo para empezar a conciliar.</p><button class="b p" data-a="nuevaCta">Agregar cuenta</button>`;
  if(!cs.some(c=>c.id===B.c))B.c=cs[0].id;if(!B.f)B.f=hoy();const c=S.cuentas[B.c],k=conc(c,B.f);
  const ms=(movCta[c.id]||[]).filter(m=>m.fecha>=c.fechaInicio&&m.fecha<=B.f&&(!m.conciliado||m.conciliado>=B.f)).sort((a,b)=>a.fecha<b.fecha?-1:a.fecha>b.fecha?1:0);
  const cal=k.dif?ms.filter(m=>!m.conciliado&&m.monto===k.dif):[],inv=k.dif?ms.filter(m=>m.conciliado===B.f&&m.monto===-k.dif):[];
  const hist=Object.values(S.saldos).filter(s=>s.cuentaId===c.id).sort((a,b)=>a.fecha<b.fecha?1:-1).slice(0,30);
  return`<h1>Conciliar banco</h1><div class="ban"><div><label class="f">Cuenta<select id="bc">${optCta(E,B.c)}</select></label><label class="f">Saldo al cierre del día<input type="date" id="bf" value="${B.f}" min="${c.fechaInicio}"></label>
  <form id="bs"><label class="f">Saldo que muestra el banco<span class="row" style="flex-wrap:nowrap"><input id="bm" inputmode="numeric" value="${k.banco==null?'':nf.format(k.banco)}" placeholder="Ej. 12.500.000"><button class="b p">Guardar</button></span></label></form>
  <div class="cuad"><div><span>Saldo según la app</span><span>${md(k.libro)}</span></div><div><span>Aún no pasa por el banco</span><span>${md(-k.enTr)}</span></div><div class="tot"><span>Debería haber en el banco</span><span>${md(k.esp)}</span></div>${k.banco==null?'':`<div><span>Saldo del banco</span><span>${md(k.banco)}</span></div><div class="fin"><span>${k.dif?'Diferencia':'Cuadrado'}</span><span>${k.dif?md(k.dif):'$0'}</span></div>`}</div>
  ${cal.length?`<p>La diferencia calza con: <b>${h(cal[0].glosa)}</b>. Márcalo si ya pasó.</p>`:inv.length?`<p>La diferencia calza con <b>${h(inv[0].glosa)}</b>, que está marcado. Revisa si de verdad pasó.</p>`:k.dif?`<p>Falta registrar ${k.dif<0?'un egreso':'un ingreso'} por ${$m(Math.abs(k.dif))}, o marcar lo que ya pasó.</p>`:''}
  <button class="b" data-a="nuevoMov">Agregar movimiento del banco</button>
  </div><div><h2>Marca lo que ya aparece en el banco</h2>${ms.map(m=>`<div class="mv"><input type="checkbox" data-c="${m.id}" ${m.conciliado&&m.conciliado<=B.f?'checked':''} aria-label="Ya pasó: ${h(m.glosa)}"><span>${h(m.glosa)}<br><span class="mut">${ff(m.fecha)}</span></span><b class="n">${md(m.monto)}</b>${m.conciliado?'<span></span>':`<button data-a="delMov" data-id="${m.id}" aria-label="Eliminar movimiento">×</button>`}</div>`).join('')||'<p class="mut">No hay movimientos pendientes a esta fecha.</p>'}
  <h2>Saldos registrados</h2>${hist.map(s=>{const n=conc(c,s.fecha).dif;return`<div class="li"><button class="lk" data-a="irBanco" data-id="${c.id}" data-f="${s.fecha}">${ff(s.fecha)}</button><span>${$m(s.monto)}</span><span class="${n?'neg':'mut'}">${n?'Dif. '+$m(n):'Cuadrado'}</span></div>`}).join('')||'<p class="mut">Todavía no registras saldos.</p>'}</div></div>`}
function dMov(){const c=S.cuentas[B.c],otras=Object.values(S.cuentas).filter(x=>x.id!==c.id);dlg('Movimiento del banco',`<label class="f">Tipo<select name="t"><option value="-1">Egreso</option><option value="1">Ingreso</option>${otras.length?'<option value="tr">Traspaso a otra cuenta</option>':''}</select></label><label class="f" id="ld" hidden>Cuenta de destino<select name="d">${opt(otras.map(x=>[x.id,x.nombre+' ('+(S.empresas[x.empresaId]?.sigla||'')+')']))}</select></label><label class="f">Detalle<input name="g" required maxlength="80" placeholder="Ej. comisión de mantención"></label><div class="g2"><label class="f">Monto<input name="m" inputmode="numeric" required></label><label class="f">Fecha<input type="date" name="f" value="${B.f}" required></label></div><label class="row"><input type="checkbox" name="k" checked> Ya aparece en el banco</label>`,'Agregar',f=>{
  const m=num(f.m);if(!(m>0))return'Escribe un monto mayor que cero.';if(f.f<c.fechaInicio)return`La cuenta parte el ${ff(c.fechaInicio)}.`;const tr=f.t==='tr',id=uid(),k=f.k?(f.f>B.f?f.f:B.f):null,o=tr&&S.cuentas[f.d];if(o&&f.f<o.fechaInicio)return`La cuenta de destino parte el ${ff(o.fechaInicio)}.`;
  const ops=[['movs',id,{empresaId:c.empresaId,cuentaId:c.id,docId:null,fecha:f.f,monto:tr?-m:m*+f.t,glosa:f.g.trim(),conciliado:k}]];if(tr)ops.push(['movs',id+'d',{empresaId:o.empresaId,cuentaId:o.id,docId:null,fecha:f.f,monto:m,glosa:f.g.trim(),conciliado:null}]);put(ops);toast('Movimiento agregado')});
  $('#d [name=t]').onchange=e=>$('#ld').hidden=e.target.value!=='tr'}

/* ===== Importar ===== */
const SIN={tipo:'TIPO TIPODOC TIPODOCUMENTO DOCUMENTO TIPODTE',folio:'FACTURA FOLIO NUMERO NRO NDOCUMENTO NUMERODOCUMENTO NFACTURA NROFACTURA NUMEROFACTURA NDOC',fecha:'FECHA FECHAEMISION FECHADOCUMENTO FECHADOCTO EMISION FECHAFACTURA',venc:'VENCIMIENTO FECHAVENCIMIENTO FECHADEVENCIMIENTO FECHAVENC VENCE FVENCIMIENTO',rut:'RUT RUTCLIENTE RUTPROVEEDOR',razon:'RAZONSOCIAL CLIENTE PROVEEDOR NOMBRE NOMBRECLIENTE NOMBREPROVEEDOR',concepto:'CONCEPTO GLOSA DESCRIPCION OBSERVACIONES DETALLE',total:'TOTAL MONTOTOTAL TOTALDOCUMENTO TOTALFACTURA'};
const NOM={tipo:'Tipo de documento',folio:'Número o folio',fecha:'Fecha de emisión',venc:'Vencimiento (opcional)',rut:'RUT',razon:'Razón social',concepto:'Concepto (opcional)',total:'Total'};
const DTE={30:'Factura',32:'Factura Exenta',33:'Factura Electrónica',34:'Factura Exenta Electrónica',35:'Boleta',39:'Boleta Electrónica',45:'Factura de Compra',46:'Factura Propia de Compras Electrónica',55:'Nota de Débito',56:'Nota de Débito Electrónica',60:'Nota de Crédito',61:'Nota de Crédito Electrónica'};
let I=null;
function clase(t){const n=norm(t);return n.includes('CREDITO')?'NC':n.includes('DEBITO')?'ND':n.includes('PROPIA')||n.includes('FACTURADECOMPRA')?'FC':n.includes('EXENTA')||n.includes('NOAFECTA')?'FE':n.includes('BOLETA')?'BO':n.includes('FACTURA')?'FA':n||'OT'}
async function leer(file){
  const buf=await file.arrayBuffer();let wb;
  if(/\.(csv|txt)$/i.test(file.name)){let t;try{t=new TextDecoder('utf-8',{fatal:true}).decode(buf)}catch{t=new TextDecoder('windows-1252').decode(buf)}wb=XLSX.read(t,{type:'string',raw:true})}
  else wb=XLSX.read(buf,{type:'array'});
  let mejor=null;for(const n of wb.SheetNames){const m=XLSX.utils.sheet_to_json(wb.Sheets[n],{header:1,raw:true,defval:null});
    m.slice(0,30).forEach((r,i)=>{const hs=r.map(norm),map={};for(const k in SIN){const j=hs.findIndex(x=>x&&SIN[k].split(' ').includes(x));if(j>=0)map[k]=j}const n=Object.keys(map).length;if(n>(mejor?.n??1))mejor={n,i,map,hs:r.map((x,j)=>String(x??'Columna '+(j+1))),filas:m.slice(i+1),d1904:!!wb.Workbook?.WBProps?.date1904}})}
  if(!mejor)throw Error('No reconozco los encabezados. El archivo debe traer una fila con títulos como TIPO, FACTURA, FECHA, RUT y TOTAL.');
  const nom=norm(file.name),es=Object.values(S.empresas),tok=file.name.toUpperCase().split(/[^A-Z0-9]+/),emp=es.find(e=>e.sigla&&tok.includes(e.sigla.toUpperCase()))||es.find(e=>nom.includes(norm(e.nombre)));
  const enc=mejor.hs.map(norm).join();
  return{...mejor,nombre:file.name,emp:emp?.id||E||(es.length===1?es[0].id:''),libro:nom.includes('VENTA')||/CLIENTE/.test(enc)&&!nom.includes('COMPRA')?'venta':'compra',previas:false,corte:''}}
function fechas(I){ // decide dd/mm o mm/dd mirando toda la columna de texto
  let mdy=false;for(const k of['fecha','venc'])if(I.map[k]!=null)for(const r of I.filas){const m=/^\s*(\d{1,2})[\/\-.](\d{1,2})[\/\-.]\d{2,4}/.exec(String(r[I.map[k]]??''));if(m&&+m[2]>12)mdy=true}
  return v=>{if(v==null||v==='')return null;if(typeof v==='number'){if(v<20000||v>80000)return null;const d=XLSX.SSF.parse_date_code(v,{date1904:I.d1904});return d?`${d.y}-${String(d.m).padStart(2,'0')}-${String(d.d).padStart(2,'0')}`:null}
    let m=/^\s*(\d{4})-(\d\d)-(\d\d)/.exec(v);if(m)return m.slice(1).join('-');m=/^\s*(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})/.exec(v);if(!m)return null;let[,a,b,y]=m;if(mdy)[a,b]=[b,a];if(+b>12||+a>31||!+a||!+b)return null;if(y.length===2)y='20'+y;return`${y}-${b.padStart(2,'0')}-${a.padStart(2,'0')}`}}
/* Une documentos entrantes (Excel o API) con lo guardado, sin duplicar.
   Orden para reconocer uno existente: id de Laudus, luego empresa+libro+clase+folio+RUT, luego folio+RUT+total. */
const DELIBRO=['FA','FE','FC','NC','ND'];
function fusiona(items,emp,libro,{corte,api}={}){
  const R={nuevas:[],cambian:[],igual:0,anuladas:0,ojo:[],suma:0,otros:0,nOtros:0,ops:[],vistos:new Set()},vis={},porL={},porF={};
  for(const d of Object.values(S.docs))if(d.empresaId===emp&&d.libro===libro&&d.origen!=='manual'){if(d.laudusId)porL[d.laudusId]=d;(porF[norm(d.folio)+'|'+norm(d.rut)]??=[]).push(d)}
  for(const x of items){
    const tipo=DTE[x.tipo]||x.tipo||DTE[x.tipoId]||'Factura';
    const cl=clase(tipo),total=cl==='NC'?-Math.abs(x.total):x.total;
    let id=[emp,libro,cl,norm(x.folio),norm(x.rut)].join('_');vis[id]=(vis[id]||0)+1;if(vis[id]>1)id+='_'+vis[id];
    let ex=x.laudusId&&porL[x.laudusId]||S.docs[id];
    if(ex&&x.laudusId&&ex.laudusId&&ex.laudusId!==x.laudusId){ex=null;id+='_L'+x.laudusId}
    if(!ex){const c=(porF[norm(x.folio)+'|'+norm(x.rut)]||[]).filter(d=>d.total===total&&!R.vistos.has(d.id)&&!(x.laudusId&&d.laudusId));if(c.length===1)ex=c[0]}
    if(ex)R.vistos.add(ex.id);
    if(x.nula){if(ex&&!ex.cerrado){if((pagos[ex.id]||[]).length)R.ojo.push(`${ex.razon} ${ex.folio}: anulada en Laudus, pero tiene pagos registrados`);else{R.anuladas++;R.ops.push(['docs',ex.id,{cerrado:'Anulada en Laudus',laudusId:x.laudusId}])}}continue}
    if(DELIBRO.includes(cl))R.suma+=total;else{R.otros+=total;R.nOtros++}if(x.revisar)R.ojo.push(`${x.razon} ${x.folio}: revisa el monto a pagar, la retención no calza con el total`);
    const neto=x.retencion?total-Math.sign(total)*x.retencion:null,v=x.venc||mas(x.fecha,plazo(x.rut,libro));
    if(ex){const n={},ch=[];if(ex.total!==total){n.total=total;ch.push('total')}if(ex.fecha!==x.fecha){n.fecha=x.fecha;ch.push('fecha')}
      if(!ex.vencManual&&v!==ex.vencimiento&&(x.venc||!ex.vencLaudus&&ch.includes('fecha'))){n.vencimiento=v;if(!ex.fpManual)n.fechaPago=v;ch.push('vencimiento')}
      if(x.venc&&!ex.vencManual&&!ex.vencLaudus)n.vencLaudus=true;
      if(x.laudusId&&!ex.laudusId)n.laudusId=x.laudusId;if(x.periodo&&x.periodo!==ex.periodo)n.periodo=x.periodo;if(!ex.concepto&&x.concepto)n.concepto=x.concepto;
      if(neto!=null&&(ex.montoCaja==null||ex.montoCaja===ex.montoAuto)&&ex.montoCaja!==neto){n.montoCaja=n.montoAuto=neto;ch.push('monto a pagar')}
      if(ex.cerrado==='Anulada en Laudus'){n.cerrado=null;ch.push('reactivada')}
      if(Object.keys(n).length)R.ops.push(['docs',ex.id,n]);if(ch.length)R.cambian.push({...ex,...n,antes:ex.total,ch});else R.igual++;continue}
    const d={tipo,folio:x.folio,rut:x.rut,razon:x.razon||'Sin nombre',concepto:x.concepto,fecha:x.fecha,total,empresaId:emp,libro,origen:'laudus',vencimiento:v,fechaPago:v};
    if(x.venc)d.vencLaudus=true;if(x.periodo)d.periodo=x.periodo;if(x.laudusId)d.laudusId=x.laudusId;if(neto!=null)d.montoCaja=d.montoAuto=neto;
    if(Math.abs(total)<=1)d.cerrado='Sin efecto en caja';else if(esF(corte)&&v<corte)d.cerrado='Pagada antes de usar la app';
    R.vistos.add(id);R.nuevas.push(d);R.ops.push(['docs',id,d])}
  return R}
function analiza(){const fe=fechas(I),c=(r,k)=>I.map[k]==null?null:r[I.map[k]],it=[],omit=[];
  if(['folio','fecha','razon','total'].some(k=>I.map[k]==null)||!I.emp)return{nuevas:[],cambian:[],igual:0,omit,suma:0,ops:[]};
  I.filas.forEach((r,i)=>{if(!r.some(x=>x!=null&&x!==''))return;const fecha=fe(c(r,'fecha')),folio=String(c(r,'folio')??'').trim().replace(/\.0$/,''),total=num(c(r,'total'));
    if(!fecha||!folio||Number.isNaN(total)){omit.push(`Fila ${I.i+i+2}: ${!folio?'sin folio':!fecha?'sin fecha válida':'sin total'}`);return}
    it.push({tipo:String(c(r,'tipo')??'').trim(),folio,rut:String(c(r,'rut')??'').trim().toUpperCase(),razon:String(c(r,'razon')??'').trim(),concepto:String(c(r,'concepto')??'').trim(),fecha,venc:fe(c(r,'venc')),total})});
  return{...fusiona(it,I.emp,I.libro,{corte:I.previas?I.corte:null}),omit}}

/* ===== Laudus por API ===== */
const T={modo:'mes',mes:'',desde:'',hasta:'',emp:null,libros:{compra:true,venta:true},otros:true,previas:false,corte:'',res:null,va:''};
const sync=(e,l)=>S.ajustes[`sync_${e}_${l}`];
/* Meses del libro que toca traer, o null si se eligió un rango de emisión */
const meses=()=>{const m=hoy().slice(0,8)+'01',c=(...n)=>n.map(i=>masMes(m,i).slice(0,7));return T.modo==='mes'?c(0):T.modo==='ant'?c(-1):T.modo==='tres'?c(-2,-1,0):T.modo==='otro'?(T.mes?[T.mes]:[]):null};
const tramos=l=>{const m=meses();return m?m.map(p=>l==='compra'?{periodo:p}:{desde:p+'-01',hasta:mas(masMes(p+'-01',1),-1)}):[{desde:T.desde,hasta:T.hasta}]};
async function pide(q){
  if(window.DEMO)return demoApi(q);
  const r=await fetch(window.LAUDUS_URL||`https://us-central1-${window.FIREBASE_CONFIG.projectId}.cloudfunctions.net/laudus`,{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+await firebase.auth().currentUser.getIdToken()},body:JSON.stringify(q)});
  let j;try{j=await r.json()}catch{throw Error('La función de Laudus respondió con un error ('+r.status+').')}
  if(!r.ok)throw Error(j.error||'Error '+r.status);return j}
async function trae(){
  const es=Object.values(S.empresas).filter(e=>T.emp.has(e.id)),ls=['compra','venta'].filter(l=>T.libros[l]);T.res=[];
  for(const e of es)for(const l of ls){const x={e,l};T.va=`Consultando ${l==='compra'?'compras':'ventas'} de ${e.nombre}…`;render();
    try{let docs=[],sin=[];const tr=tramos(l);
      for(const t of tr){let off=0;do{const j=await pide({rut:e.rut,libro:l,...t,offset:off,sin});docs.push(...j.docs);off=j.siguiente;sin=j.sin||[]}while(off!=null)}
      docs=[...new Map(docs.map(d=>[d.laudusId||d,d])).values()];
      if(!T.otros)docs=docs.filter(d=>DELIBRO.includes(clase(DTE[d.tipo]||d.tipo||DTE[d.tipoId]||'Factura')));
      const mal=docs.filter(d=>!d.fecha);docs=docs.filter(d=>d.fecha);for(const d of docs)if(!d.folio||d.folio==='0')d.folio='S/N';
      const R=fusiona(docs,e.id,l,{corte:T.previas?T.corte:null});
      if(mal.length)R.ojo.push(`${mal.length} documentos sin fecha no se guardaron`);
      if(sin.includes('totals.VATWithheld'))R.ojo.push('Laudus no entregó las retenciones. Revisa los montos a pagar.');
      const cae=d=>tr.some(t=>t.periodo?d.periodo===t.periodo:d.fecha>=t.desde&&d.fecha<=t.hasta);
      R.faltan=Object.values(S.docs).filter(d=>d.empresaId===e.id&&d.libro===l&&d.laudusId&&!d.cerrado&&cae(d)&&!R.vistos.has(d.id)&&(T.otros||DELIBRO.includes(clase(d.tipo))));
      put([...R.ops,['ajustes',`sync_${e.id}_${l}`,{cuando:Date.now(),docs:docs.length}]]);x.R=R}
    catch(err){console.error(err);x.err=err instanceof TypeError?'No pude llegar a la función de Laudus. Revisa internet, o que esté publicada en Firebase.':err.message}
    T.res.push(x)}
  T.va='';T.previas=false;render()}
function vApi(){
  if(!window.DEMO&&!nube)return`<h2>Actualizar desde Laudus</h2><p>Disponible al conectar Firebase y publicar su función. Mientras tanto, importa el Excel.</p>`;
  const es=Object.values(S.empresas),ok=e=>window.DEMO||e.rut;if(!T.emp)T.emp=new Set(es.filter(e=>ok(e)&&enE(e)).map(e=>e.id));if(!T.desde){T.hasta=hoy();T.desde=T.hasta.slice(0,8)+'01'}const listo=T.modo==='rango'?T.desde<=T.hasta:meses().length>0;
  const nunca=es.some(e=>T.emp.has(e.id)&&!sync(e.id,'compra')&&!sync(e.id,'venta'));if(!T.corte)T.corte=Object.values(S.cuentas).map(c=>c.fechaInicio).sort()[0]||hoy();
  const cu=e=>['compra','venta'].map(l=>sync(e.id,l)?.cuando).filter(Boolean).sort().at(-1);
  return`<h2>Actualizar desde Laudus</h2>${window.DEMO?'<p class="tag o">En esta prueba la respuesta de Laudus es simulada.</p>':''}
  <div class="seg">${[['mes','Este mes'],['ant','Mes anterior'],['tres','Últimos 3 meses'],['otro','Otro mes'],['rango','Rango de fechas']].map(([k,t])=>`<button data-a="rango" data-id="${k}" aria-pressed="${T.modo===k}">${t}</button>`).join('')}</div>
  ${T.modo==='rango'?`<div class="g2"><label class="f">Emitidos desde<input type="date" id="td" value="${T.desde}"></label><label class="f">Hasta<input type="date" id="th" value="${T.hasta}"></label></div>`:T.modo==='otro'?`<label class="f">Mes del libro<select id="tm">${opt([['','Elige el mes'],...Array.from({length:24},(_,i)=>{const m=masMes(hoy().slice(0,8)+'01',-i);return[m.slice(0,7),ff(m,{month:'long',year:'numeric'})]})],T.mes)}</select></label>`:''}
  <p class="mut">${T.modo==='rango'?'Compras y ventas según su fecha de emisión.':'Compras según el período del libro. Ventas según su fecha de emisión.'}</p>
  ${es.map(e=>`<label class="li"><span class="row" style="flex-wrap:nowrap"><input type="checkbox" data-te="${e.id}" ${T.emp.has(e.id)?'checked':''} ${ok(e)?'':'disabled'}><span>${h(e.nombre)}</span></span><span class="mut">${ok(e)?(cu(e)?'Actualizada '+h(new Date(cu(e)).toLocaleString('es-CL',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})):'Nunca actualizada'):'Falta su RUT en Ajustes'}</span></label>`).join('')}
  <div class="row" style="margin:12px 0;gap:22px">${[['compra','Compras'],['venta','Ventas']].map(([k,t])=>`<label class="row"><input type="checkbox" data-tl="${k}" ${T.libros[k]?'checked':''}> ${t}</label>`).join('')}</div>
  <label class="row" style="flex-wrap:nowrap;margin:12px 0"><input type="checkbox" id="to" ${T.otros?'checked':''}><span>Incluir honorarios y otros documentos que no van en el libro</span></label>
  ${nunca?`<label class="row" style="flex-wrap:nowrap;margin:12px 0"><input type="checkbox" id="tp" ${T.previas?'checked':''}><span>Dar por ya pagadas las nuevas que vencen antes de esta fecha</span></label>${T.previas?`<input type="date" id="tc" value="${T.corte}" aria-label="Fecha de corte" style="max-width:200px;margin-bottom:12px">`:''}`:''}
  <button class="b p" data-a="trae" ${T.va||!T.emp.size||!listo||!(T.libros.compra||T.libros.venta)?'disabled':''}>${T.va?'Actualizando…':'Actualizar'}</button><p role="status">${h(T.va)}</p>
  ${(T.res||[]).map(({e,l,R,err})=>`<div class="cuad"><div><b>${h(e.nombre)}, ${l==='compra'?'compras':'ventas'}</b></div>${err?`<p class="neg">${h(err)}</p>`:`<div><span>Total del libro</span><span>${$m(R.suma)}</span></div>${R.nOtros?`<div><span>${R.nOtros} fuera del libro</span><span>${$m(R.otros)}</span></div>`:''}<div class="tot"><span>Nuevos</span><b>${R.nuevas.length}</b></div><div><span>Actualizados</span><b>${R.cambian.length}</b></div><div><span>Sin cambios</span><b>${R.igual}</b></div>${R.anuladas?`<div><span>Anulados en Laudus</span><b>${R.anuladas}</b></div>`:''}
  ${R.cambian.length?`<details><summary class="lk">Ver qué cambió</summary>${R.cambian.slice(0,50).map(d=>`<p class="mut">${h(d.razon)} ${h(d.folio)}: ${h(d.ch.join(', '))}${d.antes!==d.total?`. ${$m(d.antes)} pasa a ${$m(d.total)}`:''}</p>`).join('')}</details>`:''}
  ${R.ojo.map(t=>`<p class="neg">${h(t)}</p>`).join('')}${R.faltan.length?`<details><summary class="lk neg">${R.faltan.length} ya no aparecen en Laudus</summary><p class="mut">No los elimino. Revísalos: pudieron borrarse o cambiar de período o fecha.</p>${R.faltan.slice(0,50).map(d=>`<p class="mut">${h(d.razon)} ${h(d.folio)}, ${$m(d.total)}</p>`).join('')}</details>`:''}`}</div>`).join('')}`}
const demoN={};
async function demoApi(q){await new Promise(r=>setTimeout(r,500));const e=Object.values(S.empresas).find(x=>T.va.includes(x.nombre))?.id||'',k=e+q.libro,v=demoN[k]=(demoN[k]||0)+1,n=q.libro==='venta'?2:5;
  const docs=Array.from({length:n+(v>1?1:0)},(_,i)=>({laudusId:'d'+i,tipo:'Factura Electrónica',folio:String((q.libro==='venta'?910:7200)+i),rut:'76.55'+i+'.120-'+i,razon:(q.libro==='venta'?['Maderas Huequén','Exportadora Valle Norte','Aserradero Río Picoiquén']:['Ferretería Los Robles','Combustibles del Sur','Taller Nahuelbuta','Transportes Renaico','Viveros El Manzano','Seguros Cordillera'])[i],concepto:'',fecha:q.desde||q.periodo+'-01',periodo:q.periodo||null,venc:mas(q.desde||q.periodo+'-01',30+i*5),nula:false,total:(850+i*417)*1000+(v>1&&!i?50000:0),retencion:0}));
  return{docs,siguiente:null}}
function vImp(){if(!Object.keys(S.empresas).length)return`<h1>Importar libro</h1><p>Primero agrega tus empresas, para saber a cuál corresponde cada libro.</p><button class="b p" data-a="ir" data-id="flujo">Agregar empresas</button>`;
  if(!I)return`<h1>Traer documentos</h1>${vApi()}<h2>Importar desde Excel</h2><p>En Laudus abre el libro de compras o de ventas del mes, expórtalo a Excel y elígelo aquí.</p><label class="suelta" id="zona"><b>Elegir archivo de Laudus</b><br><span class="mut">Excel o CSV. En el PC también puedes arrastrarlo.</span><input type="file" id="fi" accept=".xlsx,.xls,.csv,.txt"></label><p>Puedes volver a importar el mismo mes las veces que quieras. No se duplican documentos ni se pierden tus fechas de pago.</p><p id="ie" class="neg"></p>`;
  const falta=['folio','fecha','razon','total'].filter(k=>I.map[k]==null),R=analiza();I.R=R;
  const cta=Object.values(S.cuentas).filter(c=>c.empresaId===I.emp).map(c=>c.fechaInicio).sort()[0];if(!I.corte)I.corte=cta||hoy();
  return`<h1>${h(I.nombre)}</h1><div class="g2"><label class="f">Empresa<select id="ii"><option value="">Elige la empresa</option>${optEmp(I.emp)}</select></label><label class="f">Libro<select id="il">${opt([['compra','Compras'],['venta','Ventas']],I.libro)}</select></label></div>
  <details ${falta.length?'open':''}><summary class="lk">Ajustar columnas</summary><div class="g2">${Object.keys(SIN).map(k=>`<label class="f">${NOM[k]}<select data-m="${k}"><option value="">No viene</option>${opt(I.hs.map((x,j)=>[String(j),x]),String(I.map[k]??''))}</select></label>`).join('')}</div></details>
  ${falta.length?`<p class="neg">Falta indicar: ${falta.map(k=>NOM[k].toLowerCase()).join(', ')}.</p>`:!I.emp?'<p class="neg">Elige la empresa para continuar.</p>':`<div class="cuad"><div><span>Documentos nuevos</span><b>${R.nuevas.length}</b></div><div><span>Con cambios en Laudus</span><b>${R.cambian.length}</b></div><div><span>Ya cargados, sin cambios</span><b>${R.igual}</b></div><div class="tot"><span>Total del libro</span><span>${$m(R.suma)}</span></div></div>
  <p class="mut">Compara el total con el de Laudus antes de importar.${I.map.venc==null?' El libro no trae vencimiento: se calcula con el plazo de cada proveedor o cliente.':''}</p>
  ${R.omit.length?`<details><summary class="lk">${R.omit.length} filas omitidas</summary><p class="mut">${R.omit.slice(0,30).map(h).join('<br>')}</p></details>`:''}
  ${R.nuevas.length?`<label class="row" style="flex-wrap:nowrap;margin:12px 0"><input type="checkbox" id="ip" ${I.previas?'checked':''}><span>Dar por ya pagadas las que vencen antes de esta fecha</span></label>${I.previas?`<input type="date" id="ico" value="${I.corte}" aria-label="Fecha de corte" style="max-width:200px"><p class="mut">Quedan cerradas ${R.nuevas.filter(d=>d.cerrado).length}, sin tocar el saldo del banco.</p>`:''}`:''}
  <p class="row"><button class="b p" data-a="importa" ${R.ops.length?'':'disabled'}>${R.ops.length?`Importar ${R.ops.length} documentos`:'Nada nuevo que importar'}</button><button class="b" data-a="otro">Elegir otro archivo</button></p>
  <div class="scroll"><table><tr><th>Documento</th><th>Razón social</th><th>Emisión</th><th>Vence</th><th class="n">Total</th></tr>${[...R.cambian,...R.nuevas].slice(0,15).map(d=>`<tr><td>${h(d.tipo)} ${h(d.folio)}</td><td>${h(d.razon)}</td><td class="fx">${ff(d.fecha)}</td><td class="fx">${ff(d.vencimiento)}</td><td class="n">${d.antes!=null&&d.antes!==d.total?$m(d.antes)+' pasa a ':''}${md(d.total)}</td></tr>`).join('')}</table></div>`}`}
async function toma(f){if(!f)return;try{I=await leer(f);render()}catch(e){console.error(e);I=null;render();$('#ie').textContent=/encabezados/.test(e.message)?e.message:'No pude leer el archivo. Ábrelo en Excel y guárdalo como .xlsx.'}}

/* ===== Ajustes ===== */
function vAj(){const g=S.ajustes.general||{},pz=Object.entries(S.plazos).sort((a,b)=>a[1].nombre.localeCompare(b[1].nombre));
  return`<h1>Ajustes</h1><h2>Empresas y cuentas</h2>${Object.values(S.empresas).map(e=>`<div class="li"><b>${h(e.nombre)}${e.sigla?` (${h(e.sigla)})`:''}</b>${nube&&e.rut?`<button class="lk" data-a="probar" data-id="${e.id}">Probar Laudus</button>`:''}<button class="lk" data-a="edEmp" data-id="${e.id}">Editar</button></div>${Object.values(S.cuentas).filter(c=>c.empresaId===e.id).map(c=>`<div class="li" style="padding-inline-start:16px"><span>${h(c.nombre)}<br><span class="mut">Parte el ${ff(c.fechaInicio)} con ${$m(c.saldoInicio)}</span></span><button class="lk" data-a="edCta" data-id="${c.id}">Editar</button></div>`).join('')}`).join('')||'<p class="mut">Sin empresas.</p>'}
  <p class="row"><button class="b" data-a="nuevaEmp">Agregar empresa</button>${Object.keys(S.empresas).length?'<button class="b" data-a="nuevaCta">Agregar cuenta</button>':''}</p>
  <h2>Plazo por defecto</h2><form id="pg"><div class="g2"><label class="f">Compras, días<input name="c" type="number" min="0" max="365" value="${g.diasCompra??30}"></label><label class="f">Ventas, días<input name="v" type="number" min="0" max="365" value="${g.diasVenta??30}"></label></div><button class="b">Guardar plazos</button></form><p class="mut">Se usa en las próximas importaciones, cuando el proveedor o cliente no tiene plazo propio.</p>
  ${pz.length?`<h2>Plazos por proveedor o cliente</h2>${pz.map(([k,p])=>`<div class="li"><span>${h(p.nombre)}</span><span>${p.dias} días</span><button class="lk" data-a="delPz" data-id="${h(k)}">Quitar</button></div>`).join('')}`:''}
  ${window.DEMO?'':`<h2>Respaldo</h2><p class="row"><button class="b" data-a="resp">Descargar respaldo</button><label class="b" style="display:inline-flex;align-items:center">Restaurar respaldo<input type="file" id="rf" accept=".json" hidden></label></p>`}
  <h2>Datos</h2><p>${nube?`Sincronizado con Firebase como ${h(usuario.email)}.`:'Modo local: los datos están solo en este equipo.'}</p>${nube?'<button class="b" data-a="salir">Cerrar sesión</button>':'<button class="b r" data-a="borra">Borrar todos los datos de este equipo</button>'}`}
const rutOk=k=>{if(!/^\d{6,8}[0-9K]$/.test(k))return false;let s=0,m=2;for(let i=k.length-2;i>=0;i--){s+=k[i]*m;m=m===7?2:m+1}const v=11-s%11;return k.at(-1)===(v===11?'0':v===10?'K':String(v))};
function dEmp(id){const e=S.empresas[id]||{};dlg(id?'Editar empresa':'Nueva empresa',`<label class="f">Nombre<input name="n" value="${h(e.nombre)}" required></label><label class="f">RUT, como está en Laudus<input name="r" value="${h(e.rut)}" placeholder="Ej. 76.111.111-1"></label><label class="f">Sigla en el nombre del archivo<input name="s" value="${h(e.sigla)}" maxlength="8" placeholder="Ej. FLC"></label><p class="mut">Con la sigla reconozco la empresa al importar "Libro Compras FLC".</p>`,'Guardar',f=>{const k=norm(f.r);if(k&&!rutOk(k))return'Ese RUT no es válido. Revisa el dígito verificador.';put([['empresas',id||uid(),{rut:k?k.slice(0,-1)+'-'+k.slice(-1):'',nombre:f.n.trim(),sigla:f.s.trim().toUpperCase()}]]);toast('Empresa guardada')},id&&!Object.values(S.docs).some(d=>d.empresaId===id)&&!Object.values(S.cuentas).some(c=>c.empresaId===id)?'<button type="button" class="b r" data-bo>Eliminar</button>':'');const b=$('#d [data-bo]');if(b)b.onclick=()=>{put([['empresas',id,null]]);$('#d').close()}}
function dCta(id,emp){const c=S.cuentas[id]||{};dlg(id?'Editar cuenta':'Nueva cuenta bancaria',`<label class="f">Empresa<select name="e">${optEmp(c.empresaId||emp||E)}</select></label><label class="f">Banco o nombre de la cuenta<input name="n" value="${h(c.nombre)}" required placeholder="Ej. BancoEstado corriente"></label><div class="g2"><label class="f">Fecha de partida<input type="date" name="f" value="${c.fechaInicio||hoy()}" required></label><label class="f">Saldo al comenzar ese día<input name="s" inputmode="numeric" value="${c.saldoInicio==null?'':nf.format(c.saldoInicio)}" required></label></div>`,'Guardar',f=>{const s=num(f.s);if(Number.isNaN(s))return'Escribe el saldo. Puede ser 0.';if(!f.e)return'Primero agrega una empresa.';
  if(id&&(movCta[id]||[]).some(m=>m.fecha<f.f))return'Hay movimientos anteriores a esa fecha. Usa una fecha más antigua.';if(id&&f.e!==c.empresaId&&movCta[id]?.length)return'La cuenta ya tiene movimientos, no puede cambiar de empresa.';
  put([['cuentas',id||uid(),{empresaId:f.e,nombre:f.n.trim(),fechaInicio:f.f,saldoInicio:s}]]);toast('Cuenta guardada')},id&&!movCta[id]?.length?'<button type="button" class="b r" data-bo>Eliminar</button>':'');const b=$('#d [data-bo]');if(b)b.onclick=()=>{put([['cuentas',id,null],...Object.keys(S.saldos).filter(k=>S.saldos[k].cuentaId===id).map(k=>['saldos',k,null])]);$('#d').close()}}
function demo(){const H=hoy(),o=[],pv=['Ferretería Los Robles','Agroinsumos Malleco','Combustibles del Sur','Taller Nahuelbuta','Transportes Renaico','Seguros Cordillera','Viveros El Manzano','Neumáticos Angol'],cl=['Exportadora Valle Norte','Aserradero Río Picoiquén','Maderas Huequén'];let z=7;const rnd=n=>(z=(z*1103515245+12345)%2147483648)%n;
  o.push(['empresas','e1',{nombre:'Agrícola Ejemplo',sigla:'AGE'}],['empresas','e2',{nombre:'Forestal Ejemplo',sigla:'FOE'}],['cuentas','c1',{empresaId:'e1',nombre:'Banco Uno corriente',fechaInicio:mas(H,-20),saldoInicio:38500000}],['cuentas','c2',{empresaId:'e2',nombre:'Banco Dos corriente',fechaInicio:mas(H,-20),saldoInicio:21400000}]);
  for(let i=0;i<46;i++){const v=i%6===5,e=i%3?'e1':'e2',r=(v?cl:pv)[rnd(v?3:8)],f=mas(H,-38+i),t=(v?9000+rnd(9000):400+rnd(3800))*1000,id='demo'+i,fp=mas(f,30);o.push(['docs',id,{empresaId:e,libro:v?'venta':'compra',origen:'demo',tipo:'Factura Electrónica',folio:String(4100+i*17),rut:'76.'+(100+rnd(800))+'.'+(100+rnd(800))+'-'+rnd(10),razon:r,concepto:'',fecha:f,total:t,vencimiento:fp,fechaPago:fp}]);if(fp<mas(H,-2))o.push(['movs','dm'+i,{empresaId:e,cuentaId:e==='e1'?'c1':'c2',docId:id,fecha:fp,monto:v?t:-t,glosa:r+' '+(4100+i*17),conciliado:i<5?fp:null}])}
  put(o);toast('Datos de ejemplo cargados. Los borras en Ajustes.')}

/* ===== Navegación y eventos ===== */
let vista='flujo';const V={flujo:['Flujo',vFlujo],pagos:['Pagos',vPagos],banco:['Banco',vBanco],importar:['Laudus',vImp],ajustes:['Ajustes',vAj]};
function render(){if(window.FIREBASE_CONFIG&&!usuario)return;const es=Object.values(S.empresas);if(E&&!S.empresas[E])E='';
  $('#emp').innerHTML=`<option value="">Todas las empresas</option>`+optEmp(E);$('#emp').hidden=es.length<2;
  $('#nav').innerHTML=Object.entries(V).map(([k,v])=>`<button data-a="ir" data-id="${k}" ${k===vista?'aria-current="page"':''}>${v[0]}</button>`).join('');
  $('#v').innerHTML=V[vista][1]();barra();if(vista==='flujo')dibuja()}
const ir=(v)=>{vista=v;render();scrollTo(0,0)};
const A={ir:d=>{if(d.id==='importar'&&!T.va){T.res=null;T.emp=null}ir(d.id)},trae:()=>{if(!T.va)trae()},rango(d){T.modo=d.id;render()},async probar(d){const e=S.empresas[d.id];toast('Probando '+e.nombre+'…');try{await pide({accion:'probar',rut:e.rut});toast(e.nombre+': conexión con Laudus correcta')}catch(x){toast(e.nombre+': '+(x instanceof TypeError?'no pude llegar a la función de Laudus':x.message))}},gran:d=>{gran=d.id;abiertoPer=null;render()},per:d=>{abiertoPer=abiertoPer===d.id?null:d.id;render()},demo,mis4(){put([['La Cabaña','FLC',''],['Inmobiliaria Valle Verde','IVV',''],['Transportes La Cabaña','TLC',''],['Constructora Valle Verde','CVV','']].map(([nombre,sigla,rut])=>['empresas',uid(),{nombre,sigla,rut}]));ir('ajustes');toast('Listo. Ahora agrega la cuenta bancaria de cada una.')},
  nuevaEmp:()=>dEmp(),edEmp:d=>dEmp(d.id),nuevaCta:()=>dCta(),edCta:d=>dCta(d.id),verAtr(){P.f='atrasadas';ir('pagos')},irBanco(d){B.c=d.id;B.f=d.f;ir('banco')},
  libro(d){P.libro=d.id;P.sel.clear();P.max=100;render()},filtro(d){P.f=d.id;P.max=100;render()},mas(){P.max+=200;render()},manual:dManual,excel,doc:d=>dDoc(d.id),pagar:d=>dPagar([d.id]),pagarSel:()=>dPagar([...P.sel]),limpia(){P.sel.clear();render()},selTodo(){listaDocs().forEach(d=>P.sel.add(d.id));render()},
  mover(){dlg('Cambiar fecha de pago',`<label class="f">Nueva fecha<input type="date" name="f" value="${hoy()}" required></label>`,'Cambiar fecha',f=>{put([...P.sel].map(i=>['docs',i,{fechaPago:f.f,fpManual:true}]));P.sel.clear();render();toast('Fecha cambiada')})},
  cerrar(){const ids=[...P.sel],t=ids.reduce((a,i)=>a+saldoDoc(S.docs[i]),0);dlg('Cerrar sin movimiento de banco',`<p>Salen de la lista y del flujo, sin registrar un pago. Úsalo para facturas anuladas con su nota de crédito, o pagadas antes de usar la app.</p><p>Suma seleccionada: <b>${$m(t)}</b></p><label class="f">Motivo<select name="m"><option>Compensada con nota de crédito</option><option>Pagada antes de usar la app</option><option>Anulada</option></select></label>`,'Cerrar documentos',f=>{P.sel.clear();put(ids.map(i=>['docs',i,{cerrado:f.m}]));toast(ids.length+' cerradas','Deshacer',()=>put(ids.map(i=>['docs',i,{cerrado:null}])))})},
  nuevoMov:dMov,delMov(d){const m={...S.movs[d.id]};delete m.id;put([['movs',d.id,null]]);toast('Movimiento eliminado','Deshacer',()=>put([['movs',d.id,m]]))},
  otro(){I=null;render()},importa(){const n=I.R.ops.length,l=I.libro,e=I.emp;P.libro=l;P.f='todas';E=E&&E!==e?e:E;const o=I.R.ops;I=null;vista='pagos';put(o);scrollTo(0,0);toast(n+' documentos importados')},
  delPz:d=>put([['plazos',d.id,null]]),salir:()=>firebase.auth().signOut(),
  resp(){const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([JSON.stringify({app:'control-tesoreria',fecha:hoy(),datos:S})],{type:'application/json'}));a.download=`Respaldo tesoreria ${hoy()}.json`;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5e3)},
  borra(){dlg('Borrar todos los datos','<p>Se eliminan empresas, documentos, pagos y saldos de este equipo. No se puede deshacer. Si quieres conservarlos, descarga antes un respaldo.</p>','Borrar todo',()=>{const o=COL.flatMap(c=>Object.keys(S[c]).map(i=>[c,i,null]));P.sel.clear();vista='flujo';put(o)})}};
document.addEventListener('click',e=>{const b=e.target.closest('[data-a]');if(b)A[b.dataset.a](b.dataset)});
document.addEventListener('input',e=>{if(e.target.id==='q'){P.q=e.target.value;P.max=100;$('#lista').innerHTML=lista()}});
document.addEventListener('change',async e=>{const t=e.target,d=t.dataset;
  if(t.id==='emp'){E=t.value;P.sel.clear();render()}
  else if(d.fp){if(esF(t.value)){put([['docs',d.fp,{fechaPago:t.value,fpManual:true}]]);toast('Fecha de pago actualizada')}else render()}
  else if(d.s){t.checked?P.sel.add(d.s):P.sel.delete(d.s);barra()}
  else if(d.c)put([['movs',d.c,{conciliado:t.checked?B.f:null}]]);
  else if(t.id==='bc'){B.c=t.value;render()}else if(t.id==='bf'){if(esF(t.value))B.f=t.value;render()}
  else if(d.te){t.checked?T.emp.add(d.te):T.emp.delete(d.te);render()}else if(d.tl){T.libros[d.tl]=t.checked;render()}
  else if(t.id==='td'||t.id==='th'){if(esF(t.value))T[t.id==='td'?'desde':'hasta']=t.value;render()}
  else if(t.id==='tm'){T.mes=t.value;render()}else if(t.id==='to'){T.otros=t.checked;render()}else if(t.id==='tp'){T.previas=t.checked;render()}else if(t.id==='tc'){T.corte=t.value;render()}
  else if(t.id==='fi')toma(t.files[0]);
  else if(t.id==='ii'){I.emp=t.value;I.corte='';render()}else if(t.id==='il'){I.libro=t.value;render()}
  else if(d.m){t.value===''?delete I.map[d.m]:I.map[d.m]=+t.value;render()}
  else if(t.id==='ip'){I.previas=t.checked;render()}else if(t.id==='ico'){I.corte=t.value;render()}
  else if(t.id==='rf'){try{const j=JSON.parse(await t.files[0].text());if(j.app!=='control-tesoreria')throw 0;dlg('Restaurar respaldo',`<p>Respaldo del ${ff(j.fecha)} con ${Object.keys(j.datos.docs).length} documentos. Se suma a lo que ya tienes, y reemplaza los registros que coincidan.</p>`,'Restaurar',()=>{put(COL.flatMap(c=>Object.entries(j.datos[c]||{}).map(([i,v])=>{const w={...v};delete w.id;return[c,i,w]})));toast('Respaldo restaurado')})}catch{toast('Ese archivo no es un respaldo de esta app.')}}});
document.addEventListener('submit',e=>{const f=e.target;
  if(f.id==='bs'){e.preventDefault();const n=num($('#bm').value);if(Number.isNaN(n))return toast('Escribe el saldo que muestra el banco.');put([['saldos',B.c+'_'+B.f,{cuentaId:B.c,empresaId:S.cuentas[B.c].empresaId,fecha:B.f,monto:n}]]);toast('Saldo guardado')}
  else if(f.id==='pg'){e.preventDefault();put([['ajustes','general',{diasCompra:+f.c.value||0,diasVenta:+f.v.value||0}]]);toast('Plazos guardados')}});
for(const t of['dragover','drop'])document.addEventListener(t,e=>{e.preventDefault();if(t==='drop'&&vista==='importar'&&!I)toma(e.dataTransfer.files[0])});
(async()=>{
  if(window.FIREBASE_CONFIG){marco(false);$('#v').innerHTML='<p>Conectando…</p>';try{await iniciaNube(window.FIREBASE_CONFIG)}catch(e){console.error(e);avisa('No se pudo iniciar Firebase. Revisa config.js.')}}
  else{await cargaLocal();if(window.DEMO)avisa('Versión de prueba con datos de ejemplo. No la uses para datos definitivos.');else avisa('Modo local: se guarda solo en este equipo. Conecta Firebase para sincronizar.');indexa();render();if(window.DEMO&&!Object.keys(S.empresas).length)demo()}
  if(!window.DEMO&&'serviceWorker'in navigator&&/^http/.test(location.protocol))navigator.serviceWorker.register('sw.js').catch(()=>{});
})();
