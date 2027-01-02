import {createHash} from 'node:crypto';
export const ident = s => '"'+String(s).replaceAll('"','""')+'"';
export const qualified = (schema,table) => ident(schema)+'.'+ident(table);
export const hash = s => createHash('sha256').update(s).digest('hex');

// Existing divergent rows are never silently overwritten on the first run.
export function decision(source,target,baseline) {
  if(target===null) return baseline ? 'conflict' : 'insert';
  if(source===target) return 'match';
  if(!baseline || target!==baseline.target_hash) return 'conflict';
  return source===baseline.source_hash ? 'conflict' : 'update';
}

// Parents precede children. Cycles require an explicit schema-specific plan.
export function dependencyOrder(tables,edges) {
  const byName=new Map(tables.map(t=>[t.name,t])), done=new Set(), ordered=[];
  while(ordered.length<tables.length) {
    let progress=false;
    for(const [name,t] of byName) {
      if(done.has(name))continue;
      if(edges.some(e=>e.child===name && byName.has(e.parent) && !done.has(e.parent)))continue;
      done.add(name);ordered.push(t);progress=true;
    }
    if(!progress)break;
  }
  return {ordered,blocked:[...byName.keys()].filter(n=>!done.has(n))};
}
