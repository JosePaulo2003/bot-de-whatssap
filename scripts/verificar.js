'use strict';
const { readdirSync } = require('node:fs');
const { join } = require('node:path');
const { spawnSync } = require('node:child_process');
for (const folder of ['src', 'scripts', 'public', 'testes']) {
  for (const file of readdirSync(join(__dirname, '..', folder)).filter(f => f.endsWith('.js'))) {
    const r = spawnSync(process.execPath, ['--check', join(__dirname, '..', folder, file)], { stdio: 'inherit' });
    if (r.status !== 0) process.exit(1);
  }
}
console.log('Sintaxe JavaScript verificada.');
