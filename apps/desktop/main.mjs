import {app,BrowserWindow,WebContentsView,ipcMain,safeStorage} from 'electron';
import {readFile,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {decision} from '@studbrowse/policy';
const dir=fileURLToPath(new URL('.',import.meta.url));
let win,view,config={policy:{games:true,ai:true,entertainment:true}},file,lastBlocked;
async function api(path,method='GET',body){let r=await fetch(config.server.replace(/\/$/,'')+'/v1/'+path,{method,headers:{'Content-Type':'application/json',Authorization:'Bearer '+(config.token||'')},body:body?JSON.stringify(body):undefined});if(!r.ok)throw Error('Server error');return r.status===204?null:r.json()}
async function save(){
 const raw=JSON.stringify(config);
 if(!safeStorage.isEncryptionAvailable())throw Error('System credential protection unavailable');
 await writeFile(file,safeStorage.encryptString(raw),{mode:0o600});
}
function resize(){if(view&&win){let [w,h]=win.getContentSize();view.setBounds({x:0,y:76,width:w,height:Math.max(0,h-76)})}}
function browse(raw){if(!view)return;let u;try{u=new URL(raw.includes('://')?raw:'https://'+raw)}catch{return}let why=decision(u.href,config.policy);if(why){lastBlocked=u.hostname;activity(u,true);win.webContents.send('notice',why);return}view.webContents.loadURL(u.href).catch(()=>{})}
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
 view.webContents.on('did-navigate',(_,url)=>{try{activity(new URL(url),false);win.webContents.send('address',url)}catch{}});
 browse('https://www.wikipedia.org');
 if(config.token){try{config.policy=await api('policy');await save()}catch{}}
 setInterval(async()=>{if(config.token){try{config.policy=await api('policy');await save()}catch{}}},60000);
}
ipcMain.handle('browse',(_,url)=>browse(String(url)));
ipcMain.handle('back',()=>{if(view.webContents.navigationHistory.canGoBack())view.webContents.navigationHistory.goBack()});
ipcMain.handle('overlay',(_,open)=>view?.setVisible(!open));
ipcMain.handle('pair',async(_,server,code,consent)=>{let u=new URL(server);if(u.protocol!=='https:'&&u.hostname!=='localhost')throw Error('HTTPS required');config.server=server;let r=await api('pair','POST',{code,name:app.getName()+' desktop'});config.token=r.token;config.consent=consent===true;config.policy=await api('policy');await save()});
app.whenReady().then(start);app.on('window-all-closed',()=>app.quit());



ipcMain.handle('request',async()=>{if(!lastBlocked || !config.token)throw Error('Pair first');await api('requests','POST',{domain:lastBlocked});lastBlocked=null});

