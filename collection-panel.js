/* Manifest metadata stays in the mobile schema; this panel adds no export fields. */
(() => {
  'use strict';
  function install({data,changed,selectPreset,manifestSnapshot,resourceConfig}) {
    const $=id=>document.getElementById(id);
    const colorInputs=[1,2,3].map(n=>$('coverColor'+n));
    const tabs=[$('collectionListTab'),$('collectionCodeTab')];
    let listSignature='',fileSignature='',codeRevision=0,codeTimer;
    const hex=value=>/^#?[0-9a-f]{6}$/i.test(value.trim())?value.trim().replace(/^#/,'').toUpperCase():null;
    function current() {
      const state=data(),item=state.manifest?.items?.find(i=>i.uid===state.activePresetName);
      return {...state,item,group:state.manifest?.groups?.find(g=>g.group_id===item?.group_id)};
    }
    for(const input of [$('presetFree'),$('presetPremium')])input.addEventListener('change',()=>{
      const {item}=current();if(!item||!input.checked)return;
      item.is_premium=input.value==='premium';changed();
    });
    function validateColor(input,index) {
      const value=hex(input.value),message=value?'':'Введите 6 HEX-символов, например 01805A.';
      input.setCustomValidity(message);input.setAttribute('aria-invalid',String(!value));
      $('coverSwatch'+(index+1)).style.backgroundColor=value?'#'+value:'transparent';
      $('coverColorHint').textContent=message||'Три HEX-кода цвета. Сохраняются для всей группы.';
      return value;
    }
    colorInputs.forEach((input,index)=>{
      input.addEventListener('input',()=>validateColor(input,index));
      input.addEventListener('change',()=>{
        const {group}=current(),value=validateColor(input,index);if(!group||!value)return;
        // Keep the other group colors exactly as imported until explicitly edited.
        const colors=Array.isArray(group.plug_colors)?[...group.plug_colors]:[];
        colors[index]=value;group.plug_colors=colors;changed();
      });
    });
    function switchTab(index) {
      tabs.forEach((tab,i)=>{tab.setAttribute('aria-selected',String(index===i));tab.tabIndex=index===i?0:-1;});
      $('collectionList').hidden=index!==0;$('collectionCode').hidden=index!==1;
      if(index===1)queueCode();
    }
    tabs.forEach((tab,i)=>{
      tab.addEventListener('click',()=>switchTab(i));
      tab.addEventListener('keydown',e=>{if(['ArrowLeft','ArrowRight','Home','End'].includes(e.key)){e.preventDefault();const n=e.key==='Home'?0:e.key==='End'?1:1-i;switchTab(n);tabs[n].focus();}});
    });
    $('collectionCodeFile').addEventListener('change',queueCode);
    function codeFiles({manifest,activePresetName,presets}) {
      if(!manifest)return [];
      const files=[{value:'manifest',label:'all_in_one.json',kind:'manifest'}];
      const preset=presets.get(activePresetName);if(!preset)return files;
      files.push({value:preset.recipePath,label:preset.name+'/'+preset.name+'.json · рецепт',kind:'recipe',preset});
      for(const effect of preset.recipe.effects||[]){
        const res=preset.resources.get(`${effect.effectType}:${effect.effectName}`);if(!res||files.some(f=>f.value===res.path))continue;
        files.push({value:res.path,label:'resources/'+res.path.split('/').pop(),kind:'resource',preset,res});
      }
      return files;
    }
    function queueCode() {
      const revision=++codeRevision;clearTimeout(codeTimer);
      if($('collectionCode').hidden)return;
      codeTimer=setTimeout(()=>renderCode(revision),60);
    }
    async function renderCode(revision) {
      const entry=codeFiles(current()).find(f=>f.value===$('collectionCodeFile').value);
      if(!entry){$('collectionCodeText').textContent='Откройте или создайте сборку.';return;}
      try {
        const value=entry.kind==='manifest'?await manifestSnapshot():entry.kind==='recipe'?entry.preset.recipe:resourceConfig(entry.preset,entry.res);
        if(revision===codeRevision)$('collectionCodeText').textContent=JSON.stringify(value,null,4)+'\n';
      }catch(error){if(revision===codeRevision)$('collectionCodeText').textContent='Не удалось собрать JSON: '+error.message;}
    }
    function refresh() {
      const state=current(),{manifest,item,group,presets,activePresetName}=state;
      $('presetAccess').disabled=!item;$('presetFree').checked=!!item&&!item.is_premium;$('presetPremium').checked=!!item?.is_premium;
      $('coverColors').disabled=!group;$('coverGroupName').textContent=group?'· '+group.group_id:'';
      colorInputs.forEach((input,i)=>{input.value=group?.plug_colors?.[i]??'';input.setCustomValidity('');input.removeAttribute('aria-invalid');$('coverSwatch'+(i+1)).style.backgroundColor=hex(input.value)?'#'+hex(input.value):'transparent';});
      $('coverColorHint').textContent='Три HEX-кода цвета. Сохраняются для всей группы.';
      const items=manifest?.items||[],premium=items.filter(i=>!!i.is_premium).length;
      $('collectionCounts').textContent=manifest?`Всего: ${items.length} · Premium: ${premium} · Free: ${items.length-premium}`:'Откройте или создайте сборку';
      const signature=JSON.stringify(items.map(i=>[i.uid,i.group_id,i.is_premium,i.is_rewardable,presets.get(i.uid)?.recipe.effects?.length,i.uid===activePresetName]));
      if(signature!==listSignature||!manifest){
        listSignature=signature;const container=$('collectionList');container.replaceChildren();
        if(!items.length){const empty=document.createElement('p');empty.className='collection-empty';empty.textContent='Здесь появятся пресеты и их доступ.';container.append(empty);}
        else {
          const table=document.createElement('table');table.className='collection-table';const head=table.createTHead().insertRow();
          for(const label of ['Пресет','Группа','Доступ','Слоёв']){const th=document.createElement('th');th.scope='col';th.textContent=label;head.append(th);}
          const body=table.createTBody();
          for(const entry of items){
            const preset=presets.get(entry.uid),row=body.insertRow();row.classList.toggle('active',entry.uid===activePresetName);
            const name=row.insertCell(),button=document.createElement('button');button.type='button';button.className='preset-link';button.textContent=entry.uid;button.disabled=!preset;button.setAttribute('aria-current',String(entry.uid===activePresetName));button.onclick=()=>selectPreset(entry.uid);name.append(button);
            row.insertCell().textContent=entry.group_id;
            const access=document.createElement('span');access.className='badge '+(entry.is_premium?'premium-badge':'free-badge');access.textContent=entry.is_premium?'Premium':'Free';row.insertCell().append(access);
            row.insertCell().textContent=preset?String(preset.recipe.effects.length):'—';
          }
          container.append(table);
        }
      }
      const files=codeFiles(state),signatureFiles=JSON.stringify(files.map(f=>[f.value,f.label]));
      if(signatureFiles!==fileSignature){
        fileSignature=signatureFiles;const select=$('collectionCodeFile'),previous=select.value;
        select.replaceChildren(...files.map(f=>new Option(f.label,f.value)));select.disabled=!files.length;
        if(files.some(f=>f.value===previous))select.value=previous;
      }
      queueCode();
    }
    return {refresh};
  }
  globalThis.CollectionPanel={install};
})();
