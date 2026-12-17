import { TelegramClient } from 'telegram';
import { StringSession } from 'telegram/sessions/index.js';
import { CustomFile } from 'telegram/client/uploads.js';
import { randomBytes, createCipheriv, createDecipheriv } from 'node:crypto';
import dotenv from 'dotenv';
import { fileURLToPath } from 'node:url';
dotenv.config({path:fileURLToPath(new URL('../../.env',import.meta.url))});
export function clientFromEnv() {
  const { TELEGRAM_API_ID, TELEGRAM_API_HASH, TELEGRAM_SESSION } = process.env;
  if (!Number.isSafeInteger(Number(TELEGRAM_API_ID)) || !TELEGRAM_API_HASH) throw Error('Set Telegram API credentials');
  return new TelegramClient(new StringSession(TELEGRAM_SESSION || ''), Number(TELEGRAM_API_ID), TELEGRAM_API_HASH, { connectionRetries: 5 });
}
export function seal(value, key) {
  if (!/^[a-f0-9]{64}$/i.test(key || '')) throw Error('STORAGE_KEY must be 32 bytes in hex');
  const iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm', Buffer.from(key,'hex'), iv);
  const data = Buffer.concat([cipher.update(JSON.stringify(value),'utf8'), cipher.final()]);
  return Buffer.concat([iv,cipher.getAuthTag(),data]);
}
export function unseal(bytes,key) {
  const decipher = createDecipheriv('aes-256-gcm',Buffer.from(key,'hex'),bytes.subarray(0,12));
  decipher.setAuthTag(bytes.subarray(12,28));
  return JSON.parse(Buffer.concat([decipher.update(bytes.subarray(28)),decipher.final()]).toString());
}
export class TelegramStore {
  async connect() {
    if (!process.env.TELEGRAM_SESSION || !process.env.TELEGRAM_CHANNEL) throw Error('Set TELEGRAM_SESSION and TELEGRAM_CHANNEL');
    seal({},process.env.STORAGE_KEY);
    this.client = clientFromEnv();
    await this.client.connect();
    if (!await this.client.checkAuthorization()) throw Error('Telegram session expired');
    this.channel = await this.client.getEntity(process.env.TELEGRAM_CHANNEL);
    this.state = {version:1,parents:[],devices:[],requests:[],events:[]};
    this.snapshotIds = [];
    for await (const msg of this.client.iterMessages(this.channel, {})) {
      if (msg.message === 'StudBrowse encrypted snapshot v1' && msg.media) {
        if (!this.snapshotIds.length) this.state = unseal(Buffer.from(await this.client.downloadMedia(msg)),process.env.STORAGE_KEY);
        this.snapshotIds.push(msg.id);
      }
    }
    this.queue = Promise.resolve();
  }
  update(fn) {
    const task = this.queue.then(async () => {
      const next = structuredClone(this.state);
      const result = fn(next);
      const bytes = seal(next,process.env.STORAGE_KEY);
      const msg = await this.client.sendFile(this.channel,{file:new CustomFile('studbrowse.enc',bytes.length,'',bytes),caption:'StudBrowse encrypted snapshot v1',forceDocument:true});
      this.state = next;
      const old = this.snapshotIds;
      this.snapshotIds = [msg.id, ...old];
      if (old.length) {
        try {
          await this.client.deleteMessages(this.channel, old, {revoke:true});
          this.snapshotIds = [msg.id];
        } catch { console.warn('Old snapshots could not be removed; retry on next update.'); }
      }
      return result;
    });
    this.queue = task.catch(()=>{});
    return task;
  }
}

