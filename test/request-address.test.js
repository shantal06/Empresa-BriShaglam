import assert from 'node:assert/strict';
import { test } from 'node:test';
import { requestAddress } from '../request-address.js';

test('Vercel puede entregar una solicitud sin socket', () => {
  assert.equal(requestAddress({ headers: { 'x-forwarded-for': '192.0.2.10' }, socket: null }, true), '192.0.2.10');
  assert.equal(requestAddress({ headers: {}, socket: null }, true), 'unknown');
});

test('fuera de Vercel se usa la dirección del socket', () => {
  assert.equal(requestAddress({ headers: { 'x-forwarded-for': '192.0.2.10' }, socket: { remoteAddress: '::1' } }, false), '::1');
});
