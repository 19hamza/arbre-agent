const test=require('node:test');
const assert=require('node:assert/strict');
const M=require('../www/model');
test('quoted CSV preserves BOM, CRLF, embedded lines and commas',()=>{
  assert.deepEqual(M.parseCsv('\ufeffcle,valeur\r\n"texte","a,b\n""c"""\r\n'),[['cle','valeur'],['texte','a,b\n"c"']]);
  assert.throws(()=>M.parseCsv('a,"b'),/incomplet/);
});
test('empty cells are not zero, numeric French formatting works',()=>{
  assert.equal(M.num(''),null);assert.equal(M.num('11,3'),11.3);assert.equal(M.metric('', 'mm'),'—');assert.equal(M.metric('0','s'),'0 s');
});
test('lookup respects stable keys and removes logically deleted rows',()=>{
  assert.deepEqual(M.mapRows([['cle','valeur'],['statut','PAS_BESOIN']]),{statut:'PAS_BESOIN'});
  assert.deepEqual(M.activeWaterings([{id:'A',date:'2026-12-01',supprime:'TRUE'},{id:'B',date:'2026-12-02',supprime:false},{id:'C',date:'2026-12-04'}]).map(x=>x.id),['C','B']);
  assert.throws(()=>M.records([['foo']], 'id'),/invalide/);
});
test('pending revision supersedes a prior agent status; no decision is inferred',()=>{
  const now=new Date('2026-12-31T18:01:00+01:00');
  const state={statut:'ARROSER',derniere_analyse:'2026-12-31T18:00:00+01:00',arrosages_revision_analysee:4};
  assert.equal(M.stateOf(state,{arrosages_revision:4},now).code,'ARROSER');
  assert.equal(M.stateOf(state,{arrosages_revision:5},now).pending,true);
  assert.equal(M.stateOf(state,{arrosages_revision:4},now).stale,false);
  assert.equal(M.stateOf(state,{arrosages_revision:4},new Date('2027-01-01T00:01:00+01:00')).stale,true);
});
test('validation accepts unknown duration and rejects bad/future dates, hours and durations',()=>{
  const now=new Date('2026-12-31T18:00:00+01:00');
  assert.deepEqual(M.validateWatering('2026-12-18','','',now),{date:'2026-12-18',heure:'',duree_sec:''});
  assert.equal(M.validateWatering('2026-12-31','17:00','40',now).duree_sec,40);
  for(const [d,h,t] of [['2026-02-30','',''],['2027-01-01','',''],['2026-12-31','18:01',''],['2026-12-20','25:00',''],['2026-12-20','','-1'],['2026-12-20','','2.5']])assert.throws(()=>M.validateWatering(d,h,t,now));
});
