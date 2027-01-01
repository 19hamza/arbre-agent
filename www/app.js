'use strict';
const M = window.ArbreModel;
// Same public reader as the original app. Write access NEVER uses the public link.
// For private access, configure the authenticated Apps Script service instead.
const SHEET_ID = '1H0vvCziLOWqGgwDHTeMSpz_m3P_ymRF7oADWpZPuyDw';
const GIDS = {ETAT_ACTUEL:0,ARROSAGES:101,METEO:103,ANALYSES:104,PARAMETRES:105};
const native = window.Capacitor?.Plugins?.ArbreNative;
const $ = id => document.getElementById(id);
let config = {configured:false, notifications:false}, snapshot=null, loading=false, lastError='', currentTab='home', editing=null, deleting=null, mutationDraft=null, submitting=false, toastTimer, localRevision=null, connectionChange=0;
function element(tag, text, cls) { const el=document.createElement(tag); if(text!=null)el.textContent=text; if(cls)el.className=cls; return el; }
function replace(el,...children){el.replaceChildren(...children);}
function notice(text){$('toast').textContent=text;$('toast').hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').hidden=true,5000);}
function setText(id,value){$(id).textContent=value ?? '—';}
function errorText(error){return error?.message||'Une erreur est survenue.';}
function showTab(tab) {
  if(!['home','analysis','history'].includes(tab))return;
  currentTab=tab;
  for(const name of ['home','analysis','history'])$(name).hidden=name!==tab;
  for(const b of document.querySelectorAll('.tabs button')) { if(b.dataset.tab===tab)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current'); }
  window.scrollTo(0,0);
}
function openDialog(id){const d=$(id);if(!d.open)d.showModal();}
function closeDialog(id){if(!submitting && $(id).open)$(id).close();}
async function readCsv(tab) {
  const url='https://docs.google.com/spreadsheets/d/'+SHEET_ID+'/export?format=csv&gid='+GIDS[tab]+'&t='+Date.now();
  if(native) { const data=await native.publicCsv({url});return M.parseCsv(data.text); }
  const resp=await fetch(url,{cache:'no-store',credentials:'omit'});
  if(!resp.ok || !resp.headers.get('content-type')?.includes('csv'))throw Error('Impossible de lire la feuille publique.');
  return M.parseCsv(await resp.text());
}
async function publicRead() {
  const names=Object.keys(GIDS);
  const values=await Promise.all(names.map(readCsv));
  const data=Object.fromEntries(names.map((n,i)=>[n,values[i]]));
  return {state:M.mapRows(data.ETAT_ACTUEL),params:M.mapRows(data.PARAMETRES),waterings:M.records(data.ARROSAGES,'id'),weather:M.records(data.METEO,'date'),analyses:M.records(data.ANALYSES,'analyse_id')};
}
function normalized(raw) {
  if(!raw?.state||!raw?.params||!Array.isArray(raw.waterings)||!Array.isArray(raw.weather)||!Array.isArray(raw.analyses)||!raw.state.statut)throw Error('Réponse incompatible avec Arbre-agent.');
  return raw;
}
async function load() {
  if(loading || submitting)return;
  loading=true;$('refresh').disabled=true;
  const version=connectionChange;
  try {
    const data=normalized(config.configured? await native.snapshot() : await publicRead());
    if(version!==connectionChange)return;
    const remoteRev=M.num(data.params.arrosages_revision);
    // A previous response may have been cached or started before a write.
    if(localRevision!=null&&(remoteRev==null||remoteRev<localRevision))throw Error('Synchronisation en cours, nouvelle tentative bientôt.');
    if(localRevision!=null&&remoteRev>=localRevision)localRevision=null;
    snapshot=data;lastError='';
  } catch(e) { if(version===connectionChange)lastError=errorText(e); }
  finally {loading=false;$('refresh').disabled=false;if(version===connectionChange)render();else load();}
}
function makeMetric(symbol,label,value,unit) {
  const card=element('div',null,'metric');
  card.append(element('div',symbol,'metric-symbol'),element('div',label,'metric-label'),element('strong',M.metric(value,unit)));
  return card;
}
function render() {
  const state=snapshot?.state||{},params=snapshot?.params||{},waterings=M.activeWaterings(snapshot?.waterings||[]);
  const status=M.stateOf(state,params);
  setText('tree-name',params.nom_arbre||'Mon mirabellier');
  setText('tree-location',params.localisation?String(params.localisation).split(',')[0]:'Suivi de l’arrosage');
  if(localRevision!==null && (M.num(state.arrosages_revision_analysee)??-1)<localRevision){status.pending=true;status.code='ANALYSE_EN_COURS';status.tone='muted';status.label='Analyse en attente';status.symbol='…';}
  const known=Boolean(snapshot), canWrite=config.configured && !lastError && known && !submitting;
  const banner=$('connection'); banner.hidden=false;
  if(lastError)banner.textContent='Synchronisation impossible. '+(known?'Dernières données reçues affichées. ':'')+lastError;
  else if(!known)banner.textContent='Connexion au Google Sheet…';
  else if(!config.configured)banner.textContent='Lecture seule · Configure la connexion sécurisée pour enregistrer un arrosage.';
  else if(status.pending)banner.textContent='Demande d’analyse enregistrée. En attente de l’agent.';
  else if(status.stale)banner.textContent='L’analyse affichée n’est pas celle d’aujourd’hui. Ne la considère pas comme une nouvelle recommandation.';
  else banner.hidden=true;
  setText('last-analysis',known? M.readableDate(state.derniere_analyse,{relative:true,time:true,full:true}) : 'En attente des données');
  setText('freshness',status.pending?'Nouvelle analyse nécessaire':known&&status.stale?'Dernière décision disponible':lastError?'Hors connexion':'');
  let label=status.label, symbol=status.symbol,tone=status.tone,copy='Décision de l’agent.';
  if(!known){label=lastError?'Données indisponibles':'Chargement…';symbol='…';tone='muted';copy=lastError?'Vérifie la connexion au fichier.':'Récupération des données de l’agent.';}
  else if(status.pending){copy='L’agent doit actualiser sa recommandation.';}
  else if(status.stale||lastError){tone='muted';copy='Dernière recommandation enregistrée, à confirmer après actualisation.';}
  else if(status.code==='ARROSER'){copy='Arrosage recommandé aujourd’hui.';}
  else if(status.code==='PAS_BESOIN'){copy='Aucun arrosage recommandé aujourd’hui.';}
  else if(status.code==='A_PREVOIR'){copy='L’agent prévoit un besoin prochain.';}
  $('recommendation').className='recommendation '+tone;
  setText('status-symbol',symbol);setText('status-title',label);setText('status-copy',copy);
  setText('status-caption',status.stale&&!status.pending?'DERNIÈRE RECOMMANDATION':'RECOMMANDATION');
  const duration=M.num(state.duree_recommandee_sec);
  $('duration-line').hidden=!known||status.pending||status.stale||!!lastError||status.code!=='ARROSER'||duration===null||duration<=0;
  replace($('duration-line'),element('span',M.metric(duration,'s')),element('small',M.num(state.volume_recommande_l)!==null?'≈ '+M.metric(state.volume_recommande_l,'L')+' · débit estimé':'Durée estimée par l’agent'));
  const nextWatering=known?M.nextWateringPresentation(state,status,new Date(),Boolean(lastError)):null;
  $('next-watering').hidden=!nextWatering;
  setText('next-watering-title',nextWatering?.title||'');
  setText('next-watering-detail',nextWatering?.detail||'');
  $('water-now').disabled=!canWrite;
  $('add-watering').disabled=!canWrite;
  const common=[makeMetric('◉','Humidité du sol · Ecowitt',state.humidite_sol_pct,'%'),makeMetric('°','Température extérieure',state.temperature_exterieure,'°C'),makeMetric('◌','Pluie · 7 jours',state.pluie_7_derniers_jours_mm,'mm'),makeMetric('☂','Pluie · 3 jours à venir',state.pluie_3_prochains_jours_mm,'mm')];
  replace($('home-metrics'),...common);
  replace($('analysis-metrics'),...common.map(c=>c.cloneNode(true)),makeMetric('↓','Humidité min. · 7 j',state.humidite_sol_min_7j_pct,'%'),makeMetric('↑','Humidité max. · 7 j',state.humidite_sol_max_7j_pct,'%'));
  const last=waterings[0];setText('last-watering',last?M.readableDate(last.date,{full:true}):'Aucun arrosage enregistré');
  setText('last-watering-detail',last?(last.heure?last.heure+' · ':'')+(M.num(last.duree_sec)===null?'Durée non renseignée':M.metric(last.duree_sec,'s')):'');
  setText('analysis-date',known?'Dernière analyse : '+M.readableDate(state.derniere_analyse,{time:true,full:true}):'Aucune donnée reçue');
  setText('quality',state.qualite_donnees==='ACTUELLE'?'Données actuelles':state.qualite_donnees==='PARTIELLE'?'Données partielles':state.qualite_donnees||'Indisponible');
  setText('explanation',(status.pending&&state.justification?'Dernière justification (avant actualisation) :\n\n':'')+(state.justification||'Aucune justification disponible.'));
  setText('next-analysis',state.prochaine_analyse?'Prochaine analyse indiquée : '+M.readableDate(state.prochaine_analyse,{time:true}):'Prochaine analyse non renseignée.');
  const forecast=(snapshot?.weather||[]).filter(r=>r.type==='PREVISION'&&String(r.date)>M.isoDay()).sort((a,b)=>String(a.date).localeCompare(String(b.date))).slice(0,3);
  replace($('forecast'),...(forecast.length?forecast.map(r=>{const el=element('div',null,'forecast-row');const a=element('div');a.append(element('strong',M.readableDate(r.date)),element('small',M.metric(r.temperature_min_c,'°C')+' / '+M.metric(r.temperature_max_c,'°C')));el.append(a,element('strong',M.metric(r.pluie_mm,'mm')));return el;}):[element('p','Prévisions indisponibles.','subtle')]));
  const analyses=[...(snapshot?.analyses||[])].sort((a,b)=>new Date(b.date_analyse)-new Date(a.date_analyse)).slice(0,10);
  replace($('previous-analyses'),...(analyses.length?analyses.map(r=>{const el=element('div',null,'list-item');const title=element('div',null,'list-top');const left=element('div');left.append(element('strong',M.readableDate(r.date_analyse,{time:true})),element('small',M.stateOf({statut:r.statut,derniere_analyse:r.date_analyse},{}).label));title.append(left,element('span',M.num(r.duree_recommandee_sec)===null?'—':M.metric(r.duree_recommandee_sec,'s'),'pill neutral'));el.append(title,element('p',r.justification||'Justification non renseignée'));return el;}):[element('p','Aucune analyse enregistrée.','empty')]));
  setText('history-count',known?waterings.length+' arrosage'+(waterings.length===1?'':'s')+' enregistré'+(waterings.length===1?'':'s'):'Chargement de l’historique…');
  $('history-note').hidden=canWrite&&!status.pending;
  setText('history-note',status.pending?'Nouvelle analyse en attente. L’historique reste disponible.':!config.configured?'Mode lecture seule. Configure la connexion dans les paramètres.':lastError?'Modification indisponible hors connexion.':'');
  replace($('watering-list'),...(waterings.length?waterings.map(r=>renderWatering(r,canWrite)):[element('p',known?'Aucun arrosage enregistré.':'Historique indisponible.','empty')]));
}
function renderWatering(r,canWrite) {
  const el=element('article',null,'list-item'), top=element('div',null,'list-top'), left=element('div');
  left.append(element('strong',M.readableDate(r.date,{full:true})),element('small',r.heure||'Heure non renseignée'));
  const duration=M.num(r.duree_sec),vol=M.num(r.volume_estime_l);
  top.append(left,element('span',duration===null?'Durée inconnue':M.metric(duration,'s'),'pill neutral'));
  el.append(top); if(vol!==null)el.append(element('p','Volume estimé : '+M.metric(vol,'L')));
  if(r.commentaire)el.append(element('p',r.commentaire));
  if(canWrite){const actions=element('div',null,'row-buttons');const edit=element('button','Modifier'),del=element('button','Supprimer','delete');edit.type=del.type='button';edit.addEventListener('click',()=>openWatering(r));del.addEventListener('click',()=>openDelete(r));actions.append(edit,del);el.append(actions);}
  return el;
}
function openWatering(r=null){
  if(!config.configured)return openSettings();
  editing=r;mutationDraft={id:r?.id||crypto.randomUUID(),requestId:crypto.randomUUID(),fingerprint:null};setText('watering-modal-title',r?'Modifier l’arrosage':'Enregistrer un arrosage');setText('watering-error','');
  $('water-date').max=M.isoDay();$('water-date').value=r?.date||M.isoDay();$('water-hour').value=r?r.heure||'':M.currentTime();
  // Never prefill a past watering with the recommended duration: it is not a measurement.
  $('water-duration').value=r?.duree_sec??'';
  openDialog('watering-dialog');
}
function openDelete(r){deleting={...r,requestId:crypto.randomUUID()};setText('delete-description','Arrosage du '+M.readableDate(r.date,{full:true})+'.');setText('delete-error','');openDialog('delete-dialog');}
async function mutate(payload,context){
  if(submitting)return;
  submitting=true;const button=context==='watering'?'save-water':'confirm-delete';
  $(button).disabled=true;
  try {
    const result=await native.mutate(payload);
    const revision=M.num(result.revision);
    if(revision===null)throw Error('Confirmation de la modification manquante. Actualise avant de réessayer.');
    localRevision=revision;
    if(snapshot)snapshot.params.arrosages_revision=revision;
    $(context+'-dialog').close();
    notice('Arrosage '+(payload.operation==='delete'?'supprimé':'enregistré')+'. Analyse demandée.');
  }catch(error){setText(context+'-error',errorText(error)+' Actualise l’historique avant de réessayer.');}
  finally{submitting=false;$(button).disabled=false;render();load();}
}
$('watering-form').addEventListener('submit',async e=>{
  e.preventDefault();try{
    const fields=M.validateWatering($('water-date').value,$('water-hour').value,$('water-duration').value);
    const fingerprint=JSON.stringify(fields);
    if(mutationDraft.fingerprint!==null&&mutationDraft.fingerprint!==fingerprint)mutationDraft.requestId=crypto.randomUUID();
    mutationDraft.fingerprint=fingerprint;
    const payload={...fields,operation:editing?'update':'add',id:mutationDraft.id,expectedModified:editing?.date_modification||'',requestId:mutationDraft.requestId};
    await mutate(payload,'watering');
  }catch(err){setText('watering-error',errorText(err));}
});
$('delete-form').addEventListener('submit',async e=>{e.preventDefault();if(!deleting)return;await mutate({operation:'delete',id:deleting.id,expectedModified:deleting.date_modification||'',requestId:deleting.requestId},'delete');});
async function openSettings(){
  setText('settings-error','');$('api-url').value=config.url||'';$('api-token').value='';$('api-token').required=!config.configured;
  setText('settings-mode',config.configured?'Service connecté. Le token existant est conservé si laissé vide.':'Mode lecture seule. Connecter le service pour modifier les arrosages.');
  $('disconnect-api').hidden=!config.configured;
  if(!native){setText('settings-mode','La connexion protégée est disponible dans l’application Android.');$('connect-api').disabled=true;}
  setText('notif-status',config.notifications?'Autorisées sur ce téléphone. Vérification périodique selon Android.':'Non autorisées ou désactivées.');
  $('enable-notif').disabled=!native||!config.configured;$('enable-notif').textContent=config.notifications?'Désactiver':'Activer';
  openDialog('settings-dialog');
}
$('settings-form').addEventListener('submit',async e=>{
  e.preventDefault();if(!native||submitting)return;
  submitting=true;$('connect-api').disabled=true;setText('settings-error','');
  try{
    const updated=await native.configure({url:$('api-url').value.trim(),token:$('api-token').value.trim()});
    config=updated;connectionChange++;snapshot=null;localRevision=null;lastError='';$('api-token').value='';
    $('settings-dialog').close();notice('Connexion sécurisée vérifiée.');
  }catch(err){setText('settings-error',errorText(err));}
  finally{submitting=false;$('connect-api').disabled=false;render();load();}
});
$('disconnect-api').addEventListener('click',async()=>{if(!native)return;try{config=await native.disconnect();connectionChange++;snapshot=null;localRevision=null;lastError='';$('settings-dialog').close();render();load();}catch(e){setText('settings-error',errorText(e));}});
$('enable-notif').addEventListener('click',async()=>{if(!native)return;try{config=await native.setNotifications({enabled:!config.notifications});await openSettings();}catch(e){setText('settings-error',errorText(e));}});
document.querySelectorAll('[data-tab]').forEach(button=>button.addEventListener('click',()=>showTab(button.dataset.tab)));
document.querySelectorAll('[data-close]').forEach(button=>button.addEventListener('click',()=>closeDialog(button.dataset.close)));
document.querySelectorAll('dialog').forEach(d=>d.addEventListener('cancel',e=>{if(submitting)e.preventDefault();}));
$('refresh').addEventListener('click',load);$('settings').addEventListener('click',openSettings);$('water-now').addEventListener('click',()=>openWatering());$('add-watering').addEventListener('click',()=>openWatering());
document.addEventListener('visibilitychange',()=>{if(!document.hidden)load();});
window.addEventListener('online',load);
(async()=>{try{if(native)config=await native.connectionInfo();}catch(e){lastError=errorText(e);}render();await load();setInterval(()=>{if(!document.hidden)load();},30000);})();
