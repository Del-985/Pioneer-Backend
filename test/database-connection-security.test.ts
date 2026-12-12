import test from 'node:test';
import assert from 'node:assert/strict';
import { secureDatabaseConnection } from '../src/db/connection-security.js';
test('production database TLS cannot be downgraded by a URL option',()=>{
 const external=secureDatabaseConnection('postgres://user:pass@db.example.test/db?sslmode=disable',true,false,'dpg-test-a');
 assert.deepEqual(external.ssl,{rejectUnauthorized:true});
 assert.equal(new URL(external.connectionString).searchParams.has('sslmode'),false);
 const internal=secureDatabaseConnection('postgres://user:pass@dpg-test-a/db',true,false,'dpg-test-a');
 assert.deepEqual(internal.ssl,{rejectUnauthorized:false});
 assert.deepEqual(secureDatabaseConnection('postgres://user:pass@dpg-other-a/db',true,false,'dpg-test-a').ssl,{rejectUnauthorized:true});
 assert.equal(secureDatabaseConnection('postgres://localhost/db',false,false).ssl,false);
});
