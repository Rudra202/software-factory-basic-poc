'use strict';

/**
 * npm run reset
 * Deletes generated output (artifacts/, reports/, builds/) for a clean demo.
 * Only these three folders inside the factory are touched.
 * Stop the server first (Ctrl+C) so no build is running.
 */
const fs = require('node:fs');
const config = require('../backend/config');

for (const dir of [config.artifactsDir, config.reportsDir, config.buildsDir]) {
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(`${dir}/.gitkeep`, '');
  console.log(`cleared ${dir}`);
}
console.log('Factory output reset. Start the server with: npm start');
