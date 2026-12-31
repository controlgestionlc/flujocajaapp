// Puente entre la app y la API de Laudus (Cloud Function de Firebase). Solo lee: inicia sesión y lista facturas.
// Configuración:
//   functions/.env                TESORERIA_CORREOS=correo1,correo2
//   secreto LAUDUS_EMPRESAS       {"76111111-6":{"usuario":"api","clave":"..."}}
import {onRequest} from 'firebase-functions/v2/https';
import {defineSecret} from 'firebase-functions/params';
const SECRETO=defineSecret('LAUDUS_EMPRESAS');
const BASE='https://api.laudus.cl', PAG=200, TOPE_MS=40000;
const rut=t=>String(t||'').toUpperCase().replace(/[^0-9K]/g,'').replace(/^(\d+)([0-9K])$/,'$1-$2');
class Err extends Error{constructor(status,msg){super(msg);this.status=status}}

/* ---- Verifica la sesión de Firebase (RS256 con las llaves públicas de Google) ---- */
let llaves={exp:0,k:{}};
async function llave(kid){
  if(!llaves.k[kid]||llaves.exp<Date.now()){
    const r=await fetch('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com');
    if(!r.ok)throw new Err(503,'No pude validar la sesión. Intenta de nuevo.');
    llaves={exp:Date.now()+36e5,k:Object.fromEntries((await r.json()).keys.map(x=>[x.kid,x]))}}
  if(!Object.hasOwn(llaves.k,kid))throw new Err(401,'Sesión no válida. Vuelve a entrar.');
  return crypto.subtle.importKey('jwk',llaves.k[kid],{name:'RSASSA-PKCS1-v1_5',hash:'SHA-256'},false,['verify'])}
async function sesion(req){
  const t=(req.get('authorization')||'').replace(/^Bearer /,''),p=t.split('.'),pid=process.env.GCLOUD_PROJECT;
  if(!pid||!process.env.TESORERIA_CORREOS)throw new Err(500,'Falta TESORERIA_CORREOS en functions/.env.');
  let h,c;try{[h,c]=p.slice(0,2).map(x=>JSON.parse(Buffer.from(x,'base64url')))}catch{throw new Err(401,'Sesión no válida. Vuelve a entrar.')}
  const n=Date.now()/1000;
  if(p.length!==3||h.alg!=='RS256'||c.aud!==pid||c.iss!=='https://securetoken.google.com/'+pid||!c.sub||!(c.exp>n)||!(c.iat<=n+60))throw new Err(401,'Sesión no válida. Vuelve a entrar.');
  if(!await crypto.subtle.verify('RSASSA-PKCS1-v1_5',await llave(h.kid),Buffer.from(p[2],'base64url'),Buffer.from(p[0]+'.'+p[1])))throw new Err(401,'Sesión no válida. Vuelve a entrar.');
  if(!process.env.TESORERIA_CORREOS.toLowerCase().split(',').map(x=>x.trim()).filter(Boolean).includes(String(c.email||'').toLowerCase()))throw new Err(403,'Tu correo no está autorizado para consultar Laudus.')}

/* ---- Laudus ---- */
const tok={};
function credencial(r){let e;try{e=JSON.parse(process.env.LAUDUS_EMPRESAS||'{}')}catch{throw new Err(500,'LAUDUS_EMPRESAS no es un JSON válido.')}
  const k=Object.keys(e).find(k=>rut(k)===r);if(!k)throw new Err(404,'Esa empresa no está configurada en LAUDUS_EMPRESAS.');return e[k]}
async function entra(r,nuevo){
  if(!nuevo&&tok[r]&&tok[r].exp>Date.now()+6e4)return tok[r].t;
  const c=credencial(r),x=await fetch(BASE+'/security/login',{method:'POST',headers:{'content-type':'application/json',accept:'application/json'},body:JSON.stringify({userName:c.usuario,password:c.clave,companyVATId:r})});
  if([401,403].includes(x.status))throw new Err(502,'Laudus rechazó el usuario, la clave o el RUT.');
  if(!x.ok)throw new Err(502,'Laudus no respondió al iniciar sesión ('+x.status+').');
  const j=await x.json();tok[r]={t:j.token,exp:Date.parse(j.expiration)||Date.now()+6e5};return j.token}
async function lista(r,ruta,cuerpo){
  for(let i=0;i<2;i++){
    const x=await fetch(BASE+ruta,{method:'POST',headers:{authorization:'Bearer '+await entra(r,i>0),'content-type':'application/json',accept:'application/json'},body:JSON.stringify(cuerpo)});
    if(x.status===401&&!i)continue;
    if(x.status===204)return[];
    if(!x.ok){const e=new Err(502,`Laudus respondió ${x.status}: ${(await x.text()).slice(0,200)}`);e.laudus=x.status;throw e}
    const j=await x.json();if(!Array.isArray(j))throw new Err(502,'Laudus respondió en un formato inesperado.');return j}
  throw new Err(502,'Laudus rechazó la sesión.')}
const L={
  compra:{ruta:'/purchases/invoices/list',id:'purchaseInvoiceId',ter:'supplier',campos:['purchaseInvoiceId','docType.docTypeId','docType.name','docNumber','description','supplier.name','supplier.legalName','supplier.VATId','issuedDate','dueDate','fiscalPeriod','nullDoc','totals.exempt','totals.net','totals.tariff','totals.VAT','totals.total','totals.VATWithheld']},
  venta:{ruta:'/sales/invoices/list',id:'salesInvoiceId',ter:'customer',campos:['salesInvoiceId','docType.docTypeId','docType.name','docNumber','customer.name','customer.legalName','customer.VATId','issuedDate','dueDate','nullDoc','totals.net','totals.VAT','totals.total','totals.VATWithheld']}};
// Los listados de Laudus entregan nombres planos: pido "totals.total" y llega "totals_total". También acepta anidado.
const cl=t=>t.replace(/[._]/g,'').toLowerCase();
const lee=(o,p)=>{const g=(x,k)=>{if(x==null||typeof x!=='object')return;const n=Object.keys(x).find(y=>cl(y)===cl(k));return n===undefined?undefined:x[n]};return g(o,p)??p.split('.').reduce(g,o)??null};
function normaliza(o,libro){
  const c=L[libro],n=p=>Number(lee(o,p))||0,f=p=>{const v=String(lee(o,p)||'').slice(0,10);return /^(19|20)\d\d-\d\d-\d\d$/.test(v)&&v>'1990'?v:null};
  // total = lo que informa Laudus y sale en el libro. En facturas propias ya viene sin el IVA retenido.
  // retencion = lo que falta descontar para saber cuánto se paga al tercero.
  const total=Math.round(n('totals.total')),neto=n('totals.exempt')+n('totals.net'),iva=n('totals.VAT'),ret=Math.round(Math.abs(n('totals.VATWithheld'))),tipoId=Number(lee(o,'docType.docTypeId'));
  let retencion=0,revisar=false;
  if(tipoId===65)retencion=Math.round(Math.abs(iva)); // honorarios: se paga el líquido, la retención va al SII
  else if(ret){const base=Math.abs(neto+n('totals.tariff')+iva);if(Math.abs(base-Math.abs(total))<=2)retencion=ret;else if(Math.abs(base-ret-Math.abs(total))>2)revisar=true}
  // Laudus deja el vencimiento igual a la emisión cuando nadie lo ingresa: en ese caso no sirve.
  const fecha=f('issuedDate'),v=f('dueDate'),per=String(lee(o,'fiscalPeriod')||'');
  return{laudusId:String(lee(o,c.id)??''),tipoId,tipo:String(lee(o,'docType.name')||''),folio:String(lee(o,'docNumber')??''),concepto:String(lee(o,'description')||''),
    razon:String(lee(o,c.ter+'.legalName')||lee(o,c.ter+'.name')||''),rut:String(lee(o,c.ter+'.VATId')||''),fecha,venc:v&&v>fecha?v:null,periodo:/^\d{4}-\d\d$/.test(per)?per:null,nula:lee(o,'nullDoc')===true,total,retencion,revisar}}
async function facturas(q){
  const c=L[q.libro],f=/^\d{4}-\d\d-\d\d$/,r=rut(q.rut),ini=Date.now();
  const mes=q.libro==='compra'&&/^\d{4}-\d\d$/.test(q.periodo||'');
  if(!c||!mes&&(!f.test(q.desde)||!f.test(q.hasta)||q.desde>q.hasta))throw new Err(400,'Consulta no válida.');
  const filterBy=mes?[{field:'fiscalPeriod',operator:'=',value:q.periodo}]:[{field:'issuedDate',operator:'>=',value:q.desde+'T00:00:00'},{field:'issuedDate',operator:'<=',value:q.hasta+'T23:59:59'}];
  // Si Laudus no reconoce un campo, lo saco y sigo, salvo los indispensables.
  const clave=[c.id,'docType.name','docNumber',c.ter+'.VATId','issuedDate','nullDoc','totals.total'];
  let off=Math.max(0,Number.parseInt(q.offset)||0),campos=c.campos.filter(x=>clave.includes(x)||!(Array.isArray(q.sin)&&q.sin.includes(x)));const docs=[],sin=()=>c.campos.filter(x=>!campos.includes(x));
  for(;;){
    let p;try{p=await lista(r,c.ruta,{options:{offset:off,limit:PAG},fields:campos,filterBy,orderBy:[{field:c.id,direction:'ASC'}]})}
    catch(e){const m=e.laudus===400&&/campo \\?"([\w.]+)\\?" no existe/i.exec(e.message);if(m&&campos.includes(m[1])&&!clave.includes(m[1])){campos=campos.filter(x=>x!==m[1]);continue}throw e}
    docs.push(...p.map(o=>normaliza(o,q.libro)));off+=p.length;
    if(p.length<PAG)return{docs,siguiente:null,sin:sin()};
    if(Date.now()-ini>TOPE_MS)return{docs,siguiente:off,sin:sin()}}}
export const laudus=onRequest({region:'us-central1',secrets:[SECRETO],cors:true,maxInstances:3,timeoutSeconds:60},async(req,res)=>{
  res.set('cache-control','no-store');
  try{
    if(req.method!=='POST')throw new Err(405,'Método no permitido.');
    await sesion(req);const q=req.body&&typeof req.body==='object'?req.body:{};
    if(q.accion==='probar'){await entra(rut(q.rut),true);return void res.json({ok:true})}
    res.json(await facturas(q));
  }catch(e){if(!e.status)console.error(e.name,e.message);res.status(e.status||502).json({error:e.status?e.message:'No pude conectar con Laudus. Intenta de nuevo.'})}});
