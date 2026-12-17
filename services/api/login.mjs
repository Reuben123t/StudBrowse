import { clientFromEnv } from './telegram.mjs';
import { createInterface } from 'node:readline/promises';
import { stdin, stdout } from 'node:process';
const rl = createInterface({input:stdin,output:stdout});
const client = clientFromEnv();
try {
 await client.start({
  phoneNumber:()=>rl.question('Telegram phone number: '),
  phoneCode:()=>rl.question('Telegram login code: '),
  password:()=>rl.question('Telegram two-step password: '),
  onError: e=>console.error(e.message)
 });
 console.log('Store this secret as TELEGRAM_SESSION on your server:',client.session.save());
} finally { rl.close(); await client.disconnect(); }

