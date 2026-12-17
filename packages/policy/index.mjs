export const categories={
 games:['roblox.com','poki.com','crazygames.com','itch.io','miniclip.com'],
 ai:['chatgpt.com','openai.com','gemini.google.com','claude.ai','copilot.microsoft.com','perplexity.ai','character.ai'],
 entertainment:['youtube.com','youtu.be','instagram.com','x.com','twitter.com','tiktok.com','twitch.tv','facebook.com','netflix.com']
};
export function matches(host,domain){return host===domain||host.endsWith('.'+domain)}
export function decision(url,p={}){
 let u;try{u=new URL(url)}catch{return 'Invalid address'}
 if(!['https:','http:'].includes(u.protocol))return 'Unsupported address';
 const h=u.hostname.toLowerCase().replace(/\.$/,'');
 if((p.grants||[]).some(g=>g.expires>Date.now() && matches(h,g.domain)))return null;
 if((p.blocked||[]).some(d=>matches(h,d)))return 'Blocked by parent';
 if(p.ai && (matches(h,'google.com') && u.pathname.startsWith('/search') || matches(h,'google.com') && u.pathname.startsWith('/aimode')))return 'AI search is blocked';
 for(const [c,ds] of Object.entries(categories))if(p[c]&&ds.some(d=>matches(h,d)))return c+' is blocked';
 if(p.study&&!(p.allowed||[]).some(d=>matches(h,d)))return 'Study mode';
 return null;
}

