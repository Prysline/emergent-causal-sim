import fs from 'node:fs';
import assert from 'node:assert/strict';
import {parseCallerTicks,rankCallerTicks,callerPeakTicks,callerTickAttribution} from './helpers/engine-cost-attribution.mjs';

const workflowDir=new URL('../.github/workflows/',import.meta.url);
const testDir=new URL('./',import.meta.url);
const workflows=fs.readdirSync(workflowDir).filter(name=>name.endsWith('.yml')).sort();
assert.deepEqual(workflows,['browser-regression.yml','node-regression-github.yml','node-regression.yml'],'current workflow ownership must stay consolidated to Browser + canonical Node + manual GitHub fallback');

const node=fs.readFileSync(new URL('../.github/workflows/node-regression.yml',import.meta.url),'utf8');
const nodeGithub=fs.readFileSync(new URL('../.github/workflows/node-regression-github.yml',import.meta.url),'utf8').replace(/\r\n/g,'\n');
// Windows checkouts may use CRLF; compare workflow structure independently of line endings.
const browser=fs.readFileSync(new URL('../.github/workflows/browser-regression.yml',import.meta.url),'utf8').replace(/\r\n/g,'\n');
assert.doesNotMatch(node,/feature\//,'Node regression must not retain historical feature-branch triggers');
assert.doesNotMatch(browser,/feature\//,'Browser regression must not retain historical feature-branch triggers');
assert.match(node,/workflow_call:/,'Canonical Node regression must remain reusable by the manual GitHub fallback workflow');
assert.match(node,/default:\s*self-hosted/,'Canonical Node regression must default directly to the self-hosted runner');
assert.doesNotMatch(node,/runner-fallback-action|determine-runner|SELF_HOSTED_RUNNER_STATUS_TOKEN/,'Canonical Node regression must not depend on a GitHub-hosted selector before self-hosted execution');
assert.match(nodeGithub,/workflow_dispatch:/,'GitHub-hosted Node fallback must remain manual-only');
assert.doesNotMatch(nodeGithub,/\bpush:|pull_request:/,'GitHub-hosted Node fallback must not run automatically');
assert.match(nodeGithub,/uses:\s*\.\/\.github\/workflows\/node-regression\.yml/,'Manual GitHub fallback must reuse the canonical Node regression workflow');
assert.match(nodeGithub,/runner:\s*ubuntu-latest/,'Manual GitHub fallback must explicitly select ubuntu-latest');
assert.match(nodeGithub,/food_semantic_comparison:\s*\n\s*description:[^\n]+\n\s*type: boolean\n\s*required: false\n\s*default: false/,'Semantic comparison must be opt-in');
assert.ok(nodeGithub.includes('if(!semanticComparison)assert.deepEqual(head.stateHashes,base.stateHashes)'),'Default baseline equality remains mandatory');
assert.ok(nodeGithub.includes('assert.deepEqual(headOff.stateHashes,head.stateHashes)'),'Head trace parity remains mandatory even for changed semantics');

const browserPullRequest=browser.match(/pull_request:\s*([\s\S]*?)workflow_dispatch:/)?.[1]||'';
// Draft PRs already run CI. Becoming ready must not repeat an unchanged head.
const nodePullRequest=node.match(/pull_request:\s*([\s\S]*?)workflow_call:/)?.[1]||'';
for(const [name,trigger] of [['Node',nodePullRequest],['Browser',browserPullRequest]]){
  assert.match(trigger,/^\s*branches:\s*\[main\]\s*$/m,name+' PR CI must target main');
  assert.match(trigger,/^\s*types:\s*\[opened,\s*synchronize,\s*reopened\]\s*$/m,name+' PR CI must run on open, new commits and reopen, not ready_for_review');
  assert.doesNotMatch(trigger,/\bready_for_review\b/,name+' PR CI must not repeat on ready-for-review');
}
assert.match(node,/^  push:\r?\n    branches: \[main\]\s*$/m,'Node post-merge main verification must remain enabled');
assert.match(browserPullRequest,/paths:\s*/,'Browser pull requests must use the conservative path-aware trigger');
const browserPathRules=[
  "      - '**'",
  "      - '!docs/**'",
  "      - '!README.md'",
  "      - '!LICENSE'",
  "      - '!tests/**'",
  "      - 'tests/browser-*.mjs'",
  "      - 'tests/helpers/**'",
  "      - '!.github/workflows/node-regression.yml'",
  "      - '!.github/workflows/node-regression-github.yml'"
];
for(const rule of browserPathRules)assert.ok(browserPullRequest.includes(rule),'Browser path policy must retain '+rule);
assert.ok(browserPullRequest.indexOf("      - '**'")<browserPullRequest.indexOf("      - '!tests/**'"),'Browser path policy must start broad before excluding Node-only tests');
assert.ok(browserPullRequest.indexOf("      - '!tests/**'")<browserPullRequest.indexOf("      - 'tests/browser-*.mjs'"),'Browser tests must be re-included after the broad tests exclusion');
assert.ok(browserPullRequest.indexOf("      - '!tests/**'")<browserPullRequest.indexOf("      - 'tests/helpers/**'"),'Shared test helpers must be re-included after the broad tests exclusion');
assert.doesNotMatch(browserPullRequest,/!\.github\/workflows\/browser-regression\.yml/,'Browser workflow changes must continue to trigger Browser regression');

const semanticNodeTests=[
  'tests/state-regression.mjs',
  'tests/horizontal-geometry-foundation.mjs',
  'tests/spatial-z-identity.mjs',
  'tests/physical-profile-foundation.mjs',
  'tests/pose-envelope-static-fit.mjs',
  'tests/passage-profile-multimode.mjs',
  'tests/route-semantics.mjs',
  'tests/metric-route-locomotion.mjs',
  'tests/locomotion-execution-posture.mjs',
  'tests/dynamic-congestion.mjs',
  'tests/crowding-8-direction.mjs',
  'tests/relationship-foundation.mjs',
  'tests/relationship-target-preference.mjs',
  'tests/relationship-responder-bias.mjs',
  'tests/affect-responder-bias.mjs',
  'tests/presentation-observability.mjs',
  'tests/standing-responsibility.mjs'
];
for(const path of semanticNodeTests)assert.ok(node.includes(path),'Node regression must cover '+path);

const browserTests=[
  'tests/browser-social-response-qa.mjs',
  'tests/browser-human-social-response-qa.mjs',
  'tests/browser-memory-salience-qa.mjs',
  'tests/browser-memory-deliberation-qa.mjs',
  'tests/browser-social-outcome-memory-qa.mjs',
  'tests/browser-observability-controls-qa.mjs',
  'tests/browser-resident-view-qa.mjs',
  'tests/browser-world-authoring-editor-qa.mjs',
  'tests/browser-runtime-hook-pipeline-qa.mjs',
  'tests/browser-step-batch-performance-qa.mjs',
  'tests/browser-standing-responsibility-qa.mjs'
];
for(const path of browserTests)assert.ok(browser.includes(path),'Browser regression must cover '+path);

const retiredTests=[
  'browser-resident-view-v1140-qa.mjs',
  'dynamic-congestion-v1200.mjs',
  'locomotion-execution-posture-v1190.mjs',
  'passage-profile-multimode-v1170.mjs',
  'physical-profile-foundation-v1160.mjs',
  'presentation-observability-v1140.mjs',
  'relationship-foundation-v1150.mjs',
  'relationship-responder-bias-v1152.mjs',
  'relationship-target-preference-v1151.mjs',
  'route-semantics-v1180.mjs',
  'spatial-z-identity-v1220.mjs',
  'v11-state-regression.mjs',
  'browser-appraisal-qa.mjs',
  'browser-affect-qa.mjs'
];
const currentTests=new Set(fs.readdirSync(testDir));
for(const name of retiredTests)assert.equal(currentTests.has(name),false,'retired test path must not remain current: '+name);

assert.match(browser,/fail-fast:\s*false/,'Browser matrix must report every current suite rather than stop at the first failure');
assert.match(browser,/suite:\s*resident-view[\s\S]*extra_test:\s*tests\/browser-runtime-hook-pipeline-qa\.mjs/,'Resident View matrix case must retain runtime-hook browser coverage');
// Manual diagnostics must never replace or enlarge the mandatory PR matrix.
const browserQaJob=browser.match(/^  browser-qa:\n([\s\S]*?)(?=^  playback-benchmark:)/m)?.[1]||'';
const playbackJob=browser.match(/^  playback-benchmark:\n([\s\S]*?)(?=^  engine-caller-attribution:)/m)?.[1]||'';
const callerJob=browser.match(/^  engine-caller-attribution:\n([\s\S]*)$/m)?.[1]||'';
assert.match(browser,/^      engine_caller_attribution:\n        description: [^\n]+\n        type: boolean\n        required: false\n        default: false$/m,'C1 must be explicitly opted in');
assert.ok(browserQaJob.includes("    if: ${{ github.event_name != 'workflow_dispatch' || (!inputs.playback_benchmark && !inputs.engine_caller_attribution) }}"),'PR/default manual regression remains mandatory; diagnostic dispatch skips the matrix');
assert.ok(playbackJob.includes("    if: ${{ github.event_name == 'workflow_dispatch' && inputs.playback_benchmark }}"),'Autoplay benchmark must remain manual-only');
assert.ok(callerJob.includes("    if: ${{ github.event_name == 'workflow_dispatch' && inputs.engine_caller_attribution }}"),'C1 must remain manual-only');
assert.match(callerJob,/node tests\/browser-engine-cost-attribution\.mjs/,'C1 manual job must execute the diagnostic');
assert.doesNotMatch(browserQaJob,/browser-engine-cost-attribution\.mjs/,'C1 must not be a routine matrix suite');
// C3 remains a bounded opt-in diagnostic, independent of autoplay's 720-tick option.
assert.match(browser,/^      caller_ticks:\n        description: [^\n]+\n        type: choice\n        required: true\n        default: '10'\n        options: \['10', '100'\]$/m);
assert.ok(callerJob.includes("CALLER_TICKS: ${{ inputs.caller_ticks || '10' }}"));
assert.ok(callerJob.includes('node tests/browser-engine-cost-attribution.mjs --ticks="$CALLER_TICKS"'));
assert.doesNotMatch(browserQaJob,/CALLER_TICKS|caller_ticks/);
assert.doesNotMatch(playbackJob,/CALLER_TICKS|caller_ticks/);
assert.equal(parseCallerTicks([]),10);
assert.equal(parseCallerTicks(['--ticks=10']),10);
assert.equal(parseCallerTicks(['--ticks=100']),100);
for(const args of [['--ticks=720'],['--ticks=0'],['--ticks=010'],['--ticks=100','--ticks=10'],['--unknown']])assert.throws(()=>parseCallerTicks(args),RangeError);
const ranking=rankCallerTicks([{after:96,engineMs:5000},{after:86,engineMs:5000},{after:1,engineMs:1000},{after:2,engineMs:0}],{1:{feasibility:10,passage:0},86:{feasibility:20,passage:30},96:{feasibility:10,passage:40}},2);
assert.deepEqual(ranking.engine.map(x=>x.tick),[86,96]);
assert.deepEqual(ranking.feasibility.map(x=>x.tick),[86,1]);
assert.deepEqual(ranking.passage.map(x=>x.tick),[96,86]);
assert.deepEqual(callerPeakTicks(ranking),[1,86,96]);
assert.deepEqual(rankCallerTicks([{after:1,engineMs:0}]),{engine:[],feasibility:[],passage:[]});
const tree=[
  {tick:86,id:3,parent:2,kind:'search',inclusiveMs:8,feasibility:7,passage:9,edgeKeys:['example']},
  {tick:86,id:2,parent:1,kind:'choose',inclusiveMs:10,feasibility:2,passage:1},
  {tick:86,id:1,parent:null,kind:'core',inclusiveMs:12,feasibility:1,passage:2},
  {tick:96,id:4,parent:null,kind:'hook',inclusiveMs:99,feasibility:100,passage:100}
];
const attribution=callerTickAttribution(tree,86);
assert.deepEqual(attribution.roots[0].subtreeQueries,{feasibility:10,passage:12});
assert.equal(attribution.topByQueries[0].id,2);
assert.deepEqual(attribution.topByQueries[0].subtreeQueries,{feasibility:9,passage:10});
assert.deepEqual(attribution.top.find(x=>x.id===3).parents.map(x=>x.kind),['choose','core']);
assert.equal('edgeKeys' in attribution.top.find(x=>x.id===3),false);
console.log('Workflow architecture regression: ok');
