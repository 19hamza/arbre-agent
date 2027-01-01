/* Pure presentation/data-contract helpers. No irrigation decision logic. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.ArbreModel = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  const ZONE = 'Europe/Paris';
  const STATUS = {
    ARROSER: { label: 'Il faut arroser', tone: 'red', symbol: '!' },
    PAS_BESOIN: { label: 'Pas besoin d’arroser', tone: 'green', symbol: '✓' },
    A_PREVOIR: { label: 'Arrosage à prévoir', tone: 'amber', symbol: '◷' },
    ANALYSE_EN_COURS: { label: 'Analyse en attente', tone: 'muted', symbol: '…' }
  };
  function parseCsv(text) {
    const rows = []; let row = [], cell = '', quoted = false;
    text = text.replace(/^\uFEFF/, '');
    for (let i=0; i<text.length; i++) {
      const c = text[i];
      if (quoted) {
        if (c === '"' && text[i+1] === '"') { cell += '"'; i++; }
        else if (c === '"') quoted = false;
        else cell += c;
      } else if (c === '"') quoted = true;
      else if (c === ',') { row.push(cell); cell = ''; }
      else if (c === '\n') { rows.push([...row,cell]); row=[]; cell=''; }
      else if (c !== '\r') cell += c;
    }
    if (quoted) throw Error('CSV incomplet');
    if (cell || row.length) rows.push([...row,cell]);
    return rows;
  }
  function mapRows(rows) {
    if (!Array.isArray(rows) || rows[0]?.[0] !== 'cle' || rows[0]?.[1] !== 'valeur') throw Error('Structure de feuille invalide');
    return Object.fromEntries(rows.slice(1).filter(r=>r[0]).map(r=>[r[0],r[1] ?? '']));
  }
  function records(rows, key) {
    if (!Array.isArray(rows) || !rows[0]?.includes(key)) throw Error('Structure de tableau invalide');
    return rows.slice(1).filter(r=>r[rows[0].indexOf(key)]).map(r=>Object.fromEntries(rows[0].map((k,i)=>[k,r[i]??''])));
  }
  function num(v) {
    if (v === '' || v == null || typeof v === 'boolean') return null;
    const n=Number(String(v).trim().replace(/\s/g,'').replace(',','.'));
    return Number.isFinite(n) ? n : null;
  }
  const bool = v => v === true || String(v).toUpperCase() === 'TRUE';
  function isoDay(date = new Date()) {
    return new Intl.DateTimeFormat('sv-SE',{timeZone:ZONE,year:'numeric',month:'2-digit',day:'2-digit'}).format(date);
  }
  function currentTime(date = new Date()) {
    return new Intl.DateTimeFormat('fr-FR',{timeZone:ZONE,hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(date);
  }
  function readableDate(value, opts={}) {
    if (!value) return '—';
    const raw=String(value); const isDate=/^\d{4}-\d{2}-\d{2}$/.test(raw);
    const d = new Date(isDate ? raw+'T12:00:00Z' : raw);
    if (!Number.isFinite(+d)) return raw;
    const date= new Intl.DateTimeFormat('fr-FR',{timeZone:ZONE,day:'numeric',month:opts.full?'long':'short',year:'numeric'}).format(d);
    if (opts.relative && isoDay(d)===isoDay()) return 'Aujourd’hui'+(!isDate?' à '+currentTime(d):'');
    return date+(!isDate && opts.time ? ' à '+currentTime(d) : '');
  }
  function metric(value, unit='') {
    const n=num(value); return n===null?'—':new Intl.NumberFormat('fr-FR',{maximumFractionDigits:2}).format(n)+(unit?' '+unit:'');
  }
  function activeWaterings(rows) {
    return [...rows].filter(r=>!bool(r.supprime)).sort((a,b)=>String(b.date+'T'+(b.heure||'00:00')).localeCompare(String(a.date+'T'+(a.heure||'00:00')))||String(b.id).localeCompare(String(a.id)));
  }
  function stateOf(state, params, now=new Date()) {
    const revision=num(params?.arrosages_revision), analysed=num(state?.arrosages_revision_analysee);
    const pending=bool(state?.analyse_en_attente) || (revision!==null && (analysed===null||revision!==analysed)) || state?.statut==='ANALYSE_EN_COURS';
    const date=new Date(state?.derniere_analyse||'');
    const stale=!Number.isFinite(+date)||isoDay(date)!==isoDay(now)||+date>+now+5*60*1000;
    const status=pending?'ANALYSE_EN_COURS':state?.statut;
    return { ...(STATUS[status]||{label:'Données indisponibles',tone:'muted',symbol:'—'}),code:status,pending,stale };
  }
  // Presentation only: count calendar days in Paris to the date supplied by the agent.
  // Never infer a date from weather, humidity, season or previous waterings.
  function nextWateringEstimate(value, now = new Date()) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
    const target = new Date(value + 'T00:00:00Z');
    if (!Number.isFinite(+target) || target.toISOString().slice(0,10) !== value) return null;
    const today = new Date(isoDay(now) + 'T00:00:00Z');
    // UTC calendar dates avoid off-by-one errors around daylight saving time.
    const days = Math.round((+target - +today) / 86400000);
    if (days < 1) return null;
    return {days, label: days===1 ? 'Demain' : 'Dans '+days+' jours', dateText: readableDate(value,{full:true})};
  }
  function nextWateringPresentation(state, status, now = new Date(), offline = false) {
    if (offline || status?.pending || status?.stale || !['PAS_BESOIN','A_PREVOIR'].includes(status?.code)) return null;
    const estimate = nextWateringEstimate(state?.prochain_arrosage_prevu, now);
    return estimate
      ? {title:estimate.label, detail:'Vers le '+estimate.dateText+' · À réévaluer'}
      : {title:'Pas de date estimée', detail:'À réévaluer lors de la prochaine analyse.'};
  }
  function validateWatering(date, hour, duration, now = new Date()) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(+new Date(date+'T12:00:00Z'))||new Date(date+'T12:00:00Z').toISOString().slice(0,10)!==date) throw Error('Indique une date valide.');
    if (date>isoDay(now)) throw Error('Un arrosage réalisé ne peut pas être dans le futur.');
    if (hour && (!/^([01]\d|2[0-3]):[0-5]\d$/.test(hour) || (date===isoDay(now)&&hour>currentTime(now)))) throw Error('Indique une heure valide, non future.');
    if (duration!=='' && duration!=null && (!/^\d+$/.test(String(duration))||+duration<1||+duration>86400)) throw Error('La durée doit être un nombre entier de secondes (1 à 86400).');
    return {date,heure:hour||'',duree_sec:duration===''||duration==null?'':+duration};
  }
  return {parseCsv,mapRows,records,num,bool,isoDay,currentTime,readableDate,metric,activeWaterings,stateOf,nextWateringEstimate,nextWateringPresentation,validateWatering};
});
