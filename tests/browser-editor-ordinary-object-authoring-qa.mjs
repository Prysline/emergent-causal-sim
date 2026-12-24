import fs from 'node:fs';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const outDir='artifacts/browser-editor-ordinary-object-authoring-qa';
fs.mkdirSync(outDir,{recursive:true});
const browser=await chromium.launch({headless:true});
const page=await browser.newPage({viewport:{width:1400,height:900}});
const consoleErrors=[],pageErrors=[];
page.on('console',message=>{if(message.type()==='error')consoleErrors.push(message.text());});
page.on('pageerror',error=>pageErrors.push(String(error)));

await page.goto('http://127.0.0.1:4173/editor.html',{waitUntil:'networkidle'});
await page.waitForFunction(()=>window.SimWorldEditor?.getSession&&window.SimEditorOrdinaryObjectAuthoring?.VERSION);
assert.equal(await page.evaluate(()=>window.SimEditorOrdinaryObjectAuthoring.VERSION),'editor-ordinary-object-authoring-v5');

const sidebarIa=await page.evaluate(()=>{
  const scene=document.querySelector('[data-sidebar-section="scene"]');
  const add=document.querySelector('[data-sidebar-section="add"]');
  const sceneList=document.getElementById('sceneList');
  const furnitureCatalog=document.getElementById('furnitureCatalog');
  const ordinaryCatalog=document.getElementById('ordinaryObjectCatalog');
  return {
    nav:[...document.querySelectorAll('[data-sidebar-jump]')].map(node=>node.textContent?.trim()),
    sceneHeading:scene?.querySelector('.sidebar-browser-heading')?.innerText||'',
    addHeading:add?.querySelector('.sidebar-browser-heading')?.innerText||'',
    sceneBeforeAdd:!!(scene&&add&&(scene.compareDocumentPosition(add)&Node.DOCUMENT_POSITION_FOLLOWING)),
    sceneOwnsSceneList:!!scene?.contains(sceneList),
    sceneOwnsFurnitureCatalog:!!scene?.contains(furnitureCatalog),
    sceneOwnsOrdinaryCatalog:!!scene?.contains(ordinaryCatalog),
    addOwnsSceneList:!!add?.contains(sceneList),
    addOwnsFurnitureCatalog:!!add?.contains(furnitureCatalog),
    addOwnsOrdinaryCatalog:!!add?.contains(ordinaryCatalog)
  };
});
assert.deepEqual(sidebarIa.nav,['場景','新增'],'Sidebar must expose the Scene / Add mental models explicitly');
assert.match(sidebarIa.sceneHeading,/場景/);
assert.match(sidebarIa.sceneHeading,/已存在的實例/);
assert.match(sidebarIa.addHeading,/新增/);
assert.match(sidebarIa.addHeading,/可加入的定義／範本/);
assert.equal(sidebarIa.sceneBeforeAdd,true,'Scene instances should be presented before Add definitions/templates');
assert.equal(sidebarIa.sceneOwnsSceneList,true,'Scene pane must own the current canonical instance list');
assert.equal(sidebarIa.sceneOwnsFurnitureCatalog,false,'Scene pane must not own Furniture definitions');
assert.equal(sidebarIa.sceneOwnsOrdinaryCatalog,false,'Scene pane must not own ordinary-object templates');
assert.equal(sidebarIa.addOwnsSceneList,false,'Add pane must not own current scene instances');
assert.equal(sidebarIa.addOwnsFurnitureCatalog,true,'Add pane must project the canonical Furniture Catalog');
assert.equal(sidebarIa.addOwnsOrdinaryCatalog,true,'Add pane must project the ordinary-object template seam');
assert.equal(await page.locator('#ordinaryObjectCatalog [data-object-template-id="readable-book"]').count(),1,'ordinary object palette must expose the readable-book template');
assert.equal(await page.locator('#ordinaryObjectCatalog [data-object-template-id="physical-basket"]').count(),1,'physical ordinary basket must be an Editor template');

await page.evaluate(()=>{
  const doc=window.SimWorldEditor.getDocument();
  doc.entities.objects={};
  // Assignments that name one of the removed Objects go with them.
  doc.objectStorageAssignments=doc.objectStorageAssignments.filter(item=>item.objectId===undefined);
  for(const resident of Object.values(doc.residents))if(resident.initial.knownObjectStorageAssignmentIds)resident.initial.knownObjectStorageAssignmentIds=resident.initial.knownObjectStorageAssignmentIds.filter(id=>doc.objectStorageAssignments.some(item=>item.id===id));
  window.SimWorldEditor.loadDocument(doc);
});
await page.waitForFunction(()=>document.querySelectorAll('[data-entity-type="object"]')?.length===0&&document.querySelectorAll('[data-scene-type="object"]')?.length===0);
assert.equal((await page.evaluate(()=>window.SimWorldEditor.getSession())).dirty,false,'test document load must establish a clean editor baseline');

await page.click('#ordinaryObjectCatalog [data-object-template-id="readable-book"]');
assert.match(await page.locator('#ordinaryObjectOperation').textContent(),/地圖/);
await page.click('[data-cell="11,5"]');
await page.waitForSelector('[data-ordinary-support-kind="furniture"][data-ordinary-support-id="diningTable"]');
assert.match(await page.locator('#ordinaryObjectOperation').textContent(),/地面|家具/,'support-bearing placement must require an explicit support choice');
await page.click('[data-ordinary-support-kind="furniture"][data-ordinary-support-id="diningTable"]');
await page.waitForFunction(()=>!!window.SimWorldEditor.getDocument().entities?.objects?.['readable-book-1']);

let snapshot=await page.evaluate(()=>{
  const doc=window.SimWorldEditor.getDocument();
  const object=doc.entities.objects['readable-book-1'];
  const runtime=window.SimWorldInitializer.createInitialState(doc,{seed:20261009});
  const serialized=window.SimWorldAuthoring.serializeAuthoring(doc);
  const parsed=window.SimWorldAuthoring.parseAuthoringJSON(serialized);
  return {
    object,
    roundTrip:parsed.entities.objects['readable-book-1'],
    runtimeObject:runtime.objects?.['readable-book-1']||null,
    dirty:window.SimWorldEditor.getSession().dirty,
    validation:window.SimWorldEditor.getSession().validation,
    markerCount:document.querySelectorAll('[data-entity-type="object"][data-entity-id="readable-book-1"]').length,
    sceneCount:document.querySelectorAll('[data-scene-type="object"][data-scene-id="readable-book-1"]').length,
    sceneOwnsCreated:document.querySelector('[data-sidebar-section="scene"]')?.contains(document.querySelector('[data-scene-type="object"][data-scene-id="readable-book-1"]'))===true,
    inspector:document.querySelector('#selectionSummary')?.innerText||''
  };
});
assert.equal(snapshot.object.supportId,'diningTable');
assert.deepEqual(snapshot.object.position,{x:11,y:5,z:0});
assert.deepEqual(snapshot.roundTrip,snapshot.object,'export/import serialization must retain canonical ordinary object fields');
assert.ok(snapshot.runtimeObject,'the same authored object must compile into Preview/runtime canonical state');
assert.equal(snapshot.dirty,true);
assert.equal(snapshot.validation.ok,true);
assert.equal(snapshot.markerCount,1,'created ordinary object must be visible on the Editor map');
assert.equal(snapshot.sceneCount,1,'created ordinary object must be visible in the Editor scene list');
assert.equal(snapshot.sceneOwnsCreated,true,'created template instances must appear under Scene rather than remain under Add');
assert.match(snapshot.inspector,/物件/);
assert.match(snapshot.inspector,/diningTable/);

await page.click('[data-editor-action="move-object"]');
await page.click('[data-cell="2,4"]');
await page.waitForFunction(()=>window.SimWorldEditor.getDocument().entities.objects['readable-book-1']?.position?.x===2);
snapshot=await page.evaluate(()=>({
  object:window.SimWorldEditor.getDocument().entities.objects['readable-book-1'],
  validation:window.SimWorldEditor.getSession().validation
}));
assert.deepEqual(snapshot.object.position,{x:2,y:4,z:0});
assert.equal(snapshot.object.supportId,undefined,'floor placement must remove the furniture support relation');
assert.equal(snapshot.validation.ok,true);

await page.click('[data-editor-action="move-object"]');
await page.click('[data-cell="11,5"]');
await page.waitForSelector('[data-editor-action="resolve-support"][data-support-kind="furniture"][data-support-id="diningTable"]');
await page.click('[data-editor-action="resolve-support"][data-support-kind="furniture"][data-support-id="diningTable"]');
await page.waitForFunction(()=>window.SimWorldEditor.getDocument().entities.objects['readable-book-1']?.supportId==='diningTable');

const invalid=await page.evaluate(()=>window.SimEditorOrdinaryObjectAuthoring.createOrdinaryObjectFromTemplate(window.SimWorldEditor.getDocument(),{
  templateId:'not-a-template',target:{x:2,y:4,z:0},supportChoice:{kind:'floor'}
}));
assert.equal(invalid.ok,false);
assert.equal(invalid.issues[0].code,'ordinary_object_template_unknown');

await page.click('[data-editor-action="delete-object"]');
await page.waitForFunction(()=>!window.SimWorldEditor.getDocument().entities.objects['readable-book-1']);
snapshot=await page.evaluate(()=>({
  exists:!!window.SimWorldEditor.getDocument().entities.objects['readable-book-1'],
  markerCount:document.querySelectorAll('[data-entity-type="object"][data-entity-id="readable-book-1"]').length,
  sceneCount:document.querySelectorAll('[data-scene-type="object"][data-scene-id="readable-book-1"]').length,
  validation:window.SimWorldEditor.getSession().validation
}));
assert.equal(snapshot.exists,false);
assert.equal(snapshot.markerCount,0);
assert.equal(snapshot.sceneCount,0);
assert.equal(snapshot.validation.ok,true,'remove must leave the canonical authored document valid');

await page.evaluate(()=>{
  const doc=window.SimWorldEditor.getDocument();
  doc.furniture.bookshelfA={id:'bookshelfA',definitionId:'bookshelf-basic',origin:{x:2,y:4,z:0},orientation:'south'};
  doc.entities.objects.containedBook={id:'containedBook',name:'收納測試書',icon:'📘',portable:true,placementFootprint:{width:.22,depth:.30},handling:{carryGeometry:{width:.22,height:.04,length:.30},handsRequired:1,massKg:.5},physicalVolumeCubicMeters:.00264,affordances:['read'],interactions:{read:{mode:'supportReach'}},containedBy:'bookshelfA'};
  window.SimWorldEditor.loadDocument(doc);
});
await page.waitForSelector('[data-scene-type="object"][data-scene-id="containedBook"]');
await page.click('[data-scene-type="object"][data-scene-id="containedBook"]');
const containedSnapshot=await page.evaluate(()=>({
  object:window.SimWorldEditor.getDocument().entities.objects.containedBook,
  validation:window.SimWorldEditor.getSession().validation,
  markerCount:document.querySelectorAll('[data-entity-type="object"][data-entity-id="containedBook"]').length,
  sceneCount:document.querySelectorAll('[data-scene-type="object"][data-scene-id="containedBook"]').length,
  inspector:document.querySelector('#selectionSummary')?.innerText||''
}));
assert.equal(containedSnapshot.object.position,undefined);
assert.equal(containedSnapshot.object.containedBy,'bookshelfA');
assert.equal(containedSnapshot.validation.ok,true);
assert.equal(containedSnapshot.markerCount,0,'contained Object must not have an independent Editor map marker');
assert.equal(containedSnapshot.sceneCount,1,'contained Object must remain discoverable in the Scene list');
assert.match(containedSnapshot.inspector,/收納於/);
assert.match(containedSnapshot.inspector,/bookshelfA/);

// Move out of, and back into, storage; then delete the storage with its contents kept.
await page.click('[data-editor-action="move-object"]');
await page.click('[data-cell="5,7"]');
assert.equal(await page.evaluate(()=>window.SimWorldEditor.getDocument().entities.objects.containedBook.containedBy),undefined);
const shelfCell=await page.evaluate(()=>{const f=window.SimWorldAuthoring.resolveFurnitureInstance(window.SimWorldEditor.getDocument().furniture.bookshelfA).footprint[0];return `${f.x},${f.y}`;});
await page.click('[data-editor-action="move-object"]');
await page.click(`[data-cell="${shelfCell}"]`);
await page.click('[data-editor-action="resolve-support"][data-support-kind="container"][data-support-id="bookshelfA"]');
assert.equal(await page.evaluate(()=>window.SimWorldEditor.getDocument().entities.objects.containedBook.containedBy),'bookshelfA');
await page.click('[data-scene-type="furniture"][data-scene-id="bookshelfA"]');
await page.waitForSelector('[data-editor-action="select-owned-object"][data-object-id="containedBook"]');
await page.click('[data-editor-action="delete-furniture"]');
await page.click('[data-editor-action="resolve-delete-contents"][data-contents-choice="release"]');
const emptied=await page.evaluate(()=>({document:window.SimWorldEditor.getDocument(),validation:window.SimWorldEditor.getSession().validation}));
assert.equal(emptied.document.furniture.bookshelfA,undefined);
assert.equal(emptied.document.entities.objects.containedBook.containedBy,undefined);
assert.equal(emptied.validation.ok,true);

await page.screenshot({path:`${outDir}/ordinary-object-authoring.png`,fullPage:true});
assert.deepEqual(consoleErrors,[],'Editor ordinary-object flow must not emit console errors');
assert.deepEqual(pageErrors,[],'Editor ordinary-object flow must not emit page errors');
await browser.close();
console.log('browser ordinary object authoring QA passed');