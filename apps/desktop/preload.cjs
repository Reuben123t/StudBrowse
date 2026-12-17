const {contextBridge,ipcRenderer}=require('electron');
contextBridge.exposeInMainWorld('study',{browse:u=>ipcRenderer.invoke('browse',u),back:()=>ipcRenderer.invoke('back'),request:()=>ipcRenderer.invoke('request'),overlay:v=>ipcRenderer.invoke('overlay',v),pair:(s,c,a)=>ipcRenderer.invoke('pair',s,c,a),onAddress:f=>ipcRenderer.on('address',(_,u)=>f(u)),onNotice:f=>ipcRenderer.on('notice',(_,u)=>f(u))});

