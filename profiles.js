/* Draft version/profile selection is separate from the applied exact map. */
(function(){
  const $=id=>document.getElementById(id),select=$('generationProfile'),version=$('minecraftVersion'),status=$('profileStatus');
  const DEFAULT='neoforge-1.21.1',FORGE='forge-1.20.1';
  const state={target:DEFAULT,selection:{id:'vanilla',worldPreset:'minecraft:normal',fingerprint:'',target:DEFAULT},catalog:null,profiles:[],targets:[],ready:null,changingTarget:false};
  const remembered=new Map();let sequence=0,job=null,intent=0;
  async function api(path,body,target=state.target){
    const url='/api/'+path+(body?'':(path.includes('?')?'&':'?')+'target='+encodeURIComponent(target));
    const response=await fetch(url,body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...body,target})}:{}),value=await response.json();
    if(!response.ok)throw new Error(value.error||'Preview request failed');return value;
  }
  function tell(text,error=false){status.textContent=text;status.hidden=!text;status.classList.toggle('error',error);}
  const supportsMods=()=>!!state.targets.find(target=>target.id===state.target)?.capabilities?.includes('profiles_v1');
  function showAccuracy(){
    const vanilla=state.selection.id==='vanilla',modded=supportsMods(),verified=state.catalog?.accuracy==='verified'&&state.selection.worldPreset==='minecraft:normal';
    $('accuracyProfile').textContent=(vanilla?'Minecraft '+(state.target===FORGE?'1.20.1':'1.21.1')+' + WGE':verified?'Verified modpack':'Unverified modpack');
    $('modpackActions').hidden=vanilla;$('reloadProfileButton').hidden=vanilla;$('useVanillaButton').hidden=vanilla;$('modpackDetails').hidden=vanilla;
    $('importModpackButton').disabled=!modded;$('importModpackButton').title=modded?'':'The selected runtime does not support modpack preview';
    tell(vanilla?'':verified?'Verified modpack':'Unverified world preset or modpack');
  }
  async function list(target=state.target,serial=sequence){
    const data=await api('profiles/list',null,target);if(serial!==sequence||target!==state.target)return;
    state.profiles=data.profiles;const value=select.value;select.replaceChildren();for(const profile of data.profiles){const option=document.createElement('option');option.value=profile.id;option.textContent=profile.name;select.append(option);}select.value=value||'vanilla';
  }
  async function loadCatalog(id,serial,target=state.target,live=false){
    const catalog=await api('catalog?profile='+encodeURIComponent(id)+(live?'&live=true':''),null,target);if(serial!==sequence||target!==state.target)return;
    const preset=state.selection.id===id&&state.selection.target===target?state.selection.worldPreset:'minecraft:normal';
    const presets=catalog.world_presets||['minecraft:normal'];$('worldPreset').replaceChildren();for(const id of presets){const option=document.createElement('option');option.value=id;option.textContent=id;$('worldPreset').append(option);}
    $('worldPreset').value=presets.includes(preset)?preset:presets.includes('minecraft:normal')?'minecraft:normal':presets[0];$('worldPresetField').hidden=presets.length<2;
    const palette=await fetch('biome-palette.json').then(response=>response.json());if(serial!==sequence||target!==state.target)return;
    state.unavailableReference=null;state.catalog=catalog;state.selection={id,worldPreset:$('worldPreset').value,fingerprint:catalog.resources||'',target};remembered.set(target,{...state.selection});
    WgeBiomeColors.installCatalog(catalog.biomes?.map(b=>({...b,color:b.color||palette[b.id]}))||[]);
    state.colors=Object.fromEntries((catalog.biomes||[]).filter(b=>b.color||palette[b.id]).map(b=>[b.id,b.color||palette[b.id]]));state.biomes=new Map((catalog.biomes||[]).map(b=>[b.id,b]));
    window.dispatchEvent(new CustomEvent('wge:climate-catalog'));window.dispatchEvent(new CustomEvent('wge:profile-selected'));showAccuracy();
  }
  async function prepare(request){
    if(!supportsMods())throw new Error('The selected runtime does not support modpack preview');
    const serial=++sequence,target=state.target;job=null;select.disabled=true;version.disabled=true;$('importModpackButton').disabled=true;$('reloadProfileButton').disabled=true;$('cancelProfileButton').hidden=false;
    try{
      tell('Preparing modpack…');const started=await api('profiles/prepare',request,target);job=started.job;
      for(;;){await new Promise(resolve=>setTimeout(resolve,500));const result=await api('profiles/status?id='+encodeURIComponent(job),null,target);if(serial!==sequence)return;
        if(result.state==='failed'||result.state==='cancelled')throw new Error(result.error||'Modpack preparation cancelled');
        if(result.state==='ready'){await list(target,serial);const id=result.profile.id;select.value=id;$('profileHeap').value=result.profile.heap_mib;renderDetails(result.profile);await loadCatalog(id,serial,target);return;}
        tell(result.state.charAt(0).toUpperCase()+result.state.slice(1)+'…');
      }
    }catch(error){tell(error.message,true);select.value=state.selection.id;throw error;}
    finally{job=null;select.disabled=false;version.disabled=false;$('importModpackButton').disabled=!supportsMods();$('reloadProfileButton').disabled=false;$('cancelProfileButton').hidden=true;}
  }
  function renderDetails(profile){const container=$('profileDetails');container.replaceChildren();
    for(const text of [`Minecraft ${profile.minecraft||(state.target===FORGE?'1.20.1':'1.21.1')} · ${state.target===FORGE?'Forge':'NeoForge'} ${profile.forge||profile.neoforge||(state.target===FORGE?'47.4.20':'21.1.230')} · WGE ${profile.wge_version||'0.4.0'}`,...(profile.loaded_mods||profile.mods||[]).map(m=>`${m.id||m.file} ${m.version||''}`),...(profile.excluded||[]).map(m=>`${m.id||m.file} — ${m.reason}`)]){const row=document.createElement('div');row.textContent=text;container.append(row);}
  }
  async function choose(id){const serial=++sequence,profile=state.profiles.find(p=>p.id===id);
    if(id!=='vanilla'&&['not prepared','outdated'].includes(profile?.status))return prepare({profile:id,heap_mib:Number($('profileHeap').value)});
    if(profile){if(id!=='vanilla')$('profileHeap').value=profile.heap_mib;renderDetails(profile);}tell('Loading modpack…');await loadCatalog(id,serial);
  }
  async function chooseTarget(target){
    if(![DEFAULT,FORGE].includes(target))throw new Error('Unsupported Minecraft version');
    const serial=++sequence;state.target=target;version.value=target;state.changingTarget=true;tell('Loading Minecraft '+(target===FORGE?'1.20.1':'1.21.1')+' settings…');
    try{await list(target,serial);if(serial!==sequence)return;const previous=remembered.get(target);const id=previous&&state.profiles.some(p=>p.id===previous.id)?previous.id:'vanilla';select.value=id;await loadCatalog(id,serial,target);}
    finally{if(serial===sequence)state.changingTarget=false;}
  }
  select.addEventListener('change',()=>{intent++;state.ready=choose(select.value);state.ready.catch(error=>tell(error.message,true));});
  version.addEventListener('change',()=>{intent++;const target=version.value;state.ready=chooseTarget(target).then(()=>{if(state.target===target)window.dispatchEvent(new CustomEvent('wge:target-selected',{detail:{target,profile:state.selection}}));});state.ready.catch(error=>tell(error.message,true));});
  $('importModpackButton').addEventListener('click',()=>{intent++;state.ready=prepare({heap_mib:Number($('profileHeap').value)});state.ready.catch(()=>{});});
  $('reloadProfileButton').addEventListener('click',()=>{intent++;state.ready=select.value==='vanilla'?choose('vanilla'):prepare({profile:select.value,heap_mib:Number($('profileHeap').value)});state.ready.catch(error=>tell(error.message,true));});
  $('useVanillaButton').addEventListener('click',()=>{intent++;select.value='vanilla';state.ready=choose('vanilla');state.ready.catch(error=>tell(error.message,true));});
  $('cancelProfileButton').addEventListener('click',()=>{if(job)void api('profiles/cancel',{job}).catch(error=>tell(error.message,true));});
  $('worldPreset').addEventListener('change',()=>{state.selection.worldPreset=$('worldPreset').value;remembered.set(state.target,{...state.selection});showAccuracy();window.dispatchEvent(new CustomEvent('wge:profile-selected'));});
  state.validate=async result=>{
    if(state.ready)await state.ready;if(state.unavailableReference)throw new Error('Project modpack is unavailable; import it or use Minecraft + WGE before applying');
    const previous={...state.selection},serial=++sequence;
    await loadCatalog(previous.id,serial,previous.target,true);
    if(serial!==sequence || previous.target!==state.selection.target || previous.id!==state.selection.id || previous.worldPreset!==state.selection.worldPreset)
      throw new Error('Generation profile changed; apply again');
    const profile={...state.selection};if(result.target&&result.target!==profile.target)throw new Error('Minecraft version changed; apply again');
    const config=WgeDocument.attach(JSON.parse(result.metadataText),result.paintText);
    const request='{"seed":'+JSON.stringify(result.seed)+',"config":'+config+',"generation_version":'+(JSON.parse(result.metadataText).generation_version||3)+',"coast_revision":3,"target":'+JSON.stringify(profile.target)+',"profile":'+JSON.stringify(profile.id)+',"world_preset":'+JSON.stringify(profile.worldPreset)+',"expected_resources":'+JSON.stringify(profile.fingerprint)+'}';
    const response=await fetch('/api/session',{method:'POST',headers:{'Content-Type':'application/json'},body:request}),value=await response.json();if(!response.ok)throw new Error(value.error||'Preview configuration rejected');if(JSON.stringify(profile)!==JSON.stringify(state.selection))throw new Error('Generation profile changed; apply again');return profile;
  };
  state.restore=(reference,target=reference?.target??DEFAULT)=>{
    const previous=state.ready,currentIntent=++intent;++sequence;
    const operation=(async()=>{if(previous)try{await previous;}catch{}if(currentIntent!==intent)return;await chooseTarget(target);if(currentIntent!==intent)return;
      if(!reference)return;
      if(state.profiles.some(p=>p.id===reference.id)){select.value=reference.id;await choose(reference.id);
        if([...$('worldPreset').options].some(option=>option.value===reference.worldPreset)){$('worldPreset').value=reference.worldPreset;state.selection.worldPreset=reference.worldPreset;showAccuracy();}
        if(reference.fingerprint&&reference.fingerprint!==state.selection.fingerprint)tell('Runtime resources changed; apply again',true);
      }else{state.unavailableReference=reference;const option=document.createElement('option');option.value='unavailable';option.textContent='Unavailable project modpack';select.append(option);select.value='unavailable';$('modpackActions').hidden=false;$('reloadProfileButton').hidden=true;$('useVanillaButton').hidden=false;tell('Project modpack is unavailable',true);}
    })();state.ready=operation;operation.catch(error=>tell(error.message,true));return operation;
  };
  window.WgeProfiles=state;version.disabled=true;
  state.ready=(async()=>{const info=await api('info');if(info.protocol!==4)throw new Error('Prepare the protocol 4 preview launcher');state.targets=info.targets||[];
    for(const option of version.options){const target=state.targets.find(t=>t.id===option.value);option.disabled=!target?.ready;}
    version.disabled=false;await chooseTarget(DEFAULT);
  })().catch(error=>{tell(error.message,true);throw error;});state.ready.catch(()=>{});
})();
