/* Dependency closure: active configs, aliases/shared assets, local includes and cycles. */
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
vm.runInThisContext(fs.readFileSync(require('node:path').join(__dirname,'../resource-usage.js'),'utf8'));
(async()=>{
 const root='Layers/video_effects/v1/composite_effect/XM01',prefix=root+'/resources/';
 const files=new Map(),resources=new Map(),effects=[];
 const put=(name,text)=>files.set(prefix+name,{file:new File([text],name)});
 const add=(name,type,config)=>{effects.push({effectName:name,effectType:type});put(name+'.json',JSON.stringify({filename:'obsolete'}));resources.set(type+':'+name,{path:prefix+name+'.json',config});};
 const recipePath=root+'/XM01.json';files.set(recipePath,{file:new File(['{}'],'XM01.json')});
 add('Noise_01','overlay',{filename:'Current'});add('Noise_02','overlay',{filename:'Current'});
 add('lut_01','lut',{templateID:'unused.cube'});
 add('shader_01','isf',{shaderPath:'v1/Custom/Custom',shaderCode:'#include "inline.h"',shaderConfig:{IMPORTED:{mask:{PATH:'textures/mask.png'}},table:'tables/live.json'}});
 put('Current.mp4','current bytes');put('obsolete.mp4','not used');put('unused.cube','not used');put('lut_01.cube','active LUT');
 put('inline.h','inline header');put('Custom.ps','#include "includes/common.h"\n#include <metal_stdlib>');put('Custom.vs','vertex');put('Custom_old.ps','stale');
 put('includes/common.h','#include "math.h"\n#include "../shared.h"');put('includes/math.h','#include "common.h"');put('shared.h','header');
 put('textures/mask.png','mask');put('tables/live.json','{"asset":"../textures/table.bin"}');put('textures/table.bin','lookup');
 put('removed.json','{"shaderPath":"v1/Old/Old"}');put('Old.ps','removed');put('Old.vs','removed');put('.DS_Store','ignored');
 const preset={name:'XM01',rootPath:root,recipePath,recipe:{effects},resources};
 const before=[...files];const selected=await ResourceUsage.collect(preset,files);
 assert.deepEqual([...selected].sort(),[recipePath,...['Noise_01.json','Noise_02.json','Current.mp4','lut_01.json','lut_01.cube','shader_01.json','Custom.ps','Custom.vs','inline.h','includes/common.h','includes/math.h','shared.h','textures/mask.png','tables/live.json','textures/table.bin'].map(n=>prefix+n)].sort());
 assert.deepEqual([...files],before,'Collection is read-only and must preserve undo/history files');
 assert.equal([...selected].filter(p=>p.endsWith('Current.mp4')).length,1);
 console.log('PASS active in-memory config, shared overlay once, canonical LUT, shader pair, transitive headers/JSON/assets and include cycle; orphans excluded');
 preset.recipe.effects=[];assert.deepEqual([...await ResourceUsage.collect(preset,files)],[recipePath]);
 preset.recipe.effects=[effects[0]]; // effects was the original list, independently retained
 files.delete(prefix+'Current.mp4');await assert.rejects(()=>ResourceUsage.collect(preset,files),/Отсутствует оверлей/);
 console.log('PASS empty recipe and clear missing-current-resource error; global bundle headers are not required as local files');
})().catch(e=>{console.error(e);process.exitCode=1;});
