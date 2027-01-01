/**
 * Deploy as a Web App executing as the owner; authorize requests with a private
 * capability saved in Script Properties (never committed, never sent in URLs).
 * Advanced Sheets service v4 is required for atomic mutation + revision update.
 */
const ZONE = 'Europe/Paris';
const TABLES = {
  ARROSAGES:['id','date','heure','duree_sec','volume_estime_l','supprime','date_creation','date_modification','source','commentaire'],
  METEO:['date','type','pluie_mm','temperature_min_c','temperature_max_c','probabilite_pluie_jour_pct','probabilite_pluie_nuit_pct','temperature_actuelle_c','source','source_url','recupere_le','commentaire'],
  ANALYSES:['analyse_id','date_analyse','declencheur','statut','duree_recommandee_sec','volume_recommandee_l','humidite_sol_pct','temperature_exterieure_c','pluie_7j_mm','pluie_3j_mm','dernier_arrosage','qualite_donnees','justification','arrosages_revision_analysee']
};
function response_(body) {
  return ContentService.createTextOutput(JSON.stringify(body)).setMimeType(ContentService.MimeType.JSON);
}
function fail_(message) { throw new Error(message); }
function equalToken_(given, expected) {
  if(typeof given!=='string'||typeof expected!=='string'||expected.length<32||given.length!==expected.length)return false;
  let diff=0;for(let i=0;i<expected.length;i++)diff|=given.charCodeAt(i)^expected.charCodeAt(i);
  return diff===0;
}
function doGet() { return response_({ok:false,error:'Utilise une requête POST authentifiée.'}); }
function doPost(e) {
  let lock;
  try {
    if(!e||!e.postData||e.postData.contents.length>16000)fail_('Requête invalide.');
    let body;try{body=JSON.parse(e.postData.contents);}catch(_){fail_('Requête invalide.');}
    const props=PropertiesService.getScriptProperties();
    if(!equalToken_(body&&body.token,props.getProperty('ACCESS_TOKEN')))return response_({ok:false,error:'Accès refusé.'});
    const id=props.getProperty('SPREADSHEET_ID');
    if(!id)fail_('Le service n’est pas configuré.');
    lock=LockService.getScriptLock();if(!lock.tryLock(10000))fail_('Service occupé, réessaie.');
    const book=SpreadsheetApp.openById(id);
    if(body.action==='snapshot')return response_({ok:true,data:snapshot_(book)});
    if(body.action==='mutate'){
      const result=mutate_(book,body.payload);
      // Do not block other writes while delivering the notification.
      lock.releaseLock();lock=null;
      if(result.changed)notifyDot_(props,result.revision);
      return response_({ok:true,data:{revision:result.revision}});
    }
    fail_('Action inconnue.');
  }catch(err){
    // Avoid returning raw Google API errors, credentials, or internal identifiers.
    const msg=String(err.message||'');
    const allowed=['Requête invalide.','Le service n’est pas configuré.','Service occupé, réessaie.','Action inconnue.','Structure du classeur incompatible.','Arrosage introuvable.','Cet arrosage a changé sur un autre appareil. Actualise l’historique.','Date invalide.','Heure invalide.','Durée invalide.','Identifiant invalide.','Révision invalide.','Cet identifiant existe déjà.','Opération invalide.','Cet arrosage est déjà supprimé.'];
    return response_({ok:false,error:allowed.includes(msg)?msg:'Impossible de traiter la demande. Vérifie la configuration du service.'});
  }finally{if(lock&&lock.hasLock())lock.releaseLock();}
}
function read_(book,name,headers){
  const sheet=book.getSheetByName(name);if(!sheet)fail_('Structure du classeur incompatible.');
  const rows=sheet.getRange(1,1,Math.max(1,sheet.getLastRow()),headers.length).getValues();
  if(!headers.every((h,i)=>rows[0][i]===h))fail_('Structure du classeur incompatible.');
  return {sheet,rows};
}
function timeText_(value,kind){
  if(value instanceof Date){
    const fmt=kind==='date'?'yyyy-MM-dd':kind==='heure'?'HH:mm':"yyyy-MM-dd'T'HH:mm:ss.SSSXXX";
    return Utilities.formatDate(value,ZONE,fmt);
  }
  return value==null?'':value;
}
function objects_(table,headers){
  return table.rows.slice(1).filter(r=>r[0]!==''&&r[0]!=null).map(r=>Object.fromEntries(headers.map((h,i)=>[h,timeText_(r[i],h)])));
}
function keyTable_(book,name){
  const table=read_(book,name,['cle','valeur']);
  const map={},rowNumbers={};
  table.rows.slice(1).forEach((r,i)=>{
    if(r[0]==='')return;
    if(Object.prototype.hasOwnProperty.call(map,r[0]))fail_('Structure du classeur incompatible.');
    // Preserve strings/booleans/numbers; format a real Sheet date when present.
    map[r[0]]=timeText_(r[1],String(r[0])==='dernier_arrosage'||String(r[0])==='prochain_arrosage_prevu'||String(r[0]).endsWith('_date')?'date':'timestamp');
    rowNumbers[r[0]]=i+1; // zero based
  });
  return {map,rowNumbers,sheet:table.sheet};
}
function snapshot_(book){
  const p=keyTable_(book,'PARAMETRES');
  const state=keyTable_(book,'ETAT_ACTUEL').map;
  const waterings=objects_(read_(book,'ARROSAGES',TABLES.ARROSAGES),TABLES.ARROSAGES);
  const weather=objects_(read_(book,'METEO',TABLES.METEO),TABLES.METEO);
  const analyses=objects_(read_(book,'ANALYSES',TABLES.ANALYSES),TABLES.ANALYSES).slice(-30);
  // Only expose the revision (not arbitrary user-supplied settings or credentials).
  return {state,params:{arrosages_revision:p.map.arrosages_revision,nom_arbre:p.map.nom_arbre||'',localisation:p.map.localisation||''},waterings,weather,analyses};
}
function isId_(v){return typeof v==='string'&&/^[A-Za-z0-9_-]{1,80}$/.test(v);}
function bool_(v){return v===true||String(v).toUpperCase()==='TRUE';}
function validateFields_(payload,now){
  const date=payload.date, hour=payload.heure==null?'':payload.heure, duration=payload.duree_sec;
  const today=Utilities.formatDate(now,ZONE,'yyyy-MM-dd'), localHour=Utilities.formatDate(now,ZONE,'HH:mm');
  if(typeof date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(+new Date(date+'T12:00:00Z'))||new Date(date+'T12:00:00Z').toISOString().slice(0,10)!==date||date>today)fail_('Date invalide.');
  if(typeof hour!=='string'||(hour&&(!/^([01]\d|2[0-3]):[0-5]\d$/.test(hour)||(date===today&&hour>localHour))))fail_('Heure invalide.');
  if(duration!==''&&(!Number.isInteger(duration)||duration<1||duration>86400))fail_('Durée invalide.');
  return {date,hour,duration};
}
function cell_(v){
  if(v===''||v==null)return {};
  return {userEnteredValue:typeof v==='number'?{numberValue:v}:typeof v==='boolean'?{boolValue:v}:{stringValue:String(v)}};
}
function rowRequest_(sheetId,rowIndex,colIndex,values){
  return {updateCells:{start:{sheetId,rowIndex,columnIndex:colIndex},rows:[{values:values.map(cell_)}],fields:'userEnteredValue'}};
}
function mutate_(book,payload){
  if(!payload||!['add','update','delete'].includes(payload.operation))fail_('Opération invalide.');
  if(!isId_(payload.id)||!isId_(payload.requestId))fail_('Identifiant invalide.');
  const p=keyTable_(book,'PARAMETRES'),params=p.map;
  for(const key of ['arrosages_revision','demande_analyse_id','demande_analyse_le'])if(!(key in p.rowNumbers))fail_('Structure du classeur incompatible.');
  if(params.arrosages_revision===''||params.arrosages_revision==null)fail_('Révision invalide.');
  const revision=Number(params.arrosages_revision);if(!Number.isSafeInteger(revision)||revision<0||revision>=Number.MAX_SAFE_INTEGER)fail_('Révision invalide.');
  if(params.demande_analyse_id===payload.requestId)return {revision};
  const table=read_(book,'ARROSAGES',TABLES.ARROSAGES),sheet=table.sheet;
  const index=table.rows.findIndex((r,i)=>i>0&&String(r[0])===payload.id),old=index<0?null:table.rows[index];
  const now=new Date(),stamp=Utilities.formatDate(now,ZONE,"yyyy-MM-dd'T'HH:mm:ss.SSSXXX");
  const fields=payload.operation==='delete'?null:validateFields_(payload,now);
  let row, rowIndex=index;
  if(payload.operation==='add'){
    if(old){
      // Stable add ID prevents duplication after ambiguous network failures.
      if(!bool_(old[5])&&timeText_(old[1],'date')===fields.date&&timeText_(old[2],'heure')===fields.hour&&String(old[3])===String(fields.duration))return {revision};
      fail_('Cet identifiant existe déjà.');
    }
    const flow=Number(params.debit_tuyau_l_min);
    const volume=fields.duration!==''&&Number.isFinite(flow)&&flow>0?Math.round(fields.duration*flow/60*100)/100:'';
    row=[payload.id,fields.date,fields.hour,fields.duration,volume,false,stamp,stamp,'APPLICATION',''];
    rowIndex=table.rows.length;
  }else{
    if(!old)fail_('Arrosage introuvable.');
    if(bool_(old[5])){if(payload.operation==='delete')return {revision};fail_('Cet arrosage est déjà supprimé.');}
    if(String(timeText_(old[7],'timestamp'))!==String(payload.expectedModified||''))fail_('Cet arrosage a changé sur un autre appareil. Actualise l’historique.');
    if(payload.operation==='delete') {row=old.slice();row[5]=true;row[7]=stamp;}
    else {
      const flow=Number(params.debit_tuyau_l_min);
      const volume=fields.duration===''?'':String(old[3])===String(fields.duration)?old[4]:Number.isFinite(flow)&&flow>0?Math.round(fields.duration*flow/60*100)/100:'';
      row=[old[0],fields.date,fields.hour,fields.duration,volume,false,timeText_(old[6],'timestamp'),stamp,old[8],old[9]];
    }
    row=row.map((v,i)=>timeText_(v,TABLES.ARROSAGES[i]));
  }
  const requests=[];
  if(rowIndex>=sheet.getMaxRows())requests.push({appendDimension:{sheetId:sheet.getSheetId(),dimension:'ROWS',length:Math.max(100,rowIndex-sheet.getMaxRows()+1)}});
  requests.push(rowRequest_(sheet.getSheetId(),rowIndex,0,row));
  requests.push(rowRequest_(p.sheet.getSheetId(),p.rowNumbers.arrosages_revision,1,[revision+1]));
  requests.push(rowRequest_(p.sheet.getSheetId(),p.rowNumbers.demande_analyse_id,1,[payload.requestId]));
  requests.push(rowRequest_(p.sheet.getSheetId(),p.rowNumbers.demande_analyse_le,1,[stamp]));
  // One atomic Sheets API transaction: either history and analysis request both succeed or neither does.
  Sheets.Spreadsheets.batchUpdate({requests},book.getId());
  return {revision:revision+1,changed:true};
}

function notifyDot_(props,revision){
  // The destination is configured privately; never accept it from an HTTP request.
  try{
    const recipient=(props.getProperty('DOT_EMAIL')||'').trim();
    if(!recipient)return;
    if(!/^[^\s,;@]+@[^\s,;@]+\.[^\s,;@]+$/.test(recipient)){
      console.warn('Notification Dot : destination invalide.');return;
    }
    MailApp.sendEmail({
      to:recipient,
      subject:'ARBRE_AGENT — Nouvelle analyse',
      body:'Un arrosage a été ajouté, modifié ou supprimé. Révision signalée : '+revision+'.\n\n'+
        'Consulte le dossier Arbre-agent dans Google Drive et relis AGENTS.md. '+
        'Lis la révision actuelle dans PARAMETRES et compare-la à la révision analysée dans ETAT_ACTUEL. '+
        'Si elle est déjà analysée, ne fais rien. Sinon, analyse les données Ecowitt, la météo de Thorigné-Fouillard et les arrosages actuels, puis mets à jour et vérifie le classeur selon AGENTS.md. '+
        'N’invente aucune mesure. Si une révision plus récente existe, traite la plus récente.'
    });
  }catch(_){
    // A mail failure cannot invalidate a watering already recorded.
    console.warn('Notification Dot non envoyée ; demande conservée dans le classeur.');
  }
}
