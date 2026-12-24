// The twenty models in Kiln, as a Node program that uses the installed package: node in_node.mjs <folder> <name|all>
import { writeFileSync } from 'node:fs';
import { finish, form, cage, model, outline, part, ready, toGLB } from '../../dist/kiln.mjs';
import { models } from './models.mjs';

const [folder, which] = process.argv.slice(2);
await ready();
const all = models({ form, outline, cage }), steel = finish.metal('#8aa0b4');
if (which === 'all') for (let i = 0; i < 5; i++) for (const make of Object.values(all)) toGLB(model({ part: part(make(), steel) })); // a program that has been running
for (const name of which === 'all' ? Object.keys(all) : [which]) {
  let best = Infinity;
  for (let i = 0; i < (which === 'all' ? 7 : 1); i++) {
    const begun = performance.now();
    writeFileSync(`${folder}/${name}.glb`, toGLB(model({ part: part(all[name](), steel) })));
    best = Math.min(best, performance.now() - begun);
  }
  console.log(`INSIDE ${name} ${best.toFixed(2)}`);
}
