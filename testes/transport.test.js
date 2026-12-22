'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { baileysExports } = require('../src/transport');
test('adaptador aceita exportações CommonJS e ESM da biblioteca', () => {
  const socket = () => {}, auth = () => {};
  assert.equal(baileysExports({ default: { default: socket, useMultiFileAuthState: auth } }).makeWASocket, socket);
  assert.equal(baileysExports({ default: socket, useMultiFileAuthState: auth }).lib.useMultiFileAuthState, auth);
  assert.throws(() => baileysExports({ default: {} }), /incompatíveis/);
});
