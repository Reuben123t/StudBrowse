import express from 'express';
import { TelegramStore } from './telegram.mjs';
import { loadOwner, ownerRoutes } from './owner.mjs';
import { randomBytes, scryptSync, timingSafeEqual, createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
const app=express(), store=new TelegramStore();
await loadOwner();
let ready=false;
async function activate(){await store.connect();ready=true}
if(process.env.TELEGRAM_SESSION) await activate();
app.disable('x-powered-by');
app.use(express.json({limit:'32kb'}));
app.use((req,res,next)=>{res.set('Cache-Control','no-store');res.set('X-Content-Type-Options','nosniff');next()});
ownerRoutes(app,activate);
app.use('/v1',(req,res,next)=>ready?next():res.status(503).json({error:'Owner setup required'}));
const token=()=>randomBytes(32).toString('hex');
const hash=s=>createHash('sha256').update(s).digest('hex');
function passwordHash(p) {const salt=randomBytes(16).toString('hex');return salt+':'+scryptSync(p,salt,64).toString('hex')}
function verify(p,h) {try {const [s,k]=h.split(':');return timingSafeEqual(Buffer.from(k,'hex'),scryptSync(p,s,64))}catch{return false}}
const attempts=new Map();
app.use('/v1',(req,res,next)=>{
 const key=req.ip, now=Date.now(), a=attempts.get(key)||{n:0,t:now};
 if(now-a.t>60000){a.n=0;a.t=now} a.n++;attempts.set(key,a);
 if(a.n>120)return res.status(429).json({error:'Try later'});next();
});
function parent(req) {const h=hash((req.headers.authorization||'').replace(/^Bearer /,''));return store.state.parents.find(p=>p.session===h && p.expires>Date.now())}
function device(req) {const h=hash((req.headers.authorization||'').replace(/^Bearer /,''));return store.state.devices.find(d=>d.token===h)}
const policyDefault=()=>({games:true,ai:true,entertainment:true,study:false,allowed:[],blocked:[],dailyMinutes:120});
app.post('/v1/register',async(req,res)=>{
 const email=String(req.body.email||'').trim().toLowerCase(), p=String(req.body.password||'');
 if(!/^[^@ ]+@[^@ ]+\.[^@ ]+$/.test(email)||p.length<12||p.length>128||req.body.consent!==true)return res.status(400).json({error:'Valid email, 12 character password and consent required'});
 const session=token();
 await store.update(s=>{if(s.parents.some(x=>x.email===email))throw Error('Account unavailable');s.parents.push({id:token(),email,password:passwordHash(p),session:hash(session),expires:Date.now()+86400000})});
 res.json({session});
});
app.post('/v1/login',async(req,res)=>{
 const p=store.state.parents.find(x=>x.email===String(req.body.email||'').trim().toLowerCase());
 if(!p||!verify(String(req.body.password||'').slice(0,128),p.password))return res.status(401).json({error:'Invalid credentials'});
 const session=token();
 await store.update(s=>{const x=s.parents.find(x=>x.id===p.id);x.session=hash(session);x.expires=Date.now()+86400000});
 res.json({session});
});
app.get('/v1/family',(req,res)=>{
 const p=parent(req);if(!p)return res.sendStatus(401);
 res.json({devices:store.state.devices.filter(d=>d.parent===p.id).map(({token,...d})=>d),events:store.state.events.filter(e=>e.parent===p.id),requests:store.state.requests.filter(e=>e.parent===p.id)});
});
app.post('/v1/pair-code',async(req,res)=>{
 const p=parent(req);if(!p)return res.sendStatus(401);
 const code=token().slice(0,12);
 await store.update(s=>{const x=s.parents.find(x=>x.id===p.id);x.pair=hash(code);x.pairExpires=Date.now()+600000});
 res.json({code});
});
app.post('/v1/pair',async(req,res)=>{
 const secret=token(),id=token();
 await store.update(s=>{
  const p=s.parents.find(p=>p.pair===hash(String(req.body.code||''))&&p.pairExpires>Date.now());
  if(!p)throw Error('Invalid pairing code');
  delete p.pair;delete p.pairExpires;
  s.devices.push({id,parent:p.id,token:hash(secret),name:String(req.body.name||'Browser').slice(0,60),policy:policyDefault()});
 });
 res.json({id,token:secret});
});
app.get('/v1/policy',(req,res)=>{const d=device(req);if(!d)return res.sendStatus(401);res.json({...d.policy,grants:(d.grants||[]).filter(g=>g.expires>Date.now())})});
app.get('/v1/search',async(req,res)=>{
 if(!device(req))return res.sendStatus(401);
 const q=String(req.query.q||'').trim().slice(0,200);
 if(!q)return res.json({results:[]});
 if(!process.env.BRAVE_SEARCH_KEY)return res.status(503).json({error:'Search provider not configured'});
 const url=new URL('https://api.search.brave.com/res/v1/web/search');
 url.searchParams.set('q',q);url.searchParams.set('safesearch','strict');
 const response=await fetch(url,{headers:{'X-Subscription-Token':process.env.BRAVE_SEARCH_KEY,Accept:'application/json'},signal:AbortSignal.timeout(10000)});
 if(!response.ok)return res.status(502).json({error:'Search unavailable'});
 const data=await response.json();
 res.json({results:(data.web?.results||[]).slice(0,15).map(({title,url,description})=>({title,url,description}))});
});
app.post('/v1/requests',async(req,res)=>{
 const d=device(req), domain=String(req.body.domain||'').toLowerCase();
 if(!d)return res.sendStatus(401);
 if(!/^[a-z0-9.-]{1,253}$/.test(domain))return res.sendStatus(400);
 await store.update(s=>{
  if(!s.requests.some(r=>r.device===d.id&&r.domain===domain&&r.status==='pending'))
   s.requests.push({id:token(),parent:d.parent,device:d.id,domain,status:'pending',time:Date.now()});
 });
 res.sendStatus(204);
});
app.post('/v1/requests/:id',async(req,res)=>{
 const p=parent(req);if(!p)return res.sendStatus(401);
 await store.update(s=>{
  const r=s.requests.find(r=>r.id===req.params.id&&r.parent===p.id&&r.status==='pending');
  if(!r)throw Error('Request unavailable');
  r.status=req.body.approve===true?'approved':'denied';
  if(r.status==='approved'){
   const d=s.devices.find(d=>d.id===r.device);
   if(d)d.grants=[...(d.grants||[]).filter(g=>g.expires>Date.now()),{domain:r.domain,expires:Date.now()+3600000}];
  }
 });
 res.sendStatus(204);
});
app.put('/v1/devices/:id/policy',async(req,res)=>{
 const p=parent(req);if(!p)return res.sendStatus(401);
 const b=req.body, domains=a=>Array.isArray(a)?a.slice(0,200).map(x=>String(x).toLowerCase()).filter(x=>/^[a-z0-9.-]+$/.test(x)):[];
 const policy={games:b.games!==false,ai:b.ai!==false,entertainment:b.entertainment!==false,study:b.study===true,allowed:domains(b.allowed),blocked:domains(b.blocked),dailyMinutes:Math.max(1,Math.min(1440,Number(b.dailyMinutes)||120))};
 await store.update(s=>{const d=s.devices.find(d=>d.id===req.params.id&&d.parent===p.id);if(!d)throw Error('Device not found');d.policy=policy});
 res.json(policy);
});
app.delete('/v1/devices/:id',async(req,res)=>{
 const p=parent(req);if(!p)return res.sendStatus(401);
 await store.update(s=>{
  const d=s.devices.find(d=>d.id===req.params.id&&d.parent===p.id);
  if(!d)throw Error('Device unavailable');
  s.devices=s.devices.filter(x=>x.id!==d.id);
  s.requests=s.requests.filter(x=>x.device!==d.id);
 });
 res.sendStatus(204);
});
app.post('/v1/activity',async(req,res)=>{
 const d=device(req);if(!d)return res.sendStatus(401);
 const domain=String(req.body.domain||'').toLowerCase();
 if(!/^[a-z0-9.-]{1,253}$/.test(domain))return res.sendStatus(400);
 await store.update(s=>{s.events=s.events.filter(e=>e.time>Date.now()-30*86400000);s.events.push({parent:d.parent,device:d.id,domain,blocked:req.body.blocked===true,durationSeconds:Math.max(0,Math.min(300,Number(req.body.durationSeconds)||0)),time:Date.now()})});
 res.sendStatus(204);
});
app.delete('/v1/account',async(req,res)=>{
 const p=parent(req);if(!p)return res.sendStatus(401);
 await store.update(s=>{s.parents=s.parents.filter(x=>x.id!==p.id);for(const k of ['devices','events','requests'])s[k]=s[k].filter(x=>x.parent!==p.id)});
 res.sendStatus(204);
});
app.use('/manage',express.static(fileURLToPath(new URL('./public',import.meta.url))));
app.get('/health',(_,res)=>res.json({ok:true}));
app.use((err,req,res,next)=>{console.error('Request failed:',err.message);res.status(400).json({error:'Operation failed'})});
app.listen(process.env.PORT||3000);

