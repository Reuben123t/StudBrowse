import {app,BrowserWindow,WebContentsView,ipcMain,safeStorage} from 'electron';
import {readFile,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomBytes,scryptSync,timingSafeEqual} from 'node:crypto';
import {decision} from '@studbrowse/policy';
const dir=fileURLToPath(new URL('.',import.meta.url));
let win,view,config={policy:{games:true,ai:true,entertainment:true}},file,lastBlocked;
let currentDomain='',domainSeconds=0;
function flushDomain(){
 if(currentDomain&&domainSeconds&&config.token&&config.consent){
  api('activity','POST',{domain:currentDomain,blocked:false,durationSeconds:domainSeconds}).catch(()=>{});
 }
 domainSeconds=0;
}
const today=()=>new Date().toLocaleDateString('en-CA');
function exhausted(){
 return config.usage?.day===today() && config.usage.seconds >= (config.policy.dailyMinutes||120)*60;
}
function tick(){
 if(!view||!win)return;
 if(config.usage?.day!==today())config.usage={day:today(),seconds:0};
 if(win.isFocused()&&!exhausted()){
  config.usage.seconds+=15;domainSeconds+=15;
  if(domainSeconds>=60)flushDomain();
 }
 view.setVisible(!!config.token&&!config.revoked&&!exhausted()&&!overlayOpen);
 if(exhausted())win.webContents.send('notice','Daily browsing time is finished');
 if(safeStorage.isEncryptionAvailable())save().catch(()=>{});
}
let overlayOpen=false;
let pinAttempts=0,pinUntil=0;
function checkPin(pin){
 if(Date.now()<pinUntil)throw Error('Try again later');
 if(!/^\d{6,12}$/.test(String(pin)))throw Error('Use a 6–12 digit parent PIN');
 if(!config.pin){
  const salt=randomBytes(16).toString('hex');
  config.pin={salt,hash:scryptSync(String(pin),salt,32).toString('hex')};return;
 }
 const actual=scryptSync(String(pin),config.pin.salt,32);
 if(!timingSafeEqual(actual,Buffer.from(config.pin.hash,'hex'))){
  if(++pinAttempts>=5){pinUntil=Date.now()+600000;pinAttempts=0}
  throw Error('Incorrect PIN');
 }
 pinAttempts=0;
}
async function api(path,method='GET',body){let r=await fetch(config.server.replace(/\/$/,'')+'/v1/'+path,{method,headers:{'Content-Type':'application/json',Authorization:'Bearer '+(config.token||'')},body:body?JSON.stringify(body):undefined});if(!r.ok){let e=Error('Server error');e.status=r.status;throw e}return r.status===204?null:r.json()}
async function save(){
 const raw=JSON.stringify(config);
 if(!safeStorage.isEncryptionAvailable())throw Error('System credential protection unavailable');
 await writeFile(file,safeStorage.encryptString(raw),{mode:0o600});
}
function resize(){if(view&&win){let [w,h]=win.getContentSize();view.setBounds({x:0,y:76,width:w,height:Math.max(0,h-76)})}}
function browse(raw){if(!view||!config.token||config.revoked||exhausted())return;let u;try{u=new URL(raw.includes('://')?raw:'https://'+raw)}catch{return}let why=decision(u.href,config.policy);if(why){lastBlocked=u.hostname;activity(u,true);win.webContents.send('notice',why);return}view.webContents.loadURL(u.href).catch(()=>{})}
function activity(u,blocked){if(config.token&&config.consent)api('activity','POST',{domain:u.hostname,blocked}).catch(()=>{})}
async function start(){
 file=join(app.getPath('userData'),'studbrowse.bin');try{config=JSON.parse(safeStorage.decryptString(await readFile(file)))}catch{}
 win=new BrowserWindow({width:1100,height:760,webPreferences:{preload:join(dir,'preload.cjs'),contextIsolation:true,nodeIntegration:false,sandbox:true}});
 await win.loadFile(join(dir,'shell.html'));
 view=new WebContentsView({webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false,partition:'persist:studbrowse'}});
 win.contentView.addChildView(view);resize();win.on('resize',resize);
 view.webContents.setWindowOpenHandler(()=>({action:'deny'}));
 view.webContents.on('will-navigate',(e,url)=>{let why=decision(url,config.policy);if(why){e.preventDefault();lastBlocked=new URL(url).hostname;activity(new URL(url),true);win.webContents.send('notice',why)}});
 view.webContents.session.webRequest.onBeforeRequest((details,cb)=>cb({cancel:!!decision(details.url,config.policy)}));
 view.webContents.session.on('will-download',e=>e.preventDefault());
 view.webContents.on('did-navigate',(_,url)=>{try{flushDomain();currentDomain=new URL(url).hostname;activity(new URL(url),false);win.webContents.send('address',url)}catch{}});
 view.setVisible(false);
 async function sync(){
  if(!config.token)return;
  try{config.policy=await api('policy');config.revoked=false;await save()}
  catch(e){if(e.status===401){config.revoked=true;view.setVisible(false);win.webContents.send('notice','Device access revoked')}}
 }
 await sync();
 if(config.token&&!config.revoked){view.setVisible(!exhausted());browse('https://www.wikipedia.org')}
 else win.webContents.send('notice','Parent pairing required');
 setInterval(sync,60000);
 setInterval(tick,15000);
}
ipcMain.handle('browse',(_,url)=>browse(String(url)));
ipcMain.handle('back',()=>{if(view.webContents.navigationHistory.canGoBack())view.webContents.navigationHistory.goBack()});
ipcMain.handle('overlay',(_,open)=>{overlayOpen=!!open;view?.setVisible(!!config.token&&!config.revoked&&!overlayOpen&&!exhausted())});
ipcMain.handle('search',async(_,q)=>{if(!config.token)throw Error('Pair with a parent first');return api('search?q='+encodeURIComponent(String(q).slice(0,200)))});
ipcMain.handle('pair',async(_,server,code,consent,pin)=>{checkPin(pin);let u=new URL(server);if(u.protocol!=='https:'&&u.hostname!=='localhost')throw Error('HTTPS required');config.server=server;let r=await api('pair','POST',{code,name:app.getName()+' desktop'});config.token=r.token;config.revoked=false;config.consent=consent===true;config.policy=await api('policy');await save();browse('https://www.wikipedia.org')});
app.whenReady().then(start);app.on('window-all-closed',()=>app.quit());



ipcMain.handle('request',async()=>{if(!lastBlocked || !config.token)throw Error('Pair first');await api('requests','POST',{domain:lastBlocked});lastBlocked=null});

