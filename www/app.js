// The sheet must be shared as "anyone with the link can view". Only its first tab is read.
const SHEET_ID = '1H0vvCziLOWqGgwDHTeMSpz_m3P_ymRF7oADWpZPuyDw';
const SHEET_URL = `https://docs.google.com/spreadsheets/d/${SHEET_ID}/export?format=csv`;

const statusLine = document.getElementById('status');
const table = document.getElementById('content');

// Quoted cells may contain commas, line breaks and doubled quotes.
function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char !== '"') cell += char;
      else if (text[i + 1] === '"') cell += text[++i];
      else quoted = false;
    } else if (char === '"') {
      quoted = true;
    } else if (char === ',') {
      row.push(cell);
      cell = '';
    } else if (char === '\n') {
      rows.push([...row, cell]);
      row = [];
      cell = '';
    } else if (char !== '\r') {
      cell += char;
    }
  }
  if (cell || row.length) rows.push([...row, cell]);
  return rows;
}

function render(rows) {
  table.replaceChildren();
  for (const row of rows) {
    const tr = table.insertRow();
    for (const value of row) tr.insertCell().textContent = value;
  }
}

async function load() {
  try {
    const response = await fetch(SHEET_URL, { cache: 'no-store' });
    if (!response.ok || !response.headers.get('content-type')?.startsWith('text/csv')) {
      throw new Error(`Réponse inattendue (${response.status})`);
    }
    const rows = parseCsv(await response.text());
    render(rows);
    statusLine.textContent = rows.length ? '' : 'Le fichier est vide.';
  } catch (error) {
    console.error(error);
    statusLine.textContent = 'Impossible de lire le fichier. Vérifiez la connexion et le partage.';
  }
}

document.addEventListener('visibilitychange', () => {
  if (!document.hidden) load();
});
load();
