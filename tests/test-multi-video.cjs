/* Real 2-presets x 5-sources encode/decode; overlay duration, loops and recovery.
 * FFMPEG may name an existing binary; otherwise ffmpeg must be on PATH. */
const fs=require('node:fs/promises'),path=require('node:path'),assert=require('node:assert/strict'),{execFileSync}=require('node:child_process'),{chromium}=require('playwright');
(async()=>{
 const [url,outArg]=process.argv.slice(2);assert.ok(url&&outArg);const out=path.resolve(outArg),ffmpeg=process.env.FFMPEG||'ffmpeg';await fs.mkdir(out,{recursive:true});
 const lengths=[.4,2.4,.6,1.8,.5],tones=[330,440,550,660,770],sources=[];
 for(let i=0;i<5;i++){
  const dir=path.join(out,'input-'+i);await fs.mkdir(dir,{recursive:true});const file=path.join(dir,i<2?'Same.mp4':`Scene.${i+1}.mp4`),color=[40+i*35,30+i*10,60+i*20].map(v=>v.toString(16).padStart(2,'0')).join('');
  execFileSync(ffmpeg,['-v','error','-y','-f','lavfi','-i',`color=c=0x${color}:s=${i===4?'90x160':'160x90'}:r=30:d=${lengths[i]}`,'-f','lavfi','-i',`sine=frequency=${tones[i]}:sample_rate=48000:duration=${lengths[i]}`,'-vf','drawbox=x=72:y=5:w=12:h=12:color=white:t=fill','-c:v','libx264','-preset','ultrafast','-crf','16','-pix_fmt','yuv420p','-c:a','aac','-movflags','+faststart','-shortest',file]);sources.push(file);
 }
 const overlays=[];for(const [i,duration] of [.8,1.4,.5].entries()){const file=path.join(out,'Overlay_'+i+'.mp4');execFileSync(ffmpeg,['-v','error','-y','-f','lavfi','-i',`color=c=black:s=160x90:r=30:d=${duration}`,'-c:v','libx264','-pix_fmt','yuv420p','-movflags','+faststart',file]);overlays.push(file);}
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
  const page=await browser.newPage({acceptDownloads:true,viewport:{width:1500,height:1050}}),errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('dialog',async d=>{errors.push(d.message());await d.dismiss();});
  await page.goto(url+'/index.html');await page.click('#newCollectionBtn');await page.locator('[name=name]').fill('Multi_Review');await page.locator('[name=uid]').fill('LOOK_01');await page.getByRole('button',{name:'Создать',exact:true}).click();await page.waitForFunction(()=>document.querySelector('#presetSelect').value==='LOOK_01');
  async function add(id,file){await page.selectOption('#effectCatalog',id);if(file){const chooser=page.waitForEvent('filechooser');await page.click('#addEffectBtn');await(await chooser).setFiles(file);}else await page.click('#addEffectBtn');}
  for(let i=0;i<2;i++){
   if(i){await page.click('#newPresetBtn');await page.waitForFunction(()=>document.querySelector('#presetSelect').value==='LOOK_02');}
   await add('duotone');await page.locator('[data-parameter-name="color.red"] .param-number').fill(i?'0.9':'0.2');
   await add('overlay',overlays[i]);await page.waitForFunction(n=>document.querySelectorAll('.effect-item').length===n,2);
   if(i){await add('overlay',overlays[2]);await page.waitForFunction(()=>document.querySelectorAll('.effect-item').length===3);}
  }
  const photo=path.join(out,'Photo.svg');await fs.writeFile(photo,'<svg xmlns="http://www.w3.org/2000/svg" width="100" height="60"><rect width="100" height="60" fill="red"/></svg>');await page.locator('#mediaInput').setInputFiles([...sources,photo]);
  await page.waitForFunction(()=>document.querySelector('#sourceVideo').readyState>=2);await page.selectOption('#mediaSelect','media-3');await page.waitForFunction(()=>document.querySelector('#sourceVideo').currentSrc&&document.querySelector('#sourceVideo').readyState>=2&&document.querySelector('#playPauseBtn').textContent==='Pause');await page.click('#playPauseBtn');
  await page.locator('.effect-item').filter({hasText:'colorDuotone'}).locator('.eye').click();
  await page.evaluate(async()=>{const v=document.querySelector('#sourceVideo');const p=new Promise(r=>v.addEventListener('seeked',r,{once:true}));v.currentTime=.25;await p;});
  const snapshot=await page.evaluate(()=>({preset:document.querySelector('#presetSelect').value,media:document.querySelector('#mediaSelect').value,time:document.querySelector('#sourceVideo').currentTime,paused:document.querySelector('#sourceVideo').paused,off:document.querySelectorAll('.eye.off').length}));
  async function mobile(name){const dp=page.waitForEvent('download');await page.click('#exportGroupBtn');await(await dp).saveAs(path.join(out,name));}
  await mobile('mobile-before.zip');
  await page.click('#exportVideoBtn');await page.selectOption('#videoExportScope','all');await page.selectOption('#videoExportMediaScope','all');await page.selectOption('#videoExportMode','Before_After');await page.locator('#videoExportLabels').uncheck();
  assert.match(await page.locator('#videoExportFilename').textContent(),/2 пресетов × 5 видео = 10 файлов/);
  async function run(name){const dp=page.waitForEvent('download',{timeout:90000});await page.click('#videoExportStart');const d=await dp.catch(async e=>{console.error(await page.locator('#videoExportStatus').textContent());throw e;});const file=path.join(out,name);await d.saveAs(file);await page.waitForFunction(()=>!document.querySelector('#videoExportStart').disabled);assert.match(await page.locator('#videoExportStatus').textContent(),/^Готово:/);return file;}
  await page.screenshot({path:path.join(out,'multi-video-dialog.png')});const zip=await run('Matrix.zip');
  async function restored(){assert.equal(await page.locator('#presetSelect').inputValue(),snapshot.preset);assert.equal(await page.locator('#mediaSelect').inputValue(),snapshot.media);assert.equal(await page.locator('.eye.off').count(),snapshot.off);assert.ok(Math.abs(await page.locator('#sourceVideo').evaluate(v=>v.currentTime)-snapshot.time)<.06);assert.equal(await page.locator('#sourceVideo').evaluate(v=>v.paused),snapshot.paused);assert.equal(await page.locator('.toolbar').evaluate(e=>e.inert),false);}
  await restored();
  const decoded=path.join(out,'decoded');execFileSync('python3',['-c','import zipfile,sys;z=zipfile.ZipFile(sys.argv[1]);assert z.testzip() is None;z.extractall(sys.argv[2])',zip,decoded]);
  const entries=await fs.readdir(decoded);assert.deepEqual(entries.sort(),['LOOK_01','LOOK_02']);const reports=[];
  for(let p=0;p<2;p++){
   const uid=`LOOK_0${p+1}`,files=(await fs.readdir(path.join(decoded,uid))).sort();assert.equal(files.length,5);
   for(let i=0;i<5;i++){
    assert.match(files[i],new RegExp(`^0${i+1}_.*_Before_After\\.mp4$`));
    const bytes=Array.from(await fs.readFile(path.join(decoded,uid,files[i])));
    const result=await page.evaluate(async bytes=>{
     const data=new Uint8Array(bytes),v=document.createElement('video');v.muted=true;v.src=URL.createObjectURL(new Blob([data],{type:'video/mp4'}));await new Promise((ok,no)=>{v.onloadeddata=ok;v.onerror=no;});const seek=new Promise(ok=>v.addEventListener('seeked',ok,{once:true}));v.currentTime=v.duration-.16;await seek;
     const c=document.createElement('canvas');c.width=v.videoWidth;c.height=v.videoHeight;const ctx=c.getContext('2d');ctx.drawImage(v,0,0);const left=Array.from(ctx.getImageData(20,35,1,1).data).slice(0,3),right=Array.from(ctx.getImageData(v.videoWidth/2+20,35,1,1).data).slice(0,3);
     const ac=new AudioContext(),audio=await ac.decodeAudioData(data.buffer.slice(0)),samples=audio.getChannelData(0);let sum=0,endSum=0,armed=false,crossings=[];const tail=Math.floor(audio.sampleRate*.2),stop=samples.length-Math.floor(audio.sampleRate*.06);
     for(let n=1;n<samples.length;n++){sum+=samples[n]*samples[n];if(n>stop-tail&&n<stop)endSum+=samples[n]*samples[n];if(samples[n]<-.015)armed=true;if(armed&&samples[n]>=.015){crossings.push(n);armed=false;}}
     const periods=crossings.slice(1).map((v,i)=>v-crossings[i]).sort((a,b)=>a-b);const result={duration:v.duration,width:v.videoWidth,height:v.videoHeight,left,right,rms:Math.sqrt(sum/samples.length),tailRms:Math.sqrt(endSum/tail),frequency:audio.sampleRate/periods[Math.floor(periods.length/2)]};await ac.close();v.removeAttribute('src');v.load();URL.revokeObjectURL(v.src);return result;
    },bytes);
    const expected=p?1.4:.8;assert.ok(Math.abs(result.duration-expected)<.2,JSON.stringify({p,i,result}));assert.equal(result.width,i===4?180:320);assert.equal(result.height,i===4?160:90);assert.ok(Math.abs(result.left[0]-(40+i*35))<12,JSON.stringify({p,i,result}));assert.ok(result.rms>.02&&result.tailRms>.015);assert.ok(Math.abs(result.frequency-tones[i])<20,JSON.stringify({p,i,result}));reports.push({preset:uid,file:files[i],...result});
   }
  }
  for(let i=0;i<5;i++)assert.ok(reports[i+5].right[0]>reports[i].right[0]+15,JSON.stringify({first:reports[i],second:reports[i+5]}));
  console.log('PASS 2 x 5 distinct real MP4s, duplicate filenames, photo skipped, per-preset longest overlay, source trim/loop and repeated source audio');
  await page.click('#videoExportClose');await mobile('mobile-after.zip');
  execFileSync('python3',['-c',`import sys,zipfile,io
from pathlib import Path
def read(p):
 z=zipfile.ZipFile(p);inner=zipfile.ZipFile(io.BytesIO(z.read('Layers.zip')));return z.read('all_in_one.json'),{n:inner.read(n) for n in inner.namelist()}
assert read(sys.argv[1])==read(sys.argv[2])`,path.join(out,'mobile-before.zip'),path.join(out,'mobile-after.zip')]);
  console.log('PASS review export leaves production manifest/JSON/assets byte-identical');
  // Cancel after at least one clip completed, preserving the original working state.
  let downloads=0;const listener=()=>downloads++;page.on('download',listener);await page.click('#exportVideoBtn');await page.click('#videoExportStart');await page.waitForFunction(()=>document.querySelector('#videoExportStatus').textContent.includes('2/10'));await page.click('#videoExportClose');await page.waitForFunction(()=>!document.querySelector('#videoExportStart').disabled);assert.match(await page.locator('#videoExportStatus').textContent(),/отменён/);assert.equal(downloads,0);await restored();page.off('download',listener);await page.click('#videoExportClose');
  console.log('PASS mid-queue cancellation: no partial ZIP, media/preset/time/eyes restored');
  // One preset / all video sources, launched while the selected preview is a photo.
  await page.selectOption('#mediaSelect','media-6');await page.waitForFunction(()=>!document.querySelector('#sourceVideo').hasAttribute('src') && document.querySelector('#afterCanvas').width===100);await page.click('#exportVideoBtn');assert.equal(await page.locator('#videoExportMediaScope').inputValue(),'all');await page.selectOption('#videoExportScope','current');await page.selectOption('#videoExportMode','After');await page.locator('#videoExportAudio').uncheck();
  const photoZip=await run('Current_Preset_All_Videos.zip');assert.equal(await page.locator('#mediaSelect').inputValue(),'media-6');assert.equal(await page.locator('#sourceVideo').evaluate(v=>v.hasAttribute('src')),false);await page.waitForFunction(()=>document.querySelector('#afterCanvas').width===100);
  execFileSync('python3',['-c','import zipfile,sys;z=zipfile.ZipFile(sys.argv[1]);assert len(z.namelist())==5;assert all(n.startswith("LOOK_02/") for n in z.namelist())',photoZip]);await page.click('#videoExportClose');
  console.log('PASS current preset / all videos, no audio, original photo preview restored');
  // No overlay: use full source duration and retain the single-file export.
  await page.selectOption('#presetSelect','LOOK_01');await page.locator('.effect-item').filter({hasText:'overlay'}).locator('.eye').click();await page.selectOption('#mediaSelect','media-2');await page.waitForFunction(()=>document.querySelector('#sourceVideo').readyState>=2);await page.click('#exportVideoBtn');await page.selectOption('#videoExportMediaScope','current');await page.selectOption('#videoExportMode','Before');const single=await run('No_Overlay_Full_Source.mp4');
  const duration=await page.evaluate(async bytes=>{const v=document.createElement('video');v.src=URL.createObjectURL(new Blob([new Uint8Array(bytes)],{type:'video/mp4'}));await new Promise((r,j)=>{v.onloadedmetadata=r;v.onerror=j;});return v.duration;},Array.from(await fs.readFile(single)));assert.ok(Math.abs(duration-2.4)<.2,duration);await page.click('#videoExportClose');
  console.log('PASS no active overlay falls back to full source and single MP4');
  // A later invalid source fails the batch explicitly and allows a subsequent retry.
  await page.locator('#mediaInput').setInputFiles({name:'Broken.mp4',mimeType:'video/mp4',buffer:Buffer.from('broken')});await page.waitForFunction(()=>document.querySelector('#footerStatus').textContent.includes('Не удалось'));await page.selectOption('#mediaSelect','media-3');await page.waitForFunction(()=>document.querySelector('#sourceVideo').readyState>=2);await page.selectOption('#presetSelect','LOOK_01');
  await page.click('#exportVideoBtn');await page.selectOption('#videoExportMediaScope','all');let unexpected=0;const countDownload=()=>unexpected++;page.on('download',countDownload);await page.click('#videoExportStart');await page.waitForFunction(()=>!document.querySelector('#videoExportStart').disabled,{},{timeout:30000});assert.match(await page.locator('#videoExportStatus').textContent(),/Broken.mp4/);assert.equal(unexpected,0);assert.equal(await page.locator('#mediaSelect').inputValue(),'media-3');assert.equal(await page.locator('.toolbar').evaluate(e=>e.inert),false);page.off('download',countDownload);
  await page.selectOption('#videoExportMediaScope','current');await page.selectOption('#videoExportDuration','source');const retry=await run('Retry.mp4');const retryDuration=await page.evaluate(async bytes=>{const v=document.createElement('video');v.src=URL.createObjectURL(new Blob([new Uint8Array(bytes)],{type:'video/mp4'}));await new Promise((r,j)=>{v.onloadedmetadata=r;v.onerror=j;});return v.duration;},Array.from(await fs.readFile(retry)));assert.ok(Math.abs(retryDuration-.6)<.2,retryDuration);await page.click('#videoExportClose');console.log('PASS corrupt later source produces no partial ZIP; original media restored and retry works');
  assert.deepEqual(errors,[]);await fs.writeFile(path.join(out,'multi-video-validation.json'),JSON.stringify(reports,null,2));
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
