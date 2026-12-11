import { readFileSync, writeFileSync, cpSync, mkdirSync, readdirSync, rmSync } from 'node:fs';

const output = 'dist';
rmSync(output, { recursive: true, force: true });
mkdirSync(output);
for (const entry of readdirSync('.', { withFileTypes: true })) {
  if (entry.isFile() && (/\.(html|css|js)$/.test(entry.name) || entry.name === 'lessons.json')) {
    cpSync(entry.name, output + '/' + entry.name);
  }
}
for (const folder of ['admin', 'assets']) cpSync(folder, output + '/' + folder, { recursive: true });

const client=readFileSync('server/client.js','utf8').replace('/.netlify/functions/school','/api/school');
writeFileSync(output+'/school-client.js',client);
const access=readFileSync('access.js','utf8');
writeFileSync(output+'/access.js',"import {db} from './school-client.js'; export {db};\n"+access.slice(access.indexOf('export async function isAdmin')));
writeFileSync(output+'/config.js',"export const config={model:'onnx-community/Qwen2.5-Coder-0.5B-Instruct'};\n");
