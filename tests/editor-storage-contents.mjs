import assert from 'node:assert/strict';
import {loadProductionBefore,loadScriptsInThisContext} from './helpers/production-loader.mjs';

globalThis.window=globalThis;
loadProductionBefore('src/ui/core.js');
loadScriptsInThisContext(['src/editor-authoring-mutations.js','src/editor-ordinary-object-authoring.js','src/editor-container-source-authoring.js']);
const A=SimWorldAuthoring,M=SimEditorAuthoringMutations,W=SimWorld,I=SimIngredient,V=SimValidator,E=SimEngine;
const base=A.cloneAuthoring(A.DEFAULT_WORLD_AUTHORING),fp=A.semanticFingerprint(base);
const ok=result=>{assert.equal(result.ok,true,JSON.stringify(result.issues));assert.equal(A.validateAuthoring(result.candidate).ok,true);return result.candidate;};
const at=(x,y)=>({x,y,z:0});
let runtimeDoc=base;
E.configureResetStateSource('editor-storage-contents',seed=>W.createInitialStateFromAuthoring(runtimeDoc,seed));
const runtimeClean=doc=>{runtimeDoc=doc;E.reset(11);assert.deepEqual(V.validateState(E.getState()).issues,[]);};

// Move in: a cell with storage always asks, then puts the Object inside.
const asked=M.moveObject(base,{entityType:'object',entityId:'bookA',target:at(14,2)});
assert.equal(asked.issues[0].code,'support_choice_required');
assert.deepEqual(asked.meta.containers,[{id:'pantryA',name:asked.meta.containers[0].name,available:true,reason:null}]);
const stored=ok(M.moveObject(base,{entityType:'object',entityId:'bookA',target:at(14,2),supportChoice:{kind:'container',containerId:'pantryA'}}));
assert.equal(stored.entities.objects.bookA.containedBy,'pantryA');
assert.equal(stored.entities.objects.bookA.position,undefined);assert.equal(stored.entities.objects.bookA.supportId,undefined);
runtimeClean(stored);
// Into a movable basket, and back out to the Floor.
const basketAt=base.entities.objects.basketA.position;
const packed=ok(M.moveObject(stored,{entityType:'object',entityId:'bookA',target:basketAt,supportChoice:{kind:'container',containerId:'basketA'}}));
assert.equal(packed.entities.objects.bookA.containedBy,'basketA');
assert.deepEqual(M.listOwnedObjects(packed,'basketA').map(x=>[x.id,x.relation]),[['bookA','containedBy']]);
const out=ok(M.moveObject(packed,{entityType:'object',entityId:'bookA',target:at(5,7)}));
assert.equal(out.entities.objects.bookA.containedBy,undefined);assert.equal(out.entities.objects.bookA.position.x,5);

// Not enough room is named, and refused even when asked for directly.
const big=A.cloneAuthoring(base);big.entities.objects.bookA.physicalVolumeCubicMeters=5;
assert.deepEqual(M.moveObject(big,{entityType:'object',entityId:'bookA',target:at(14,2)}).meta.containers[0].reason,'剩餘空間不足');
const refused=M.moveObject(big,{entityType:'object',entityId:'bookA',target:at(14,2),supportChoice:{kind:'container',containerId:'pantryA'}});
assert.equal(refused.issues[0].code,'container_choice_unavailable');assert.match(refused.issues[0].message,/剩餘空間不足/);
assert.equal(M.moveObject(base,{entityType:'object',entityId:'bookA',target:at(5,7),supportChoice:{kind:'container',containerId:'pantryA'}}).ok,false,'The storage must be at the clicked cell');
// Cups can hold things, so they never go inside; the Editor is told why.
const cup=M.moveObject(base,{entityType:'object',entityId:'cupA',target:at(14,2)});
assert.equal(cup.ok,true);assert.equal(cup.meta.nestingUnsupported,true);assert.equal(cup.candidate.entities.objects.cupA.containedBy,undefined);

// Furniture nothing sits in or on is deletable even when assignments point at it.
const noRack=M.deleteFurniture(base,{furnitureId:'dishRackA'});ok(noRack);
assert.equal(noRack.meta.removedStorageAssignments,2);
assert.deepEqual(noRack.candidate.objectStorageAssignments.map(x=>x.id),['storage:bookA','storage:ingredients']);
assert.deepEqual(noRack.candidate.residents.zhou.initial.knownObjectStorageAssignmentIds,['storage:bookA','storage:ingredients']);
runtimeClean(noRack.candidate);

// Furniture with contents asks first.
const blocked=M.deleteFurniture(stored,{furnitureId:'pantryA'});
assert.equal(blocked.issues[0].code,'furniture_delete_blocked');
assert.deepEqual(blocked.meta.contentsChoice.map(x=>x.id),['bookA']);
const released=ok(M.deleteFurniture(stored,{furnitureId:'pantryA',contents:'release'}));
assert.equal(released.furniture.pantryA,undefined);assert.equal(released.entities.objects.bookA.containedBy,undefined);
assert.deepEqual([released.entities.objects.bookA.position.x,released.entities.objects.bookA.position.y],[14,2]);
runtimeClean(released);
const cleared=ok(M.deleteFurniture(stored,{furnitureId:'pantryA',contents:'delete'}));
assert.equal(cleared.entities.objects.bookA,undefined);runtimeClean(cleared);
// Things on top count too, and deleting them takes their own contents along.
const loaded=A.cloneAuthoring(base);
loaded.entities.objects.meatOnPlate=I.createIngredientObject({id:'meatOnPlate',typeId:'A',containedBy:'basketSmallA'});
Object.assign(loaded.entities.objects.basketSmallA,{position:at(9,2),supportId:'dishRackA'});
const kept=ok(M.deleteFurniture(loaded,{furnitureId:'dishRackA',contents:'release'}));
assert.equal(kept.entities.objects.basketSmallA.supportId,undefined);assert.equal(kept.entities.objects.meatOnPlate.containedBy,'basketSmallA');
const gone=ok(M.deleteFurniture(loaded,{furnitureId:'dishRackA',contents:'delete'}));
assert.equal(gone.entities.objects.basketSmallA,undefined);assert.equal(gone.entities.objects.meatOnPlate,undefined);
// Resident places are never dropped silently.
const slept=A.cloneAuthoring(base),slot=A.resolveFurnitureInstance(base.furniture.bed).slots[0].id;
slept.residents.zhen.initial.placement={mode:'anchor',anchor:{kind:'furnitureSlot',id:slot}};
const occupied=M.deleteFurniture(slept,{furnitureId:'bed',contents:'delete'});
assert.equal(occupied.ok,false);

// A container Object follows the same rule.
const ask=M.deleteOrdinaryObject(packed,{objectId:'basketA'});
assert.equal(ask.issues[0].code,'object_contents_choice_required');assert.deepEqual(ask.meta.contentsChoice.map(x=>x.id),['bookA']);
const spilled=ok(M.deleteOrdinaryObject(packed,{objectId:'basketA',contents:'release'}));
assert.deepEqual([spilled.entities.objects.bookA.position.x,spilled.entities.objects.bookA.position.y],[basketAt.x,basketAt.y]);
assert.equal(ok(M.deleteOrdinaryObject(packed,{objectId:'basketA',contents:'delete'})).entities.objects.bookA,undefined);
assert.equal(A.semanticFingerprint(base),fp,'No mutation may touch its input');
console.log('Editor storage contents regression passed');
