import test from 'node:test';
import assert from 'node:assert/strict';
import {decision} from '../packages/policy/index.mjs';
test('category and domain matching',()=>{
 assert.ok(decision('https://www.youtube.com/watch?v=x',{entertainment:true}));
 assert.equal(decision('https://notyoutube.com',{entertainment:true}),null);
 assert.ok(decision('https://www.google.com/search?q=test',{ai:true}));
 assert.ok(decision('file:///etc/passwd',{}));
 assert.ok(decision('https://example.com',{study:true,allowed:['school.org']}));
 assert.equal(decision('https://sub.school.org',{study:true,allowed:['school.org']}),null);
});

