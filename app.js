const DEFAULT_CONFIG = {
    "outer_ocean":  "minecraft:deep_ocean",
    "entries":  [
                    {
                        "type":  "archipelago",
                        "name":  "Spawn Archipelago",
                        "x":  0,
                        "z":  0,
                        "radius":  1450,
                        "count":  24,
                        "min_radius":  75,
                        "max_radius":  260,
                        "spread":  0.95,
                        "spacing":  1.08,
                        "min_stretch":  0.65,
                        "max_stretch":  1.75,
                        "min_shape_power":  1.2,
                        "max_shape_power":  3.8,
                        "roughness":  0.22,
                        "shore_width":  0.18,
                        "temperature":  "standard",
                        "biome_patch_size":  768,
                        "noise":  {
                                      "seed":  "spawn_archipelago"
                                  }
                    },
                    {
                        "type":  "island",
                        "name":  "Northern Island",
                        "x":  1600,
                        "z":  -1350,
                        "radius":  420,
                        "stretch_x":  1.4,
                        "stretch_z":  0.82,
                        "rotation":  -28,
                        "shape_power":  2.3,
                        "roughness":  0.2,
                        "noise":  {
                                      "seed":  "north_island"
                                  }
                    },
                    {
                        "type":  "island",
                        "name":  "Southern Island",
                        "x":  -1500,
                        "z":  1450,
                        "radius":  470,
                        "stretch_x":  0.9,
                        "stretch_z":  1.45,
                        "rotation":  18,
                        "shape_power":  2.6,
                        "roughness":  0.2,
                        "noise":  {
                                      "seed":  "south_island"
                                  }
                    }
                ]
};

const {parseConfig, parseSeed, clamp, FULL_OCEAN_MASK, LAND_MASK, BEACH_START_MASK, DEEP_OCEAN_MASK}=WgeMask;
const canvas = document.querySelector("#previewCanvas");
const ctx = canvas.getContext("2d", { alpha: false });
const visualCache=WgeTileCache.create(tile=>{
  const image=document.createElement("canvas");image.width=tile.size;image.height=tile.size;
  image.getContext("2d").putImageData(new ImageData(new Uint8ClampedArray(tile.buffer),tile.size,tile.size),0,0);
  return image;
});
const jsonInput = document.querySelector("#jsonInput");
const seedInput = document.querySelector("#seedInput");
const fileInput = document.querySelector("#fileInput");
const stateBadge = document.querySelector("#stateBadge");
const coords = document.querySelector("#coords");
const zoomLabel = document.querySelector("#zoomLabel");
const statsLabel = document.querySelector("#statsLabel");
const islandList = document.querySelector("#islandList");
const gridToggle = document.querySelector("#gridToggle");
const labelsToggle = document.querySelector("#labelsToggle");
const thresholdToggle = document.querySelector("#thresholdToggle");
const childLabelsToggle = document.querySelector("#childLabelsToggle");
const qualitySelect = document.querySelector("#qualitySelect");
const biomeTooltip=document.querySelector("#biomeTooltip");
let lastBiomeMap=null;
let hoveredPoint=null;

const fallbackRenderer = WgeRenderer.create();
let compiled = [];
let config = DEFAULT_CONFIG;
let worldSeed = 0n;
let view = { x: 0, z: 0, blocksPerPixel: 8 };
let pointer = { down: false, x: 0, y: 0, startX: 0, startZ: 0 };
let renderQueued = false;
let renderExactNoise = true;
let appliedConfigText = "", appliedSeedText = "";
let appliedPaintText=null,appliedOceanPaintText=null,appliedPaintBounds=null,documentWorker=null,documentSequence=0;
const mapSource = document.querySelector("#mapSource");
const heightMode = document.querySelector("#heightMode");
const reliefToggle = document.querySelector("#reliefToggle");
let backendAvailable = false;
let backendError = "Start the local Java preview and open its URL to view biomes";
let renderIdentity = "";
let appliedProfile={id:"vanilla",worldPreset:"minecraft:normal",fingerprint:""};
function updateModeControls(){
  const java=mapSource.value==="biomes";
  heightMode.disabled=!java;reliefToggle.disabled=!java||heightMode.value!=="surface";thresholdToggle.disabled=java;
}
updateModeControls();
for (const input of [mapSource,heightMode,reliefToggle]) input.addEventListener("change",()=>{updateModeControls();requestRender();});
if (location.protocol !== "file:") fetch("/api/info").then(r=>r.json()).then(info=>{
  const required=['painted_map_v1','ocean_temperature_v1','island_outline_v1','coast_profile_v1','natural_coast_v1','climate_selections_v1','climate_filter_v2'];
  backendAvailable=info.protocol===4&&info.targets?.some(target=>target.ready&&[1,2,3,4,5].every(version=>target.supported_generation_versions?.includes(version))&&required.every(cap=>target.capabilities?.includes(cap)));
  if(!backendAvailable)backendError="Java preview version mismatch: prepare the updated protocol 4 launcher and runtime with ocean temperature, coast profiles, natural coast and climate filter support";
  if(backendAvailable){mapSource.value="biomes";updateModeControls();requestRender();}
}).catch(()=>{});
let renderWorker = null;
let renderSequence = 0;
let latestRenderSequence = 0;
let workerBusy = false;
let pendingWorkerMessage = null;
let lastRenderElapsedMs = 0;
let renderStartedAt = 0;
let firstFrameElapsedMs = null;
let lastRenderedView = null;
let isInteracting = false;
let previewPaused=false;
let applyingEditor=false;
let idleRenderTimer = 0;

if (typeof Worker !== "undefined") {
  try {
    renderWorker = new Worker("renderer.worker.js");
    renderWorker.addEventListener("message", handleWorkerMessage);
    renderWorker.addEventListener("error", (event) => {
      setState(`worker error: ${event.message}`, true);
      renderWorker = null;
      requestRender();
    });
  } catch (error) {
    renderWorker = null;
  }
}

jsonInput.value = JSON.stringify(DEFAULT_CONFIG, null, 2);
applyConfig();
fitToIslands();

document.querySelector("#applyButton").addEventListener("click", applyConfig);
document.querySelector("#loadDefaultButton").addEventListener("click", () => {
  jsonInput.value = JSON.stringify(DEFAULT_CONFIG, null, 2);
  applyConfig(true);
  fitToIslands();
});
document.querySelector("#fitButton").addEventListener("click", fitToIslands);
document.querySelector("#resetButton").addEventListener("click", () => {
  view = { x: 0, z: 0, blocksPerPixel: 8 };
  requestRender();
});
document.querySelector("#downloadButton").addEventListener("click", downloadConfig);
seedInput.addEventListener("change", applyConfig);
gridToggle.addEventListener("change", requestRender);
labelsToggle.addEventListener("change", requestRender);
thresholdToggle.addEventListener("change", requestRender);
childLabelsToggle.addEventListener("change", requestRender);
qualitySelect.addEventListener("change", () => requestRender("final"));

fileInput.addEventListener("change",async()=>{
  const file=fileInput.files[0];fileInput.value="";if(!file)return;
  try{if(file.size>32*1024*1024)throw new Error('File exceeds 32 MiB');applyConfig(true,await file.text());}
  catch(error){setState(error.message,true);}
});
document.querySelector('#clearPaintButton').addEventListener('click',()=>applyConfig(true));

canvas.addEventListener("pointerdown", (event) => {
  beginInteraction();
  pointer.down = true;
  pointer.x = event.clientX;
  pointer.y = event.clientY;
  pointer.startX = view.x;
  pointer.startZ = view.z;
  canvas.classList.add("dragging");
  canvas.setPointerCapture(event.pointerId);
});

canvas.addEventListener("pointermove", (event) => {
  const world = screenToWorld(event.offsetX, event.offsetY);
  hoveredPoint=event.pointerType==="touch" ? null : {x:event.clientX,y:event.clientY};
  updatePreviewCoords(world);
  updateBiomeTooltip();
  if (!pointer.down) return;
  view.x = pointer.startX - (event.clientX - pointer.x) * view.blocksPerPixel;
  view.z = pointer.startZ - (event.clientY - pointer.y) * view.blocksPerPixel;
  requestRender("interactive");
});

canvas.addEventListener("pointerup", (event) => {
  pointer.down = false;
  canvas.classList.remove("dragging");
  canvas.releasePointerCapture(event.pointerId);
  endInteractionSoon(0);
});

canvas.addEventListener("pointercancel", () => {
  pointer.down = false;
  hoveredPoint=null;
  biomeTooltip.hidden=true;
  updatePreviewCoords();
  canvas.classList.remove("dragging");
  endInteractionSoon(0);
});

canvas.addEventListener("pointerleave", () => {
  hoveredPoint=null;
  biomeTooltip.hidden=true;
  updatePreviewCoords();
});

canvas.addEventListener("wheel", (event) => {
  event.preventDefault();
  beginInteraction();
  const before = screenToWorld(event.offsetX, event.offsetY);
  const factor = event.deltaY < 0 ? 0.82 : 1.22;
  view.blocksPerPixel = clamp(view.blocksPerPixel * factor, 1, 96);
  const after = screenToWorld(event.offsetX, event.offsetY);
  view.x += before.x - after.x;
  view.z += before.z - after.z;
  requestRender("interactive");
  endInteractionSoon();
}, { passive: false });

window.addEventListener("resize", requestRender);

function applyConfig(replacePaint=false,text=jsonInput.value) {
  const sequence=++documentSequence;
  try {
    let seed=parseSeed(seedInput.value);
    if(seed===null){const bytes=crypto.getRandomValues(new Uint32Array(2));seed=BigInt.asIntN(64,(BigInt(bytes[0])<<32n)|BigInt(bytes[1]));}
    if(text.length>1048576 || text.includes('"painted_map"') || text.includes('"painted_ocean"')){
      if(!documentWorker){
        documentWorker=new Worker('document.worker.js');
        documentWorker.addEventListener('message',({data})=>{
          if(data.id!==documentSequence)return;
          if(data.error){setState(data.error,true);return;}
          try{commitDocument(data.metadataText,data.seedText,data.paintText,data.oceanPaintText,data.bounds);}catch(error){setState(error.message,true);}
        });
        documentWorker.addEventListener('error',event=>setState(`document worker error: ${event.message}`,true));
      }
      setState('validating map',false);documentWorker.postMessage({id:sequence,text,seed:seed.toString()});return;
    }
    commitDocument(text,seed.toString(),replacePaint===true?null:appliedPaintText,replacePaint===true?null:appliedOceanPaintText,replacePaint===true?null:appliedPaintBounds);
  } catch(error){setState(error.message,true);}
}

function commitDocument(metadataText,seedText,paintText=null,oceanPaintText=null,bounds=null) {
  const nextDocument=JSON.parse(metadataText),parsed=WgeMask.readDocument(nextDocument),seed=parseSeed(seedText);
  if(paintText&&parsed.generationVersion<3)throw new Error('Painted maps require generation_version 3');
  if(oceanPaintText&&parsed.generationVersion<5)throw new Error('Painted oceans require generation_version 5');
  const nextCompiled=parseConfig(parsed.config,seed);
  const complete=(paintText||oceanPaintText)?WgeDocument.attach(nextDocument,paintText,oceanPaintText):JSON.stringify(nextDocument);
  config=parsed.config;worldSeed=seed;compiled=nextCompiled;
  appliedPaintText=paintText;appliedOceanPaintText=oceanPaintText;appliedPaintBounds=bounds;appliedConfigText=complete;appliedSeedText=seed.toString();
  jsonInput.value=metadataText;seedInput.value=appliedSeedText;
  const hasPaint=Boolean(paintText||oceanPaintText);
  document.querySelector('#paintedLayerNotice').hidden=!hasPaint;document.querySelector('#clearPaintButton').hidden=!hasPaint;
  if(typeof window.dispatchEvent==='function')window.dispatchEvent(new CustomEvent('wge-preview-applied',{detail:{document:complete,seed:appliedSeedText,view:{...view},fromEditor:applyingEditor}}));
  renderIslandList();setState(config.enabled===false?'disabled':'ready',false);requestRender();
}

function beginInteraction() {
  if(!isInteracting){
    latestRenderSequence=++renderSequence;
    if(renderWorker)renderWorker.postMessage({id:latestRenderSequence,cancelOnly:true});
    else fallbackRenderer.cancel(latestRenderSequence);
  }
  isInteracting = true;
  canvas.dataset.interacting="true";
  biomeTooltip.hidden=true;
  clearTimeout(idleRenderTimer);
}

function endInteractionSoon(delay=120) {
  clearTimeout(idleRenderTimer);
  idleRenderTimer = setTimeout(() => {
    if(pointer.down)return;
    isInteracting = false;
    canvas.dataset.interacting="false";
    updatePreviewCoords();
    updateBiomeTooltip();
    requestRender("final");
  }, delay);
}

function requestRender() {
  if(previewPaused)return;
  if (renderQueued) return;
  renderQueued = true;
  requestAnimationFrame(() => {
    renderQueued = false;
    if(previewPaused)return;
    if(isInteracting){drawDragPreview();setState("cached map",false);}
    else render();
  });
}

function render() {
  const identity=[appliedProfile.target||"neoforge-1.21.1",appliedProfile.id,appliedProfile.fingerprint,appliedProfile.worldPreset,appliedConfigText,appliedSeedText,mapSource.value,heightMode.value,reliefToggle.checked,thresholdToggle.checked].join("\n");
  if(identity!==renderIdentity){renderIdentity=identity;clearRenderedMap();}
  const rect = canvas.getBoundingClientRect();
  const requestedQuality = Number(qualitySelect.value) || 0.65;
  const interactive = false;
  const quality = requestedQuality;
  const samplingQuality = requestedQuality;
  renderExactNoise = true;
  const cssWidth = Math.max(1, Math.floor(rect.width));
  const cssHeight = Math.max(1, Math.floor(rect.height));
  const width = Math.max(1, Math.floor(cssWidth * quality));
  const height = Math.max(1, Math.floor(cssHeight * quality));
  ensureCanvasSize(cssWidth, cssHeight);
  drawDragPreview();

  setState(mapSource.value === "biomes" ? "rendering biomes" : "rendering mask",false);
  if (renderWorker) {
    queueWorkerRender({
      id: ++renderSequence,
      configText: appliedConfigText,
      seedText: appliedSeedText,target:appliedProfile.target||"neoforge-1.21.1",profile:appliedProfile.id,profileFingerprint:appliedProfile.fingerprint,worldPreset:appliedProfile.worldPreset,biomeColors:window.WgeProfiles?.colors,
      view: { ...view },
      width,
      height,
      cssWidth,
      cssHeight,
      quality,
      samplingQuality,
      exact: true,
      shores: thresholdToggle.checked,
      source: mapSource.value,
      heightMode: heightMode.value,
      relief: reliefToggle.checked,
      backendAvailable,
      backendError,
      interactive,
    });
    return;
  }

  renderOnMainThread(width, height, cssWidth, cssHeight, quality, renderExactNoise, samplingQuality, interactive);
}

function queueWorkerRender(message) {
  latestRenderSequence=message.id;
  startRenderTiming(message.id);
  workerBusy=true;
  renderWorker.postMessage(message);
}

function handleWorkerMessage(event) {
  const message = event.data;
  workerBusy = false;

  if (message.id === latestRenderSequence) {
    if (message.error) {
      clearRenderedMap();
      setState(message.error, true);
    } else {
      lastRenderElapsedMs = Math.round(performance.now()-renderStartedAt);
      firstFrameElapsedMs??=lastRenderElapsedMs;
      lastBiomeMap=message.biomesBuffer ? {...message,indices:new Uint16Array(message.biomesBuffer),heights:new Int16Array(message.heightsBuffer)} : null;
      setState(message.interactive ? "refining" : "ready",false);
      ensureCanvasSize(message.cssWidth, message.cssHeight);
      visualCache.remember(message.visualTiles);
      canvas.dataset.cachedTiles=String(visualCache.size());
      lastRenderedView={...message.view};
      drawDragPreview();
      updatePreviewCoords();
      updateBiomeTooltip();
      updateRenderLabels(message.exact, "worker", message.interactive);
      canvas.dataset.firstFrameMs=String(firstFrameElapsedMs);
      canvas.dataset.totalMs=String(lastRenderElapsedMs);
      canvas.dataset.renderComplete=String(!message.interactive);
    }
  }

  if (pendingWorkerMessage) {
    const next = pendingWorkerMessage;
    pendingWorkerMessage = null;
    queueWorkerRender(next);
  }
}


function renderOnMainThread(width,height,cssWidth,cssHeight,quality,exact,samplingQuality=quality,interactive=false) {
  const message={id:++renderSequence,configText:appliedConfigText,seedText:appliedSeedText,target:appliedProfile.target||"neoforge-1.21.1",profile:appliedProfile.id,profileFingerprint:appliedProfile.fingerprint,worldPreset:appliedProfile.worldPreset,biomeColors:window.WgeProfiles?.colors,view:{...view},width,height,cssWidth,cssHeight,quality,
    exact:true,shores:thresholdToggle.checked,source:mapSource.value,heightMode:heightMode.value,relief:reliefToggle.checked,backendAvailable,backendError,samplingQuality,interactive};
  latestRenderSequence=message.id;
  startRenderTiming(message.id);
  fallbackRenderer.cancel(message.id);
  const active=()=>message.id===latestRenderSequence;
  void(async()=>{
    let preview;
    if(message.source==="biomes"&&!interactive){
      preview=await fallbackRenderer.render({...message,samplingQuality:Math.min(message.quality,32/Math.max(cssWidth,cssHeight))},active,
        {onProgress:frame=>{if(active())handleWorkerMessage({data:frame});}});
      if(preview&&active())handleWorkerMessage({data:{...preview,interactive:true}});
    }
    const result=await fallbackRenderer.render(message,active,{preview,onProgress:frame=>{if(active())handleWorkerMessage({data:frame});}});
    if(result&&active())handleWorkerMessage({data:result});
  })().catch(error=>{if(active()){clearRenderedMap();setState(error.message,true);}});
}

function startRenderTiming(id){
  renderStartedAt=performance.now();firstFrameElapsedMs=null;
  canvas.dataset.renderId=String(id);
  canvas.dataset.renderComplete="false";
  delete canvas.dataset.firstFrameMs;delete canvas.dataset.totalMs;
}

function clearRenderedMap(){
  lastBiomeMap=null;lastRenderedView=null;visualCache.clear();
  canvas.dataset.cachedTiles="0";
  biomeTooltip.hidden=true;statsLabel.textContent="Awaiting map data";
  coords.textContent=`x ${formatNumber(view.x)}, z ${formatNumber(view.z)}`;
  fillPreviewBackground();
}

function sampleBiomeAt(clientX, clientY){
  if(!lastBiomeMap || !lastBiomeMap.heights || pointer.down || isInteracting ||
      lastRenderedView?.x!==view.x || lastRenderedView?.z!==view.z ||
      lastRenderedView?.blocksPerPixel!==view.blocksPerPixel)return null;
  const rect=canvas.getBoundingClientRect();
  const x=clientX-rect.left,y=clientY-rect.top;
  if(rect.width<=0 || rect.height<=0 || x<0 || y<0 || x>=rect.width || y>=rect.height)return null;
  const px=Math.min(lastBiomeMap.width-1,Math.max(0,Math.floor(x/rect.width*lastBiomeMap.width)));
  const py=Math.min(lastBiomeMap.height-1,Math.max(0,Math.floor(y/rect.height*lastBiomeMap.height)));
  const idx=py*lastBiomeMap.width+px;
  const id=lastBiomeMap.palette[lastBiomeMap.indices[idx]];
  const rawY=lastBiomeMap.heights[idx];
  const height=Number.isFinite(rawY) && rawY!==-32768 ? rawY : (heightMode.value!=='surface' ? Number(heightMode.value) : null);
  return {x,y,rect,id,height};
}

function sampleCenterHeight(){
  if(!lastBiomeMap || !lastBiomeMap.heights ||
      lastRenderedView?.x!==view.x || lastRenderedView?.z!==view.z ||
      lastRenderedView?.blocksPerPixel!==view.blocksPerPixel){
    return heightMode.value!=='surface' && mapSource.value==='biomes' ? Number(heightMode.value) : null;
  }
  const px=Math.floor(lastBiomeMap.width/2),py=Math.floor(lastBiomeMap.height/2);
  const rawY=lastBiomeMap.heights[py*lastBiomeMap.width+px];
  return Number.isFinite(rawY) && rawY!==-32768 ? rawY : (heightMode.value!=='surface' ? Number(heightMode.value) : null);
}

function formatCoords(worldX, worldZ, height){
  if(mapSource.value==='biomes' && lastBiomeMap){
    const yPart=Number.isFinite(height) ? String(height) : '—';
    return `x ${Math.round(worldX)}, y ${yPart}, z ${Math.round(worldZ)}`;
  }
  return `x ${Math.round(worldX)}, z ${Math.round(worldZ)}`;
}

function updatePreviewCoords(world){
  if(hoveredPoint){
    const rect=canvas.getBoundingClientRect();
    const w=world || screenToWorld(hoveredPoint.x-rect.left, hoveredPoint.y-rect.top);
    const sample=sampleBiomeAt(hoveredPoint.x, hoveredPoint.y);
    coords.textContent=formatCoords(w.x, w.z, sample ? sample.height : null);
  }else{
    coords.textContent=formatCoords(view.x, view.z, sampleCenterHeight());
  }
}

function updateBiomeTooltip(){
  biomeTooltip.hidden=true;
  const sample=hoveredPoint ? sampleBiomeAt(hoveredPoint.x, hoveredPoint.y) : null;
  if(!sample || !sample.id)return;
  const biome=window.WgeProfiles?.biomes?.get(sample.id);
  const yText=Number.isFinite(sample.height) ? `Y ${sample.height}` : 'Y —';
  biomeTooltip.textContent=(biome?.name||sample.id.split(':').pop().replaceAll('_',' '))+' · '+(biome?.source||sample.id.split(':')[0])+'\n'+sample.id+' · '+yText;
  biomeTooltip.hidden=false;
  const width=biomeTooltip.offsetWidth,height=biomeTooltip.offsetHeight;
  const left=sample.x+14+width<=sample.rect.width-8 ? sample.x+14 : sample.x-width-14;
  const top=sample.y+18+height<=sample.rect.height-8 ? sample.y+18 : sample.y-height-14;
  biomeTooltip.style.left=`${Math.max(8,left)}px`;
  biomeTooltip.style.top=`${Math.max(8,top)}px`;
}

function fillPreviewBackground() {
  ctx.fillStyle = "#30353c";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
}

function drawDragPreview() {
  const rect=canvas.getBoundingClientRect();
  ensureCanvasSize(Math.max(1,Math.floor(rect.width)),Math.max(1,Math.floor(rect.height)));
  fillPreviewBackground();
  visualCache.draw(ctx,view,canvas.width,canvas.height);
  drawPostRenderOverlays();
}

function ensureCanvasSize(width, height) {
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
    return true;
  }
  return false;
}

function drawPostRenderOverlays() {
  const previousExact = renderExactNoise;
  renderExactNoise = true;
  ctx.save();
  drawOverlays(canvas.width, canvas.height);
  ctx.restore();
  renderExactNoise = previousExact;
}

function updateRenderLabels() {
  zoomLabel.textContent = `1 px = ${formatNumber(view.blocksPerPixel)} blocks`;
  const version=appliedProfile.target==='forge-1.20.1'?'1.20.1 · Forge':'1.21.1 · NeoForge';
  document.getElementById("minecraftVersionStatus").textContent="Minecraft "+version;
  statsLabel.textContent = mapSource.value === "biomes" ? appliedProfile.id==='vanilla'?"Minecraft "+version+" + WGE":(window.WgeProfiles?.profiles?.find(p=>p.id===appliedProfile.id)?.name||appliedProfile.id)+" + WGE" : "Island mask";
}

function drawOverlays(width, height) {

  if (gridToggle.checked) drawGrid(width, height);
  drawAxes(width, height);
  if (labelsToggle.checked) drawLabels(width, height);
}

function drawGrid(width, height) {
  const step = gridStep(view.blocksPerPixel);
  const startX = Math.floor((view.x - width / 2 * view.blocksPerPixel) / step) * step;
  const endX = view.x + width / 2 * view.blocksPerPixel;
  const startZ = Math.floor((view.z - height / 2 * view.blocksPerPixel) / step) * step;
  const endZ = view.z + height / 2 * view.blocksPerPixel;
  ctx.strokeStyle = "rgba(255,255,255,0.15)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = startX; x <= endX; x += step) {
    const screen = worldToScreen(x, 0, width, height).x;
    ctx.moveTo(screen, 0);
    ctx.lineTo(screen, height);
  }
  for (let z = startZ; z <= endZ; z += step) {
    const screen = worldToScreen(0, z, width, height).y;
    ctx.moveTo(0, screen);
    ctx.lineTo(width, screen);
  }
  ctx.stroke();
}

function drawAxes(width, height) {
  const origin = worldToScreen(0, 0, width, height);
  ctx.strokeStyle = "rgba(255,255,255,0.45)";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(origin.x, 0);
  ctx.lineTo(origin.x, height);
  ctx.moveTo(0, origin.y);
  ctx.lineTo(width, origin.y);
  ctx.stroke();
}

function drawLabels(width, height) {
  ctx.font = "12px Segoe UI, sans-serif";
  ctx.textBaseline = "top";
  const items = childLabelsToggle.checked ? compiled : compiled.sourceSummaries || compiled;
  for (const island of items) {
    const screen = worldToScreen(island.centerX, island.centerZ, width, height);
    if (screen.x < -80 || screen.y < -30 || screen.x > width + 80 || screen.y > height + 30) continue;
    ctx.fillStyle = "rgba(14,18,20,0.75)";
    ctx.fillRect(screen.x + 7, screen.y - 8, Math.max(80, island.name.length * 7 + 12), 22);
    ctx.fillStyle = "#eef4ef";
    ctx.fillText(island.name, screen.x + 13, screen.y - 4);
    ctx.fillStyle = "#e2c25d";
    ctx.beginPath();
    ctx.arc(screen.x, screen.y, 4, 0, Math.PI * 2);
    ctx.fill();
  }
}

function renderIslandList() {
  islandList.innerHTML = "";
  const items = compiled.sourceSummaries || compiled;
  if (!items.length) {
    islandList.textContent = appliedPaintText ? "Painted map" : "No islands";
    return;
  }
  for (const island of items) {
    const item = document.createElement("button");
    item.className = "island-item";
    item.type = "button";
    const typeText = island.type === "archipelago" ? `archipelago: ${island.childCount} islands` : island.type || "island";
    item.innerHTML = `<span class="island-name">${escapeHtml(island.name)}</span><span class="island-meta">${escapeHtml(typeText)}</span><span class="island-meta">${Math.round(island.centerX)}, ${Math.round(island.centerZ)}</span><span class="island-meta">rx ${Math.round(island.xDivisor)} / rz ${Math.round(island.zDivisor)}</span><span class="island-meta">rot ${formatNumber(island.rotation)}</span>`;
    item.addEventListener("click", () => {
      view.x = island.centerX;
      view.z = island.centerZ;
      view.blocksPerPixel = clamp(Math.max(island.xDivisor, island.zDivisor) / 130, 2, 48);
      requestRender();
    });
    islandList.appendChild(item);
  }
}

function fitToIslands() {
  const items = compiled.sourceSummaries || compiled;
  if (!items.length && !appliedPaintBounds) {
    view = { x: 0, z: 0, blocksPerPixel: 8 };
    requestRender();
    return;
  }
  let minX = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxZ = -Infinity;
  for (const island of items) {
    const radius = Math.max(island.xDivisor, island.zDivisor) * 1.35;
    minX = Math.min(minX, island.centerX - radius);
    minZ = Math.min(minZ, island.centerZ - radius);
    maxX = Math.max(maxX, island.centerX + radius);
    maxZ = Math.max(maxZ, island.centerZ + radius);
  }
  if(appliedPaintBounds){minX=Math.min(minX,appliedPaintBounds.minX);minZ=Math.min(minZ,appliedPaintBounds.minZ);maxX=Math.max(maxX,appliedPaintBounds.maxX);maxZ=Math.max(maxZ,appliedPaintBounds.maxZ);}
  const rect = canvas.getBoundingClientRect();
  view.x = (minX + maxX) / 2;
  view.z = (minZ + maxZ) / 2;
  view.blocksPerPixel = clamp(Math.max((maxX - minX) / Math.max(rect.width, 1), (maxZ - minZ) / Math.max(rect.height, 1)), 1, 96);
  requestRender();
}

function downloadConfig() {
  const blob = new Blob([appliedConfigText], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = WgeDocument.filename(config.name||'Islands');
  link.click();
  URL.revokeObjectURL(url);
}

function colorForMask(value) {
  if (value < DEEP_OCEAN_MASK) return [22, 63, 104];
  if (value < FULL_OCEAN_MASK) return [38, 118, 166];
  if (value < BEACH_START_MASK) return [62, 139, 174];
  if (value < LAND_MASK) return [216, 202, 142];
  if (value < 0.82) return [115, 167, 96];
  return [71, 123, 79];
}

function screenToWorld(x, y, width = canvas.getBoundingClientRect().width, height = canvas.getBoundingClientRect().height) {
  return {
    x: view.x + (x - width / 2) * view.blocksPerPixel,
    z: view.z + (y - height / 2) * view.blocksPerPixel,
  };
}

function worldToScreen(x, z, width, height) {
  return {
    x: (x - view.x) / view.blocksPerPixel + width / 2,
    y: (z - view.z) / view.blocksPerPixel + height / 2,
  };
}

function gridStep(blocksPerPixel) {
  const target = blocksPerPixel * 110;
  const power = 10 ** Math.floor(Math.log10(target));
  const normalized = target / power;
  if (normalized < 2) return power;
  if (normalized < 5) return power * 2;
  return power * 5;
}

function setState(message, isError) {
  stateBadge.textContent = message.length > 22 ? `${message.slice(0, 21)}...` : message;
  stateBadge.title = message;
  stateBadge.classList.toggle("error", isError);
}

function formatNumber(value) {
  return Number.isInteger(value) ? String(value) : value.toFixed(2);
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

window.WgePreview={
  snapshot(){return {document:appliedConfigText,seed:appliedSeedText,view:{...view}};},
  pause(){previewPaused=true;setState('editor',false);latestRenderSequence=++renderSequence;if(renderWorker)renderWorker.postMessage({id:latestRenderSequence,cancelOnly:true});else fallbackRenderer.cancel(latestRenderSequence);},
  resume(nextView){previewPaused=false;if(nextView)view={...nextView};requestRender();},
  applyPainted(result,nextView){appliedProfile=result.profile||{...window.WgeProfiles?.selection}||appliedProfile;documentSequence++;if(nextView)view={...nextView};applyingEditor=true;try{commitDocument(result.metadataText,result.seed,result.paintText,result.oceanPaintText,result.bounds);}finally{applyingEditor=false;}},
};








if(new URLSearchParams(location.search).has("profile") && typeof PerformanceObserver!=="undefined") {
  try { new PerformanceObserver(list=>{for(const entry of list.getEntries())console.info(`WGE UI longtask ${entry.duration.toFixed(1)} ms`);}).observe({type:"longtask",buffered:true}); } catch {}
}
