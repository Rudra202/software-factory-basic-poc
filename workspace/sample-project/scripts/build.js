'use strict';

/**
 * Build script for the sample application.
 *
 * 1. Cleans the dist/ folder.
 * 2. Copies every source file from src/ to dist/ with a version banner.
 * 3. Writes dist/build-info.json describing the build.
 */
const fs = require('node:fs');
const path = require('node:path');

const projectRoot = path.resolve(__dirname, '..');
const srcDir = path.join(projectRoot, 'src');
const distDir = path.join(projectRoot, 'dist');
const pkg = JSON.parse(fs.readFileSync(path.join(projectRoot, 'package.json'), 'utf8'));

const builtAt = new Date().toISOString();

fs.rmSync(distDir, { recursive: true, force: true });
fs.mkdirSync(distDir, { recursive: true });

const files = fs.readdirSync(srcDir).filter((name) => name.endsWith('.js'));
for (const name of files) {
  let source = fs.readFileSync(path.join(srcDir, name), 'utf8');
  const banner = `/*! ${pkg.name} v${pkg.version} | built ${builtAt} */\n`;
  // Keep a shebang line (if present) as the very first line.
  if (source.startsWith('#!')) {
    const newline = source.indexOf('\n') + 1;
    source = source.slice(0, newline) + banner + source.slice(newline);
  } else {
    source = banner + source;
  }
  fs.writeFileSync(path.join(distDir, name), source);
  console.log(`  compiled src/${name} -> dist/${name}`);
}

const buildInfo = { name: pkg.name, version: pkg.version, builtAt, files };
fs.writeFileSync(path.join(distDir, 'build-info.json'), JSON.stringify(buildInfo, null, 2));
console.log(`Build complete: ${files.length} files written to dist/`);
