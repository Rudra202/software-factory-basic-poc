'use strict';

/**
 * Failure demonstration helper.
 *
 *   npm run demo:break   -> introduce a realistic bug into the sample project
 *   npm run demo:fix     -> restore the correct code
 *   npm run demo:status  -> show which version is currently in place
 *
 * The bug: applyDiscount() subtracts the percentage as if it were a money
 * amount (200 with 10% -> 190 instead of 180). The automated tests catch it,
 * so the factory stops before Build and Package.
 *
 * You can also make the same edit by hand in VS Code:
 *   workspace/sample-project/src/pricing.js  (function applyDiscount)
 */
const fs = require('node:fs');
const path = require('node:path');

const target = path.join(__dirname, '..', 'workspace', 'sample-project', 'src', 'pricing.js');
const GOOD = '  return roundMoney(amount * (1 - percent / 100));';
const BAD = '  return roundMoney(amount - percent); // BUG (demo): percentage treated as a flat amount';

function main(action) {
  if (!fs.existsSync(target)) {
    console.error(`Cannot find ${target}`);
    process.exit(1);
  }
  const source = fs.readFileSync(target, 'utf8');
  const state = source.includes(BAD) ? 'broken' : source.includes(GOOD) ? 'correct' : 'unknown';

  if (action === 'status') {
    console.log(`sample-project/src/pricing.js is currently: ${state.toUpperCase()}`);
    return;
  }
  if (state === 'unknown') {
    console.error('pricing.js was edited by hand and does not match the expected code. Please fix applyDiscount() manually:');
    console.error(GOOD.trim());
    process.exit(1);
  }
  if (action === 'break') {
    if (state === 'broken') return console.log('Already broken - run the pipeline to see the failure.');
    fs.writeFileSync(target, source.replace(GOOD, BAD));
    console.log('Bug introduced in workspace/sample-project/src/pricing.js (applyDiscount).');
    console.log('   before: ' + GOOD.trim());
    console.log('   after:  ' + BAD.trim());
    console.log('Now start the pipeline: the "Automated Tests" stage will fail and Build/Package will be skipped.');
  } else if (action === 'fix') {
    if (state === 'correct') return console.log('Code is already correct.');
    fs.writeFileSync(target, source.replace(BAD, GOOD));
    console.log('Bug fixed in workspace/sample-project/src/pricing.js (applyDiscount).');
    console.log('Now start the pipeline again: it should pass all stages and produce a new artifact.');
  } else {
    console.error('Usage: node scripts/demo-failure.js <break|fix|status>');
    process.exit(1);
  }
}

main(process.argv[2]);
