import test from 'node:test';
import assert from 'node:assert/strict';
import {releaseVersion} from '../lib/release-version.ts';
test('version reports a full commit only',()=>{
 const commit='f2cf96f2c3f677a9c6e0c9851c7f00d411661944';
 assert.deepEqual(releaseVersion(commit),{commit,url:'https://github.com/Anakin2themoon/ashare-monitor/commit/'+commit});
 for(const bad of [undefined,'','f2cf96f','not-a-commit'])assert.equal(releaseVersion(bad),null);
});
