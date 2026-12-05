import test from 'node:test';
import assert from 'node:assert/strict';
import {matchesPackageMetric as pkg,matchesFoundMetric as found,isPackageAttention,initialPackageFilters,collectedDateKey} from '../src/lib/dashboardFilters.ts';
const today='2026-12-05', soon='2026-12-19';
const packages=[
 {id:'a',status:'Received',receivedDateKey:today},
 {id:'b',status:'Awaiting Pickup',receivedDateKey:'2026-12-04'},
 {id:'c',status:'Transferred',receivedDateKey:today},
 {id:'d',status:'Exception / Investigation',receivedDateKey:today},
 {id:'e',status:'Collected',receivedDateKey:'2026-12-01',releasedAt:new Date(2026,11,5,0,1)},
 {id:'f',status:'Collected',receivedDateKey:today,releasedAt:new Date(2026,11,4,23,59)},
 {id:'g',status:'Donated',receivedDateKey:today},
 {id:'h',status:'Collected',receivedDateKey:today,releasedAt:{toDate:()=>new Date(2026,11,5,23,59)}},
];
test('receipt count includes every status',()=>assert.deepEqual(packages.filter(p=>pkg(p,'received-today',today)).map(p=>p.id),['a','c','d','f','g','h']));
test('pickup excludes exception and terminal states',()=>assert.deepEqual(packages.filter(p=>pkg(p,'awaiting-pickup',today)).map(p=>p.id),['a','b','c']));
test('collected today uses release day not receipt day',()=>assert.deepEqual(packages.filter(p=>pkg(p,'collected-today',today)).map(p=>p.id),['e','h']));
test('local midnight and invalid timestamps',()=>{assert.equal(collectedDateKey(new Date(2026,11,4,23,59)),'2026-12-04');assert.equal(collectedDateKey('invalid'),'');assert.equal(collectedDateKey(null),'');});
test('drilldown initial controls',()=>{assert.deepEqual(initialPackageFilters('collected-today'),{status:'Collected',age:'collected-today'});assert.deepEqual(initialPackageFilters('received-today'),{status:'all',age:'today'});assert.deepEqual(initialPackageFilters('awaiting-pickup'),{status:'pickup',age:'all'});assert.deepEqual(initialPackageFilters(),{status:'active',age:'all'});});
const items=[
 {id:'a',status:'Unclaimed',retentionDeadline:today},
 {id:'b',status:'Potential Match',retentionDeadline:soon},
 {id:'c',status:'Claim Pending',retentionDeadline:'2026-12-20'},
 {id:'d',status:'Transferred',retentionDeadline:'2026-12-01'},
 {id:'e',status:'Awaiting Shipment',retentionDeadline:soon},
 {id:'f',status:'Pending Disposal',retentionDeadline:'2027-01-01'},
 {id:'g',status:'Claimed',retentionDeadline:today},
 {id:'h',status:'Disposed',retentionDeadline:today},
 {id:'i',status:'Unclaimed',retentionDeadline:''},
];
test('unclaimed scope exact',()=>assert.deepEqual(items.filter(i=>found(i,'unclaimed',today,soon)).map(i=>i.id),['a','b','c','d','i']));
test('retention includes due and overdue open items only',()=>assert.deepEqual(items.filter(i=>found(i,'retention',today,soon)).map(i=>i.id),['a','b','d','e']));
test('attention reconciles both inventories without duplicates',()=>{assert.deepEqual(packages.filter(isPackageAttention).map(p=>p.id),['d']);assert.deepEqual(items.filter(i=>found(i,'attention',today,soon)).map(i=>i.id),['a','d','f']);});
