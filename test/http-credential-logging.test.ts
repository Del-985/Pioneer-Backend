import assert from 'node:assert/strict';
import test from 'node:test';
import { Writable } from 'node:stream';
import type { AddressInfo } from 'node:net';
import express, { type RequestHandler } from 'express';
import pino from 'pino';
import pinoHttp from 'pino-http';
import { loggerOptions } from '../src/config/logger.js';

test('HTTP logging omits incoming and outgoing credential headers', async () => {
  const records: string[] = [];
  const sink = new Writable({
    write(chunk, _encoding, callback) {
      records.push(chunk.toString());
      callback();
    },
  });
  const logger = pino({ ...loggerOptions, level: 'info' }, sink);
  const httpLogger = pinoHttp as unknown as (options: { logger: typeof logger }) => RequestHandler;
  const app = express();
  app.use(httpLogger({ logger }));
  app.get('/login-test', (_req, res) => {
    res.cookie('pioneer_session', 'synthetic-staff-cookie', { httpOnly: true });
    res.cookie('pioneer_customer_session', 'synthetic-customer-cookie', { httpOnly: true });
    res.setHeader('X-Credential-Test', 'synthetic-response-header');
    res.json({ ok: true });
  });
  const server = app.listen(0, '127.0.0.1');
  try {
    await new Promise<void>((resolve, reject) => {
      if (server.listening) return resolve();
      server.once('listening', resolve);
      server.once('error', reject);
    });
    const response = await fetch('http://127.0.0.1:' + (server.address() as AddressInfo).port + '/login-test', {
      headers: { authorization: 'Bearer synthetic-bearer', cookie: 'session=synthetic-request-cookie', 'x-api-key': 'synthetic-api-key' },
    });
    assert.equal(response.status, 200);
    assert.match(response.headers.get('set-cookie') ?? '', /synthetic-staff-cookie/);
    await response.json();
    const output = records.join('');
    for (const secret of ['synthetic-staff-cookie', 'synthetic-customer-cookie', 'synthetic-bearer', 'synthetic-request-cookie', 'synthetic-api-key', 'synthetic-response-header']) {
      assert.ok(!output.includes(secret), 'A credential-bearing header was logged');
    }
    const log = output.trim().split('\n').map(line => JSON.parse(line)).find(entry => entry.res?.statusCode === 200);
    assert.ok(log, 'HTTP completion must still be logged');
    assert.equal(log.req.method, 'GET');
    assert.equal(log.req.headers, undefined);
    assert.equal(log.res.headers, undefined);
  } finally {
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
});

test('Malformed JSON containing identity data is rejected without echoing raw input', async () => {
  const {errorHandler}=await import('../src/middleware/error-handler.js');
  const app=express();
  app.use(express.json());
  app.post('/official-form', (_req,res)=>{res.json({ok:true});});
  app.use(errorHandler);
  const server=app.listen(0,'127.0.0.1');
  try{
    await new Promise<void>((resolve,reject)=>{if(server.listening)return resolve();server.once('listening',resolve);server.once('error',reject);});
    const response=await fetch('http://127.0.0.1:'+(server.address() as AddressInfo).port+'/official-form',{method:'POST',headers:{'Content-Type':'application/json'},body:'{"ssn":"synthetic-confidential-identity", broken}'});
    assert.equal(response.status,400);
    assert(!((await response.text()).includes('synthetic-confidential-identity')));
  }finally{await new Promise<void>((resolve,reject)=>server.close(error=>error?reject(error):resolve()));}
});
