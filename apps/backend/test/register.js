// Loaded with `node --test -r ./test/register.js`: TypeScript via ts-node,
// with a tsconfig that also covers test/ (the build config stops at src/).
const path = require('path');
process.env.TS_NODE_PROJECT = path.join(__dirname, 'tsconfig.json');
process.env.TS_NODE_TRANSPILE_ONLY ??= 'true';
require('ts-node/register');
require('tsconfig-paths/register');
