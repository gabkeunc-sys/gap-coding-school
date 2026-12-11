import { cpSync, mkdirSync, readdirSync, rmSync } from 'node:fs';

const output = 'dist';
rmSync(output, { recursive: true, force: true });
mkdirSync(output);
for (const entry of readdirSync('.', { withFileTypes: true })) {
  if (entry.isFile() && (/\.(html|css|js)$/.test(entry.name) || entry.name === 'lessons.json')) {
    cpSync(entry.name, output + '/' + entry.name);
  }
}
for (const folder of ['admin', 'assets']) cpSync(folder, output + '/' + folder, { recursive: true });
