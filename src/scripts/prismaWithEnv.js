require('dotenv').config();
const { execFileSync } = require('child_process');
const path = require('path');
const { ensureDatabaseUrl } = require('../config/dbUrl');

ensureDatabaseUrl(process.env);

const args = process.argv.slice(2);
if (args.length === 0) {
  console.error('Usage: node src/scripts/prismaWithEnv.js <prisma-args...>');
  process.exit(1);
}

const prismaCli = path.join(process.cwd(), 'node_modules', 'prisma', 'build', 'index.js');

execFileSync(process.execPath, [prismaCli, ...args], {
  stdio: 'inherit',
  env: process.env
});
