import fs from 'node:fs/promises';
import path from 'node:path';
const chunks = ['Third-party notices — installed npm dependencies'];
const missing = [];
for (const root of ['client','server']) {
  const lock = JSON.parse(await fs.readFile(path.join(root,'package-lock.json'),'utf8'));
  for (const [name, meta] of Object.entries(lock.packages)) {
    if (!name.startsWith('node_modules/')) continue;
    const dir = path.join(root,name);
    let entries;
    try { entries = await fs.readdir(dir,{withFileTypes:true}); } catch (e) { if(e.code==='ENOENT' && meta.optional) continue; throw e; }
    const names = entries.filter(e=>e.isFile() && /^(licen[cs]e|copying|notice|copyright)([._-].*)?$/i.test(e.name));
    chunks.push('\n=== '+root+'/'+name+' '+(meta.version||'')+' | '+(meta.license||'UNRECORDED')+' ===');
    if (!names.length) { missing.push(root+'/'+name); chunks.push('No standalone license file found; consult upstream source and package metadata.'); }
    for (const entry of names) chunks.push(entry.name+'\n'+await fs.readFile(path.join(dir,entry.name),'utf8'));
  }
}
await fs.mkdir('client/dist',{recursive:true});
await fs.writeFile('client/dist/third-party-licenses.txt',chunks.join('\n\n')+'\n');
console.log('License inventory generated; packages without standalone notice:', missing.length);
if(missing.length) console.log(missing.join('\n'));
