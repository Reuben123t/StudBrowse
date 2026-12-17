import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { seal, unseal } from '../services/api/telegram.mjs';
test('encrypted snapshots round trip and reject tampering',()=>{
 const key=randomBytes(32).toString('hex');
 const value={parents:[{email:'parent@example.org'}]};
 const bytes=seal(value,key);
 assert.deepEqual(unseal(bytes,key),value);
 bytes[bytes.length-1]^=1;
 assert.throws(()=>unseal(bytes,key));
 assert.throws(()=>seal(value,'invalid'));
});
