import { randomBytes, timingSafeEqual, createHash } from 'node:crypto';
import { readFile, writeFile, mkdir, rename } from 'node:fs/promises';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { TelegramClient } from 'telegram';
import { StringSession } from 'telegram/sessions/index.js';
import { seal, unseal } from './telegram.mjs';
const file=process.env.OWNER_CONFIG_PATH || './data/owner.enc';
export async function loadOwner(){
 try {
  const config=unseal(await readFile(file),process.env.STORAGE_KEY);
  for(const key of ['TELEGRAM_API_ID','TELEGRAM_API_HASH','TELEGRAM_SESSION','TELEGRAM_CHANNEL'])process.env[key]=String(config[key]);
 } catch(e){if(e.code!=='ENOENT')throw Error('Cannot decrypt owner configuration')}
}
export function ownerRoutes(app,activate){
 const sessions=new Map(), attempts=new Map();
 const digest=s=>createHash('sha256').update(s).digest();
 let pending=null;
 function authorized(req){
  const cookie=(req.headers.cookie||'').split('; ').find(c=>c.startsWith('stud_owner='))?.slice(11);
  return cookie && (sessions.get(cookie)||0)>Date.now();
 }
 app.get('/owner',(_,res)=>{
  res.set('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'");
  res.sendFile(fileURLToPath(new URL('./owner.html',import.meta.url)));
 });
 app.get('/owner/client.js',(_,res)=>res.sendFile(fileURLToPath(new URL('./owner-client.js',import.meta.url))));
 app.post('/owner/login',(req,res)=>{
  const key=req.ip, now=Date.now(), entry=attempts.get(key)||{count:0,until:now+600000};
  if(now>entry.until){entry.count=0;entry.until=now+600000}
  entry.count++;attempts.set(key,entry);
  if(entry.count>8)return res.sendStatus(429);
  if(!process.env.OWNER_PASSWORD)return res.status(503).json({error:'Configure OWNER_PASSWORD on the server first'});
  if(!timingSafeEqual(digest(String(req.body.password||'')),digest(process.env.OWNER_PASSWORD)))return res.sendStatus(401);
  attempts.delete(key);
  const id=randomBytes(32).toString('hex');sessions.set(id,now+1800000);
  res.cookie('stud_owner',id,{httpOnly:true,secure:process.env.NODE_ENV==='production',sameSite:'strict',path:'/owner',maxAge:1800000}).json({ok:true});
 });
 app.use('/owner',(req,res,next)=>{
  if(!authorized(req))return res.sendStatus(401);
  if(req.method!=='GET' && !req.is('application/json'))return res.sendStatus(415);
  next();
 });
 app.post('/owner/logout',(req,res)=>{
  const cookie=(req.headers.cookie||'').split('; ').find(c=>c.startsWith('stud_owner='))?.slice(11);
  sessions.delete(cookie);
  res.clearCookie('stud_owner',{path:'/owner'}).json({ok:true});
 });
 app.get('/owner/status',(_,res)=>res.json({configured:!!process.env.TELEGRAM_SESSION,step:pending?.step||'idle'}));
 app.post('/owner/start',async(req,res)=>{
  if(process.env.TELEGRAM_SESSION || pending)return res.status(409).json({error:'Already configured or login in progress'});
  const {apiId,apiHash,phone,channel}=req.body;
  if(!Number.isSafeInteger(Number(apiId))||Number(apiId)<=0|| !/^[a-f0-9]{32}$/i.test(apiHash||'')|| !/^\+\d{7,15}$/.test(phone||'')|| !channel)return res.sendStatus(400);
  seal({},process.env.STORAGE_KEY);
  const client=new TelegramClient(new StringSession(''),Number(apiId),apiHash,{connectionRetries:3});
  const state={client,step:'connecting',resolve:null,expires:Date.now()+600000};pending=state;
  function waitFor(step){state.step=step;return new Promise(resolve=>{state.resolve=resolve})}
  (async()=>{
   try {
    await client.start({phoneNumber:async()=>phone,phoneCode:()=>waitFor('code'),password:()=>waitFor('password'),onError:async()=>true});
    const config={TELEGRAM_API_ID:apiId,TELEGRAM_API_HASH:apiHash,TELEGRAM_SESSION:client.session.save(),TELEGRAM_CHANNEL:channel};
    await client.getEntity(channel);
    await mkdir(dirname(file),{recursive:true});
    await writeFile(file+'.tmp',seal(config,process.env.STORAGE_KEY),{mode:0o600});
    await rename(file+'.tmp',file);
    Object.assign(process.env,config);
    await activate();state.step='complete';
   }catch{state.step='failed'}finally{await client.disconnect();pending=null}
  })();
  res.json({ok:true});
 });
 app.post('/owner/answer',(req,res)=>{
  if(!pending?.resolve || Date.now()>pending.expires)return res.sendStatus(409);
  const resolve=pending.resolve;pending.resolve=null;resolve(String(req.body.value||''));res.json({ok:true});
 });
}
