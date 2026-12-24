> Current `11.99.0-cup-put-away`：Tidying v3 新增 afterTick 130 `tidying.notice`，只寫 `Agent.misplacedNotices`；選項、Action 與 emergency 邊界沿用下段 v1 說明。

> Previous `11.63.0-tidying-put-away`：Tidying v1 不新增 Runtime Hook；`tidying.schema` 在 schema initializer order 1492 從 authored World relation 與 resident initial known refs 建立 runtime truth，normal `options()` 同步查 targeted Object visibility，採用後由原 core tick `putAwayObject` phase 執行。Emergency 使用既有 beforeTick Interruption，不建立 Activity Continuity episode 或 soft-reconsideration allowlist。

> Previous `11.62.0-furniture-passage-yielding`: Furniture Passage Yielding v1 新增 afterTick 125 `furniturePassageYielding.settle`。Production `SP.planRoute(...,{mode:'auto'})` 若 existing Action 的原 navigation goal normal walk unreachable，會在 core navigation query 同步建立 bounded recovery evidence並把本次 route 導向 canonical opposite-side Furniture contact；它不建立新的 high-level Intent。afterTick 125 排在 Spatial Effects 100 之後、Sleep Conflict Yield Completion 150 之前，只負責對已 armed recovery 重新檢查 dependency / geometry / interaction / counterfactual，並在 actor 已到 interaction position 時提交唯一 runtime Furniture placement transaction與一筆 canonical World Event；失敗則明確 abort recovery，不 fallback 到 generic relocation。

> Previous `11.61.0-activity-continuity`: Activity Continuity v1 新增 beforeTick 790 `activityContinuity.prepare-emergency-suspension`、beforeTick 1250 `activityContinuity.capture-events` 與 afterTick 75 `activityContinuity.settle`。790 只在 canonical `emergencyChoice` 已成立且對應 emergency Action 可建構時，把 realized unfinished `read` progress 從 live Action 轉入 Agent-private suspended episode；800 仍由既有 Interruption owner執行真正 preemption。1200 Mental Regulation capture仍先於1250；core execution 後，50 Mental Regulation 先 settle realized Need effect，再由75收斂 Activity episode lifecycle，100 Spatial Effects之後繼續原 schedule。Resume 仍在後續 normal Deliberation 建立新 Action，不在 hook 中自動復活舊 Action。

> Previous `11.60.0-standing-responsibility`: Standing Responsibility v1 只在既有 legal `restockContainer` option 的同步 Deliberation scoring 中讀 Agent-private `knownResponsibilityAssignmentIds[]`，再解析 canonical World assignment 並加入 bounded `+8` contributor；它不新增 candidate provider、Need、Action、Intent、runtime hook、hook order 或 same-tick visibility。

> Previous `11.59.0-learned-habit`: `episodicMemoryCreated` 新增 order 50 `dailyLifeLearnedHabit.consolidate`。Memory 已先建立 actor 自己的 canonical episodic projection；50 只沿 `sourceEventId` 判斷 `read / eat / talk` 是否跨過 v1 realized-execution threshold並更新 Agent-private Learned Habit，之後才進 Appraisal order 100。這使 Habit formation 不依賴「喜歡／不喜歡」評估，也不建立第二份 event truth。beforeTick / core / afterTick 的既有順序不變。

> Previous `11.48.1-sleep-perception-approach`: Sleep preferred-Slot perception gating adds no runtime hook and does not change hook order or same-tick visibility. `approachPreferred` is a narrow existing `sleep` Action phase evaluated inside the normal core Action step. The existing beforeTick order 800 `intent.replan-preemption` carrying-state contract from `11.48.0-carrying-replanning` remains unchanged.

> Previous `11.49.0-agent-facing-foundation`: Agent facing Slice A adds canonical authored/runtime orientation state only. It introduces no runtime hook, no hook-order change, and no same-tick perception snapshot semantics.

> Previous `11.50.0-agent-turn-execution`: turn execution adds no runtime hook or phase. `beginTurnExecution()` is non-mutating evidence construction; successful `completeTurnExecution()` is the sole turn commit point. Same-tick Visual remains a future consumer obligation.

> Previous `11.50.1-prone-transition-burden`: prone transition calibration changes only synchronous Locomotion objective burden consumed by Route queries. It adds no runtime hook, phase, same-tick visibility change or RNG ordering change.

> Previous `11.51.0-activity-concurrency`: the first Activity Concurrency slice adds no runtime hook or phase. Existing beforeTick 300 `humanSocial.prepare` may schedule one execution-local Social transient for the upcoming core tick; core eating consumes the resulting primary-progress scale during `eatingPlate / eatingDirect`; afterTick 700 `humanSocial.resolve` settles canonical Social response / talk events and clears the transient. This ordering is explicit through the existing named hook manifest and core checkpoint, not script load order.

> Previous `11.52.0-daily-life-routine`: Routine Slice A adds no runtime hook, phase, or hook-order change. Its Agent-private DAY 0 state is installed by the explicit initial-state initializer registry; `dailyLifeRoutine.read` participates only when the existing core chooser gathers Decision Option Providers. It therefore changes candidate evidence, not same-tick execution ordering.

> Previous `11.53.0-mental-regulation-generation`: beforeTick 1200 `mentalRegulation.capture-execution` snapshots eligible Human awake state plus pre-core realized-execution evidence; core execution remains authoritative; afterTick 50 `mentalRegulation.settle` converts actual movement / reading feedback into atomic Stimulation / Relaxation settlement before all later afterTick simulation hooks and before Presentation observers. New Need values therefore cannot affect the core execution that produced them, but are canonical for subsequent lifecycle / Presentation and the next new Deliberation。

# Tick Pipeline — Current Runtime Ordering Contract

本文件記錄目前 `main` 的**實際 runtime hook 順序**。它不是理想化流程，也不是版本 changelog；表內 phase / order / hook ID 以 `src/runtime-hook-pipeline.js` 與各 runtime 的 `registerRuntimeHook(...)` 為依據。

目前 runtime marker：`11.62.0-furniture-passage-yielding`。

Furniture Passage Yielding v1 的 recovery arm 發生在 core navigation 的 production Route query：只有 existing Action 的同一 navigation goal normal walk unreachable，而且 observed Furniture + parked counterfactual + interaction feasibility 都成立時，才把 execution recovery evidence 掛在原 Action；原 Active Intent 不變。afterTick 125 `furniturePassageYielding.settle` 不負責產生高階 motive，而是在 Spatial Effects 100 已完成正式 world effects 後重新檢查 current legality；若 actor 已到 contact，才提交 canonical Furniture placement transaction與單一 World Event。它早於 Sleep Conflict Yield Completion 150 / Intent reconcile 200，因此後續 lifecycle 在同 tick 看見的是 relocation 成功或明確 abort 後的一致 World geometry。

Activity Continuity v1 把 emergency suspension 分成兩個明確 owner：beforeTick 790 只在 canonical emergency candidate 確實可執行時先原子保存 unfinished `read` episode progress；beforeTick 800 仍由既有 Interruption runtime 清 Action / Intent 並建立 emergency Action。beforeTick 1250 只保存 event marker；core execution 之後，afterTick 50 Mental Regulation 先 settle realized Need effects，afterTick 75 Activity Continuity 再建立、恢復、完成或終止 episode，之後才進 Spatial Effects 100。這使 episode lifecycle 不反向改寫本 tick 已發生的 read execution，也不把 resume 變成 hook-level auto action。

Mental Regulation v4 新增明確 named-hook ordering：beforeTick 1200 `mentalRegulation.capture-execution` 只保存 execution-local snapshot；core tick 真正執行 Action；afterTick 50 `mentalRegulation.settle` 才依 actual realized execution 原子更新 canonical Needs。它不讓 baseline 或 relief 回寫已完成的同 tick deliberation / execution；Presentation observer 只會看到 settlement 後 state。

> `11.46.0-sleep-carry-integration` 整合 sleeping occupant Agent carry、canonical candidate-node selection 與 post-pickup recovery，但**沒有新增、刪除或重新排序 runtime hook**。既有 beforeTick 275 `sleepConflict.respond` 與 afterTick 150 `sleepConflict.complete-yield` 的 ordering 維持 `11.44.0-sleep-slot-conflict` 已建立的 contract；candidate selection 與 carry recovery 都在既有同步 query／core `carryAgent` lifecycle 邊界內完成。
>
> `11.44.0-sleep-slot-conflict` 新增 beforeTick 275 `sleepConflict.respond` 與 afterTick 150 `sleepConflict.complete-yield`。275 只處理已被 responder 自己觀察到、且 responder 當下可自主回應的 sleep-slot conflict Bid；它排在 Affect decay 250 之後、Human Social prepare 300 之前，因此 responder-local accept / refuse / delay 讀到本 tick decay 後的 Current Affect/relationship-owned context，且接受後可建立 responder-private yield Intent，待 canonical Slot egress 可執行時再由 responder 自己綁定 departure Action。150 排在 Spatial Effects 100 與 Furniture Passage Yielding 125 之後、Intent reconcile 200 之前，只在 responder 已實際離開原 Slot 後建立 `completeSleepSlotYield` World Event；acceptance 本身不等於完成，也不得直接改寫 requester 或 Slot truth。requester 的 occupancy wait 本身仍在 core sleep state machine；generic Social `awaitResponse` 的 injection/timeout 繼續由 900/300 Social Bid hooks 持有。
>
> `11.42.0-usage-preference-sleep` 沒有新增、刪除或重新排序 runtime hook。Sleep target preference / Runtime Claim acquisition 在既有 core sleep state machine 同步處理；Usage Habit 仍由既有 afterTick 500 `memory.process-events` 在 actor 的 sleep-start event 被實際觀察後整併；Target Selection Evidence 使用既有 Decision Evidence owner，不新增平行 hook。
>
> `11.41.0-carried-container-drop` 完成 Carried Containers P1 Slice D，但**沒有新增、刪除或重新排序 runtime hook**。同一 completed movement edge 的同步順序是：position commit → snapshot objective handling context → 既有 `onEnterTile` hazard → 必要的 Slice C contents-loss consequence → Slice D `containerDrop` occurrence。Drop 成功才清 `Agent.held` 並把 Container actual position 固定到 completed-edge destination node；正常 lifecycle `releaseHeld()` 不進這條 consequence path。Slice D v1 不做 drop-impact 二次 contents loss、Surface→floor 墜落或破損／彈跳／連續物理。planning / replan 仍不消耗 consequence RNG。

> `11.39.1-surface-boundary-transition` 修正同步 Passage Surface-transition boundary correctness：Surface ↔ floor 的 candidate / blocked 狀態改為服從 canonical Boundary / Door permeability；**沒有新增、刪除或重新排序 runtime hook**，也不改 same-tick visibility 或 RNG ordering。
>
> `11.39.0-carried-contents-loss` 新增 Slice C execution consequence，但**沒有新增、刪除或重新排序 runtime hook**：normal handling 在 core `moveToward()` 的 completed-edge position commit 後同步 evaluate；先執行既有 `onEnterTile` hazard，只有該 hazard 未造成 carried-content consequence 時才做一次 normal contents-loss roll。planning / replan 仍不消耗 consequence RNG。
>
> `11.38.0-carried-handling-risk` 新增 Carried Containers Slice B 的同步 planning chain：Locomotion HandlingExposure → Resources HandlingRisk → weighted Route query → Deliberation weights；risk 確實改變 route winner 時，Decision Evidence沿用既有 adoption/finalization owner收斂 contributor。**沒有新增、刪除或重新排序 simulation runtime hooks / Presentation observers**；afterTick 850 finalization順序不變，planning不消耗 consequence RNG。
>
> `11.37.0-carried-container-feasibility` 只新增 carried Container 的同步 Resources / Physical / Passage / Route feasibility contract；**沒有新增、刪除或重新排序 simulation runtime hooks / Presentation observers**，Locomotion execution lifecycle 與 same-tick visibility保持不變。
>
> `11.36.1-map-posture-selection` 只調整 runtime map 的 canonical posture 投影與 mobile 同格選取 affordance；**沒有新增、刪除或重新排序 simulation runtime hooks / Presentation observers**，也不改 same-tick visibility、RNG 或 simulation state。
>
> `11.36.0-decision-evidence` 新增 afterTick 850 `deliberation.finalize-decision-evidence`：initial core choice 必須等 800 Memory→Deliberation correction 完成後才把 selected structured contributors freeze 成 Agent-private adopted Decision Evidence。這個 order 是 simulation semantics；850 前仍可能改 final initial Action / target，850 後 Presentation只能讀 frozen evidence，不能重新計算歷史原因。Social Outcome 900 仍在其後處理 requester-private outcome，因此不會回頭改寫本 tick 已採納的 Decision Evidence。
>
> `11.35.2-presentation-event-truth` 只修正 canonical event readable wording 與 Presentation-owned timeline summary classification：summary 改讀 structured event metadata，不再 reverse-parse `event.text`；**沒有新增、刪除或重新排序 simulation runtime hooks / Presentation observers**，也不改 Social Bid、wake、Memory、Affect、Relationship 或 same-tick visibility。
>
> `11.35.1-presentation-projection-correctness` 只修正 Presentation projection correctness：canonical release label、posture projection、retired Debug truth、Tile base-blocker wording與 stale Inspector hint；**沒有新增、刪除或重新排序 simulation runtime hooks / Presentation observers**，也不改 same-tick visibility。
>
> `11.35.0-affect-responder-bias` 將 Affect 接入 Human / animal responder policy，並把 `affect.decay` 從 beforeTick 500 提前到 250，使 responder preparation 讀到 decay 後的 Current Affect；**沒有新增或刪除 simulation runtime hook**，但這次 ordering 變更本身屬 simulation semantics。
>
> `11.34.0-surface-traversal-maneuvers` 改變同步 Furniture Surface derivation、Physical / Passage feasibility、Route 與 Locomotion maneuver execution；**沒有新增、刪除或重新排序 simulation runtime hooks / Presentation observers**。
>
> `11.33.5-drink-vessel-feasibility` 只修正同步 Human drink vessel-plan feasibility 與 Action phase 選擇；**沒有新增、刪除或重新排序 simulation runtime hooks / Presentation observers**。
>
> `11.33.4-slot-aware-route-origin` 只修正同步 Route / Decision query 的 actor-origin 與 need-plan feasibility；**沒有新增、刪除或重新排序 simulation runtime hooks / Presentation observers**。
>
> `11.31.1-autoplay-completion-aware` 只改 Presentation-owned autoplay callback scheduling：完整 `E.tick() → render()` 仍是同步原子；下一 autoplay tick只能在前一 callback 完成並跨過兩個 browser animation-frame opportunities後再排程。**沒有新增、刪除或重新排序 simulation runtime hooks / Presentation observers**。
>
> `11.31.0-crowding-8-direction` 只改同步 Spatial/Crowding query 的 candidate discovery、水平角度權重與 metric edge timing helper，**沒有新增、刪除或重新排序 simulation runtime hooks / Presentation observers**；hook registry / phase ordering維持不變。
>
> `11.29.0-horizontal-geometry-foundation` 新增 pure horizontal geometry kernel 與 Authoring-side `HorizontalConnection` projection，**沒有新增、刪除或重新排序 simulation runtime hooks / Presentation observers**；Slice 1 也尚未改 production route neighbor / movement execution，所以 hook registry / phase ordering維持不變。
>
> `11.28.2-preview-boundary-presentation` 只修正 Simulator map 對 canonical boundary / Door truth 的玩家可見投影，**沒有新增、刪除或重新排序 simulation runtime hooks / Presentation observers**；hook registry / phase ordering維持不變。
>
> `11.28.1-furniture-facing-semantics` 修正 Furniture orientation 的 canonical facing / frame semantics 與 Editor observability，但**沒有新增、刪除或重新排序 simulation runtime hooks / Presentation observers**；hook registry / phase ordering維持不變。

> 核心原則：hook order 只要會改變「同一 tick 內誰先看見什麼、誰先建立 Memory / Relationship / Intent / response、誰能影響後續 deliberation」，就屬於 simulation semantics，不應當成普通重構細節。
>
> 表示層規則：**主流程圖描述 lifecycle responsibility，不把 implementation hook ID 或具體玩法動作當成架構階段名稱。** 精確 hook ID 只保留在 registry 表、source 與 regression；圖上的名稱應能在未來加入新互動類型時仍成立。

> Previous `11.47.0-social-bid-carry-cooperation`：Social Bid responder contract 以 `bidKind` registry 單一持有 responder validation / response provenance；Sleep `carryCooperation` 是 domain consumer。awake accepted response 只形成可失效、target-specific evidence，實際 carry 仍交給 Agent Carry。Runtime ordering 維持 named hook registry；Social Bid event-created observation 不依賴 script wrapper fallback。


## 1. 一個 `E.tick()` 的主流程

```mermaid
flowchart TD
    START[呼叫 E.tick] --> B100[beforeTick 100\nRequester Outcome Capture]
    B100 --> B200[200 Memory-to-Deliberation Baseline Capture]
    B200 --> B250[250 Affect Decay]
    B250 --> B275[275 Sleep Conflict Response]
    B275 --> B300[300 Human Social Prepare]
    B300 --> B400[400 Social Response Prepare]
    B400 --> B700[700 Soft Reconsideration]
    B700 --> B790[790 Activity Continuity\nEmergency Suspension]
    B790 --> B800[800 Replan - Preemption]
    B800 --> B900[900 Social Bid Prepare]
    B900 --> B1000[1000 Intent Reconcile]
    B1000 --> B1100[1100 Spatial Capture]

    B1100 --> B1200[1200 Mental Regulation Execution Capture]
    B1200 --> B1250[1250 Activity Continuity Event Capture]
    B1250 --> CORE[core tick\nstate.tick++ → agents sequentially act\ncanonical world events]

    CORE --> A50[afterTick 50\nMental Regulation Settlement]
    A50 --> A75[75 Activity Continuity Settlement]
    A75 --> A100[afterTick 100\nSpatial Effects]
    A100 --> A125[125 Furniture Passage Yielding Settlement]
    A125 --> A150[150 Sleep Conflict Yield Completion]
    A150 --> A200[200 Intent Reconcile]
    A200 --> A300[300 Social Bid Settle]
    A300 --> A400[400 Abort Recovery]
    A400 --> A500[500 Memory Observation Process]
    A500 --> A600[600 Social Response Resolve]
    A600 --> A700[700 Human Social Resolve]
    A700 --> A800[800 Memory-to-Deliberation Correction]
    A800 --> A850[850 Adopted Decision Evidence Finalization]
    A850 --> A900[900 Private Social Outcome Process]
    A900 --> SIMEND[simulation afterTick complete]
    SIMEND -. Presentation observer lifecycle .-> O1000[1000 Mobile Summary Render]
    O1000 --> O1100[1100 Resident View Schedule]
    O1100 --> O1150[1150 Relationship View Schedule]
    O1150 --> END[return core tick result]

    EVENT[[Core-owned Event Creation\nevent-created notification]] -. non-core producer: immediate .-> MEM[Memory Observation Consumer]
    EVENT -. during core loop: enqueue .-> QUEUE[Deferred Core-event FIFO]
    QUEUE -. afterTick 500 flush .-> MEM
    MEM --> EMC[episodicMemoryCreated pipeline]
    EMC --> H50[50 Learned Habit Consolidation]
    H50 --> AP100[100+ Appraisal / Relationship / Affect]
    A600 -. non-core event: immediate observation .-> EMC
    A700 -. non-core event: immediate observation .-> EMC
```

主流程圖使用的是**責任名稱**；下方表格的 `Implementation Hook ID` 才對應實際 registry。兩者不可混為同一抽象層。

`E.addEvent` 現由 core 保持 ownership。Event-created notification 本身同步發出；Memory consumer 對非 core-loop producer 立即 observe，對 core-loop producer 則放入 ephemeral FIFO，於 afterTick 500 flush。沒有第二份 persistent World Event state。

## 2. beforeTick

| Order | Implementation Hook ID | Owner | 主要責任 | 為什麼順序有語義 |
|---:|---|---|---|---|
| 100 | `socialOutcome.capture-events` | Social Outcome Memory | 保存本 tick requester-private outcome 掃描 marker | 必須早於可能產生 wait-end / response 的後續 lifecycle |
| 200 | `memoryDeliberation.capture-idle` | Memory → Deliberation | 記住 core 前真正 idle 的 Agent | afterTick 800 只應 correction 本來由 core 新做初始 deliberation 的 Agent |
| 250 | `affect.decay` | Affect | 將 current Affect decay 到即將進入的新 tick | Human / animal responder preparation 與後續 core decision 都必須讀到同一個 decay 後 Current Affect phase |
| 275 | `sleepConflict.respond` | Sleep Slot Conflict / Deliberation | 處理已觀察到的 Human sleep-slot yield / nonphysical drive-away bid，建立 responder-local accept / refuse / delay 與必要的 departure Intent | 必須晚於 Affect decay、早於其他 responder preparation 與 core agent loop；response 不得直接改寫 requester 或 Slot truth |
| 300 | `humanSocial.prepare` | Human Social Response | 捕捉／發出 `talkOffer`、準備 responder；若 primary Action 與 Social transient 相容，可排入 upcoming core tick 的 execution-local listening / speaking transient | responder candidate 的 Affect score 必須已完成本 tick decay；transient 只協調本 tick execution，不取代 Eating / Intent truth；非 core-loop event 經 core event-created notification 同步形成合法 observation |
| 400 | `socialResponse.capture-pet-offers` | Social Response | 捕捉 core 前已達 interaction phase 的 response offer | afterTick 600 只 settle 這批 pre-core snapshot；hook ID 是 implementation detail，不代表 pipeline 架構綁死某一玩法 |
| 700 | `intent.soft-reconsideration` | Deliberation | 一般 soft switch / hysteresis | 先於 emergency / hard replan，且在 core choice 之前完成 |
| 790 | `activityContinuity.prepare-emergency-suspension` | Activity Continuity | 對已 realized、尚未完成的 `read`，在 canonical emergency candidate可執行時把 live progress轉成 suspended episode state | 必須緊鄰且早於800，讓既有 Interruption owner清 Action前完成單一 progress owner轉移；不可因 infeasible emergency proposal先 suspend |
| 800 | `intent.replan-preemption` | Intent / Interruption | emergency preemption、open Intent replan、abort snapshot | hard interruption 在 core 執行前完成；若790已 suspend，800仍是唯一真正 preemption / emergency Intent+Action owner |
| 900 | `socialBid.prepare` | Social Bid | waiting action injection、response provenance snapshot | 為 afterTick settlement 保留本 tick 之前的 responder/requester 狀態 |
| 1000 | `intent.reconcile-before` | Active Intent | Action ↔ Intent linkage 收斂 | core tick 前避免 live Action / Intent linkage 漂移 |
| 1100 | `spatial.capture` | Spatial Effects | 保存 core 前位置與 event snapshot | afterTick 100 用來判斷本 tick movement / spill effects |
| 1200 | `mentalRegulation.capture-execution` | Mental Regulation | 保存 eligible Human 的 pre-core awake / wander position / read feedback counter execution-local snapshot | afterTick settlement 必須比較 core 前後 actual execution；snapshot 本身不改 Need |
| 1250 | `activityContinuity.capture-events` | Activity Continuity | 保存 core 前 newest-event marker | afterTick 75只判斷本 core tick新產生的 read completion / abort evidence；不建立 persistent event mirror |

`memory.capture-events` / beforeTick 600 marker 已不再存在；Memory 不再掃 `state.events` 推斷哪些事件「剛發生」。

## 3. Core tick

Runtime pipeline 只呼叫 canonical core `tick()` **一次**。

Core tick 內部先推進 `state.tick`，再依序讓 Agent 執行自己的 Action / decision。Canonical event creator 仍是同一個 core `addEvent`；event-created notification 會標示 `duringCoreTick`。Memory 對這類事件只排入 runtime-local ephemeral FIFO，不在 Agent loop 中立即形成心理 state，並於 afterTick 500 統一 flush。

Activity Concurrency v1 的 transient record以 `executionTick` 綁定這個 core checkpoint。Eating 的 `eatingPlate / eatingDirect` 在自己的 canonical Action step只查詢當 tick derived `primaryActivityProgressScale`：沒有 transient或 listening 時為1，speaking時為0並只跳過該 tick 的 consumption/progress；Action、Intent、food contents與 completion owner都不搬到 concurrency runtime。這個 query不消耗 RNG、不建立 World Event，也不跨 tick保存 route／progress mirror。

Activity Continuity 不在 core loop 內插入第二套 execution。若 Agent 在 core chooser 中從 suspended episode重新採納 `read`，core只建立新的 concrete Action；afterTick 75才把 suspended progress移回該新 Action。因為新 Action不會在建立的同一 core tick立刻執行，這個轉移不會漏掉或重複 realized reading feedback。

Furniture Passage Yielding 也不在 core loop 插入第二套 Action。Production Route query 若第一次確認原 navigation goal 的 normal walk unreachable，可以同步 arm existing Action 的 bounded recovery，讓同一次 route query 改往 contact；但 Furniture World mutation 只能在 afterTick 125 的 execution-time re-check 成功後發生。Route query / counterfactual 本身不得 mutation World。

這一段必須保持為同一個明確 checkpoint：若把 core-loop event 改成 event-created 時立即觸發全部 Memory → Appraisal → Relationship → Affect，後執行 Agent 可能在同一 core tick 提前讀到舊 runtime 原本還不可見的 Agent-private state，會改變 emergent decision semantics。

## 4. afterTick

| Order | Implementation Hook ID | Owner | 主要責任 | 為什麼順序有語義 |
|---:|---|---|---|---|
| 50 | `mentalRegulation.settle` | Mental Regulation | 由 pre-core snapshot + core 後 canonical execution 結果產生 awake baseline / realized Activity contributors，原子更新 Stimulation / Relaxation | 必須晚於 core actual execution，且先完成 canonical Need settlement；不回寫本 tick 已發生的 execution |
| 75 | `activityContinuity.settle` | Activity Continuity | 依 core 後 live Action與本 tick canonical read/abort events建立／恢復／完成／終止 episode | 必須晚於 Mental Regulation 50，確保 realized read effect先 settle；又在 Spatial Effects 100前完成 Agent-private continuity lifecycle，不改寫已發生的 core execution |
| 100 | `spatial.effects` | Spatial Effects | 根據 pre-core snapshot 套用 movement / contact / spill 衍生效果 | 要先把物理結果寫回世界，再讓後續 lifecycle 看到正式 world state |
| 125 | `furniturePassageYielding.settle` | Furniture Passage Yielding | 對已 armed recovery 重新驗證 current walk blockage、Furniture dependency / destination / swept transition、opposite-side interaction與 parked counterfactual；actor 已到 contact 時提交 canonical Furniture placement transaction與單一 World Event | 必須晚於 Spatial Effects 100 才讀正式 post-core world geometry；又早於 Sleep Conflict 150 / Intent reconcile 200，讓後續 lifecycle 只看到 relocation 成功或明確 abort後的一致 truth |
| 130 | `tidying.notice` | Tidying | 每 5 ticks 讓清醒、在場的 Human 以自己的 visual availability 更新私有 `misplacedNotices`（位置、起始 tick、是否自己留下）；自己手持時每 tick 記錄。不改物件，也不讀其他居民的記憶。 |
| 150 | `sleepConflict.complete-yield` | Sleep Slot Conflict / Deliberation | responder 實際離開被占用 Slot 後，建立完成讓位的 canonical World Event | 必須晚於 Spatial Effects 與 Passage Yielding settlement確認正式位置、早於 Intent reconcile；不得把 accept response 本身當成 Slot 已釋放 |
| 200 | `intent.reconcile-after` | Active Intent | core Action 結果後先收斂 Intent linkage | 後續 Social Bid / abort recovery 應讀一致 linkage |
| 300 | `socialBid.settle` | Social Bid | annotate new bids/responses、promote response Intent、timeout | same-tick response-before-timeout 的主要 ordering contract |
| 400 | `intent.recover-aborts` | Intent / Interruption | 從本 tick abort event 恢復仍有效的 open Intent | 必須在 Memory Observation Process 前完成本 tick interruption lifecycle |
| 500 | `memory.process-events` | Episodic Memory | FIFO flush core-loop event-created notifications | 保留 core event 在 Agent loop 結束後才形成 Memory/Appraisal/Relationship/Affect 的既有語義 |
| 600 | `socialResponse.resolve-pet-offers` | Social Response | settle captured response interaction，建立對應 world events | 非 core-loop event 經 event-created consumer 同步形成 Memory/Appraisal/Relationship/Affect；hook ID 只是目前 implementation owner |
| 700 | `humanSocial.resolve` | Human Social Response | settle Human social response，建立對應 world events；settle / clear本 tick Human Social transient | event-created consumer 同步 observe，結果仍在 800 前可被目前心理層看見；transient cleanup不能改寫 primary Eating Action / Intent |
| 800 | `memoryDeliberation.correct-initial` | Memory → Deliberation | 修正本 tick core 初始 social target / utility choice | 因此 600/700 的 psychological update 若延後到 800 之後會改變現況 |
| 850 | `deliberation.finalize-decision-evidence` | Deliberation | 將 correction 後仍存活的 initial Action 與 selected structured contributors freeze 成 adopted Decision Evidence | 必須晚於 800，否則會把 provisional target誤標成 final；Presentation只能在此之後讀取 final evidence |
| 900 | `socialOutcome.process` | Requester Social Outcome | 建立 requester-private `privateSocialOutcome`，完成 Appraisal → Relationship → Affect / retention | 這是 private experience path，不是 generic observable World Event observation |

v11.62.0 新增 afterTick 125 `furniturePassageYielding.settle`，鎖定「core navigation query只 arm bounded recovery → core / Spatial Effects完成 → 125 execution-time re-check +唯一 placement transaction/event → 150/200後續 lifecycle」的因果邊界。v11.61.0 新增 Activity Continuity 790 / 1250 / 75，鎖定「先確定可執行 emergency → suspension progress transfer →既有800真正preemption」以及「core actual execution → Mental Regulation 50 → Activity Continuity 75」兩組因果邊界。v11.53.0 新增 beforeTick 1200 `mentalRegulation.capture-execution` 與 afterTick 50 `mentalRegulation.settle`；這兩個 hook 共同鎖定「先 actual execution、後 Mental Regulation settlement」的因果邊界。v11.51.0 沒有新增或重排 hook；它只讓既有 300 → core → 700 checkpoints共同承接單一 execution-local transient。v11.44.0 新增 beforeTick 275 `sleepConflict.respond` 與 afterTick 150 `sleepConflict.complete-yield`；兩者都屬明確 simulation ordering contract。Cleanup-5B-1 起，Presentation refresh/reset 已從 simulation hook manifest移出；因此上表到 `socialOutcome.process` 即是完整 afterTick simulation schedule。v11.35.0 只重排 beforeTick 的 Affect decay 到 responder preparation 之前。v11.15.1 的 Relationship target preference、v11.15.2 的 Relationship responder bias、v11.16.0 Physical Profile Foundation、v11.17.0 Passage Profile + multi-mode feasibility、v11.18.0 Route Semantics Split、v11.19.0 Locomotion Execution + Posture Transition、v11.20.0 Dynamic Congestion、v11.26.0 Vertical Structure Traversal 與 v11.27.0 Furniture Orientation 都**不新增 simulation runtime hook、也不改上述 order**。Relationship consumers仍只在既有 target/response evaluation 中讀 derived signal；Physical / Passage / Crowding / Structure traversal在 state construction或同步 Spatial route query／Debug projection中即時計算。v11.19.0 的 locomotion lifecycle仍發生在既有 **core tick → per-Agent `stepAction()` → `moveToward()`** 執行邊界；v11.20.0 讓每次 route planning / next-edge execution讀取當下 Crowd Profile，而 v11.26.0 只把明確 Structure endpoint edge納入同一 route query、把 Structure clearance送入既有 Passage/Crowding，以及把 movement direction擴成 XYZ。沒有 Structure/Crowding beforeTick / afterTick phase，也沒有 persistent route / passage / congestion queue/cache。因此 pipeline ordering仍與既有 hook contract相同；版本推進代表同步 route / movement semantics改變，不代表多一個 runtime hook stage。

## 4.1 Presentation runtime observers

Presentation observer registry與 simulation runtime-hook manifest分離。Simulation manifest可以在 UI 尚未載入時完成 finalize；UI 之後透過 `registerRuntimeObserver` 註冊 refresh/reset observer。Dispatcher固定先完成全部 simulation hooks，再執行對應 observer phase，因此 observer order只決定 Presentation 內部相對順序，不會改變同 tick 的 simulation visibility。

### afterTick observers

| Order | Observer ID | Owner | 責任 |
|---:|---|---|---|
| 1000 | `uiObservability.render-mobile-summary` | Presentation | 更新 mobile derived summary |
| 1100 | `residentView.schedule` | Presentation | 排程 Resident View layering / render |
| 1150 | `relationshipView.schedule` | Presentation | 排程 Relationship readable/debug projection |

Perf-4 不改這份 registry或 observer order。Manual `step(10)` 由 `src/ui/core.js` 的 Presentation batch controller持有：第一個完整 tick前先 yield，之後每個完整 `E.tick()`之間 yield。Intermediate tick仍會依序呼叫三個 afterTick observer，但 handler看見 UI-only intermediate batch context時只 defer / coalesce projection；final tick才真正更新 Mobile Summary / Resident / Relationship，隨後 core full render一次。單一 `E.tick()` 內沒有 yield或 cancellation checkpoint，所以本表的 simulation hook ordering與 same-tick visibility完全不變。

### afterReset observers

| Order | Observer ID | Owner | 責任 |
|---:|---|---|---|
| 600 | `uiObservability.reset` | Presentation | 重畫 mobile summary |
| 700 | `residentView.reset` | Presentation | 重設／排程 Resident View |
| 750 | `relationshipView.reset` | Presentation | 重設／排程 Relationship projection |

所有 observer 都是 state projection / refresh；不得把 Presentation side effect 寫回 simulation truth。Observer registry不參與 simulation hook manifest completeness。

## 5. `episodicMemoryCreated` 支線

每當一筆新的 generic episodic memory 真正建立時，會同步進入另一條具名 pipeline：

```mermaid
flowchart LR
    M[episodic memory created] --> H50[50 Learned Habit Consolidation]
    H50 --> P100[100 Base Appraisal]
    P100 --> P200[200 Social Response Appraisal]
    P200 --> P300[300 Human Social Appraisal]
    P300 --> P350[350 Relationship Consolidation]
    P350 --> P400[400 Affect Update]
```

| Order | Implementation Hook ID | Owner | 責任 |
|---:|---|---|---|
| 50 | `dailyLifeLearnedHabit.consolidate` | Daily Life Learned Habit | 只在 actor 自己已形成的 episodic memory跨過 audited realized Activity threshold 時更新 Agent-private Learned Habit |
| 100 | `appraisal.base` | Appraisal | 建立 baseline / semantic appraisal |
| 200 | `appraisal.social-response` | Social Response Appraisal | 覆蓋／補充目前 response-specific appraisal |
| 300 | `appraisal.human-social` | Human Social Appraisal | 處理 Human social response appraisal |
| 350 | `relationship.consolidate` | Relationship | 對 audited direct relational evidence 以完成的 historical appraisal 更新 directional slow state；不符合 evidence gate 時 no-op |
| 400 | `affect.from-appraisal` | Affect | 由完成的 historical appraisal 更新 current Affect |

這條支線**不是 afterTick 固定第 N 步**。它何時發生取決於 Memory consumer 的 delivery：非 core-loop event 可同步建立 memory；core-loop event 則在 afterTick 500 FIFO flush 時建立。

`privateSocialOutcome` 是例外：目前不走 `episodicMemoryCreated` dispatcher，而由 requester-private path 建立 memory → appraise → 呼叫同一 `E.consolidateRelationshipFromMemory(...)` policy → Affect → prune。兩種 experience lifecycle 的統一是已記錄的 deferred architecture cleanup，不阻塞 Relationship Foundation。

## 6. afterReset

| Order | Implementation Hook ID | Owner | 責任 |
|---:|---|---|---|
| 100 | `intent.normalize-reset` | Active Intent | 收斂 Action ↔ Intent linkage |
| 200 | `socialBid.normalize-reset` | Social Bid | 初始化／清理 `observedSocialBids` |
| 300 | `memory.normalize-reset` | Episodic Memory | 清空 deferred FIFO，初始化／dedupe／prune memory state |
| 400 | `affect.normalize-reset` | Affect | 正規化 current Affect |
| 500 | `memoryRetention.normalize-reset` | Memory Retention | 套用 bounded retention / salience cap |

Activity Continuity 的 `activityEpisode` 由 initial-state schema owner初始化為 `null`；reset 建立全新 canonical state，不需要額外 afterReset mirror normalization。Relationship persistent state 由 `src/systems/relationship/state.js` 的 initial-state layer 建立；目前不需要 simulation-level afterReset normalization hook。Physical Profile 由 `src/systems/physical.js` 的 initial-state layer建立；PassageProfile 完全 derived，不保存 state cache。v11.19 Locomotion schema在 initial state建立最小 `agent.locomotion` execution state；它不需要 simulation-level afterReset hook，新的 reset state直接回到 `{ mode:null, phase:'idle' }`。v11.20+ Crowding完全 derived / uncached；v11.26 Structure connection / Passage從 canonical state同步派生；v11.27 Furniture orientation由 shared resolver產生 resolved geometry；v11.28 Furniture metric solids、positioned Passage options與 Slot approach/egress也沿用既有 authoring / Spatial / core Action owners。這些都不建立 reset-normalized mirror state，也不新增 afterReset hook。

## 7. Event-created / Memory observation lifecycle

PR #45 / #46 先把舊 hybrid wrapper + marker-sweep 的可見時點鎖成 deterministic baseline；目前正式 lifecycle 改為：

```text
core addEvent
  ├─ commit canonical event to state.events / state.causes
  └─ dispatch event-created notification
       ├─ outside core Agent loop → Memory observes synchronously
       └─ during core Agent loop  → Memory queues event reference
                                  ↓
                         afterTick 500 Memory Observation Process
                                  ↓ FIFO flush
                 Memory → Appraisal → Relationship → Affect
```

- **Event creation ownership**：`E.addEvent === E.CORE_ADD_EVENT`；Memory 不得再以 `E.addEvent = ...` 攔截 core API。
- **Listener contract**：Memory 使用具名 `memory.episodic-observation` event-created listener。Listener registry 是 runtime extension mechanism，不是 simulation state。
- **Non-core producers**：beforeTick / afterTick extension 與 tick 外 direct API 維持同步 observation；`event.tick` 作 creation-time provenance。
- **Core-loop producers**：event-created notification 仍在建立時發出，但 Memory 只 queue，不立即改 Agent-private state；FIFO 在 afterTick 500 flush，保留同 tick Agent sequential decision boundary。
- **Exactly once**：同一 source event 仍只產生一個 Agent-local episode；重複 delivery / re-observation 不得重複 Appraisal / Relationship consolidation / Affect。
- **Relationship gate**：Relationship hook 只對 audited direct relational evidence 生效；一般 episode雖經同一 hook，也只 no-op，不把 `agency === other` 自動解讀成人際關係。
- **No persistent mirror**：deferred queue 是 Memory runtime-local ephemeral integration state，不寫入 canonical simulation state。
- **No marker sweep**：`memory.capture-events` 與 newest-event marker 已移除；Memory 不再掃 `state.events` 推斷「哪些事件剛發生」。Activity Continuity 的1250 marker只服務其單一 tick lifecycle settlement，不是 Memory event discovery也不寫入 state。
- **Private outcome remains separate**：`privateSocialOutcome` 仍是 requester-private experience path，不折進 generic World Event observation；它只可更新 requester 自己的 directional Relationship。

PR #45 / #46 的 timing regressions是這個 lifecycle 的 compatibility contract：tick 外 direct API、pre-core Human social offer、core-loop world event、Social Response Resolve 600、Human Social Resolve 700 都必須維持原有心理可見時點與 `event.tick → observedTick` provenance。Relationship consolidation 在這些既有心理 checkpoint 中維持 order 350；v11.15.1 target preference 與 v11.15.2 responder bias 都只讀已存在的 Relationship derived signal，不改 event delivery mode。

## 8. 哪些 order / boundary 變更必須視為 semantic change

至少以下調整不得當成純 refactor：

1. 任一 observable event producer 從 core-loop 移到非 core-loop（或反向），因為會改變 Memory delivery mode。
2. `Memory Observation Process` 500 相對 core tick / downstream decision hooks 的位置改變。
3. `Social Bid Settle` 相對 requester timeout / response annotation 的位置改變。
4. `Social Response Resolve` 600 / `Human Social Resolve` 700 與 `Memory-to-Deliberation Correction` 800 的相對位置改變。
5. Affect Decay 移到 core tick 後，或 Appraisal / Relationship / Affect 支線順序改變。
6. Relationship consolidation 被移到 historical Appraisal 完成前，或開始讀 Current Affect / raw event 推定關係。
7. Soft Reconsideration / Activity Continuity Emergency Suspension / Replan-Preemption / Intent Reconcile 的相對順序改變，或790開始在 emergency feasibility尚未成立前提前 suspend。
8. Mental Regulation 50 與 Activity Continuity 75 的相對順序改變，使 episode settlement早於同 tick realized read Need effect。
9. Furniture Passage Yielding 的 runtime Furniture mutation 被移到 core route query / counterfactual，或 afterTick 125 被移到 Spatial Effects 100 之前／Sleep Conflict 150 之後，造成同 tick geometry visibility 改變。
10. presentation hook 提前進入 simulation hooks，或開始回寫 canonical state。
11. event-created listener 開始持有第二份 persistent World Event truth，或 core `E.addEvent` ownership 被 extension 取代。
12. `privateSocialOutcome` 被誤改成 generic observable World Event memory，或 requester-private Relationship evidence 遠端更新 counterpart。
13. Adopted Decision Evidence finalization 被移到 Memory→Deliberation correction 800 之前，或 Presentation / current-derived Inspector evaluation開始回寫／替代 frozen final evidence。
14. Activity Concurrency transient 被排到 `humanSocial.prepare → core eating progress → humanSocial.resolve` 之外，或跨 execution tick 殘留並影響後續 primary progress；這會改變同 tick compatibility / interference semantics。
15. Activity Continuity resume 被改成 hook-level auto Action，或 ongoing/suspended progress同時保留兩份 canonical copy。

這些變更都應同步更新：

- 本文件；
- `tests/runtime-hook-pipeline.mjs`；
- 受影響 subsystem 的 focused timing / Relationship regression；
- Notion Architecture / 相關 Current Design 權威頁。

## 9. Source of truth / regression

- runtime source of truth：各 subsystem 的 `registerRuntimeHook(phase, id, handler, order)` 與 core event-created listener registration。
- hook registry：`E.listRuntimeHooks(phase)`。
- event-created consumer registry：`E.listEventCreatedListeners()`。
- architecture guard：`tests/runtime-hook-pipeline.mjs` 鎖 exact simulation hook ID / order，並拒絕 extension-owned lifecycle wrapper。
- Furniture Passage Yielding causal guard：`tests/furniture-passage-yielding.mjs` 鎖 fixed parked authoring、observation boundary、3D destination / swept transition、dependency reject、opposite-side contact、normal-walk counterfactual、production route-query recovery arm、runtime placement transaction、current visual opacity與 single canonical Event。
- Activity Continuity causal guard：`tests/activity-continuity-read-resume.mjs` 鎖 Agent-private episode ownership、realized-read start、emergency suspension、單一 progress owner、normal-Deliberation resume、ordinary winner abandonment、natural completion與 target invalidation。
- Activity Concurrency causal guard：`tests/activity-concurrency-eating-social.mjs` 鎖 baseline eating、listening zero-penalty、speaking local pause、same-Action continuation、Social provenance、sleep incompatibility與 transient cleanup。
- Relationship Foundation causal guard：`tests/relationship-foundation.mjs` 鎖 directional ownership、audited evidence、private outcome boundary、exactly-once、Memory pruning independence 與 boundedness。
- Relationship Target Preference causal guard：`tests/relationship-target-preference.mjs` 鎖 bounded relationship delta、Memory + Relationship + distance target ranking、action-level utility isolation、負向不 hard-ban，以及 generic animal affordance eligibility。
- Relationship Responder Bias causal guard：`tests/relationship-responder-bias.mjs` 鎖 responder → requester directional signal、Human / animal bounded response delta、reverse-direction isolation、general Action utility isolation、World Event privacy 與 no persistent score cache。
- Physical / Passage causal guard：`tests/physical-profile-foundation.mjs` 與 `tests/passage-profile-multimode.mjs` 鎖 multi-mode envelope、passage height/width、walk-only A* 與 no-auto-crawl boundary；不引入新的 hook-order assertion，因本 slice 沒有新增 lifecycle stage。
- presentation hook / decorator 的 exact ordering 另由 presentation / browser regression 鎖定；它們不能被誤讀成 simulation pipeline stage。

若 source registry、focused regression 與本文不一致，以 current executable source + regression 為準，並在同一修正中同步本文；不得讓舊文件 ordering 反過來覆蓋現行已驗證 runtime。

## Unified Sleep Disturbance v1

No runtime hook is added or reordered. The existing tick advances time/noise TTL and needs drift; sleeping execution applies existing recovery, then evaluates persistent disturbance on the updated state. Entry uses the same admission/actual local opportunity check before settle; interaction wake still uses the existing RNG path.
