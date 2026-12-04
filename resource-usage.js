/* Trace the current recipe's local dependencies without deleting editor history. */
(() => {
  'use strict';
  async function collect(preset,files) {
    const prefix=preset.rootPath+'/resources/',available=new Map(),folded=new Map();
    for(const path of files.keys())if(path.startsWith(prefix)) {
      const rel=path.slice(prefix.length);
      if(rel.split('/').some(part=>part.startsWith('.')))continue;
      available.set(rel,path);
      const key=rel.toLowerCase();folded.set(key,[...(folded.get(key)||[]),path]);
    }
    const paths=new Set([preset.recipePath]),pending=[],configs=new Map();
    const clean=value=>{
      if(typeof value!=='string' || /^(?:[a-z][a-z0-9+.-]*:|\/)/i.test(value))return null;
      const parts=[];
      for(const part of value.replace(/\\/g,'/').split('/')) {
        if(!part || part==='.')continue;
        if(part==='..'){if(!parts.length)return null;parts.pop();}else parts.push(part);
      }
      return parts.join('/');
    };
    const find=value=>{
      const rel=clean(value);if(!rel)return null;
      if(available.has(rel))return available.get(rel);
      const matches=folded.get(rel.toLowerCase())||[];
      if(matches.length>1)throw Error('Неоднозначный ресурс: '+preset.name+'/resources/'+rel);
      return matches[0]||null;
    };
    const add=path=>{if(path&&!paths.has(path)){paths.add(path);pending.push(path);}};
    const reference=(value,from='')=>{
      if(typeof value!=='string')return;
      const dir=from.slice(0,from.lastIndexOf('/')+1);
      add(find(dir+value)||find(value)||find(value.replace(/^\.\//,'').replace(/^resources\//i,'')));
    };
    const includes=(text,from)=>{
      for(const match of text.matchAll(/^\s*#\s*include\s*["<]([^">]+)[">]/gm))reference(match[1],from);
    };
    const visit=(value,from)=>{
      if(typeof value==='string'){reference(value,from);includes(value,from);}
      else if(value&&typeof value==='object')for(const child of Object.values(value))visit(child,from);
    };
    for(const effect of preset.recipe.effects||[]) {
      const resource=preset.resources.get(`${effect.effectType}:${effect.effectName}`);
      if(!resource || !files.has(resource.path))throw Error('Отсутствует JSON слоя '+preset.name+'/'+effect.effectName);
      add(resource.path);configs.set(resource.path,{effect,config:resource.config});
      if(effect.effectType==='lut') {
        const path=find(effect.effectName+'.cube');
        if(!path)throw Error('Отсутствует LUT '+effect.effectName+'.cube');
        add(path);
      } else if(effect.effectType==='overlay') {
        const name=String(resource.config.filename||''),path=find(name)||find(name+'.mp4')||find(name+'.mov');
        if(!path)throw Error('Отсутствует оверлей '+name);
        add(path);
      } else if(effect.effectType==='isf') {
        const shader=String(resource.config.shaderPath||'').replace(/\\/g,'/'),stem=shader.split('/').at(-1);
        for(const ext of ['.ps','.vs','.metal','.fs','.glsl']){reference(stem+ext);reference(shader+ext);}
      }
    }
    for(let i=0;i<pending.length;i++) {
      const path=pending[i],rel=path.slice(prefix.length),live=configs.get(path);
      // These two types have explicit mobile lookup rules; templateID is not
      // an extra LUT file reference, and filename is resolved with its extension.
      if(live){if(!['lut','overlay'].includes(live.effect.effectType))visit(live.config,rel);continue;}
      if(/\.json$/i.test(path)) {
        let config;try{config=JSON.parse(await files.get(path).file.text());}catch{continue;}
        visit(config,rel);
      } else if(/\.(ps|vs|metal|fs|glsl|h|hpp|inc)$/i.test(path)) {
        const text=await files.get(path).file.text();
        includes(text,rel);
      }
    }
    return paths;
  }
  globalThis.ResourceUsage={collect};
})();
