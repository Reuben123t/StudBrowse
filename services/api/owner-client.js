const login=document.querySelector('#login'), setup=document.querySelector('#setup'), credentials=document.querySelector('#credentials'), answer=document.querySelector('#answer'), message=document.querySelector('#message');
async function call(path,body){
 const r=await fetch('/owner/'+path,body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{});
 if(!r.ok)throw Error(r.status===503?'Server setup required':'Request failed ('+r.status+')');
 return r.json();
}
const values=form=>Object.fromEntries(new FormData(form));
async function status(){
 try{
  const s=await call('status');
  document.querySelector('#connection').textContent=s.configured?'Telegram configured':'Telegram setup required';
  credentials.hidden=s.configured||s.step!=='idle';
  answer.hidden=!['code','password'].includes(s.step);
  document.querySelector('#prompt').textContent=s.step==='password'?'Telegram two-step password':'Telegram login code';
  if(!setup.hidden)setTimeout(status,2000);
 }catch{setup.hidden=true;login.hidden=false}
}
login.onsubmit=async e=>{e.preventDefault();try{await call('login',values(login));login.reset();login.hidden=true;setup.hidden=false;message.textContent='';status()}catch(e){message.textContent=e.message}};
credentials.onsubmit=async e=>{e.preventDefault();try{await call('start',values(credentials));credentials.reset();message.textContent='Check Telegram for the login code.'}catch(e){message.textContent=e.message}};
answer.onsubmit=async e=>{e.preventDefault();try{await call('answer',values(answer));answer.reset();answer.hidden=true}catch(e){message.textContent=e.message}};
document.querySelector('#logout').onclick=async()=>{try{await call('logout',{})}finally{location.reload()}};

