const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const VERSION = 2;
const DEFAULTS = { roaming: false, paused: false, scale: 1, frequency: 'normal', bubbles: true };
function validOption(key, value) {
  switch (key) {
    case 'scale': return [.75, 1, 1.25].includes(value);
    case 'frequency': return ['quiet', 'normal', 'lively'].includes(value);
    case 'bubbles':
    case 'paused':
    case 'roaming': return typeof value === 'boolean';
    default: return false;
  }
}

function preferences(value) {
  const source = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  const result = { ...DEFAULTS };
  for (const key of Object.keys(DEFAULTS)) {
    // Older profiles enabled roaming by default. Only version 2 records explicit opt-in.
    if (key === 'roaming' && source.version !== VERSION) continue;
    if (validOption(key, source[key])) result[key] = source[key];
  }
  return result;
}

function readPreferences(file) {
  try { return preferences(JSON.parse(fs.readFileSync(file, 'utf8'))); }
  catch (error) {
    if (error.code === 'ENOENT' || error instanceof SyntaxError) return preferences();
    throw error;
  }
}

function writePreferences(file, value) {
  const temporary = `${file}.${randomUUID()}.tmp`;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  try {
    fs.writeFileSync(temporary, JSON.stringify({version:VERSION,...preferences({...value,version:VERSION})}) + '\n',
      { encoding: 'utf8', mode: 0o600, flag: 'wx' });
    fs.renameSync(temporary, file);
  } finally {
    fs.rmSync(temporary, { force: true });
  }
}

module.exports = { readPreferences, writePreferences, validOption, DEFAULTS };
