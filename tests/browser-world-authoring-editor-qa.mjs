import fs from 'node:fs';
import assert from 'node:assert/strict';
import {loadProductionBefore} from './helpers/production-loader.mjs';
import {legacyResourceWorld} from './helpers/legacy-resource-world.mjs';

globalThis.window=globalThis;
loadProductionBefore('src/ui/core.js');
const legacyEditorDocument=legacyResourceWorld(globalThis.SimWorldAuthoring);
// Isolated move/preview fixture uses a shallow basket base; production dimensions unchanged.
legacyEditorDocument.entities.objects.legacyResourceBasket.placementFootprint={width:.55,depth:.35};
import { chromium } from 'playwright';

const outDir='artifacts/browser-world-authoring-editor-qa';
fs.mkdirSync(outDir,{recursive:true});
const browser=await chromium.launch({headless:true});
const page=await browser.newPage({viewport:{width:1400,height:820}});
const consoleErrors=[],pageErrors=[];
page.on('console',message=>{if(message.type()==='error')consoleErrors.push(message.text());});
page.on('pageerror',error=>pageErrors.push(String(error)));

await page.goto('http://127.0.0.1:4173/editor.html',{waitUntil:'networkidle'});
assert.equal(await page.locator('#authoringVersion').textContent(),await page.evaluate(()=>window.SimWorldAuthoring.VERSION),'Editor authoring badge must render the canonical SimWorldAuthoring.VERSION');
await page.waitForFunction(()=>window.SimWorldEditor?.getSession);

let snapshot=await page.evaluate(()=>({
  session:window.SimWorldEditor.getSession(),
  document:window.SimWorldEditor.getDocument(),
  runtimeGlobals:{
    capabilities:typeof window.SimEmbodimentCapabilities,
    initializer:typeof window.SimWorldInitializer,
    previewBridge:typeof window.SimEditorPreviewBridge,
    world:typeof window.SimWorld,
    spatial:typeof window.SimSpatial,
    engine:typeof window.SimEngine,
    validator:typeof window.SimValidator
  },
  mapCells:document.querySelectorAll('#editorMap [data-cell]').length,
  sceneItems:document.querySelectorAll('#sceneList [data-scene-type][data-scene-id]').length,
  residentMarkers:document.querySelectorAll('#editorMap [data-entity-type="resident"]').length,
  objectMarkers:document.querySelectorAll('#editorMap [data-entity-type="container"], #editorMap [data-entity-type="source"]').length,
  oldEntityDots:document.querySelectorAll('#editorMap .entity-dot').length,
  orientationMarkers:document.querySelectorAll('#editorMap .furniture-orientation-marker').length,
  width:innerWidth,
  docWidth:document.documentElement.scrollWidth
}));
assert.equal(snapshot.session.currentZ,0);
assert.equal(snapshot.session.dirty,false);
assert.equal(snapshot.session.validation.ok,true);
assert.equal(snapshot.mapCells,160,'official B default must be visible in World Editor');
assert.equal(snapshot.sceneItems,
  Object.keys(snapshot.document.furniture||{}).length+
  Object.keys(snapshot.document.entities?.objects||{}).length+
  Object.keys(snapshot.document.entities?.sources||{}).length+
  Object.keys(snapshot.document.residents||{}).length+
  Object.keys(snapshot.document.structures||{}).length+
  Object.keys(snapshot.document.doors||{}).length+
  Object.keys(snapshot.document.exits||{}).length,
  'scene list must expose furniture, objects, residents, Structures, Doors, and world exits');
assert.ok(snapshot.residentMarkers>0,'resident authored positions must use typed map markers');
assert.ok(snapshot.objectMarkers>0,'container/source authored positions must use typed map markers');
assert.equal(snapshot.oldEntityDots,0,'generic green entity dots must be removed');
assert.equal(snapshot.orientationMarkers,0,'Furniture orientation arrows must not be always-on when nothing is selected or being placed');
assert.equal(snapshot.runtimeGlobals.capabilities,'object','Editor must load the pure shared embodiment capability contract without bootstrapping runtime');
assert.equal(snapshot.runtimeGlobals.initializer,'object','D.1C Editor may load the pure world initializer only for runtime compatibility preflight');
assert.equal(snapshot.runtimeGlobals.previewBridge,'object','D.1C Editor must expose the explicit browser-session preview bridge');
for(const key of ['world','spatial','engine','validator'])assert.equal(snapshot.runtimeGlobals[key],'undefined',`Editor must not bootstrap runtime module: ${key}`);
assert.ok(snapshot.docWidth<=snapshot.width+1,`desktop document overflow: ${snapshot.docWidth}>${snapshot.width}`);

// The Editor must initially load the one canonical production B scene.
const canonicalBDefault=snapshot.document;
assert.equal(canonicalBDefault.authoringSchema,'world-authoring-v35');
assert.equal(canonicalBDefault.map.width,16);
assert.equal(canonicalBDefault.map.height,10);
assert.equal(canonicalBDefault.doors.bedroomDoor.boundary.id,'h:6,5');
assert.ok(canonicalBDefault.entities.objects.plateA?.objectContainment);
assert.ok(canonicalBDefault.entities.objects.plateB?.objectContainment);
assert.equal(canonicalBDefault.entities.objects.basketA?.resourceContainer,undefined);
assert.equal(canonicalBDefault.entities.objects.basketA?.objectStorage?.capacityCubicMeters,.024);
assert.equal(canonicalBDefault.entities.objects.basketSmallA?.objectStorage?.capacityCubicMeters,.018);
assert.equal(canonicalBDefault.entities.objects.basketSmallA?.handling?.handsRequired,1);
assert.equal(canonicalBDefault.furniture.pantryA?.definitionId,'cabinet-tall');
assert.equal(canonicalBDefault.entities.objects.legacyResourcePlateA,undefined);
assert.equal(canonicalBDefault.entities.objects.legacyResourcePlateB,undefined);
const bPreviewPreflight=await page.evaluate(()=>window.SimEditorPreviewBridge.preflight(window.SimWorldEditor.getDocument()));
assert.equal(bPreviewPreflight.ok,true,'canonical B must pass browser Editor Preview preflight');
// Remaining Editor interaction regressions deliberately exercise their original
// old-house geometry in an isolated test-only document, not the default scene.
const defaultDocument=legacyEditorDocument;
await page.evaluate(doc=>window.SimWorldEditor.loadDocument(doc),defaultDocument);

const localizedCopy=await page.evaluate(()=>({
  body:document.body.textContent||'',
  boundaryOpen:document.querySelector('.boundary-note')?.open===true
}));
for(const text of ['格子工具','家具目錄','場景','選取內容','建構資料摘要','驗證'])assert.match(localizedCopy.body,new RegExp(text));
assert.equal(localizedCopy.boundaryOpen,false,'advanced runtime boundary should be collapsed by default');

await page.click('[data-tool="select"]');
await page.click('[data-cell="1,1"]');
snapshot=await page.evaluate(()=>({
  session:window.SimWorldEditor.getSession(),
  document:window.SimWorldEditor.getDocument(),
  selectionText:document.querySelector('#selectionSummary')?.textContent||'',
  selectionVisibleText:document.querySelector('#selectionSummary')?.innerText||'',
  selectionDiagnostics:[...document.querySelectorAll('#selectionSummary [data-selection-diagnostics]')].map(node=>({kind:node.dataset.selectionDiagnostics,open:node.open})),
  materialValue:document.querySelector('[data-cell-material-input]')?.value||''
}));
assert.deepEqual(snapshot.session.selection,{kind:'cell',x:1,y:1,z:0});
assert.equal(snapshot.materialValue,'wood');
assert.match(snapshot.selectionText,/材質：木材（wood）/);
assert.match(snapshot.selectionText,/基礎水平連通區/,'Cell Inspector must retain componentId as coarse cardinal compatibility diagnostics');
assert.match(snapshot.selectionText,/八方向幾何/,'Cell Inspector must retain contextual cardinal/diagonal HorizontalConnection diagnostics');
assert.match(snapshot.selectionText,/幾何候選/,'candidate HorizontalConnection must remain a geometry status rather than universal resident passability');
assert.deepEqual(snapshot.selectionDiagnostics,[{kind:'space',open:false},{kind:'geometry',open:false}],'derived spatial diagnostics must be collapsed by default');
assert.match(snapshot.selectionVisibleText,/空間詳情/,'collapsed Inspector must expose an explicit diagnostics entry point');
assert.doesNotMatch(snapshot.selectionVisibleText,/基礎水平連通區|八方向幾何|solid /,'engineering diagnostics must not dominate the default selection summary');
await page.locator('#selectionSummary [data-selection-diagnostics="space"] > summary').click();
let expandedDiagnostics=await page.locator('#selectionSummary').innerText();
assert.match(expandedDiagnostics,/基礎水平連通區/,'space details must reveal coarse topology diagnostics on demand');
assert.match(expandedDiagnostics,/八方向幾何/,'space details must expose the nested geometry diagnostics entry point');
assert.doesNotMatch(expandedDiagnostics,/solid /,'raw geometry provenance must remain hidden until geometry diagnostics are explicitly expanded');
await page.locator('#selectionSummary [data-selection-diagnostics="geometry"] > summary').click();
expandedDiagnostics=await page.locator('#selectionSummary').innerText();
assert.match(expandedDiagnostics,/幾何候選/);
assert.match(expandedDiagnostics,/約束來源：/,'expanded geometry diagnostics must retain canonical constraint provenance');
await page.fill('[data-cell-material-input]','woven-rug');
await page.click('[data-editor-action="apply-cell-material"]');
snapshot=await page.evaluate(()=>({session:window.SimWorldEditor.getSession(),document:window.SimWorldEditor.getDocument()}));
assert.equal(snapshot.document.map.layers[0].cells['1,1'].material,'woven-rug','material editor must preserve custom identifiers');
assert.equal(snapshot.document.map.layers[0].cells['1,1'].terrain,'floor','material edit must not change terrain');
assert.equal(snapshot.session.validation.ok,true);
await page.click('[data-editor-action="clear-cell-material"]');
snapshot=await page.evaluate(()=>({session:window.SimWorldEditor.getSession(),document:window.SimWorldEditor.getDocument()}));
assert.equal(Object.hasOwn(snapshot.document.map.layers[0].cells['1,1'],'material'),false,'clear material must remove only the authored material field');
assert.equal(snapshot.document.map.layers[0].cells['1,1'].terrain,'floor');
await page.evaluate(doc=>window.SimWorldEditor.loadDocument(doc),defaultDocument);

assert.equal(await page.locator('#furnitureCatalog [data-furniture-definition-id]').count(),await page.evaluate(()=>window.SimFurnitureDefinitions.listDefinitions().length),'Furniture Catalog must expose every system-owned Definition exactly once');
assert.equal(await page.locator('#furnitureCatalog [data-furniture-definition-id="cabinet-tall"]').count(),1,'Furniture Catalog must expose the new high-cabinet Definition');
await page.click('#furnitureCatalog [data-furniture-definition-id="cabinet-tall"]');
snapshot=await page.evaluate(()=>window.SimWorldEditor.getSession());
assert.equal(snapshot.pendingOperation?.kind,'create-furniture');
assert.equal(snapshot.pendingOperation?.definitionId,'cabinet-tall');
await page.click('[data-cell="3,4"]');
snapshot=await page.evaluate(()=>({
  session:window.SimWorldEditor.getSession(),
  document:window.SimWorldEditor.getDocument(),
  resolved:window.SimWorldAuthoring.resolveFurnitureInstance(window.SimWorldEditor.getDocument().furniture['cabinet-tall-1'])
}));
assert.deepEqual(snapshot.document.furniture['cabinet-tall-1'],{id:'cabinet-tall-1',definitionId:'cabinet-tall',origin:{x:3,y:4,z:0},orientation:'south'},'high cabinet creation must persist only compact Instance truth');
assert.equal(snapshot.resolved.slots.length,0,'high cabinet must remain Slot-free in the Editor-resolved view');
assert.equal(snapshot.resolved.spatial.surface,undefined,'legacy singular Surface must remain absent in the Editor-resolved view');
assert.deepEqual(snapshot.resolved.spatial.surfaces,[{id:'cabinet-tall-1:body',label:'高櫃頂面',sourceSolidKey:'body',face:'top',supportRegion:{x:3.05,y:4.05,width:.90,depth:.90},topElevation:1.90,cells:[{x:3,y:4,z:0}]}],'high cabinet resolved view must expose its derived top Surface without serializing it into the Instance');
assert.deepEqual(snapshot.resolved.spatial.solids[0].bounds,{x:3.05,y:4.05,z:0,width:.90,depth:.90,height:1.90});
assert.equal(snapshot.session.validation.ok,true);
await page.evaluate(doc=>window.SimWorldEditor.loadDocument(doc),defaultDocument);

assert.equal(await page.locator('#furnitureCatalog [data-furniture-definition-id="stool-basic"]').count(),1,'Furniture Catalog must expose the new stool Definition');
await page.click('#furnitureCatalog [data-furniture-definition-id="stool-basic"]');
snapshot=await page.evaluate(()=>window.SimWorldEditor.getSession());
assert.equal(snapshot.pendingOperation?.kind,'create-furniture');
assert.equal(snapshot.pendingOperation?.definitionId,'stool-basic');
await page.click('[data-cell="3,4"]');
snapshot=await page.evaluate(()=>({
  session:window.SimWorldEditor.getSession(),
  document:window.SimWorldEditor.getDocument(),
  resolved:window.SimWorldAuthoring.resolveFurnitureInstance(window.SimWorldEditor.getDocument().furniture['stool-basic-1'])
}));
assert.deepEqual(snapshot.document.furniture['stool-basic-1'],{id:'stool-basic-1',definitionId:'stool-basic',origin:{x:3,y:4,z:0},orientation:'south'},'stool creation must persist only compact Instance truth');
assert.equal(snapshot.resolved.slots[0].id,'stool-basic-1:seat');
assert.deepEqual(snapshot.resolved.slots[0].approachEdges,['north','east','south','west']);
assert.equal(snapshot.resolved.slots[0].allowKinds,undefined,'stool must not serialize or resolve a species whitelist');
assert.equal(snapshot.resolved.spatial.surface,undefined,'legacy singular Surface must remain absent for the stool');
assert.equal(snapshot.resolved.spatial.surfaces.length,1,'stool must expose exactly one derived traversal Surface');
const stoolSurface=snapshot.resolved.spatial.surfaces[0];
assert.deepEqual({id:stoolSurface.id,label:stoolSurface.label,sourceSolidKey:stoolSurface.sourceSolidKey,face:stoolSurface.face,topElevation:stoolSurface.topElevation,cells:stoolSurface.cells},{id:'stool-basic-1:seat',label:'矮凳座面',sourceSolidKey:'seat',face:'top',topElevation:.49,cells:[{x:3,y:4,z:0}]},'stool derived Surface identity must remain independent from its activity Slot');
assert.ok(Math.abs(stoolSurface.supportRegion.x-3.28)<1e-12&&Math.abs(stoolSurface.supportRegion.y-4.28)<1e-12&&stoolSurface.supportRegion.width===.44&&stoolSurface.supportRegion.depth===.44,'stool supportRegion must preserve resolved metric geometry');
assert.equal(snapshot.session.validation.ok,true);
await page.evaluate(doc=>window.SimWorldEditor.loadDocument(doc),defaultDocument);

assert.equal(await page.locator('#furnitureCatalog [data-furniture-definition-id="pet-bed-small"]').count(),1,'Furniture Catalog must expose the small pet-bed Definition');
await page.click('#furnitureCatalog [data-furniture-definition-id="pet-bed-small"]');
snapshot=await page.evaluate(()=>window.SimWorldEditor.getSession());
assert.equal(snapshot.pendingOperation?.kind,'create-furniture');
assert.equal(snapshot.pendingOperation?.definitionId,'pet-bed-small');
await page.click('[data-cell="3,4"]');
snapshot=await page.evaluate(()=>({
  session:window.SimWorldEditor.getSession(),
  document:window.SimWorldEditor.getDocument(),
  resolved:window.SimWorldAuthoring.resolveFurnitureInstance(window.SimWorldEditor.getDocument().furniture['pet-bed-small-1'])
}));
assert.deepEqual(snapshot.document.furniture['pet-bed-small-1'],{id:'pet-bed-small-1',definitionId:'pet-bed-small',origin:{x:3,y:4,z:0},orientation:'south'},'small pet-bed creation must persist only compact Instance truth');
assert.equal(snapshot.resolved.slots[0].id,'pet-bed-small-1:bed');
assert.deepEqual(snapshot.resolved.slots[0].approachEdges,['north','east','south','west']);
assert.equal(snapshot.resolved.slots[0].allowKinds,undefined,'small pet bed must not serialize or resolve a cat-only whitelist');
assert.equal(snapshot.resolved.spatial.surface,undefined,'small pet bed remains Slot-based, not a traversable Surface');
assert.equal(snapshot.resolved.slots[0].restQuality,.30);
assert.equal(snapshot.resolved.slots[0].sleepQuality,.75);
assert.equal(snapshot.session.validation.ok,true);
await page.evaluate(doc=>window.SimWorldEditor.loadDocument(doc),defaultDocument);

await page.click('#furnitureCatalog [data-furniture-definition-id="chair-basic"]');
snapshot=await page.evaluate(()=>window.SimWorldEditor.getSession());
assert.equal(snapshot.pendingOperation?.kind,'create-furniture');
assert.equal(snapshot.pendingOperation?.definitionId,'chair-basic');
await page.hover('[data-cell="3,4"]');
let orientationPreview=page.locator('#editorMap .placement-orientation-marker');
assert.equal(await orientationPreview.count(),1,'new Furniture placement hover must expose a contextual orientation marker');
assert.equal((await orientationPreview.textContent())?.trim(),'↓');
assert.equal(await orientationPreview.getAttribute('data-orientation'),'south');
await page.click('[data-cell="3,4"]');
snapshot=await page.evaluate(()=>({
  session:window.SimWorldEditor.getSession(),
  document:window.SimWorldEditor.getDocument(),
  resolved:window.SimWorldAuthoring.resolveFurnitureInstance(window.SimWorldEditor.getDocument().furniture['chair-basic-1'])
}));
assert.deepEqual(snapshot.document.furniture['chair-basic-1'],{id:'chair-basic-1',definitionId:'chair-basic',origin:{x:3,y:4,z:0},orientation:'south'},'Catalog creation must persist compact placement + orientation truth');
assert.deepEqual(snapshot.resolved.footprint,[{x:3,y:4,z:0}]);
assert.equal(snapshot.resolved.slots[0].id,'chair-basic-1:seat');
assert.equal(snapshot.session.validation.ok,true);
await page.evaluate(doc=>window.SimWorldEditor.loadDocument(doc),defaultDocument);

// Browser import/export must preserve the new canonical orientation fact.
const orientationImport=structuredClone(defaultDocument);
orientationImport.furniture.sofa.orientation='east';
const orientationImportPath=`${outDir}/orientation-import.world.json`;
fs.writeFileSync(orientationImportPath,JSON.stringify(orientationImport,null,2));
await page.setInputFiles('#importWorld',orientationImportPath);
await page.waitForFunction(()=>window.SimWorldEditor.getDocument().furniture.sofa.orientation==='east');
snapshot=await page.evaluate(()=>({
  document:window.SimWorldEditor.getDocument(),
  resolved:window.SimWorldAuthoring.resolveFurnitureInstance(window.SimWorldEditor.getDocument().furniture.sofa)
}));
assert.equal(snapshot.document.furniture.sofa.orientation,'east');
assert.deepEqual(snapshot.resolved.footprint,[{x:9,y:3,z:0},{x:9,y:2,z:0}],'imported orientation must drive asymmetric resolved geometry');
const orientationDownloadPromise=page.waitForEvent('download');
await page.click('#exportWorld');
const orientationDownload=await orientationDownloadPromise;
const orientationDownloadPath=await orientationDownload.path();
const orientationExport=JSON.parse(fs.readFileSync(orientationDownloadPath,'utf8'));
assert.equal(orientationExport.furniture.sofa.orientation,'east','export must retain canonical orientation');
await page.evaluate(doc=>window.SimWorldEditor.loadDocument(doc),defaultDocument);

const tapPort=page.locator('[data-interaction-port-source-id="tap"][data-interaction-port-id="tap:west"]');
assert.equal(await tapPort.count(),1,'Editor map must render the canonical tap interaction port exactly once');
assert.equal(await tapPort.evaluate(node=>node.closest('[data-cell]')?.dataset.cell),'5,5','tap:west marker must appear on the actual interaction Cell');
assert.equal((await tapPort.textContent())?.trim(),'→','west-side interaction marker must point from the usable Cell toward the tap');
assert.match(await tapPort.getAttribute('title'),/取水位置：水龍頭左側/);
await tapPort.click();
snapshot=await page.evaluate(()=>({session:window.SimWorldEditor.getSession(),selectionText:document.querySelector('#selectionSummary')?.textContent||''}));
assert.deepEqual(snapshot.session.selection,{kind:'entity',type:'source',id:'tap'});
assert.equal(snapshot.session.dirty,false,'source port selection must remain presentation-only');
assert.match(snapshot.selectionText,/取水位置：水龍頭左側 · \(5, 5, 0\)/,'Source Inspector must expose the canonical water interaction port instead of hiding the usable side');

await page.click('[data-scene-type="resident"][data-scene-id="zhen"]');
snapshot=await page.evaluate(()=>({session:window.SimWorldEditor.getSession(),document:window.SimWorldEditor.getDocument(),selectionText:document.querySelector('#selectionSummary')?.textContent||''}));
assert.deepEqual(snapshot.session.selection,{kind:'entity',type:'resident',id:'zhen'});
assert.deepEqual(snapshot.session.selectedCell,{x:9,y:3,z:0});
assert.equal(snapshot.session.dirty,false,'scene selection must remain presentation-only');
assert.match(snapshot.selectionText,/阿真/,'Inspector must identify the selected resident by name');

await page.fill('#newLayerZ','1');
await page.click('#addLayer');
snapshot=await page.evaluate(()=>({session:window.SimWorldEditor.getSession(),document:window.SimWorldEditor.getDocument()}));
assert.equal(snapshot.session.currentZ,1);
assert.equal(snapshot.session.dirty,true);
assert.deepEqual(snapshot.document.map.layers.map(layer=>layer.z),[0,1]);

await page.click('[data-tool="floor"]');
await page.click('[data-cell="2,2"]');
snapshot=await page.evaluate(()=>({session:window.SimWorldEditor.getSession(),document:window.SimWorldEditor.getDocument()}));
assert.equal(snapshot.document.map.layers.find(layer=>layer.z===1).cells['2,2'].terrain,'floor');
assert.equal(snapshot.session.validation.ok,true);

const downloadPromise=page.waitForEvent('download');
await page.click('#exportWorld');
const download=await downloadPromise;
assert.ok(download.suggestedFilename().endsWith('.world.json'));
snapshot=await page.evaluate(()=>({session:window.SimWorldEditor.getSession(),fingerprint:window.SimWorldEditor.semanticFingerprint()}));
assert.equal(snapshot.session.dirty,false,'export should establish the current authoring document as the clean baseline');
const cleanFingerprint=snapshot.fingerprint;

await page.click('#layerPrev');
const afterLayerSwitch=await page.evaluate(()=>({session:window.SimWorldEditor.getSession(),fingerprint:window.SimWorldEditor.semanticFingerprint()}));
assert.equal(afterLayerSwitch.session.currentZ,0);
assert.equal(afterLayerSwitch.session.dirty,false,'Z-level presentation switch must not dirty authoring truth');
assert.equal(afterLayerSwitch.fingerprint,cleanFingerprint,'Z-level presentation switch must be state-inert');

await page.evaluate(doc=>window.SimWorldEditor.loadDocument(doc),defaultDocument);

// Directional Furniture exposes facing orientation; rotating a 2×1 sofa must visibly change the footprint while preserving origin.
await page.click('[data-scene-type="furniture"][data-scene-id="sofa"]');
let orientationState=await page.evaluate(()=>({
  session:window.SimWorldEditor.getSession(),
  markers:[...document.querySelectorAll('#editorMap .furniture-orientation-marker')].map(node=>({text:node.textContent?.trim(),orientation:node.dataset.orientation})),
  summary:document.querySelector('#selectionSummary')?.textContent||''
}));
assert.equal(orientationState.markers.length,1,'selected directional Furniture must expose exactly one facing marker at its placement anchor');
assert.deepEqual(orientationState.markers[0],{text:'↓',orientation:'south'});
assert.match(orientationState.summary,/方向：↓ south/);
await page.click('[data-editor-action="rotate-furniture"][data-orientation="east"]');
orientationState=await page.evaluate(()=>({
  document:window.SimWorldEditor.getDocument(),
  resolved:window.SimWorldAuthoring.resolveFurnitureInstance(window.SimWorldEditor.getDocument().furniture.sofa),
  markers:[...document.querySelectorAll('#editorMap .furniture-orientation-marker')].map(node=>({text:node.textContent?.trim(),orientation:node.dataset.orientation}))
}));
assert.deepEqual(orientationState.document.furniture.sofa.origin,{x:9,y:2,z:0},'rotation must preserve placement-anchor origin');
assert.equal(orientationState.document.furniture.sofa.orientation,'east');
assert.deepEqual(orientationState.resolved.footprint,[{x:9,y:3,z:0},{x:9,y:2,z:0}],'asymmetric 2×1 footprint must become vertical when facing east');
assert.deepEqual(orientationState.markers,[{text:'→',orientation:'east'}]);
await page.click('[data-editor-action="rotate-furniture"][data-orientation="south"]');
orientationState=await page.evaluate(()=>({
  document:window.SimWorldEditor.getDocument(),
  resolved:window.SimWorldAuthoring.resolveFurnitureInstance(window.SimWorldEditor.getDocument().furniture.sofa),
  marker:[...document.querySelectorAll('#editorMap .furniture-orientation-marker')].map(node=>node.textContent?.trim())
}));
assert.equal(orientationState.document.furniture.sofa.orientation,'south');
assert.deepEqual(orientationState.resolved.footprint,[{x:9,y:2,z:0},{x:10,y:2,z:0}],'south is the canonical unrotated sofa frame');
assert.deepEqual(orientationState.marker,['↓'],'contextual marker must point from the sofa back toward its front');

await page.click('[data-scene-type="furniture"][data-scene-id="diningTable"]');
const frameOnlyState=await page.evaluate(()=>({
  markers:[...document.querySelectorAll('#editorMap .furniture-orientation-marker')].length,
  summary:document.querySelector('#selectionSummary')?.textContent||''
}));
assert.equal(frameOnlyState.markers,0,'frame-only Furniture must not render a facing arrow');
assert.match(frameOnlyState.summary,/局部框架旋轉：0° south/,'frame-only Furniture must expose rotation without pretending it has a facing direction');
await page.evaluate(doc=>window.SimWorldEditor.loadDocument(doc),defaultDocument);

await page.click('[data-scene-type="furniture"][data-scene-id="chairNW"]');
let furnitureSelection=await page.evaluate(()=>window.SimWorldEditor.getSession());
assert.equal(await page.locator('#editorMap .furniture-orientation-marker').count(),1,'selected chair should expose one contextual direction marker');
assert.deepEqual(furnitureSelection.selection,{kind:'entity',type:'furniture',id:'chairNW'});
assert.equal(furnitureSelection.selectedFurnitureId,'chairNW');
assert.equal(furnitureSelection.selectedTool,'floor','selecting a scene entity must not silently change the active authoring tool');
let placementButton=page.locator('[data-editor-action="arm-furniture-placement"]');
assert.match(await placementButton.textContent(),/啟用家具放置/);
await placementButton.click();
furnitureSelection=await page.evaluate(()=>window.SimWorldEditor.getSession());
assert.equal(furnitureSelection.selectedTool,'furniture');
assert.match(await placementButton.textContent(),/停止家具放置/);
await placementButton.click();
furnitureSelection=await page.evaluate(()=>window.SimWorldEditor.getSession());
assert.equal(furnitureSelection.selectedTool,'select','furniture placement must have an explicit neutral exit mode');
assert.match(await placementButton.textContent(),/啟用家具放置/);
await placementButton.click();
await page.click('[data-cell="3,4"]');
let clickPlacement=await page.evaluate(()=>({
  session:window.SimWorldEditor.getSession(),
  document:window.SimWorldEditor.getDocument(),
  resolvedChair:window.SimWorldAuthoring.resolveFurnitureInstance(window.SimWorldEditor.getDocument().furniture.chairNW),
  fingerprint:window.SimWorldEditor.semanticFingerprint()
}));
assert.equal(clickPlacement.session.dirty,true);
assert.equal(clickPlacement.document.furniture.chairNW.definitionId,'chair-basic');
assert.deepEqual(clickPlacement.document.furniture.chairNW.origin,{x:3,y:4,z:0});
assert.equal(Object.prototype.hasOwnProperty.call(clickPlacement.document.furniture.chairNW,'footprint'),false,'canonical World v6 instance must not persist Definition geometry');
assert.equal(Object.prototype.hasOwnProperty.call(clickPlacement.document.furniture.chairNW,'slots'),false,'canonical World v6 instance must not persist derived slots');
assert.deepEqual(clickPlacement.resolvedChair.footprint,[{x:3,y:4,z:0}]);
assert.deepEqual(clickPlacement.resolvedChair.slots[0].position,{x:3,y:4,z:0});
assert.deepEqual(clickPlacement.document.entities.objects.legacyResourceMealTray.position,{x:5,y:2,z:0},'moving unrelated chair must not affect diningTable followers');

await page.evaluate(doc=>window.SimWorldEditor.loadDocument(doc),defaultDocument);
await page.click('[data-tool="floor"]');
const dragSource=page.locator('[data-entity-type="furniture"][data-entity-id="chairNW"]').first();
const dragTarget=page.locator('[data-cell="3,4"]');
const dragSourceBox=await dragSource.boundingBox();
const dragTargetBox=await dragTarget.boundingBox();
assert.ok(dragSourceBox&&dragTargetBox,'chair drag source/target must have browser geometry');
await page.mouse.move(dragSourceBox.x+dragSourceBox.width/2,dragSourceBox.y+dragSourceBox.height/2);
await page.mouse.down();
await page.mouse.move(dragTargetBox.x+dragTargetBox.width/2,dragTargetBox.y+dragTargetBox.height/2,{steps:8});
let dragPreview=await page.evaluate(()=>({
  session:window.SimWorldEditor.getSession(),
  ghostCount:document.querySelectorAll('#editorMap .drag-ghost-cell').length,
  mapDragState:document.querySelector('#editorMap')?.dataset.dragState||'',
  orientationMarkers:[...document.querySelectorAll('#editorMap .drag-orientation-marker')].map(node=>node.textContent?.trim())
}));
assert.equal(dragPreview.session.dragState?.active,true,'desktop mouse movement past threshold must enter drag mode');
assert.equal(dragPreview.session.dragState?.valid,true,'valid chair target must preview as valid');
assert.equal(dragPreview.ghostCount,1,'chair drag preview must expose its full one-cell footprint');
assert.equal(dragPreview.mapDragState,'valid');
assert.deepEqual(dragPreview.orientationMarkers,['→'],'drag preview must preserve chairNW authored east orientation');
await page.mouse.up();

snapshot=await page.evaluate(()=>({
  session:window.SimWorldEditor.getSession(),
  document:window.SimWorldEditor.getDocument(),
  resolvedChair:window.SimWorldAuthoring.resolveFurnitureInstance(window.SimWorldEditor.getDocument().furniture.chairNW),
  fingerprint:window.SimWorldEditor.semanticFingerprint()
}));
assert.equal(snapshot.session.dragState,null,'drop must clear ephemeral drag state');
assert.equal(snapshot.session.selectedTool,'floor','direct drag must not silently change the active Cell tool');
assert.equal(snapshot.fingerprint,clickPlacement.fingerprint,'click placement and drag drop must produce the same canonical semantic fingerprint');
assert.deepEqual(snapshot.document.furniture.chairNW.origin,{x:3,y:4,z:0});
assert.deepEqual(snapshot.resolvedChair.footprint,[{x:3,y:4,z:0}]);
assert.deepEqual(snapshot.resolvedChair.slots[0].position,{x:3,y:4,z:0});
assert.deepEqual(snapshot.document.entities.objects.legacyResourceMealTray.position,{x:5,y:2,z:0},'dragging unrelated chair must not affect diningTable followers');

const beforeTablePreview=await page.evaluate(()=>window.SimWorldEditor.semanticFingerprint());
const tableSource=page.locator('[data-entity-type="furniture"][data-entity-id="diningTable"]').first();
const tableValidTarget=page.locator('[data-cell="8,4"]');
const tableInvalidTarget=page.locator('[data-cell="11,7"]');
const tableSourceBox=await tableSource.boundingBox();
const tableValidBox=await tableValidTarget.boundingBox();
const tableInvalidBox=await tableInvalidTarget.boundingBox();
assert.ok(tableSourceBox&&tableValidBox&&tableInvalidBox,'table drag preview geometry must be available');
await page.mouse.move(tableSourceBox.x+tableSourceBox.width/2,tableSourceBox.y+tableSourceBox.height/2);
await page.mouse.down();
await page.mouse.move(tableValidBox.x+tableValidBox.width/2,tableValidBox.y+tableValidBox.height/2,{steps:8});
dragPreview=await page.evaluate(()=>({
  session:window.SimWorldEditor.getSession(),
  ghostCount:document.querySelectorAll('#editorMap .drag-ghost-cell').length,
  followerCount:document.querySelectorAll('#editorMap .drag-follower-cell').length,
  mapDragState:document.querySelector('#editorMap')?.dataset.dragState||''
}));
assert.equal(dragPreview.session.dragState?.valid,true);
assert.equal(dragPreview.session.dragState?.preview?.footprint?.length,4,'table preview metadata must contain the complete translated footprint');
assert.equal(dragPreview.ghostCount,4,'desktop drag must render every translated table footprint cell');
assert.ok(dragPreview.followerCount>0,'explicit supported Containers should appear in drag follower preview');
assert.equal(dragPreview.mapDragState,'valid');

await page.mouse.move(tableInvalidBox.x+tableInvalidBox.width/2,tableInvalidBox.y+tableInvalidBox.height/2,{steps:8});
dragPreview=await page.evaluate(()=>({
  session:window.SimWorldEditor.getSession(),
  ghostCount:document.querySelectorAll('#editorMap .drag-ghost-cell').length,
  mapDragState:document.querySelector('#editorMap')?.dataset.dragState||''
}));
assert.equal(dragPreview.session.dragState?.valid,false,'out-of-bounds translated footprint must preview invalid');
assert.equal(dragPreview.session.dragState?.preview?.footprint?.length,4,'invalid preview must still expose the complete projected footprint metadata');
assert.ok(dragPreview.session.dragState?.issues?.some(issue=>issue.code==='authoring_position_out_of_bounds'));
assert.equal(dragPreview.mapDragState,'invalid');
assert.ok(dragPreview.ghostCount>=1,'in-bounds portion of an invalid footprint should remain visible as invalid ghost cells');

await page.mouse.move(12,12,{steps:4});
await page.mouse.up();
await page.waitForTimeout(0);
const afterCancelledTablePreview=await page.evaluate(()=>({
  session:window.SimWorldEditor.getSession(),
  fingerprint:window.SimWorldEditor.semanticFingerprint(),
  ghostCount:document.querySelectorAll('#editorMap .drag-ghost-cell').length
}));
assert.equal(afterCancelledTablePreview.session.dragState,null);
assert.equal(afterCancelledTablePreview.fingerprint,beforeTablePreview,'cancelled/outside drag must remain presentation-only');
assert.equal(afterCancelledTablePreview.ghostCount,0,'cancelled drag must clear footprint ghost');

await page.click('[data-editor-action="duplicate-furniture"]');
snapshot=await page.evaluate(()=>window.SimWorldEditor.getSession());
assert.equal(snapshot.pendingOperation.kind,'duplicate-furniture');
await page.click('[data-cell="3,5"]');
snapshot=await page.evaluate(()=>({
  session:window.SimWorldEditor.getSession(),
  document:window.SimWorldEditor.getDocument(),
  resolved:window.SimWorldAuthoring.resolveFurnitureInstance(window.SimWorldEditor.getDocument().furniture['chair-basic-1'])
}));
assert.deepEqual(snapshot.document.furniture['chair-basic-1'],{id:'chair-basic-1',definitionId:'chair-basic',origin:{x:3,y:5,z:0},orientation:'east',name:'餐椅 A'},'duplicate must copy instance-owned orientation and placement under Definition-based ID generation');
assert.equal(snapshot.resolved.slots[0].id,'chair-basic-1:seat');
assert.equal(snapshot.session.pendingOperation,null,'successful one-shot duplicate must clear pendingOperation');

await page.click('[data-scene-type="object"][data-scene-id="legacyResourceBasket"]');
await page.click('[data-editor-action="move-object"]');
await page.click('[data-cell="5,2"]');
snapshot=await page.evaluate(()=>({session:window.SimWorldEditor.getSession(),document:window.SimWorldEditor.getDocument(),actions:document.querySelector('#selectionActions')?.textContent||''}));
assert.equal(snapshot.session.pendingOperation.kind,'resolve-object-support');
assert.deepEqual(snapshot.document.entities.objects.legacyResourceBasket.position,{x:3,y:2,z:0},'ambiguous support target must reject atomically before explicit choice');
assert.match(snapshot.actions,/地面/);
assert.match(snapshot.actions,/餐桌/);
await page.click('[data-editor-action="resolve-support"][data-support-kind="floor"]');
snapshot=await page.evaluate(()=>({session:window.SimWorldEditor.getSession(),document:window.SimWorldEditor.getDocument()}));
assert.deepEqual(snapshot.document.entities.objects.legacyResourceBasket.position,{x:5,y:2,z:0});
assert.equal(snapshot.document.entities.objects.legacyResourceBasket.supportId,undefined);

await page.click('[data-scene-type="object"][data-scene-id="legacyResourceBasket"]');
await page.click('[data-editor-action="move-object"]');
await page.click('[data-cell="6,2"]');
await page.click('[data-editor-action="resolve-support"][data-support-kind="furniture"][data-support-id="diningTable"]');
snapshot=await page.evaluate(()=>({session:window.SimWorldEditor.getSession(),document:window.SimWorldEditor.getDocument()}));
assert.deepEqual(snapshot.document.entities.objects.legacyResourceBasket.position,{x:6,y:2,z:0});
assert.equal(snapshot.document.entities.objects.legacyResourceBasket.supportId,'diningTable');

await page.click('[data-scene-type="resident"][data-scene-id="zhen"]');
let residentReachability=await page.evaluate(()=>document.querySelector('#selectionSummary')?.textContent||'');
assert.match(residentReachability,/居民初始可達性：human \/ default-walk/,'Resident Inspector must expose resident-specific default-walk reachability context');
assert.match(residentReachability,/default-walk targets/);
await page.click('[data-editor-action="move-resident"]');
snapshot=await page.evaluate(()=>({
  session:window.SimWorldEditor.getSession(),
  postureOptions:[...document.querySelectorAll('[data-operation-field="postureKind"] option')].map(option=>option.value).filter(Boolean),
  actions:document.querySelector('#selectionActions')?.textContent||''
}));
assert.deepEqual(snapshot.postureOptions,['standing','lying','kneeling','prone'],'Human free move must expose only shared-capability postures');
await page.selectOption('[data-operation-field="postureKind"]','kneeling');
await page.click('[data-cell="8,4"]');
snapshot=await page.evaluate(()=>({session:window.SimWorldEditor.getSession(),document:window.SimWorldEditor.getDocument()}));
assert.deepEqual(snapshot.document.residents.zhen.initial.placement,{mode:'exact',node:{x:8,y:4,z:0}});
assert.deepEqual(snapshot.document.residents.zhen.initial.posture,{kind:'kneeling'});

await page.click('[data-scene-type="resident"][data-scene-id="zhen"]');
await page.click('[data-editor-action="rebind-resident-slot"]');
await page.selectOption('[data-operation-field="slotId"]','sofa:left');
snapshot=await page.evaluate(()=>({
  postureOptions:[...document.querySelectorAll('[data-operation-field="postureKind"] option')].map(option=>option.value).filter(Boolean)
}));
assert.deepEqual(snapshot.postureOptions,['standing','sitting','lying','kneeling','prone'],'Human sofa binding must expose capability + slot legal postures');
await page.selectOption('[data-operation-field="postureKind"]','sitting');
await page.click('[data-editor-action="confirm-resident-rebind"]');
snapshot=await page.evaluate(()=>window.SimWorldEditor.getDocument().residents.zhen.initial);
assert.deepEqual(snapshot.placement,{mode:'anchor',anchor:{kind:'furnitureSlot',id:'sofa:left'}});
assert.deepEqual(snapshot.posture,{kind:'sitting',slotId:'sofa:left',furnitureId:'sofa'});

await page.click('[data-scene-type="resident"][data-scene-id="zhen"]');
await page.click('[data-editor-action="move-resident"]');
snapshot=await page.evaluate(()=>({
  actions:document.querySelector('#selectionActions')?.textContent||'',
  postureOptions:[...document.querySelectorAll('[data-operation-field="postureKind"] option')].map(option=>option.value).filter(Boolean)
}));
assert.match(snapshot.actions,/解除目前的家具／座位綁定/,'bound resident move must explicitly warn about detaching the binding');
assert.deepEqual(snapshot.postureOptions,['standing','lying','kneeling','prone']);
await page.selectOption('[data-operation-field="postureKind"]','prone');
await page.click('[data-cell="8,4"]');
snapshot=await page.evaluate(()=>window.SimWorldEditor.getDocument().residents.zhen.initial);
assert.deepEqual(snapshot.placement,{mode:'exact',node:{x:8,y:4,z:0}});
assert.deepEqual(snapshot.posture,{kind:'prone'},'bound → free move must detach slot/furniture refs atomically while preserving selected free posture');

await page.click('[data-scene-type="furniture"][data-scene-id="diningTable"]');
await page.click('[data-editor-action="delete-furniture"]');
snapshot=await page.evaluate(()=>({session:window.SimWorldEditor.getSession(),document:window.SimWorldEditor.getDocument(),actions:document.querySelector('#selectionActions')?.textContent||''}));
assert.ok(snapshot.document.furniture.diningTable,'referenced Furniture delete must be rejected');
assert.equal(snapshot.session.pendingOperation?.kind,'resolve-delete-contents','Furniture with Objects must ask what happens to them');
assert.ok(snapshot.session.pendingOperation.contents.some(item=>item.id==='legacyResourceMealTray'));
assert.match(snapshot.actions,/物品留在原位置/);
assert.match(snapshot.actions,/物品一起刪除/);
await page.click('[data-editor-action="cancel-operation"]');
assert.ok(await page.evaluate(()=>window.SimWorldEditor.getDocument().furniture.diningTable),'cancel keeps the Furniture');

await page.click('[data-entity-type="resident"][data-entity-id="orange"]');
snapshot=await page.evaluate(()=>({session:window.SimWorldEditor.getSession(),selectionText:document.querySelector('#selectionSummary')?.textContent||''}));
assert.deepEqual(snapshot.session.selection,{kind:'entity',type:'resident',id:'orange'},'map marker selection must share the scene-list selection owner');
assert.match(snapshot.selectionText,/橘子/);
await page.click('[data-editor-action="move-resident"]');
snapshot=await page.evaluate(()=>({
  postureOptions:[...document.querySelectorAll('[data-operation-field="postureKind"] option')].map(option=>option.value).filter(Boolean)
}));
assert.deepEqual(snapshot.postureOptions,['standing','lying'],'Cat free move must not inherit Human kneel/prone locomotion postures');
await page.click('[data-editor-action="cancel-operation"]');

await page.click('[data-tool="select"]');
await page.locator('[data-cell="3,4"]').click({position:{x:2,y:2}});
snapshot=await page.evaluate(()=>window.SimWorldEditor.getSession());
assert.deepEqual(snapshot.selection,{kind:'cell',x:3,y:4,z:0},'an occupied Cell must remain selectable from its exposed Cell surface for boundary editing');
await page.click('[data-editor-action="set-boundary"][data-boundary-id="v:4,4"][data-boundary-kind="opening"]');
snapshot=await page.evaluate(()=>({session:window.SimWorldEditor.getSession(),document:window.SimWorldEditor.getDocument(),topology:window.SimWorldEditor.getDerivedTopology()}));
assert.equal(snapshot.document.map.layers.find(layer=>layer.z===0).boundaries['v:4,4'].kind,'opening','Editor must author an opening on the selected Cell edge');
assert.equal(snapshot.document.map.layers.find(layer=>layer.z===0).cells['3,4'].terrain,'floor','boundary editing must not rewrite Cell terrain');
assert.ok(snapshot.topology.cells['3,4'].adjacent.includes('4,4'),'authored opening edge must remain connected');
assert.equal(snapshot.session.validation.ok,true);

await page.click('[data-scene-type="door"][data-scene-id="frontDoor"]');
await page.click('[data-editor-action="toggle-door-state"]');
snapshot=await page.evaluate(()=>({session:window.SimWorldEditor.getSession(),document:window.SimWorldEditor.getDocument()}));
assert.equal(snapshot.document.doors.frontDoor.state,'closed','Door state must edit independently from Furniture and opening truth');
assert.equal(snapshot.session.validation.ok,true);
await page.click('[data-editor-action="toggle-door-state"]');
snapshot=await page.evaluate(()=>({session:window.SimWorldEditor.getSession(),document:window.SimWorldEditor.getDocument()}));
assert.equal(snapshot.document.doors.frontDoor.state,'open','Door can reopen without changing the opening boundary');

await page.screenshot({path:`${outDir}/desktop-editor.png`,fullPage:true});

await page.setViewportSize({width:390,height:844});
await page.waitForTimeout(100);
const mobile=await page.evaluate(()=>({
  width:innerWidth,
  docWidth:document.documentElement.scrollWidth,
  bodyWidth:document.body.scrollWidth,
  mapScroll:getComputedStyle(document.querySelector('.map-scroll')).overflowX,
  touchTargets:['#testWorld','#layerPrev','.scene-item','[data-tool="floor"]'].map(selector=>{
    const element=document.querySelector(selector),rect=element?.getBoundingClientRect();
    return {selector,height:rect?.height||0};
  }),
  session:window.SimWorldEditor.getSession()
}));
assert.ok(mobile.docWidth<=mobile.width+1,`mobile document overflow: ${mobile.docWidth}>${mobile.width}`);
assert.ok(mobile.bodyWidth<=mobile.width+1,`mobile body overflow: ${mobile.bodyWidth}>${mobile.width}`);
assert.ok(['auto','scroll'].includes(mobile.mapScroll),'map should scroll internally on narrow screens');
for(const target of mobile.touchTargets)assert.ok(target.height>=44,`mobile touch target ${target.selector} must be at least 44px high, got ${target.height}`);
assert.equal(mobile.session.validation.ok,true);
await page.click('[data-tool="select"]');
await page.click('[data-cell="1,1"]');
await page.locator('#selectionSummary [data-selection-diagnostics="space"] > summary').click();
await page.locator('#selectionSummary [data-selection-diagnostics="geometry"] > summary').click();
const mobileExpandedDiagnostics=await page.evaluate(()=>({width:innerWidth,docWidth:document.documentElement.scrollWidth,bodyWidth:document.body.scrollWidth}));
assert.ok(mobileExpandedDiagnostics.docWidth<=mobileExpandedDiagnostics.width+1,`expanded mobile diagnostics overflow: ${mobileExpandedDiagnostics.docWidth}>${mobileExpandedDiagnostics.width}`);
assert.ok(mobileExpandedDiagnostics.bodyWidth<=mobileExpandedDiagnostics.width+1,`expanded mobile diagnostics body overflow: ${mobileExpandedDiagnostics.bodyWidth}>${mobileExpandedDiagnostics.width}`);
await page.fill('[data-cell-material-input]','stone');
await page.click('[data-editor-action="apply-cell-material"]');
snapshot=await page.evaluate(()=>({session:window.SimWorldEditor.getSession(),document:window.SimWorldEditor.getDocument()}));
assert.equal(snapshot.document.map.layers.find(layer=>layer.z===0).cells['1,1'].material,'stone','mobile layout must preserve Cell material editing');
assert.equal(snapshot.session.validation.ok,true);
await page.screenshot({path:`${outDir}/mobile-editor.png`,fullPage:true});

await page.setViewportSize({width:1400,height:820});
await page.waitForTimeout(50);
const previewDocument=await page.evaluate(()=>window.SimWorldEditor.getDocument());
const layeredPreviewDocument=structuredClone(previewDocument);
layeredPreviewDocument.furniture.sofa.orientation='east';
layeredPreviewDocument.doors.frontDoor.state='closed';
layeredPreviewDocument.map.layers.push({z:1,cells:{
  '2,2':{terrain:'floor',material:'wood'},
  '3,2':{terrain:'floor',material:'wood'},
  '2,3':{terrain:'floor',material:'wood'},
  '3,3':{terrain:'floor',material:'wood'}
},boundaries:{}});
layeredPreviewDocument.structures={
  stairA:{id:'stairA',kind:'stair',lower:{x:8,y:4,z:0},upper:{x:2,y:2,z:1},clearanceWidth:.8,clearanceHeight:2}
};
layeredPreviewDocument.residents.orange.initial.placement={mode:'exact',node:{x:2,y:2,z:1}};
layeredPreviewDocument.residents.orange.initial.posture={kind:'standing'};
await page.evaluate(doc=>window.SimWorldEditor.loadDocument(doc),layeredPreviewDocument);
const diagonalPreflight=await page.evaluate(()=>{
  const report=window.SimEditorPreviewBridge.preflight(window.SimWorldEditor.getDocument());
  return {ok:report.ok,orange:report.reachabilityByResident?.orange||null};
});
assert.equal(diagonalPreflight.ok,true);
assert.ok(diagonalPreflight.orange?.reachableKeys.includes('3,3,1'),'canonical Preview preflight must include the legal z=1 diagonal destination for orange default-walk');
let structureEditor=await page.evaluate(()=>({
  scene:document.querySelectorAll('#sceneList [data-scene-type="structure"][data-scene-id="stairA"]').length,
  lower:document.querySelectorAll('#editorMap [data-entity-type="structure"][data-structure-endpoint="lower"]').length,
  upper:document.querySelectorAll('#editorMap [data-entity-type="structure"][data-structure-endpoint="upper"]').length,
  validation:window.SimWorldEditor.getSession().validation
}));
assert.equal(structureEditor.scene,1,'Scene Inspector must expose the authored stair Structure');
assert.equal(structureEditor.lower,1,'z=0 map must expose the stair lower endpoint');
assert.equal(structureEditor.upper,0,'z=0 map must not overlay the upper endpoint');
assert.equal(structureEditor.validation.ok,true);
await page.selectOption('#layerSelect','1');
await page.waitForTimeout(20);
structureEditor=await page.evaluate(()=>({
  lower:document.querySelectorAll('#editorMap [data-entity-type="structure"][data-structure-endpoint="lower"]').length,
  upper:document.querySelectorAll('#editorMap [data-entity-type="structure"][data-structure-endpoint="upper"]').length
}));
assert.equal(structureEditor.lower,0);
assert.equal(structureEditor.upper,1,'z=1 map must expose the stair upper endpoint');
await page.selectOption('#layerSelect','0');
const previewFingerprint=await page.evaluate(()=>window.SimWorldEditor.semanticFingerprint());
await Promise.all([
  page.waitForURL('**/index.html?preview=editor'),
  page.click('#testWorld')
]);
await page.waitForFunction(()=>window.SimEngine?.getState&&window.SimEditorPreviewBridge?.getActivePreview);
let runtimePreview=await page.evaluate(()=>{
  const state=window.SimEngine.getState();
  const active=window.SimEditorPreviewBridge.getActivePreview();
  const topology=window.SimWorldAuthoring.deriveHorizontalTopology(active.authoring,{z:0});
  return {
    previewMode:window.SimEngine.PREVIEW_MODE,
    previewFingerprint:window.SimEngine.PREVIEW_FINGERPRINT,
    activeFingerprint:active.fingerprint,
    bannerHidden:document.querySelector('#editorPreviewBanner')?.hidden,
    bannerText:document.querySelector('#editorPreviewBanner')?.textContent||'',
    chair:state.furniture.chairNW.footprint,
    sofa:{orientation:active.authoring.furniture.sofa.orientation,footprint:state.furniture.sofa.footprint},
    legacyResourceBasket:{position:{x:state.objects.legacyResourceBasket.position.x,y:state.objects.legacyResourceBasket.position.y},supportId:state.objects.legacyResourceBasket.supportId||null,spaceId:state.objects.legacyResourceBasket.position.spaceId||null,surfaceId:state.objects.legacyResourceBasket.position.surfaceId||null},
    zhen:{x:state.agents.zhen.position.x,y:state.agents.zhen.position.y,z:window.SimSpatial.zOf(state.agents.zhen.position)},
    orange:{x:state.agents.orange.position.x,y:state.agents.orange.position.y,z:window.SimSpatial.zOf(state.agents.orange.position)},
    zLevels:[...(state.map.zLevels||[])],
    upperTile:state.map.tiles['2,2,1']?{terrain:state.map.tiles['2,2,1'].terrain,z:state.map.tiles['2,2,1'].z}:null,
    ui:{currentZ:window.SimUI?.getCurrentZ?.(),options:[...document.querySelectorAll('#runtimeLayerSelect option')].map(o=>o.value),orangeMarkers:document.querySelectorAll('#map [data-entity="agent:orange"]').length,mapZ:document.querySelector('#map')?.dataset.z||'',boundaryEdges:document.querySelectorAll('#map .runtime-boundary-edge').length,wallEdges:document.querySelectorAll('#map .runtime-boundary-wall').length,closedDoorEdges:document.querySelectorAll('#map [data-door-id="frontDoor"][data-door-state="closed"]').length,ordinaryOpeningEdges:document.querySelectorAll('#map [data-boundary-id="v:4,4"]').length},
    opening:{kind:state.map.boundaries['0|v:4,4']?.kind||null,derivedAdjacent:topology.cells['3,4'].adjacent.includes('4,4'),runtimeEdgeOpen:window.SimSpatial.edgeStructurallyOpen(state,{x:3,y:4,z:0},{x:4,y:4,z:0})},
    under:{authored:window.SimWorldAuthoring.resolveFurnitureInstance(active.authoring.furniture.diningTable).spatial?.under?.clearance,runtime:state.furniture.diningTable.spatial?.under?.clearance},
    stair:{runtime:state.structures?.stairA||null,edge:window.SimSpatial.structureBetween(state,{x:8,y:4,z:0,surfaceId:'floor'},{x:2,y:2,z:1,surfaceId:'floor'})?.id||null,route:window.SimSpatial.planRoute(state,state.agents.zhen,{x:2,y:2,z:1},{mode:'walk',objective:'pathDistance'}).pathDistance},
    diagonal:{orangeRoute:window.SimSpatial.planRoute(state,state.agents.orange,{x:3,y:3,z:1},{mode:'walk',objective:'pathDistance'}).pathDistance}
  };
});
assert.equal(runtimePreview.previewMode,true);
assert.equal(runtimePreview.previewFingerprint,previewFingerprint);
assert.equal(runtimePreview.activeFingerprint,previewFingerprint);
assert.equal(runtimePreview.bannerHidden,false);
assert.match(runtimePreview.bannerText,/編輯器預覽/);
assert.deepEqual(runtimePreview.chair,[{x:3,y:4}],'Simulator preview must use the Editor furniture position');
assert.equal(runtimePreview.sofa.orientation,'east','Preview handoff must retain canonical Furniture orientation');
assert.deepEqual(runtimePreview.sofa.footprint,[{x:9,y:3},{x:9,y:2}],'Preview runtime must compile the same south-canonical rotated geometry');
assert.deepEqual(runtimePreview.legacyResourceBasket.position,{x:6,y:2},'Simulator preview must use the Editor object position');
assert.equal(runtimePreview.legacyResourceBasket.supportId,'diningTable');
assert.equal(runtimePreview.legacyResourceBasket.surfaceId,'diningTable:surface','runtime may enrich the canonical supported-object position with derived surface identity');
assert.ok(runtimePreview.legacyResourceBasket.spaceId,'runtime may enrich the canonical object position with derived room/space identity');
assert.deepEqual(runtimePreview.zhen,{x:8,y:4,z:0},'Simulator preview must use the Editor z=0 resident position');
assert.deepEqual(runtimePreview.orange,{x:2,y:2,z:1},'Simulator preview must preserve the Editor non-zero resident position');
assert.deepEqual(runtimePreview.zLevels,[0,1]);
assert.deepEqual(runtimePreview.upperTile,{terrain:'floor',z:1},'non-zero authored layer must compile into a distinct runtime tile');
assert.deepEqual(runtimePreview.ui.options,['0','1']);
assert.equal(runtimePreview.ui.currentZ,0);
assert.equal(runtimePreview.ui.mapZ,'0');
assert.equal(runtimePreview.ui.orangeMarkers,0,'z=1 resident must not be overlaid on the z=0 presentation layer');
assert.ok(runtimePreview.ui.boundaryEdges>0,'Simulator Preview must render canonical boundary presentation on the active layer');
assert.ok(runtimePreview.ui.wallEdges>0,'canonical wall boundaries must render as grid-line walls instead of relying on wall terrain tiles');
assert.ok(runtimePreview.ui.closedDoorEdges>0,'Door presentation must read the closed state from runtime state.doors');
assert.equal(runtimePreview.ui.ordinaryOpeningEdges,0,'ordinary opening boundaries must not render a solid wall line');
assert.equal(runtimePreview.opening.kind,'opening');
assert.equal(runtimePreview.opening.derivedAdjacent,true);
assert.equal(runtimePreview.opening.runtimeEdgeOpen,true,'runtime boundary interpretation must match the Editor derived preview');
assert.equal(runtimePreview.under.runtime,runtimePreview.under.authored,'under-clearance geometry must survive the same canonical initializer path');
assert.equal(runtimePreview.stair.runtime?.id,'stairA','Preview must compile authored Structure truth into runtime state');
assert.equal(runtimePreview.stair.edge,'stairA','runtime Spatial must resolve the preview stair edge');
assert.equal(runtimePreview.stair.route,1,'Preview resident at the lower endpoint must route across the authored stair');
assert.ok(Math.abs(runtimePreview.diagonal.orangeRoute-Math.SQRT2)<1e-9,'runtime Preview must accept the same legal diagonal that canonical Initializer preflight reported reachable');

await page.selectOption('#runtimeLayerSelect','1');
await page.waitForTimeout(30);
const upperLayerUi=await page.evaluate(()=>({
  currentZ:window.SimUI.getCurrentZ(),
  mapZ:document.querySelector('#map')?.dataset.z||'',
  orangeMarkers:document.querySelectorAll('#map [data-entity="agent:orange"]').length,
  zhenMarkers:document.querySelectorAll('#map [data-entity="agent:zhen"]').length,
  boundaryEdges:document.querySelectorAll('#map .runtime-boundary-edge').length,
  tile:document.querySelector('#map [data-tile="2,2,1"]')?.dataset.tile||null
}));
assert.deepEqual(upperLayerUi,{currentZ:1,mapZ:'1',orangeMarkers:1,zhenMarkers:0,boundaryEdges:0,tile:'2,2,1'},'runtime layer selector must filter entities and boundary presentation without merging z identities');

await page.click('#reset');
await page.waitForTimeout(30);
runtimePreview=await page.evaluate(()=>({
  chair:window.SimEngine.getState().furniture.chairNW.footprint,
  legacyResourceBasket:{x:window.SimEngine.getState().objects.legacyResourceBasket.position.x,y:window.SimEngine.getState().objects.legacyResourceBasket.position.y,z:window.SimSpatial.zOf(window.SimEngine.getState().objects.legacyResourceBasket.position)},
  zhen:{x:window.SimEngine.getState().agents.zhen.position.x,y:window.SimEngine.getState().agents.zhen.position.y,z:window.SimSpatial.zOf(window.SimEngine.getState().agents.zhen.position)},
  orange:{x:window.SimEngine.getState().agents.orange.position.x,y:window.SimEngine.getState().agents.orange.position.y,z:window.SimSpatial.zOf(window.SimEngine.getState().agents.orange.position)},
  zLevels:[...(window.SimEngine.getState().map.zLevels||[])],
  previewMode:window.SimEngine.PREVIEW_MODE
}));
assert.equal(runtimePreview.previewMode,true);
assert.deepEqual(runtimePreview.chair,[{x:3,y:4}],'preview Reset must rebuild the same authoring snapshot');
assert.deepEqual(runtimePreview.legacyResourceBasket,{x:6,y:2,z:0});
assert.deepEqual(runtimePreview.zhen,{x:8,y:4,z:0});
assert.deepEqual(runtimePreview.orange,{x:2,y:2,z:1});
assert.deepEqual(runtimePreview.zLevels,[0,1]);

const editorReturnHref=await page.locator('#worldEditorLink').getAttribute('href');
assert.equal(editorReturnHref,'editor.html?restore=preview','Editor Preview must expose an explicit restore return path');
await page.click('#worldEditorLink');
await page.waitForFunction(()=>window.SimWorldEditor?.getSession);
const restoredEditor=await page.evaluate(()=>({
  search:location.search,
  fingerprint:window.SimWorldEditor.semanticFingerprint(),
  session:window.SimWorldEditor.getSession(),
  chair:window.SimWorldEditor.getDocument().furniture.chairNW.origin,
  sofaOrientation:window.SimWorldEditor.getDocument().furniture.sofa.orientation,
  zLevels:window.SimWorldEditor.getDocument().map.layers.map(layer=>layer.z),
  message:document.querySelector('#selectionSummary')?.textContent||''
}));
assert.equal(restoredEditor.search,'?restore=preview');
assert.equal(restoredEditor.fingerprint,previewFingerprint,'Preview → Editor return must restore the exact canonical snapshot');
assert.equal(restoredEditor.session.dirty,true,'restored sessionStorage snapshot must remain an unsaved working document');
assert.deepEqual(restoredEditor.chair,{x:3,y:4,z:0},'restored Editor document must retain canonical compact Furniture origin');
assert.equal(restoredEditor.sofaOrientation,'east','Preview → Editor restore must preserve orientation');
assert.deepEqual(restoredEditor.zLevels,[0,1]);

page.once('dialog',dialog=>dialog.accept());
await page.goto('http://127.0.0.1:4173/editor.html',{waitUntil:'networkidle'});
await page.waitForFunction(()=>window.SimWorldEditor?.getSession);
const ordinaryEditor=await page.evaluate(()=>({
  fingerprint:window.SimWorldEditor.semanticFingerprint(),
  dirty:window.SimWorldEditor.getSession().dirty,
  chair:window.SimWorldEditor.getDocument().furniture.chairNW.origin,
  zLevels:window.SimWorldEditor.getDocument().map.layers.map(layer=>layer.z)
}));
assert.notEqual(ordinaryEditor.fingerprint,previewFingerprint,'ordinary Editor load must not consume stale preview storage');
assert.equal(ordinaryEditor.dirty,false);
assert.notDeepEqual(ordinaryEditor.chair,{x:3,y:4,z:0});
assert.deepEqual(ordinaryEditor.zLevels,[0]);

await page.goto('http://127.0.0.1:4173/index.html',{waitUntil:'networkidle'});
await page.waitForFunction(()=>window.SimEngine?.getState);
const normalLoad=await page.evaluate(()=>({
  previewMode:window.SimEngine.PREVIEW_MODE,
  bannerHidden:document.querySelector('#editorPreviewBanner')?.hidden,
  chair:window.SimEngine.getState().furniture.chairNW.footprint,
  zLevels:[...(window.SimEngine.getState().map.zLevels||[])],
  layerOptions:[...document.querySelectorAll('#runtimeLayerSelect option')].map(o=>o.value),
  wallEdges:document.querySelectorAll('#map .runtime-boundary-wall').length,
  openDoorEdges:document.querySelectorAll('#map [data-door-id="frontDoor"][data-door-state="open"]').length,
  closedDoorEdges:document.querySelectorAll('#map [data-door-id="frontDoor"][data-door-state="closed"]').length
}));
assert.equal(normalLoad.previewMode,false,'normal simulator load must ignore a stored Editor preview without the explicit query flag');
assert.equal(normalLoad.bannerHidden,true);
assert.notDeepEqual(normalLoad.chair,[{x:3,y:4}],'normal simulator load must still use DEFAULT_WORLD_AUTHORING');
assert.deepEqual(normalLoad.zLevels,[0]);
assert.deepEqual(normalLoad.layerOptions,['0']);
assert.ok(normalLoad.wallEdges>0,'normal Simulator load must render canonical wall boundaries');
assert.ok(normalLoad.openDoorEdges>0,'normal Simulator load must render the default open Door from state.doors');
assert.equal(normalLoad.closedDoorEdges,0);

assert.deepEqual(consoleErrors,[],`console errors: ${consoleErrors.join(' | ')}`);
assert.deepEqual(pageErrors,[],`page errors: ${pageErrors.join(' | ')}`);
await browser.close();
console.log('browser world authoring editor QA: ok');