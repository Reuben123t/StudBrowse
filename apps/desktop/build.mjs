import {build} from 'esbuild';
import {mkdir,copyFile,writeFile} from 'node:fs/promises';
await mkdir('build',{recursive:true});
await build({entryPoints:['main.mjs'],outfile:'build/main.mjs',bundle:true,platform:'node',format:'esm',external:['electron']});
for(const file of ['shell.html','preload.cjs'])await copyFile(file,'build/'+file);
