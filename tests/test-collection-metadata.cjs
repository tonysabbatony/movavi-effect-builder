/* Manifest metadata, group isolation, live JSON, clean export and writable-folder save. */
const fs=require('node:fs/promises'),path=require('node:path'),assert=require('node:assert/strict'),{execFileSync}=require('node:child_process'),{chromium}=require('playwright');
(async()=>{
  const [url,outArg]=process.argv.slice(2);assert.ok(url&&outArg);const out=path.resolve(outArg);await fs.mkdir(out,{recursive:true});
  const fixture=path.join(out,'Metadata.zip');
  execFileSync('python3',['-c',`import sys,json,zipfile,io
groups=[dict(group_id='Group_A',plug_colors=['01805A','E43745','FDED96'],cover_version='v9',group_priority=4),dict(group_id='Group_B',plug_colors=['112233','445566','778899'],cover_version='v2',group_priority=6)]
items=[];files={}
for n in range(1,4):
 uid='Test_0'+str(n);group='Group_A' if n<3 else 'Group_B'
 items.append(dict(uid=uid,group_id=group,is_premium=n!=2,is_rewardable=n==2,effect_type='composite_effect',version='v1',priority=[7,2,9][n-1],resources=['my_adjust.json','Unused.json'],lut='',overlays=[],custom_metadata='keep'))
 root='Layers/video_effects/v1/composite_effect/'+uid+'/'
 files[root+uid+'.json']=json.dumps(dict(effects=[dict(effectName='my_adjust',effectType='adjust')])).encode()
 files[root+'resources/my_adjust.json']=json.dumps({key:dict(actualValue=.5,intensityMin=.5,intensityMax=.5,hardCoded=True) for key in ['saturation','temperature','hue','colorTone','brightness','exposure','contrast','highlights','shadows','whitePoint','blackPoint']}).encode()
 files[root+'resources/Unused.json']=b'{}'
buf=io.BytesIO()
with zipfile.ZipFile(buf,'w') as z:
 for name,data in files.items():z.writestr(name,data)
with zipfile.ZipFile(sys.argv[1],'w') as z:z.writestr('all_in_one.json',json.dumps(dict(groups=groups,items=items)));z.writestr('Layers.zip',buf.getvalue())
`,fixture]);
  const browser=await chromium.launch({channel:'chrome',headless:true});try{
    const page=await browser.newPage({acceptDownloads:true,viewport:{width:1500,height:1000}}),errors=[];
    page.on('pageerror',e=>errors.push(e.message));page.on('dialog',async d=>{errors.push(d.message());await d.dismiss();});
    await page.goto(url+'/index.html');assert.equal(await page.locator('#presetFree').isDisabled(),true);assert.equal(await page.locator('#coverColor1').isDisabled(),true);
    await page.locator('#openZipInput').setInputFiles(fixture);await page.waitForFunction(()=>document.querySelector('#presetSelect').options.length===3&&document.querySelector('#footerStatus').textContent.includes('Загружено'));
    assert.equal(await page.locator('#presetPremium').isChecked(),true);assert.equal(await page.locator('#coverColor1').inputValue(),'01805A');assert.equal(await page.locator('#collectionList tbody tr').count(),3);
    assert.match(await page.locator('#collectionCounts').textContent(),/Всего: 3 · Premium: 2 · Free: 1/);
    const readManifest=async()=>{await page.click('#collectionCodeTab');await page.selectOption('#collectionCodeFile','manifest');await page.waitForFunction(()=>{try{return JSON.parse(document.querySelector('#collectionCodeText').textContent).items.length===3}catch{return false}});return JSON.parse(await page.locator('#collectionCodeText').textContent());};
    const initial=await readManifest();assert.ok(initial.items.every(i=>JSON.stringify(i.resources)==='["my_adjust.json"]'));assert.equal(await page.locator('#dirtyStatus').textContent(),'no changes','Read-only tab must not modify package');
    await page.locator('#presetFree').check();await page.locator('#coverColor1').fill('#a1b2c3');await page.locator('#coverColor1').press('Tab');
    assert.equal(await page.locator('#coverColor1').inputValue(),'A1B2C3');
    await page.locator('#coverColor2').fill('badHEX');await page.locator('#coverColor2').press('Tab');assert.equal(await page.locator('#coverColor2').getAttribute('aria-invalid'),'true');
    await page.waitForFunction(()=>JSON.parse(document.querySelector('#collectionCodeText').textContent).groups[0].plug_colors[0]==='A1B2C3');
    const invalid=JSON.parse(await page.locator('#collectionCodeText').textContent());assert.equal(invalid.groups[0].plug_colors[1],'E43745');
    await page.locator('#coverColor2').fill('654321');await page.locator('#coverColor2').press('Tab');
    await page.click('#collectionListTab');await page.getByRole('button',{name:'Test_02',exact:true}).click();assert.equal(await page.locator('#presetFree').isChecked(),true);assert.equal(await page.locator('#coverColor1').inputValue(),'A1B2C3');
    await page.locator('#presetPremium').check();await page.getByRole('button',{name:'Test_03',exact:true}).click();assert.equal(await page.locator('#coverColor1').inputValue(),'112233');
    await page.locator('#coverColor3').fill('abcdef');await page.locator('#coverColor3').press('Tab');
    await page.getByRole('button',{name:'Test_01',exact:true}).click();assert.equal(await page.locator('#coverColor3').inputValue(),'FDED96');
    // Code selection is read-only and follows authored parameter changes.
    await page.click('#collectionCodeTab');const files=await page.locator('#collectionCodeFile option').evaluateAll(options=>options.map(o=>o.value));
    await page.selectOption('#collectionCodeFile',files.find(s=>s.endsWith('/my_adjust.json')));
    await page.waitForFunction(()=>{try{return JSON.parse(document.querySelector('#collectionCodeText').textContent).exposure.actualValue===.5}catch{return false}});
    const number=page.locator('[data-parameter-name="exposure"] .param-number');await number.fill('.6');await number.press('Tab');
    await page.waitForFunction(()=>JSON.parse(document.querySelector('#collectionCodeText').textContent).exposure.actualValue===.6);
    const expected=await readManifest();assert.deepEqual(expected.items.map(i=>i.is_premium),[false,true,true]);assert.deepEqual(expected.items.map(i=>i.is_rewardable),[false,true,false]);assert.deepEqual(expected.items.map(i=>i.priority),[7,2,9]);assert.ok(expected.items.every(i=>i.custom_metadata==='keep'));
    assert.deepEqual(expected.groups.map(g=>g.plug_colors),[['A1B2C3','654321','FDED96'],['112233','445566','ABCDEF']]);
    async function download(name,selected=false){if(selected)await page.locator('.toolbar-menu > summary').click();const dp=page.waitForEvent('download');await page.click(selected?'#exportBtn':'#exportGroupBtn');const file=path.join(out,name);await(await dp).saveAs(file);if(selected)await page.locator('.toolbar-menu > summary').click();return file;}
    async function read(file){return page.evaluate(async bytes=>{const outer=await MobilePackage.unzip(new Blob([new Uint8Array(bytes)])),inner=await MobilePackage.unzip(new Blob([outer.find(e=>e.name==='Layers.zip').bytes]));return {manifest:JSON.parse(new TextDecoder().decode(outer.find(e=>e.name==='all_in_one.json').bytes)),entries:inner.map(e=>({name:e.name,bytes:Array.from(e.bytes)}))};},Array.from(await fs.readFile(file)));}
    const exportedPath=await download('Metadata_export.zip'),exported=await read(exportedPath);assert.deepEqual(exported.manifest,expected);assert.equal(exported.entries.length,6);
    const one=await read(await download('Metadata_selected.zip',true));assert.deepEqual(one.manifest.items,[expected.items[0]]);assert.deepEqual(one.manifest.groups,[expected.groups[0]]);
    await page.locator('#openZipInput').setInputFiles(exportedPath);await page.waitForFunction(()=>document.querySelector('#presetSelect').value==='Test_01'&&document.querySelector('#presetFree').checked&&document.querySelector('#coverColor1').value==='A1B2C3');
    assert.deepEqual(await read(await download('Metadata_roundtrip.zip')),exported);
    // Emulate the browser File System Access API; writes must include the manifest.
    await page.evaluate(({manifest,entries})=>{
      const files=new Map([['all_in_one.json',JSON.stringify(manifest)],...entries.map(e=>[e.name,new Uint8Array(e.bytes)])]);window.metadataSaved={};
      function dir(prefix=''){return {kind:'directory',name:prefix?prefix.split('/').filter(Boolean).at(-1):'Writable',async *entries(){const names=new Set([...files.keys()].filter(p=>p.startsWith(prefix)).map(p=>p.slice(prefix.length).split('/')[0]));for(const name of names){const full=prefix+name;if(files.has(full))yield [name,{kind:'file',getFile:async()=>new File([files.get(full)],name),createWritable:async()=>({write:async data=>{files.set(full,data);window.metadataSaved[full]=typeof data==='string'?JSON.parse(data):null;},close:async()=>{}})}];else yield [name,dir(full+'/')];}}};}window.showDirectoryPicker=async()=>dir();
    },exported);
    await page.click('#openWorkspaceBtn');await page.waitForFunction(()=>document.querySelector('#writeStatus').textContent==='read / write');await page.locator('#presetPremium').check();await page.locator('#coverColor1').fill('FFFFFF');await page.locator('#coverColor1').press('Tab');
    await page.locator('.toolbar-menu > summary').click();await page.click('#saveBtn');await page.waitForFunction(()=>document.querySelector('#footerStatus').textContent==='JSON сохранены в исходную сборку.');
    const saved=await page.evaluate(()=>window.metadataSaved['all_in_one.json']);assert.equal(saved.items[0].is_premium,true);assert.equal(saved.groups[0].plug_colors[0],'FFFFFF');assert.equal(await page.locator('#dirtyStatus').textContent(),'no changes');await page.locator('.toolbar-menu > summary').click();
    // Creation uses the same controls and counts; a new preset keeps group colors.
    await page.click('#newCollectionBtn');await page.getByRole('button',{name:'Создать',exact:true}).click();await page.waitForFunction(()=>document.querySelector('#presetSelect').value==='Custom_Preset_01');
    assert.equal(await page.locator('#presetFree').isChecked(),true);await page.locator('#presetPremium').check();await page.locator('#coverColor1').fill('010203');await page.locator('#coverColor1').press('Tab');await page.click('#newPresetBtn');
    assert.equal(await page.locator('#presetFree').isChecked(),true);assert.equal(await page.locator('#coverColor1').inputValue(),'010203');assert.match(await page.locator('#collectionCounts').textContent(),/Всего: 2 · Premium: 1 · Free: 1/);
    await page.click('#collectionListTab');await page.screenshot({path:path.join(out,'metadata-desktop.png'),fullPage:true});
    await page.setViewportSize({width:700,height:900});await page.screenshot({path:path.join(out,'metadata-narrow.png'),fullPage:true});
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Narrow layout must not overflow');assert.deepEqual(errors,[]);
    console.log('PASS imported access, group color isolation, invalid HEX, list counts/switching, live read-only JSON, exact clean export/selected/roundtrip, writable-folder save and collection creation');
  }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
