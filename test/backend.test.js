const test=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const source=fs.readFileSync(require('node:path').join(__dirname,'../apps-script/Code.gs'),'utf8');
function sandbox({dotEmail="",mailFails=false}={}){
  const tabs={
    PARAMETRES:[['cle','valeur'],['arrosages_revision',0],['demande_analyse_id',''],['demande_analyse_le',''],['debit_tuyau_l_min',15]],
    ETAT_ACTUEL:[['cle','valeur'],['statut','ARROSER'],['arrosages_revision_analysee',0]],
    ARROSAGES:[['id','date','heure','duree_sec','volume_estime_l','supprime','date_creation','date_modification','source','commentaire'],['A001','2026-12-01','','','',false,'2026-12-02T10:00:00+01:00','2026-12-02T10:00:00+01:00','UTILISATEUR','Déclaré']],
    METEO:[['date','type','pluie_mm','temperature_min_c','temperature_max_c','probabilite_pluie_jour_pct','probabilite_pluie_nuit_pct','temperature_actuelle_c','source','source_url','recupere_le','commentaire']],
    ANALYSES:[['analyse_id','date_analyse','declencheur','statut','duree_recommandee_sec','volume_recommandee_l','humidite_sol_pct','temperature_exterieure_c','pluie_7j_mm','pluie_3j_mm','dernier_arrosage','qualite_donnees','justification','arrosages_revision_analysee']]
  };
  const names=Object.keys(tabs);let writes=0,locked=false;const mails=[];
  const book={getId:()=> 'sheet',getSheetByName(name){if(!tabs[name])return null;return {getLastRow:()=>tabs[name].length,getMaxRows:()=>1000,getSheetId:()=>names.indexOf(name),getRange:()=>({getValues:()=>structuredClone(tabs[name])})};}};
  const token='x'.repeat(48);
  const c=vm.createContext({
    Date, Utilities:{formatDate(d,z,fmt){if(fmt==='yyyy-MM-dd')return '2026-12-31';if(fmt==='HH:mm')return '23:59';return d.toISOString();}},
    PropertiesService:{getScriptProperties:()=>({getProperty:k=>k==='ACCESS_TOKEN'?token:k==='DOT_EMAIL'?dotEmail:k==='SPREADSHEET_ID'?'sheet':null})},
    LockService:{getScriptLock:()=>({tryLock:()=>{locked=true;return true;},hasLock:()=>locked,releaseLock(){locked=false;}})},
    MailApp:{sendEmail(mail){assert.equal(locked,false);if(mailFails)throw Error('Email unavailable');mails.push(mail);}},
    console:{warn(){}},
    SpreadsheetApp:{openById:id=>{assert.equal(id,'sheet');return book;}},
    ContentService:{MimeType:{JSON:'json'},createTextOutput:t=>({setMimeType:()=>JSON.parse(t)})},
    Sheets:{Spreadsheets:{batchUpdate({requests},id){
      assert.equal(id,'sheet');writes++;
      for(const req of requests){const {start,rows}=req.updateCells;const table=tabs[names[start.sheetId]];for(let i=0;i<rows.length;i++){table[start.rowIndex+i]??=[];rows[i].values.forEach((v,j)=>{const a=v.userEnteredValue;table[start.rowIndex+i][start.columnIndex+j]=a?Object.values(a)[0]:'';});}}
    }}}
  });
  vm.runInContext(source,c);
  const call=(action,payload,secret=token)=>c.doPost({postData:{contents:JSON.stringify({action,token:secret,payload})}});
  return {tabs,call,writes:()=>writes,mails};
}
test('authorization required and snapshot does not contain token',()=>{
  const s=sandbox();assert.equal(s.call('snapshot',null,'bad').ok,false);
  const r=s.call('snapshot');assert.equal(r.ok,true);assert.equal(r.data.waterings[0].id,'A001');assert.equal(r.data.params.arrosages_revision,0);
  assert.equal(s.writes(),0);
});
test('atomic add + revision, replay does not duplicate, then edit and soft delete',()=>{
  const s=sandbox();
  const add={operation:'add',id:'A002',requestId:'req1',date:'2026-12-20',heure:'10:00',duree_sec:40};
  assert.equal(s.call('mutate',add).data.revision,1);
  assert.equal(s.tabs.ARROSAGES[2][4],10);assert.equal(s.tabs.PARAMETRES[1][1],1);assert.equal(s.tabs.PARAMETRES[2][1],'req1');
  assert.equal(s.call('mutate',add).data.revision,1);assert.equal(s.tabs.ARROSAGES.length,3);assert.equal(s.writes(),1);
  const edit={operation:'update',id:'A002',requestId:'req2',expectedModified:s.tabs.ARROSAGES[2][7],date:'2026-12-21',heure:'',duree_sec:20};
  assert.equal(s.call('mutate',edit).data.revision,2);assert.equal(s.tabs.ARROSAGES[2][1],'2026-12-21');assert.equal(s.tabs.ARROSAGES[2][4],5);
  assert.equal(s.call('mutate',{...edit,requestId:'req3',expectedModified:'old'}).ok,false);
  const del={operation:'delete',id:'A002',requestId:'req4',expectedModified:s.tabs.ARROSAGES[2][7]};
  assert.equal(s.call('mutate',del).data.revision,3);assert.equal(s.tabs.ARROSAGES[2][5],true);assert.equal(s.tabs.ARROSAGES.length,3);assert.equal(s.tabs.ETAT_ACTUEL[1][1],'ARROSER');
});
test('server validates future date and unknown duration',()=>{
  const s=sandbox();const a={operation:'add',id:'new',requestId:'req1',date:'2027-01-01',heure:'',duree_sec:''};
  assert.equal(s.call('mutate',a).ok,false);assert.equal(s.writes(),0);
  assert.equal(s.call('mutate',{...a,date:'2026-12-30'}).ok,true);assert.equal(s.tabs.ARROSAGES[2][3],'');assert.equal(s.tabs.ARROSAGES[2][4],'');
});

test('agent email only for successful new writes, after commit and lock release',()=>{
  const s=sandbox({dotEmail:'agent@example.test'});
  const add={operation:'add',id:'A002',requestId:'req1',date:'2026-12-20',heure:'10:00',duree_sec:40};
  s.call('snapshot');assert.equal(s.mails.length,0);
  assert.equal(s.call('mutate',add,'bad').ok,false);
  assert.equal(s.mails.length,0);
  assert.equal(s.call('mutate',add).data.revision,1);
  assert.equal(s.mails.length,1);assert.equal(s.mails[0].to,'agent@example.test');
  assert.match(s.mails[0].body,/Révision signalée : 1/);
  assert.ok(!s.mails[0].body.includes('x'.repeat(48)));
  s.call('mutate',add);assert.equal(s.mails.length,1);
  const edit={operation:'update',id:'A002',requestId:'req2',expectedModified:s.tabs.ARROSAGES[2][7],date:'2026-12-21',heure:'',duree_sec:20};
  assert.equal(s.call('mutate',edit).ok,true);assert.equal(s.mails.length,2);
  assert.equal(s.call('mutate',{...edit,requestId:'req3',expectedModified:'old'}).ok,false);
  assert.equal(s.mails.length,2);
  assert.equal(s.call('mutate',{operation:'delete',id:'A002',requestId:'req4',expectedModified:s.tabs.ARROSAGES[2][7]}).ok,true);
  assert.equal(s.mails.length,3);
});
test('failed email leaves watering and pending analysis intact',()=>{
  const s=sandbox({dotEmail:'agent@example.test',mailFails:true});
  const result=s.call('mutate',{operation:'add',id:'A002',requestId:'req1',date:'2026-12-20',heure:'10:00',duree_sec:40});
  assert.equal(result.ok,true);assert.equal(result.data.revision,1);
  assert.equal(s.tabs.ARROSAGES[2][0],'A002');assert.equal(s.tabs.PARAMETRES[2][1],'req1');
});
