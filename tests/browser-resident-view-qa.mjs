import fs from 'node:fs';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const outDir='artifacts/browser-resident-view-qa';
fs.mkdirSync(outDir,{recursive:true});
const browser=await chromium.launch({headless:true});
const page=await browser.newPage({viewport:{width:1440,height:1000}});
const consoleErrors=[],pageErrors=[];
page.on('console',msg=>{if(msg.type()==='error')consoleErrors.push(msg.text());});
page.on('pageerror',err=>pageErrors.push(String(err)));

async function openStory(){
  await page.goto('http://127.0.0.1:4173/?scenario=talk-no-response',{waitUntil:'networkidle'});
  await page.waitForFunction(()=>window.SimRelease?.VERSION&&window.SimEngine?.UI_RESIDENT_VIEW_VERSION===window.SimRelease.VERSION&&window.SimEngine?.UI_ENTITY_READABLE_VERSION===window.SimRelease.VERSION&&window.SimEngine?.UI_RELATIONSHIP_VERSION===window.SimRelease.VERSION&&window.SimEngine?.UI_PHYSICAL_VERSION===window.SimRelease.VERSION&&window.SimEngine?.UI_LOCOMOTION_VERSION===window.SimRelease.VERSION);
  for(let i=0;i<8;i++){
    const ready=await page.evaluate(()=>window.SimEngine.getState().agents.zhou.episodicMemories.some(m=>m.episodeKind==='privateSocialOutcome'));
    if(ready)break;
    await page.click('#step');
  }
  await page.evaluate(()=>document.querySelector('[data-entity="agent:zhou"]')?.click());
  await page.waitForSelector('[data-v1140-resident-root]');
  await page.waitForFunction(()=>document.querySelector('[data-v1150-relationship-readable]'));
  await page.waitForFunction(()=>document.querySelector('[data-v1160-physical-debug]'));
}
async function snapshot(){
  return page.evaluate(()=>{
    const E=window.SimEngine,st=E.getState(),root=document.querySelector('[data-v1140-resident-root]'),resident=root?.querySelector('[data-v1140-resident-view]'),debug=root?.querySelector('[data-v1140-debug-view]');
    const activeMode=root?.querySelector('[data-v1140-mode].active')?.dataset.v1140Mode??null;
    const activeTab=root?.querySelector('[data-v1140-tab].active')?.dataset.v1140Tab??null;
    return {
      releaseVersion:window.SimRelease.VERSION,version:st.version,uiVersion:E.UI_RESIDENT_VIEW_VERSION,entityUiVersion:E.UI_ENTITY_READABLE_VERSION,relationshipUiVersion:E.UI_RELATIONSHIP_VERSION,physicalUiVersion:E.UI_PHYSICAL_VERSION,locomotionUiVersion:E.UI_LOCOMOTION_VERSION,
      activeMode,activeTab,
      residentVisible:!!resident&&!resident.hidden&&!!resident.getClientRects().length,
      debugVisible:!!debug&&!debug.hidden&&!!debug.getClientRects().length,
      residentText:resident?.innerText??'',debugText:debug?.innerText??'',spatialText:document.querySelector('.spatial-observability-section')?.innerText??'',
      recentRows:[...(resident?.querySelectorAll('.resident-life-event')||[])].map(row=>{const ref=row.dataset.entity||'',eventId=ref.startsWith('event:')?ref.slice(6):null,source=eventId?st.causes?.[eventId]:null;return {eventId,text:row.innerText,badges:[...row.querySelectorAll('.resident-private-badge')].map(b=>b.textContent?.trim()||''),visibility:source?.data?.visibility||'public',owner:source?.data?.owner||null};}),
      validator:window.SimValidator.validateState(st),
      affectLabels:{neutral:E.residentAffectLabel({valence:0,activation:0,frustration:0}),frustrated:E.residentAffectLabel({valence:-.1,activation:.2,frustration:.6})},
      releaseLabel:document.getElementById('releaseLabel')?.textContent?.trim()??'',
      width:innerWidth,docWidth:document.documentElement.scrollWidth,bodyWidth:document.body.scrollWidth,
      inspectorActive:document.querySelector('[data-view="inspector"]')?.classList.contains('mobile-active')??false,
      navActive:document.querySelector('.mobile-nav [data-tab="inspector"]')?.classList.contains('active')??false,
      inspectorDecorators:window.SimUI?.listInspectorDecorators?.()??[]
    };
  });
}
async function selectEntity(type,id){
  await page.evaluate(({type,id})=>{
    const selector=`[data-entity="${type}:${id}"]`;
    let node=document.querySelector(selector),temporary=false;
    if(!node){
      node=document.createElement('button');node.dataset.entity=`${type}:${id}`;node.hidden=true;document.body.appendChild(node);temporary=true;
    }
    node.click();
    if(temporary)node.remove();
  },{type,id});
  await page.waitForFunction(({type,id})=>{const selected=window.SimUI?.getInspectorSelection?.();return selected?.type===type&&selected?.id===id;},{type,id});
  await page.waitForSelector('[data-v1141-entity-root]');
}
async function entitySnapshot(){
  return page.evaluate(()=>{
    const E=window.SimEngine,st=E.getState(),root=document.querySelector('[data-v1141-entity-root]'),readable=root?.querySelector('[data-v1141-entity-readable]'),debug=root?.querySelector('[data-v1141-entity-debug]');
    return {
      version:st.version,uiVersion:E.UI_ENTITY_READABLE_VERSION,
      activeMode:root?.querySelector('[data-v1141-entity-mode].active')?.dataset.v1141EntityMode??null,
      readableVisible:!!readable&&!readable.hidden&&!!readable.getClientRects().length,
      debugVisible:!!debug&&!debug.hidden&&!!debug.getClientRects().length,
      readableText:readable?.innerText??'',debugText:debug?.innerText??'',
      validator:window.SimValidator.validateState(st),
      width:innerWidth,docWidth:document.documentElement.scrollWidth,bodyWidth:document.body.scrollWidth,
      inspectorActive:document.querySelector('[data-view="inspector"]')?.classList.contains('mobile-active')??false,
      navActive:document.querySelector('.mobile-nav [data-tab="inspector"]')?.classList.contains('active')??false
    };
  });
}

await openStory();
const postureProjection=await page.evaluate(()=>{
  const UI=window.SimUI,st=window.SimEngine.getState(),a=st.agents.zhou,original=structuredClone(a.posture);
  const project=kind=>{
    a.posture=kind===null?{}:{kind,slotId:null,furnitureId:null};
    UI.setCurrentZ(UI.getCurrentZ());
    return {
      actionLocation:document.querySelector('.action-card.agent-zhou .action-location')?.textContent||'',
      debugText:document.querySelector('[data-v1140-debug-view]')?.textContent||'',
      residentText:document.querySelector('[data-v1140-resident-view]')?.textContent||''
    };
  };
  const prone=project('prone'),kneeling=project('kneeling'),unknown=project('hovering'),missing=project(null);
  a.posture=original;UI.setCurrentZ(UI.getCurrentZ());
  return {prone,kneeling,unknown,missing};
});
for(const text of Object.values(postureProjection.prone))assert.match(text,/俯臥/,'prone posture must agree across Action, Resident and Debug projections');
for(const text of Object.values(postureProjection.kneeling))assert.match(text,/跪姿/,'kneeling posture must agree across Action, Resident and Debug projections');
for(const text of Object.values(postureProjection.unknown))assert.match(text,/未知姿勢/,'unknown posture must use a conservative projection instead of standing');
for(const text of Object.values(postureProjection.missing))assert.match(text,/姿勢未記錄/,'missing posture must not be invented as standing');

const placeProjection=await page.evaluate(()=>{
  const E=window.SimEngine,SP=window.SimSpatial,UI=window.SimUI,st=E.getState(),a=st.agents.zhen;
  const original={position:structuredClone(a.position),posture:structuredClone(a.posture)};
  a.position={...SP.normalizeNode(st,st.furniture.diningTable.footprint[0],'floor')};a.posture={kind:'standing',slotId:null,furnitureId:null};UI.setCurrentZ(UI.getCurrentZ());
  const standing=document.querySelector('.action-card.agent-zhen .action-location')?.textContent||'';
  const chair=SP.getSlot(st,'chairNE:seat');a.position={...chair.position};a.posture={kind:'sitting',slotId:chair.id,furnitureId:chair.furnitureId};UI.setCurrentZ(UI.getCurrentZ());
  const sitting=document.querySelector('.action-card.agent-zhen .action-location')?.textContent||'';
  a.position=original.position;a.posture=original.posture;UI.setCurrentZ(UI.getCurrentZ());
  return {standing,sitting};
});
assert.match(placeProjection.standing,/餐桌所在格的地面/,'standing coarse-floor projection must use canonical coarse wording');
assert.ok(!placeProjection.standing.includes('餐桌下'),'standing Action Card must not reintroduce under-table wording');
assert.match(placeProjection.sitting,/餐椅 B・座位/,'sitting Action Card must use the precise Slot identity');
assert.ok(!placeProjection.sitting.includes('所在格的地面')&&!placeProjection.sitting.includes('餐椅 B下'),'sitting Action Card must not mix Slot occupancy with coarse floor/under-furniture wording');
let desktop=await snapshot();
assert.equal(desktop.version,desktop.releaseVersion);
assert.equal(desktop.uiVersion,desktop.releaseVersion);
assert.equal(desktop.entityUiVersion,desktop.releaseVersion);
assert.equal(desktop.relationshipUiVersion,desktop.releaseVersion);
assert.equal(desktop.physicalUiVersion,desktop.releaseVersion);
assert.equal(desktop.locomotionUiVersion,desktop.releaseVersion);
assert.equal(desktop.releaseLabel,'v'+desktop.releaseVersion.split('-')[0],'app header must project the short release label from canonical SimRelease.VERSION');
assert.deepEqual(desktop.inspectorDecorators,[
  {id:'spatial.observability',order:100},
  {id:'spatial.environment',order:200},
  {id:'intent.active',order:300},
  {id:'memory.episodic',order:400},
  {id:'appraisal.historical',order:500},
  {id:'affect.current',order:600},
  {id:'memory.retention',order:700},
  {id:'memory.deliberation',order:800},
  {id:'socialOutcome.memory',order:900},
  {id:'residentView.layer',order:1000},
  {id:'relationship.view',order:1025},
  {id:'physical.view',order:1026},
  {id:'locomotion.view',order:1027},
  {id:'standingResponsibility.view',order:1040},
  {id:'entityReadable.layer',order:1050}
],'Inspector presentation ownership must be explicit and deterministically ordered');
assert.equal(desktop.activeMode,'resident','desktop: Agent should open readable Resident View by default');
assert.equal(desktop.residentVisible,true);
assert.equal(desktop.debugVisible,false);
assert.ok(desktop.residentText.includes('老周'));
assert.ok(desktop.residentText.includes('疲勞')&&desktop.residentText.includes('睡意'),'Resident View must keep fatigue and sleepNeed separate');
assert.ok(desktop.residentText.includes('心情'));
assert.ok(desktop.residentText.includes('關係')&&desktop.residentText.includes('阿真'),'Resident overview should expose the long-term Relationship projection');
assert.ok(desktop.residentText.includes('還不太熟'),'a single no-response episode must not overstate relationship certainty');
assert.ok(!desktop.residentText.includes('Affinity'),'player-readable Relationship must not expose raw numeric dimensions');
assert.ok(!desktop.residentText.includes('memoryUtilityDelta'));
assert.ok(!desktop.residentText.includes('goalCongruence'));
assert.ok(!desktop.residentText.includes('Agent・zhou'));
assert.equal(desktop.affectLabels.neutral,'平穩');
assert.equal(desktop.affectLabels.frustrated,'明顯煩躁');
assert.equal(desktop.validator.issueCount,0,`desktop validator: ${desktop.validator.issues.map(x=>x.code).join(', ')}`);
assert.equal(await page.locator('[data-v1140-mode="resident"]').innerText(),'檢視','Agent readable toggle should use the generalized label');

const semanticLayers=await page.evaluate(()=>{
  const E=window.SimEngine,st=E.getState();
  const dest=Object.values(st.objects).find(c=>Object.prototype.hasOwnProperty.call(c.contents||{},'water'))||Object.values(st.objects)[0];
  const destId=dest.id,destName=dest.name;
  const intent=kind=>E.residentIntentLabel({activeIntent:{kind}});
  const explain=(kind,intentKind,{agent={},action={},extraContributors=[]}={})=>{
    const defaultNeeds={hunger:60,thirst:60,fatigue:60,sleepNeed:60,social:60,groomingNeed:60},defaultTraits={social:.5,animalAffinity:.5,alcoholLike:.5,curious:.5};
    const intent={id:`intent:qa-${kind}:66:${intentKind}`,kind:intentKind,createdTick:66,lifecycle:'actionBound',source:{type:'qa',tick:66}};
    const probe={id:`qa-${kind}`,kind:'human',needs:{...defaultNeeds,...agent.needs},traits:{...defaultTraits,...agent.traits},contacts:{paws:{},...agent.contacts},...agent,activeIntent:intent,action:{kind,started:66,intentId:intent.id,...action}};
    const probeState={...st,tick:66,agents:{...st.agents,[probe.id]:probe}};
    E.adoptDecisionEvidence(probeState,probe,probe.action,{source:{type:'qa',tick:66,intentKind},contributors:[...E.decisionContributorsForAction(probe,kind,probe.action),...extraContributors]});
    return E.residentActionExplanation(probeState,probe);
  };
  const restockAction=E.residentActionText(st,{kind:'human',action:{kind:'restockContainer',phase:'toContainer',destinationId:destId,resource:'water'}});
  const wanderAction=E.residentActionText(st,{kind:'human',action:{kind:'wander',spatialGoal:{x:10,y:6}}});
  const wander={id:'qa-wander',kind:'human',activeIntent:{kind:'explore'},action:{kind:'wander',started:77,spatialGoal:{x:10,y:6}}};
  const wanderState={...st,thoughts:{...st.thoughts,[wander.id]:{tick:77,pick:{id:'wander'}}}};
  const restock={id:'qa-restock',kind:'human',activeIntent:{kind:'restockResource'},action:{kind:'restockContainer',phase:'toContainer',started:88,destinationId:destId,resource:'water'}};
  const restockState={...st,thoughts:{...st.thoughts,[restock.id]:{tick:88,pick:{id:'restockContainer'}}}};
  return {
    destName,
    drinkWaterIntent:intent('drinkWater'),drinkAlcoholIntent:intent('drinkAlcohol'),restockIntent:intent('restockResource'),wanderIntent:intent('explore'),
    restockAction,wanderAction,
    eatExplanation:explain('eat','satisfyHunger'),drinkWaterExplanation:explain('drinkWater','drinkWater'),drinkAlcoholExplanation:explain('drinkAlcohol','drinkAlcohol'),
    restExplanation:explain('rest','recoverFatigue'),sleepExplanation:explain('sleep','sleep'),talkExplanation:explain('talk','socialize'),petAnimalExplanation:explain('petAnimal','interactWithAnimal'),
    seekHumanExplanation:explain('seekHuman','seekSocialContact',{agent:{kind:'cat'}}),groomExplanation:explain('groom','groom',{agent:{kind:'cat',contacts:{paws:{}}}}),
    externalSupplyExplanation:explain('externalSupply','replenishSupply',{action:{resource:'water'}}),
    physicalSupplyAction:E.residentActionText(st,{kind:'human',action:{kind:'externalSupply',mode:'physicalIngredient',phase:'work',carrierId:destId}}),
    physicalSupplyExplanation:explain('externalSupply','replenishSupply',{action:{mode:'physicalIngredient',carrierId:destId,unitLimit:1},extraContributors:[{kind:'observation',key:'containerFoodShortage',sourceId:'qa-observed',observedTick:65}]}),
    unloadingExplanation:explain('transferContainedObjects','replenishSupply',{action:{autonomous:true,objectClass:'ingredient',storageAssignmentId:'storage:ingredients',sourceId:'basketA',destinationId:'pantryA'},extraContributors:[{kind:'observation',key:'unloadingCargo',sourceId:'basketA'}]}),
    inspectExplanation:explain('inspectContainer','inspectContainer',{action:{sourceId:'qa-observed',containerKind:'furniture'},extraContributors:[{kind:'observation',key:'containerKnowledgeUnknownOrStale',observedTick:65}]}),
    wanderExplanation:explain('wander','explore',{agent:{kind:'human',traits:{curious:0}}}),restockExplanation:explain('restockContainer','restockResource',{action:{phase:'toContainer',destinationId:destId,resource:'water',urgency:5}})
  };
});
assert.equal(semanticLayers.drinkWaterIntent,'補充水分');
assert.equal(semanticLayers.drinkAlcoholIntent,'解渴／喝點酒');
assert.equal(semanticLayers.restockIntent,'補充室內資源');
assert.equal(semanticLayers.wanderIntent,'探索附近');
assert.ok(!semanticLayers.restockAction.includes('toContainer'),'Resident Action must not expose raw restock phase names');
assert.ok(semanticLayers.restockAction.includes(semanticLayers.destName)&&semanticLayers.restockAction.includes('水'),'Resident restock Action should describe the concrete player-readable task');
assert.equal(semanticLayers.wanderAction,'四處走走');
assert.ok(!semanticLayers.wanderAction.includes('(10,6)'),'Resident Action must not expose raw spatial coordinates');
assert.equal(semanticLayers.eatExplanation,'因為肚子餓了。');
assert.equal(semanticLayers.drinkWaterExplanation,'因為口渴。');
assert.equal(semanticLayers.drinkAlcoholExplanation,'因為口渴，而且現在想喝點酒。');
assert.equal(semanticLayers.restExplanation,'因為累了。');
assert.equal(semanticLayers.sleepExplanation,'因為想睡了。');
assert.equal(semanticLayers.talkExplanation,'因為想找人說說話。');
assert.equal(semanticLayers.petAnimalExplanation,'因為想找點陪伴，也對動物有親近感。');
assert.equal(semanticLayers.seekHumanExplanation,'因為想找點陪伴。');
assert.equal(semanticLayers.groomExplanation,'因為身上有點需要整理了。');
assert.equal(semanticLayers.externalSupplyExplanation,'因為家裡的補給庫存已經偏低了。');
assert.equal(semanticLayers.physicalSupplyAction,'正在外出取得食材');
assert.equal(semanticLayers.physicalSupplyExplanation,'因為肚子餓了，依自己先前檢視的收納資訊判斷需要外出取得食材。');
assert.equal(semanticLayers.unloadingExplanation,'因為知道搬運籃內有食材，準備存入自己知道的收納處。');
assert.equal(semanticLayers.inspectExplanation,'因為需要確認收納處是否還有食物。');
assert.equal(semanticLayers.wanderExplanation,'','Human wander Explanation must stay omitted until formal winner-relative selection evidence exists');
assert.equal(semanticLayers.restockExplanation,`因為${semanticLayers.destName}裡的水已經不多了。`,'Restock explanation should state the resource pressure rather than repeat the task');

const stateBefore=await page.evaluate(()=>JSON.stringify(window.SimEngine.getState()));
await page.click('[data-v1140-mode="debug"]');
await page.waitForFunction(()=>document.querySelector('[data-v1140-debug-view]')?.hidden===false);
let debug=await snapshot();
const stateAfterDebug=await page.evaluate(()=>JSON.stringify(window.SimEngine.getState()));
assert.equal(stateAfterDebug,stateBefore,'switching to Debug must not mutate simulation state');
assert.equal(debug.activeMode,'debug');
assert.equal(debug.debugVisible,true);
assert.equal(debug.residentVisible,false);
assert.ok(debug.debugText.includes('Agent・zhou'),'Debug must retain original Inspector identity');
assert.ok(debug.debugText.includes('Memory + Relationship → Social Target'),'Debug must retain advanced social target evidence');
assert.ok(debug.debugText.includes('Requester 社交結果記憶'),'Debug must retain requester outcome diagnostics');
assert.ok(debug.debugText.includes('Relationship')&&debug.debugText.includes('Familiarity')&&debug.debugText.includes('Affinity'),'Debug must expose exact directional relationship dimensions');
assert.ok(debug.debugText.includes('Physical Profile')&&debug.debugText.includes('MovementEnvelopes'),'Debug must expose authoritative Physical Profile and derived multi-mode MovementEnvelopes');
assert.ok(debug.debugText.includes('Locomotion Execution')&&debug.debugText.includes('Edge Move Ticks'),'Debug must expose current locomotion execution timing and posture state');
assert.ok(debug.spatialText.includes('Dynamic Congestion'),'Spatial Debug must expose Dynamic Congestion observability');
assert.ok(!debug.debugText.includes('尚不產生情緒'),'Appraisal Debug hint must match the current Appraisal → Affect pipeline');
assert.ok(debug.debugText.includes('historical appraisal 更新 Affect'),'Appraisal Debug must state the current downstream Affect boundary');
assert.ok(!debug.debugText.includes('仍不把 memory 接進 deliberation utility'),'Retention Debug hint must match the current Memory → Deliberation pipeline');
assert.ok(debug.debugText.includes('Memory → Deliberation 由獨立 owner'),'Retention Debug must state the current owner boundary');
const debugOwnership=await page.evaluate(()=>({
  roots:document.querySelectorAll('[data-v1140-resident-root]').length,
  entityRoots:document.querySelectorAll('[data-v1141-entity-root]').length,
  intent:document.querySelectorAll('[data-v1121-intent]').length,
  memory:document.querySelectorAll('[data-v1130-memory]').length,
  appraisal:document.querySelectorAll('[data-v1131-appraisal]').length,
  affect:document.querySelectorAll('[data-v1132-affect]').length,
  retention:document.querySelectorAll('[data-v1133-retention]').length,
  deliberation:document.querySelectorAll('[data-v1134-memory-deliberation]').length,
  socialOutcome:document.querySelectorAll('[data-v1135-social-outcome-memory]').length,
  relationship:document.querySelectorAll('[data-v1150-relationship-debug]').length,
  physical:document.querySelectorAll('[data-v1160-physical-debug]').length,
  locomotion:document.querySelectorAll('[data-v1190-locomotion-debug]').length
}));
assert.deepEqual(debugOwnership,{roots:1,entityRoots:0,intent:1,memory:1,appraisal:1,affect:1,retention:1,deliberation:1,socialOutcome:1,relationship:1,physical:1,locomotion:1},'Agent selection must keep a single Resident shell and each Inspector layer exactly once');
await page.click('[data-v1140-mode="resident"]');
await page.click('[data-v1140-tab="memory"]');
let memoryView=await snapshot();
const stateAfterResident=await page.evaluate(()=>JSON.stringify(window.SimEngine.getState()));
assert.equal(stateAfterResident,stateBefore,'switching Resident tabs must not mutate simulation state');
assert.equal(memoryView.activeTab,'memory');
assert.ok(memoryView.residentText.includes('當時沒有得到回應'),'player memory should describe requester experience');
assert.ok(!memoryView.residentText.includes('故意忽略'),'player memory must not invent intentional ignoring');
assert.ok(!memoryView.residentText.includes('agency'),'player memory must not expose raw agency field');
await page.screenshot({path:`${outDir}/desktop-resident-memory.png`,fullPage:true});

await page.click('[data-v1140-tab="recent"]');
const recent=await snapshot();
assert.equal(recent.activeTab,'recent');
assert.ok(recent.residentText.includes('最近發生的事'));
const privateRecent=recent.recentRows.find(row=>row.text.includes('老周等了一會兒，沒有得到立即回應，便不再等了。'));
assert.ok(privateRecent,'requester-private wait end should be visible in the resident own recent view');
assert.deepEqual(privateRecent.badges,['私人'],'requester-private recent event should carry exactly one private badge');
assert.ok(!privateRecent.text.includes('自己的經驗・'),'private badge should replace the old inline prefix');
const publicRecent=recent.recentRows.find(row=>row.visibility!=='private');
assert.ok(publicRecent,'resident recent view fixture should include at least one public event');
assert.deepEqual(publicRecent.badges,[],'public recent events must not carry a private badge');
assert.ok(!recent.residentText.includes('故意忽略'),'private recent experience must not invent responder intent');
assert.ok(recent.docWidth<=recent.width+1,`desktop overflow: ${recent.docWidth}>${recent.width}`);

const entityFixtures=await page.evaluate(()=>{
  const E=window.SimEngine,st=E.getState();
  const container=Object.values(st.objects).find(c=>Object.values(c.contents||{}).some(v=>v>.05))||Object.values(st.objects)[0];
  const source=Object.values(st.sources)[0];
  const furniture=Object.values(st.furniture).find(f=>(f.slots||[]).length)||Object.values(st.furniture)[0];
  const tile=Object.values(st.map.tiles).find(t=>t.terrain==='floor'&&t.roomId)||Object.values(st.map.tiles)[0];
  const room=Object.values(st.map.rooms)[0];
  const actor=Object.values(st.agents)[0];
  const eventId=E.addEvent('老周查看了附近的環境。','normal',[],{entities:[`agent:${actor.id}`,`object:${container.id}`],actor:actor.id,action:'presentationEntityProbe'});
  return {
    container:{id:container.id,name:container.name,resource:Object.keys(container.contents||{}).find(r=>(container.contents[r]||0)>.05)||null},
    source:{id:source.id,name:source.name,resource:source.resource},furniture:{id:furniture.id,name:furniture.name},tile:{id:tile.id,terrain:tile.terrain},room:{id:room.id,name:room.name},event:{id:eventId,text:st.causes[eventId].text}
  };
});
await selectEntity('object',entityFixtures.container.id);
let entity=await entitySnapshot();
assert.equal(entity.version,desktop.releaseVersion);assert.equal(entity.uiVersion,desktop.releaseVersion);assert.equal(entity.activeMode,'readable');assert.equal(entity.readableVisible,true);assert.equal(entity.debugVisible,false);
assert.ok(entity.readableText.includes(entityFixtures.container.name));assert.ok(entity.readableText.includes('內容與容量'));
if(entityFixtures.container.resource)assert.ok(entity.readableText.includes(await page.evaluate(r=>window.SimWorld.RESOURCE_TYPES?.[r]?.name||window.SimEngine.resourceName?.(r)||r,entityFixtures.container.resource)));
assert.ok(!entity.readableText.includes(`Object・${entityFixtures.container.id}`));assert.ok(!entity.readableText.includes('空重'));
const containerState=await page.evaluate(()=>JSON.stringify(window.SimEngine.getState()));
await page.click('[data-v1141-entity-mode="debug"]');entity=await entitySnapshot();
assert.equal(entity.activeMode,'debug');assert.ok(entity.debugText.includes(`Object・${entityFixtures.container.id}`));assert.ok(entity.debugText.includes('空重'));assert.ok(!entity.debugText.includes('補給閉環')&&!entity.debugText.includes('Legacy Resource 補給'),'B water container must not invent a Food Resource supply projection');
assert.equal(await page.evaluate(()=>JSON.stringify(window.SimEngine.getState())),containerState,'Resource-container Object readable/debug switch must be state-inert');

await selectEntity('source',entityFixtures.source.id);entity=await entitySnapshot();
assert.equal(entity.activeMode,'readable');assert.ok(entity.readableText.includes(entityFixtures.source.name));assert.ok(entity.readableText.includes('提供的資源'));assert.ok(!entity.readableText.includes(`Resource Source・${entityFixtures.source.id}`));assert.ok(!entity.readableText.includes('操作 Port'));
await page.click('[data-v1141-entity-mode="debug"]');entity=await entitySnapshot();assert.ok(entity.debugText.includes(`Resource Source・${entityFixtures.source.id}`));assert.ok(entity.debugText.includes('操作 Port'));

await selectEntity('furniture',entityFixtures.furniture.id);entity=await entitySnapshot();
assert.equal(entity.activeMode,'readable');assert.ok(entity.readableText.includes(entityFixtures.furniture.name));assert.ok(entity.readableText.includes('用途'));assert.ok(entity.readableText.includes('正在使用'));assert.ok(!entity.readableText.includes('Footprint'));assert.ok(!entity.readableText.includes('預約：'));
const furnitureState=await page.evaluate(()=>JSON.stringify(window.SimEngine.getState()));
await page.click('[data-v1141-entity-mode="debug"]');entity=await entitySnapshot();assert.ok(entity.debugText.includes(`Furniture・${entityFixtures.furniture.id}`));assert.ok(entity.debugText.includes('Footprint'));assert.ok(!entity.debugText.includes('阻擋通行')&&!entity.debugText.includes('價值'),'Furniture Debug must not expose retired blocksMovement/value truth');assert.equal(await page.evaluate(()=>JSON.stringify(window.SimEngine.getState())),furnitureState,'Furniture readable/debug switch must be state-inert');

await selectEntity('tile',entityFixtures.tile.id);entity=await entitySnapshot();
assert.equal(entity.activeMode,'readable');assert.ok(entity.readableText.includes('目前狀況'));assert.ok(entity.readableText.includes('基礎阻擋'));assert.ok(!entity.readableText.includes('可以通行')&&!entity.readableText.includes('無法通行'));assert.ok(!entity.readableText.includes(`Tile ${entityFixtures.tile.id}`));assert.ok(!entity.readableText.includes('局部噪音'));assert.ok(!entity.readableText.includes('阻擋來源'));
await page.click('[data-v1141-entity-mode="debug"]');entity=await entitySnapshot();assert.ok(entity.debugText.includes(`Tile ${entityFixtures.tile.id}`));assert.ok(entity.debugText.includes('局部噪音'));assert.ok(entity.debugText.includes('基礎阻擋'));assert.ok(!entity.debugText.includes('可通行'));

await selectEntity('room',entityFixtures.room.id);entity=await entitySnapshot();
assert.equal(entity.activeMode,'readable');assert.ok(entity.readableText.includes(entityFixtures.room.name));assert.ok(entity.readableText.includes('目前狀況'));assert.ok(!entity.readableText.includes(`Derived Room・${entityFixtures.room.id}`));assert.ok(!entity.readableText.includes('平均局部舒適'));
await page.click('[data-v1141-entity-mode="debug"]');entity=await entitySnapshot();assert.ok(entity.debugText.includes(`Derived Room・${entityFixtures.room.id}`));assert.ok(entity.debugText.includes('平均局部舒適'));assert.ok(!entity.debugText.includes('房間價值'),'Room Debug must not expose retired room.value truth');

await selectEntity('event',entityFixtures.event.id);entity=await entitySnapshot();
assert.equal(entity.activeMode,'readable');assert.ok(entity.readableText.includes(entityFixtures.event.text));assert.ok(entity.readableText.includes('相關對象'));assert.ok(!entity.readableText.includes('詳細資料'));assert.ok(!entity.readableText.includes('因果鏈'));
await page.click('[data-v1141-entity-mode="debug"]');entity=await entitySnapshot();assert.ok(entity.debugText.includes(entityFixtures.event.text));assert.ok(entity.debugText.includes('詳細資料'));assert.ok(entity.debugText.includes('因果鏈'));

await page.evaluate(()=>document.querySelector('[data-entity="agent:zhou"]')?.click());await page.waitForSelector('[data-v1140-resident-root]');
await selectEntity('object',entityFixtures.container.id);entity=await entitySnapshot();assert.equal(entity.activeMode,'readable','returning to an entity after Agent view should default to readable');
await page.screenshot({path:`${outDir}/desktop-entity-readable-container.png`,fullPage:true});

await page.setViewportSize({width:390,height:844});
await openStory();
let mobile=await snapshot();
assert.equal(mobile.activeMode,'resident');assert.equal(mobile.residentVisible,true);assert.equal(mobile.inspectorActive,true,'mobile Agent selection should open inspector view');assert.equal(mobile.navActive,true,'mobile inspector nav should be active');assert.ok(mobile.residentText.includes('疲勞')&&mobile.residentText.includes('睡意'));assert.ok(mobile.residentText.includes('關係'));

const mobileMapTruthBefore=await page.evaluate(()=>JSON.stringify(window.SimEngine.getState()));
await page.click('.mobile-nav [data-tab="map"]');
const mobileMapFixture=await page.evaluate(()=>{
  const E=window.SimEngine,UI=window.SimUI,st=E.getState(),a=st.agents.zhou;
  const furniture=Object.values(st.furniture).find(f=>f.kind==='table'&&f.displayAt);
  if(!furniture)throw new Error('mobile map QA requires a table fixture');
  window.__mobileMapQaRestore={position:structuredClone(a.position),posture:structuredClone(a.posture)};
  a.position=structuredClone(furniture.displayAt);
  a.posture={kind:'kneeling',slotId:null,furnitureId:null};
  UI.setCurrentZ(Number(furniture.displayAt.z??0));
  return {agentId:a.id,furnitureId:furniture.id};
});
await page.waitForFunction(({agentId})=>{const btn=document.querySelector(`#map [data-entity="agent:${agentId}"]`);return btn?.dataset.posture==='kneeling'&&btn.querySelector('.spatial-node-mark')?.textContent==='跪';},mobileMapFixture);
let mobileMapProjection=await page.evaluate(({agentId,furnitureId})=>{
  const st=window.SimEngine.getState(),a=st.agents[agentId],btn=document.querySelector(`#map [data-entity="agent:${agentId}"]`),handle=document.querySelector(`#map .spatial-furniture-handle[data-furniture-id="${furnitureId}"]`);
  const handleBox=handle?.getBoundingClientRect();
  return {covered:window.SimSpatial.agentObservation(st,a)?.covered??false,posture:btn?.dataset.posture||'',marker:btn?.querySelector('.spatial-node-mark')?.textContent||'',underCoverClass:btn?.classList.contains('spatial-under-cover')??false,handleWidth:handleBox?.width||0,handleHeight:handleBox?.height||0,handleZ:handle?getComputedStyle(handle).zIndex:''};
},mobileMapFixture);
assert.equal(mobileMapProjection.covered,true,'fixture must exercise same-cell overhead geometry');
assert.equal(mobileMapProjection.posture,'kneeling');assert.equal(mobileMapProjection.marker,'跪','map must project kneeling directly from canonical posture');
assert.equal(mobileMapProjection.underCoverClass,false,'coarse overhead geometry must not become an under-furniture visual claim');
assert.ok(mobileMapProjection.handleWidth>=18&&mobileMapProjection.handleHeight>=18,'mobile furniture secondary handle must have an expanded usable target');
assert.equal(mobileMapProjection.handleZ,'4','furniture secondary handle must stay below the map entity layer');

await page.evaluate(({agentId})=>{const a=window.SimEngine.getState().agents[agentId];a.posture={kind:'prone',slotId:null,furnitureId:null};window.SimUI.setCurrentZ(window.SimUI.getCurrentZ());},mobileMapFixture);
await page.waitForFunction(({agentId})=>{const btn=document.querySelector(`#map [data-entity="agent:${agentId}"]`);return btn?.dataset.posture==='prone'&&btn.querySelector('.spatial-node-mark')?.textContent==='趴';},mobileMapFixture);
await page.evaluate(({agentId})=>{const a=window.SimEngine.getState().agents[agentId];a.posture={kind:'kneeling',slotId:null,furnitureId:null};window.SimUI.setCurrentZ(window.SimUI.getCurrentZ());},mobileMapFixture);
await page.waitForFunction(({agentId})=>document.querySelector(`#map [data-entity="agent:${agentId}"]`)?.dataset.posture==='kneeling',mobileMapFixture);
await page.screenshot({path:`${outDir}/mobile-map-posture-overlap.png`,fullPage:true});

const mobileMapStateBeforeSelection=await page.evaluate(()=>JSON.stringify(window.SimEngine.getState()));
// Find a genuinely hit-testable point on the Agent's map marker. A 16-column
// house makes each mobile tile narrower; the furniture's separate handle can
// overlap the marker center without hiding the Agent's actual click target.
// A wider canonical house scrolls within its own map panel on mobile.
await page.locator(`#map [data-entity="agent:${mobileMapFixture.agentId}"]`).scrollIntoViewIfNeeded();
const mobileAgentHit=await page.evaluate(({agentId})=>{
  const marker=document.querySelector(`#map [data-entity="agent:${agentId}"]`);
  if(!marker)return null;
  const b=marker.getBoundingClientRect();
  for(const fy of [.5,.3,.7,.12,.88])for(const fx of [.5,.3,.7,.12,.88]){
    const x=b.left+b.width*fx,y=b.top+b.height*fy;
    if(x<0||y<0||x>=innerWidth||y>=innerHeight)continue;
    const hit=document.elementFromPoint(x,y);
    if(hit===marker||marker.contains(hit))return {x,y};
  }
  return null;
},mobileMapFixture);
assert.ok(mobileAgentHit,'mobile Agent marker must retain a real clickable point even beside furniture');
await page.mouse.click(mobileAgentHit.x,mobileAgentHit.y);
await page.waitForFunction(({agentId})=>{const s=window.SimUI.getInspectorSelection?.();return s?.type==='agent'&&s.id===agentId;},mobileMapFixture);
assert.equal(await page.evaluate(()=>JSON.stringify(window.SimEngine.getState())),mobileMapStateBeforeSelection,'mobile agent selection must not mutate simulation state');

await page.click('.mobile-nav [data-tab="map"]');
await page.locator(`#map .spatial-furniture-handle[data-furniture-id="${mobileMapFixture.furnitureId}"]`).scrollIntoViewIfNeeded();
const furnitureHit=await page.evaluate(({furnitureId})=>{
  const handle=document.querySelector(`#map .spatial-furniture-handle[data-furniture-id="${furnitureId}"]`);if(!handle)return null;
  const r=handle.getBoundingClientRect(),points=[[r.left+2,r.top+2],[r.right-2,r.top+2],[r.left+2,r.bottom-2],[r.right-2,r.bottom-2]];
  for(const [x,y] of points){const hit=document.elementFromPoint(x,y);if(hit===handle||hit?.closest?.('.spatial-furniture-handle')===handle)return{x,y};}
  return null;
},mobileMapFixture);
assert.ok(furnitureHit,'mobile furniture handle must retain at least one real hittable point beside an overlapping Agent');
await page.mouse.click(furnitureHit.x,furnitureHit.y);
await page.waitForFunction(({furnitureId})=>{const s=window.SimUI.getInspectorSelection?.();return s?.type==='furniture'&&s.id===furnitureId;},mobileMapFixture);
assert.equal(await page.evaluate(()=>JSON.stringify(window.SimEngine.getState())),mobileMapStateBeforeSelection,'mobile furniture selection must not mutate simulation state');

await page.evaluate(({agentId})=>{
  const a=window.SimEngine.getState().agents[agentId],restore=window.__mobileMapQaRestore;
  a.position=restore.position;a.posture=restore.posture;delete window.__mobileMapQaRestore;
  window.SimUI.setCurrentZ(window.SimUI.getCurrentZ());
},mobileMapFixture);
assert.equal(await page.evaluate(()=>JSON.stringify(window.SimEngine.getState())),mobileMapTruthBefore,'temporary map overlap fixture must restore the canonical simulation state');
await page.evaluate(()=>document.querySelector('[data-entity="agent:zhou"]')?.click());await page.waitForSelector('[data-v1140-resident-root]');

const mobileStateBefore=await page.evaluate(()=>JSON.stringify(window.SimEngine.getState()));
await page.click('[data-v1140-mode="debug"]');await page.waitForFunction(()=>document.querySelector('[data-v1140-debug-view]')?.hidden===false);
const mobileDebug=await snapshot();const mobileStateAfterDebug=await page.evaluate(()=>JSON.stringify(window.SimEngine.getState()));
assert.equal(mobileStateAfterDebug,mobileStateBefore,'mobile Resident → Debug must not mutate simulation state');assert.equal(mobileDebug.activeMode,'debug');assert.equal(mobileDebug.debugVisible,true);assert.ok(mobileDebug.debugText.includes('Agent・zhou'),'mobile Debug should retain original Inspector');assert.ok(mobileDebug.debugText.includes('Relationship'));assert.ok(mobileDebug.debugText.includes('Physical Profile')&&mobileDebug.debugText.includes('MovementEnvelopes'),'mobile Debug should retain multi-mode Physical Profile observability');assert.ok(mobileDebug.debugText.includes('Usage Habit')&&mobileDebug.debugText.includes('私人'),'mobile Agent Debug must render private Usage Habit observability');assert.ok(mobileDebug.debugText.includes('Target Selection Evidence（私人）'),'mobile Agent Debug must render private Target Selection Evidence observability');
await page.click('[data-v1140-mode="resident"]');await page.click('[data-v1140-tab="memory"]');mobile=await snapshot();
const mobileStateAfterMemory=await page.evaluate(()=>JSON.stringify(window.SimEngine.getState()));
assert.equal(mobileStateAfterMemory,mobileStateBefore,'mobile Resident tab switch must not mutate simulation state');assert.ok(mobile.residentText.includes('當時沒有得到回應'));assert.ok(!mobile.residentText.includes('故意忽略'));assert.equal(mobile.validator.issueCount,0,`mobile validator: ${mobile.validator.issues.map(x=>x.code).join(', ')}`);assert.ok(mobile.docWidth<=mobile.width+1,`mobile overflow: ${mobile.docWidth}>${mobile.width}`);assert.ok(mobile.bodyWidth<=mobile.width+1,`mobile body overflow: ${mobile.bodyWidth}>${mobile.width}`);
await page.screenshot({path:`${outDir}/mobile-resident-memory.png`,fullPage:true});

const mobileContainer=await page.evaluate(()=>{const c=Object.values(window.SimEngine.getState().objects)[0];return {id:c.id,name:c.name};});
await selectEntity('object',mobileContainer.id);let mobileEntity=await entitySnapshot();
assert.equal(mobileEntity.activeMode,'readable');assert.equal(mobileEntity.readableVisible,true);assert.equal(mobileEntity.inspectorActive,true);assert.equal(mobileEntity.navActive,true);assert.ok(mobileEntity.readableText.includes(mobileContainer.name));assert.ok(mobileEntity.docWidth<=mobileEntity.width+1,`mobile entity overflow: ${mobileEntity.docWidth}>${mobileEntity.width}`);assert.ok(mobileEntity.bodyWidth<=mobileEntity.width+1,`mobile entity body overflow: ${mobileEntity.bodyWidth}>${mobileEntity.width}`);
const mobileEntityState=await page.evaluate(()=>JSON.stringify(window.SimEngine.getState()));
await page.click('[data-v1141-entity-mode="debug"]');mobileEntity=await entitySnapshot();assert.equal(mobileEntity.activeMode,'debug');assert.equal(await page.evaluate(()=>JSON.stringify(window.SimEngine.getState())),mobileEntityState,'mobile Entity Readable → Debug must not mutate simulation state');
await page.click('[data-v1141-entity-mode="readable"]');await page.screenshot({path:`${outDir}/mobile-entity-readable-container.png`,fullPage:true});

await page.evaluate(()=>{
  const E=window.SimEngine,st=E.getState(),cat=st.agents.orange,human=st.agents.zhou;
  cat.offMap=false;cat.position={x:5,y:5};human.offMap=false;human.position={x:5,y:6};cat.episodicMemories=[];cat.relationships={};
  const bidId=E.addEvent('橘子主動靠近老周，想和他親近。','normal',[],{actor:cat.id,target:human.id,action:'seekHuman',socialBid:true,bidKind:'animalAffection',interactionKind:'socialAffection',expectsResponse:true,bidFrom:cat.id,bidTo:human.id,perceivedByTarget:true,position:E.positionRef?.(cat.position)||null});
  st.causes[bidId].data.bidId=bidId;
  const waitId=E.addEvent('橘子等了一會兒，沒有得到立即回應，便不再等了。','normal',[bidId],{actor:cat.id,action:'socialWaitEnded',bidId,bidKind:'animalAffection',interactionKind:'socialAffection',visibility:'private',owner:cat.id,responderContextObserved:true,observedResponderActionKind:null,observedResponderPosture:'standing'});
  E.rememberRequesterSocialOutcome(st,st.causes[waitId]);document.querySelector('[data-entity="agent:orange"]')?.click();
});
await page.waitForFunction(()=>document.querySelector('[data-v1140-resident-view]')?.innerText.includes('橘子'));
await page.click('[data-v1140-tab="recent"]');const catRecent=await snapshot();const catPrivateRecent=catRecent.recentRows.find(row=>row.text.includes('橘子等了一會兒，沒有得到立即回應，便不再等了。'));assert.ok(catPrivateRecent,'animal requester private wait end should appear in own recent view');assert.deepEqual(catPrivateRecent.badges,['私人'],'animal requester private recent event should carry the private badge');assert.ok(!catPrivateRecent.text.includes('自己的經驗・'),'animal private badge should replace the old inline prefix');
await page.click('[data-v1140-tab="memory"]');const catMemory=await snapshot();assert.ok(catMemory.residentText.includes('曾向老周發起親近互動，但當時沒有得到回應。'),`animal requester memory should use interaction semantics: ${catMemory.residentText}`);assert.ok(!catMemory.residentText.includes('故意忽略'),'animal memory must not invent intentional ignoring');assert.ok(!catMemory.residentText.includes('聊天邀請'),'animal memory must not be mislabeled as human chat');assert.equal(catMemory.validator.issueCount,0,`animal mobile validator: ${catMemory.validator.issues.map(x=>x.code).join(', ')}`);
await page.screenshot({path:`${outDir}/mobile-animal-private-memory.png`,fullPage:true});

// Inspector performance ownership: Resident hides derived Debug route queries; Debug refreshes them on demand.
{
  const diagPage=await browser.newPage({viewport:{width:1440,height:900}});
  const diagErrors=[];
  diagPage.on('pageerror',error=>diagErrors.push(String(error)));
  diagPage.on('console',message=>{if(message.type()==='error')diagErrors.push(message.text());});
  try{
    await diagPage.goto('http://127.0.0.1:4173/',{waitUntil:'networkidle'});
    await diagPage.waitForFunction(()=>window.SimUI?.isStarted?.()&&window.SimEngine?.getState?.());
    await diagPage.locator('[data-entity="agent:zhen"]').first().click();
    await diagPage.waitForFunction(()=>document.querySelector('[data-v1140-resident-root]')&&window.SimUI?.getInspectorSelection?.()?.id==='zhen');
    await diagPage.evaluate(()=>{
      const E=window.SimEngine,original=E.reconsiderationSnapshot;
      if(typeof original!=='function')throw new Error('Expected canonical reconsiderationSnapshot');
      window.__lazyInspectorProbe={count:0};
      E.reconsiderationSnapshot=function(...args){
        window.__lazyInspectorProbe.count++;
        return original.apply(this,args);
      };
    });
    assert.equal(await diagPage.evaluate(()=>window.SimUI.isInspectorDebugMode()),false);
    const tick=await diagPage.evaluate(()=>window.SimEngine.getState().tick);
    await diagPage.click('#step');
    assert.equal(await diagPage.evaluate(()=>window.SimEngine.getState().tick),tick+1);
    assert.equal(await diagPage.evaluate(()=>window.__lazyInspectorProbe.count),0,'Hidden Resident Debug queries must not recompute Intent candidates');
    const beforeDebug=await diagPage.evaluate(()=>JSON.stringify(window.SimEngine.getState()));
    await diagPage.click('[data-v1140-mode="debug"]');
    await diagPage.waitForFunction(()=>window.SimUI.isInspectorDebugMode()&&document.querySelector('[data-v1121-intent][data-current-derived="true"]'));
    const debugCalls=await diagPage.evaluate(()=>window.__lazyInspectorProbe.count);
    assert.ok(debugCalls>0,'Opening Debug must refresh current-derived diagnostics');
    assert.equal(await diagPage.evaluate(()=>JSON.stringify(window.SimEngine.getState())),beforeDebug,'Debug toggle must not mutate canonical state');
    assert.equal(await diagPage.locator('[data-v1140-resident-root]').count(),1);
    await diagPage.click('#step');
    assert.ok(await diagPage.evaluate(()=>window.__lazyInspectorProbe.count)>debugCalls,'Visible Debug must continue refreshing each tick');
    const afterDebugTick=await diagPage.evaluate(()=>JSON.stringify(window.SimEngine.getState()));
    await diagPage.click('[data-v1140-mode="resident"]');
    assert.equal(await diagPage.evaluate(()=>JSON.stringify(window.SimEngine.getState())),afterDebugTick,'Returning to Resident must not mutate canonical state');
    const residentCalls=await diagPage.evaluate(()=>window.__lazyInspectorProbe.count);
    await diagPage.click('#step');
    assert.equal(await diagPage.evaluate(()=>window.__lazyInspectorProbe.count),residentCalls,'Resident mode must stop hidden diagnostics');
    assert.ok((await diagPage.locator('[data-v1140-resident-view]').innerText()).includes('阿真'));
    assert.deepEqual(diagErrors,[],'Inspector mode switching must not introduce browser errors');
  }finally{
    await diagPage.close();
  }
}

assert.deepEqual(pageErrors,[],`page errors: ${pageErrors.join(' | ')}`);assert.deepEqual(consoleErrors,[],`console errors: ${consoleErrors.join(' | ')}`);
fs.writeFileSync(`${outDir}/result.json`,JSON.stringify({ok:true,desktop:{...desktop,residentText:undefined,debugText:undefined},debug:{...debug,residentText:undefined,debugText:undefined},memoryView:{...memoryView,residentText:undefined,debugText:undefined},recent:{...recent,residentText:undefined,debugText:undefined},mobile:{...mobile,residentText:undefined,debugText:undefined},mobileDebug:{...mobileDebug,residentText:undefined,debugText:undefined},mobileEntity:{...mobileEntity,readableText:undefined,debugText:undefined},semanticLayers,entityFixtures,catRecent:{...catRecent,residentText:undefined,debugText:undefined},catMemory:{...catMemory,residentText:undefined,debugText:undefined},pageErrors,consoleErrors},null,2));
console.log('v11.50.1 browser readable entity QA: map posture + mobile overlap selection + readable/debug state-inert pass');
await browser.close();