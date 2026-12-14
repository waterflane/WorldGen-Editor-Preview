/* Keep large painted payloads out of the main-thread JSON editor and compiler. */
(function(root){
  function split(document){
    const config=document.config||document,paint=config.painted_map,oceanPaint=config.painted_ocean;
    const small={...config};delete small.painted_map;delete small.painted_ocean;
    const metadata=document.config?{...document,config:small}:small;
    let bounds=null;
    const tiles=[...(paint?.tiles||[]),...(oceanPaint?.tiles||[])];
    if(tiles.length){
      const xs=tiles.map(t=>t.x*256),zs=tiles.map(t=>t.z*256);
      bounds={minX:Math.min(...xs),maxX:Math.max(...xs)+256,minZ:Math.min(...zs),maxZ:Math.max(...zs)+256,tiles:tiles.length};
    }
    return {metadataText:JSON.stringify(metadata,null,2),paintText:paint?JSON.stringify(paint):null,oceanPaintText:oceanPaint?JSON.stringify(oceanPaint):null,bounds};
  }
  function attach(document,paintText,oceanPaintText){
    if(!paintText&&!oceanPaintText)return JSON.stringify(document);
    const config=document.config||document,text=JSON.stringify(config);
    const parts=[];
    if(paintText)parts.push('"painted_map":'+paintText);
    if(oceanPaintText)parts.push('"painted_ocean":'+oceanPaintText);
    const body=text.slice(0,-1)+(text==='{}'?'':',')+parts.join(',')+'}';
    if(!document.config)return body;
    const metadata={...document};delete metadata.config;
    const wrapper=JSON.stringify(metadata);
    return wrapper.slice(0,-1)+(wrapper==='{}'?'':',')+'"config":'+body+'}';
  }
  function prepare(text,seedText){
    if(new TextEncoder().encode(text).length>32*1024*1024)throw new Error('Configuration exceeds 32 MiB');
    const mask=root.WgeMask||(typeof require==='function'?require('./mask-core.js'):{});
    const document=JSON.parse(text);
    if(document.format==='wge-map-project')throw new Error('Open map projects in the map editor');
    const parsed=mask.readDocument(document),seed=mask.parseSeed(seedText);
    if(seed===null)throw new Error('Resolve the seed before preparing the map');
    mask.parseConfig(parsed.config,seed);
    return {...split(document),seedText:seed.toString()};
  }
  function filename(name,project=false){
    let stem=String(name||'Island Map').trim().replace(/[<>:"/\\|?*\u0000-\u001f\u007f-\u009f]/g,'-').replace(/\s+/g,'-').slice(0,100).replace(/[. ]+$/g,'');
    if(!stem||stem==='.'||stem==='..')stem='Island-Map';
    if(/^(con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\.|$)/i.test(stem))stem='Map-'+stem;
    return stem+(project?'.wge.json':'.json');
  }
  root.WgeDocument={split,attach,prepare,filename};
  if(typeof module!=='undefined')module.exports=root.WgeDocument;
})(globalThis);
