/* UI regression: replace assets, delete/re-add layers, shared shaders, undo and old ZIPs. */
const fs=require('node:fs/promises'),path=require('node:path'),assert=require('node:assert/strict'),{execFileSync}=require('node:child_process'),{chromium}=require('playwright');
(async()=>{
 const [url,outArg]=process.argv.slice(2);assert.ok(url&&outArg);const out=path.resolve(outArg),root=path.resolve(__dirname,'..');await fs.mkdir(out,{recursive:true});
 const browser=await chromium.launch({channel:'chrome',headless:true});try{
  const page=await browser.newPage({acceptDownloads:true,viewport:{width:1500,height:1000}}),errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('dialog',async d=>{errors.push(d.message());await d.dismiss();});
  await page.goto(url+'/index.html');await page.click('#newCollectionBtn');await page.locator('[name=name]').fill('Clean_Export');await page.locator('[name=uid]').fill('XM01');await page.getByRole('button',{name:'Создать',exact:true}).click();await page.waitForFunction(()=>document.querySelector('#presetSelect').value==='XM01');
  const video=await fs.readFile(path.join(root,'test-assets/Posterize_Time_motion.mp4'));
  const asset=name=>({name,mimeType:'video/mp4',buffer:video}),cube=path.join(root,'workspace/Dreamy_rework/Layers/video_effects/v1/composite_effect/Glow_Preset_01/resources/lut_01.cube');
  async function add(id,file){const count=await page.locator('.effect-item').count();await page.selectOption('#effectCatalog',id);if(file){const chooser=page.waitForEvent('filechooser');await page.click('#addEffectBtn');await(await chooser).setFiles(file);}else await page.click('#addEffectBtn');await page.waitForFunction(n=>document.querySelectorAll('.effect-item').length===n,count+1);}
  const layer=name=>page.locator(`.effect-item[data-key$=":${name}"]`);
  async function remove(name){await layer(name).locator('.remove-layer').click();await layer(name).waitFor({state:'detached'});}
  async function download(name,selected=false){if(selected && !await page.locator('#exportBtn').isVisible())await page.locator('.toolbar-menu > summary').click();const dp=page.waitForEvent('download');await page.click(selected?'#exportBtn':'#exportGroupBtn');await(await dp).saveAs(path.join(out,name));if(await page.locator('.toolbar-menu').getAttribute('open')!==null)await page.locator('.toolbar-menu > summary').click();return path.join(out,name);}
  async function read(file){return page.evaluate(async bytes=>{const outer=await MobilePackage.unzip(new Blob([new Uint8Array(bytes)])),manifest=JSON.parse(new TextDecoder().decode(outer.find(e=>e.name==='all_in_one.json').bytes)),inner=await MobilePackage.unzip(new Blob([outer.find(e=>e.name==='Layers.zip').bytes]));return {outer:outer.map(e=>e.name).sort(),manifest,entries:inner.map(e=>({name:e.name,bytes:Array.from(e.bytes)}))};},Array.from(await fs.readFile(file)));}
  const prefix=uid=>'Layers/video_effects/v1/composite_effect/'+uid+'/';
  const get=(d,uid,name)=>d.entries.find(e=>e.name===prefix(uid)+name);
  const json=(d,uid,name)=>JSON.parse(Buffer.from(get(d,uid,name).bytes).toString());
  function exact(d,uid,names){assert.deepEqual(d.entries.filter(e=>e.name.startsWith(prefix(uid))).map(e=>e.name.slice(prefix(uid).length)).sort(),names.sort());const item=d.manifest.items.find(i=>i.uid===uid);assert.deepEqual([...item.resources].sort(),names.filter(n=>n.startsWith('resources/')).map(n=>n.slice(10)).sort());assert.equal(item.resources.length,new Set(item.resources).size);}
  await add('adjust');await add('overlay',asset('A.mp4'));await add('sharpen');
  await layer('Noise_01').locator('.effect-meta').click();await page.locator('#layerAssetInput').setInputFiles(asset('B.mp4'));await page.waitForFunction(()=>document.querySelector('#assetStatus').textContent.includes('B.mp4'));
  await add('lut',cube);await remove('lut_01');await remove('sharpen_01');await add('sharpen');await add('overlay',asset('B.mp4'));await remove('Noise_01');
  await page.locator('#mediaInput').setInputFiles(path.join(root,'test-pattern.svg'));
  // Preview-only switches must not remove layers from the mobile recipe.
  await layer('my_adjust').locator('.eye').click();await layer('sharpen_02').locator('.solo').click();
  const three=await read(await download('Three_layers.zip'));
  exact(three,'XM01',['XM01.json',...['my_adjust.json','sharpen_02.json','Noise_02.json','B.mp4','Sharpen.ps','Sharpen.vs'].map(n=>'resources/'+n)]);
  assert.deepEqual(json(three,'XM01','XM01.json').effects.map(e=>e.effectName),['my_adjust','sharpen_02','Noise_02']);assert.deepEqual(Buffer.from(get(three,'XM01','resources/B.mp4').bytes),video);
  console.log('PASS exactly three current layer configs; replaced overlay, deleted LUT/shader configs and old assets excluded; preview eyes/Solo do not change production stack');
  await page.click('#undoRemoveLayerBtn');await layer('Noise_01').waitFor();const undo=await read(await download('Undo_shared_overlay.zip'));assert.equal(json(undo,'XM01','XM01.json').effects.length,4);assert.equal(undo.entries.filter(e=>e.name.endsWith('.mp4')).length,1);assert.equal(json(undo,'XM01','resources/Noise_01.json').filename,'B');
  await remove('Noise_01');await remove('sharpen_02');const single=await read(await download('Selected_no_shader.zip',true));exact(single,'XM01',['XM01.json','resources/my_adjust.json','resources/Noise_02.json','resources/B.mp4']);
  await page.click('#undoRemoveLayerBtn');await layer('sharpen_02').waitFor();const restored=await read(await download('Undo_shader.zip'));assert.deepEqual(get(restored,'XM01','resources/Sharpen.ps').bytes,get(three,'XM01','resources/Sharpen.ps').bytes);
  console.log('PASS shared overlay written once, last shader removal removes source pair, export preserves data for undo');
  await remove('sharpen_02');await page.click('#newPresetBtn');await page.waitForFunction(()=>document.querySelector('#presetSelect').value==='XM02');await add('sharpen');await page.click('#newPresetBtn');await page.waitForFunction(()=>document.querySelector('#presetSelect').value==='XM03');
  const fullPath=await download('All_presets.zip'),full=await read(fullPath);exact(full,'XM01',['XM01.json','resources/my_adjust.json','resources/Noise_02.json','resources/B.mp4']);exact(full,'XM02',['XM02.json','resources/sharpen_01.json','resources/Sharpen.ps','resources/Sharpen.vs']);exact(full,'XM03',['XM03.json']);
  assert.deepEqual(full.outer,['Layers.zip','all_in_one.json']);console.log('PASS per-preset resource isolation, current shader assets retained in another preset, empty stack exports only recipe');
  // Simulate an archive produced by an older Builder, including stale manifest entries.
  const dirty=path.join(out,'Legacy_unused_files.zip');execFileSync('python3',['-c',`import zipfile,io,json,sys
z=zipfile.ZipFile(sys.argv[1]);m=json.loads(z.read('all_in_one.json'));old=zipfile.ZipFile(io.BytesIO(z.read('Layers.zip')));files={n:old.read(n)for n in old.namelist()}
r='Layers/video_effects/v1/composite_effect/XM01/resources/'
files[r+'Unused.mp4']=b'unused';files[r+'Removed.json']=b'{}';files[r+'Old.ps']=b'stale';files['Layers/unused-folder/file.txt']=b'orphan'
m['items'][0]['resources']+=['Unused.mp4','Removed.json','Old.ps','B.mp4','B.mp4']
buf=io.BytesIO()
with zipfile.ZipFile(buf,'w')as w:
 for n,b in files.items():w.writestr(n,b)
with zipfile.ZipFile(sys.argv[2],'w')as w:w.writestr('all_in_one.json',json.dumps(m));w.writestr('Layers.zip',buf.getvalue())
`,fullPath,dirty]);
  await page.locator('#openZipInput').setInputFiles(dirty);await page.waitForFunction(()=>document.querySelector('#presetSelect').options.length===3&&document.querySelector('#footerStatus').textContent.includes('Загружено'));
  const cleanPath=await download('Legacy_cleaned.zip'),clean=await read(cleanPath);assert.deepEqual(clean.entries.map(e=>e.name).sort(),full.entries.map(e=>e.name).sort());assert.deepEqual(clean.manifest,full.manifest);
  await page.locator('#openZipInput').setInputFiles(cleanPath);await page.waitForFunction(()=>document.querySelector('#footerStatus').textContent.includes('Загружено'));const again=await read(await download('Roundtrip.zip'));assert.deepEqual(again,clean);
  await page.selectOption('#presetSelect','XM01');const selected=await read(await download('Selected_again.zip',true));assert.equal(selected.manifest.items.length,1);exact(selected,'XM01',['XM01.json','resources/my_adjust.json','resources/Noise_02.json','resources/B.mp4']);
  assert.deepEqual(errors,[]);console.log('PASS old archive cleanup, orphan folders excluded, duplicate manifest entries removed, clean ZIP reopens and roundtrips exactly; selected export isolated');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
