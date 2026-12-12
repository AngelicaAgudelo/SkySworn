#!/usr/bin/env node
// Falla (exit 1) si hay colores hexadecimales quemados en los directorios indicados (spec §6).
// Uso: node scripts/check-hex.mjs <dir> [<dir> ...]
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const HEX = /#[0-9a-fA-F]{3,8}\b/g;
const EXTENSIONS = /\.(tsx?|jsx?|css)$/;
const dirs = process.argv.slice(2);

if (dirs.length === 0) {
  console.error('Uso: check-hex.mjs <dir> [<dir> ...]');
  process.exit(2);
}

function* walk(dir) {
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) yield* walk(path);
    else if (EXTENSIONS.test(entry)) yield path;
  }
}

const findings = [];
for (const dir of dirs) {
  if (!existsSync(dir)) continue; // directorio aún no creado: nada que revisar
  for (const file of walk(dir)) {
    readFileSync(file, 'utf8')
      .split(/\r?\n/)
      .forEach((line, i) => {
        for (const match of line.matchAll(HEX)) {
          findings.push(`${relative(process.cwd(), file)}:${i + 1}  ${match[0]}`);
        }
      });
  }
}

if (findings.length > 0) {
  console.error(`check:hex — ${findings.length} color(es) hexadecimal(es) quemado(s):`);
  for (const f of findings) console.error(`  ${f}`);
  process.exit(1);
}
console.log(`check:hex — 0 coincidencias en: ${dirs.join(', ')}`);
