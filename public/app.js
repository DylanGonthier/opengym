'use strict';
// Gym Tracker - interface (JS pur, sans dépendances)
// Règle : aucune fenêtre du navigateur (confirm / alert / prompt). Tout passe par des fenêtres intégrées à l'appli.

const app = document.getElementById('app');
const S = { tab: 'home', date: null, wView: 'day', cfg: {}, progEx: null, progPeriod: '3m' };

/* ---------- utilitaires ---------- */
const pad = (n) => String(n).padStart(2, '0');
const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const today = () => iso(new Date());
S.date = today();
const shift = (s, n) => { const d = new Date(s + 'T12:00:00'); d.setDate(d.getDate() + n); return iso(d); };
const label = (s) => s === today() ? "Aujourd'hui" : s === shift(today(), -1) ? 'Hier' : s === shift(today(), 1) ? 'Demain'
  : new Date(s + 'T12:00:00').toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
const short = (s) => new Date(s + 'T12:00:00').toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
const num = (v, d = 0) => (Math.round((+v || 0) * 10 ** d) / 10 ** d).toLocaleString('fr-FR');

function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === false || v == null) continue;
    if (k === 'class') el.className = v;
    else if (k === 'html') el.innerHTML = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat(Infinity)) {
    if (c == null || c === false) continue;
    el.append(c.nodeType ? c : document.createTextNode(c));
  }
  return el;
}
// remplace le contenu d'un élément en ignorant les valeurs vides (false / null / undefined)
const put = (el, ...kids) => { el.replaceChildren(...kids.flat(Infinity).filter((c) => c != null && c !== false)); return el; };
const col = (...kids) => h('div', { style: 'display:flex;flex-direction:column;gap:10px' }, kids);
const svg = (p) => h('span', { class: 'ic', html: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${p}</svg>` });
const ICONS = {
  home: '<path d="M3 11l9-8 9 8v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1z"/>',
  workout: '<path d="M6.5 6.5v11M17.5 6.5v11M3.5 9v6M20.5 9v6M6.5 12h11"/>',
  food: '<path d="M7 3v8a2 2 0 0 0 2 2v8M11 3v8a2 2 0 0 1-2 2M17 3c-2 2-3 5-3 8h3v10"/>',
  weight: '<rect x="3" y="4" width="18" height="16" rx="3"/><path d="M8 10a4 4 0 0 1 8 0M12 10l2-2.5"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9L7 7M17 17l2.1 2.1M4.9 19.1L7 17M17 7l2.1-2.1"/>',
};

function toast(msg) {
  const t = h('div', { class: 'toast' }, msg);
  document.body.append(t);
  setTimeout(() => t.remove(), 2800);
}

// Tout est local : les "routes" sont traitées par db.js (IndexedDB), aucun serveur.
function api(p, method = 'GET', body) {
  const [path, qs] = p.split('?');
  return Local.handle(method, path, Object.fromEntries(new URLSearchParams(qs || '')), body || {});
}
const guard = (fn) => async (...a) => { try { return await fn(...a); } catch (e) { if (e.message !== 'auth') toast(e.message); } };

/* ---------- fenêtres intégrées ---------- */
function sheet(title, body) {
  const back = h('div', { class: 'backdrop', onclick: (e) => { if (e.target === back) close(); } });
  const content = h('div', {}, body);
  const box = h('div', { class: 'sheet' },
    h('div', { class: 'sheet-h' }, h('b', {}, title), h('button', { class: 'x', onclick: () => close() }, '✕')), content);
  back.append(box);
  document.body.append(back);
  let onClose = null;
  function close() { onClose && onClose(); back.remove(); }
  return { close, set: (n) => content.replaceChildren(n), onClose: (f) => { onClose = f; } };
}

// Boîte de dialogue au centre de l'écran. Renvoie la valeur du bouton choisi (null si on la ferme).
// opts.persistent : impossible de la fermer sans choisir (ni toucher à côté, ni bouton retour).
function choose(title, message, buttons, opts = {}) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (v) => { if (done) return; done = true; back.remove(); resolve(v); };
    const back = h('div', { class: 'backdrop dlg', onclick: (e) => { if (e.target === back && !opts.persistent) finish(null); } });
    back.append(h('div', { class: 'dialog', role: 'dialog' },
      h('b', {}, title),
      message && h('p', { class: 'muted pre' }, message),
      h('div', { class: 'dlg-btns' }, buttons.map((b) => h('button', { class: 'btn ' + (b.kind || ''), onclick: () => finish(b.value) }, b.label)))));
    if (!opts.persistent) back.append(h('button', { class: 'x', hidden: true, onclick: () => finish(null) })); // utilisé par le bouton retour d'Android
    document.body.append(back);
  });
}
const ask = (title, message, okLabel = 'Confirmer', danger = false) => choose(title, message, [
  { label: 'Annuler', value: false },
  { label: okLabel, value: true, kind: danger ? 'danger-fill' : 'pri' },
]).then((v) => v === true);

const seg = (opts, cur, on) => h('div', { class: 'seg' },
  opts.map(([v, t]) => h('button', { class: v === cur ? 'on' : '', onclick: () => on(v) }, t)));

function dateNav() {
  return h('div', { class: 'datenav' },
    h('button', { onclick: () => { S.date = shift(S.date, -1); render(); } }, '‹'),
    h('b', {}, label(S.date)),
    h('button', { onclick: () => { S.date = shift(S.date, 1); render(); } }, '›'));
}
// sélecteur de jour sans recharger la page (garde ce que tu as déjà tapé)
function dayPicker(initial, onChange) {
  let d = initial;
  const lbl = h('b', {}, label(d));
  const go = (n) => { d = shift(d, n); lbl.textContent = label(d); onChange(d); };
  return h('div', { class: 'datenav' }, h('button', { onclick: () => go(-1) }, '‹'), lbl, h('button', { onclick: () => go(1) }, '›'));
}

/* ---------- shell ---------- */
const TITLES = { home: 'Accueil', workout: 'Séance', food: 'Repas', weight: 'Poids' };
const views = {};

async function render() {
  const y = window.scrollY;
  const main = h('main', { class: 'main' });
  const top = h('header', { class: 'top' }, h('h1', {}, TITLES[S.tab]),
    h('button', { class: 'icon-btn', 'aria-label': 'Réglages', onclick: openSettings }, svg(ICONS.gear)));
  const nav = h('nav', { class: 'nav' }, Object.keys(TITLES).map((t) =>
    h('button', { class: t === S.tab ? 'on' : '', onclick: () => { S.tab = t; render(); window.scrollTo(0, 0); } }, svg(ICONS[t]), TITLES[t])));
  app.replaceChildren(top, main, nav);
  try { await views[S.tab](main); } catch (e) { if (e.message !== 'auth') main.append(h('p', { class: 'err' }, e.message)); }
  window.scrollTo(0, y);
}

/* ---------- accueil ---------- */
views.home = async (m) => {
  const t = today();
  const [sum, ws, wk, cfg] = await Promise.all([api('/summary?date=' + t), api('/weights'), api('/workouts?limit=60'), api('/settings')]);
  S.cfg = cfg;
  if (cfg.has_data && !cfg.folder && Date.now() - cfg.last_backup > 7 * 864e5) {
    m.append(h('section', { class: 'card' },
      h('h3', {}, 'Pense à sauvegarder'),
      h('small', { class: 'muted' }, 'Tes données sont uniquement sur ce téléphone. Un fichier de sauvegarde les protège si tu changes de téléphone ou effaces les données de l\'appli.'),
      h('button', { class: 'btn pri', onclick: guard(async () => { await doBackup('download'); render(); }) }, 'Sauvegarder maintenant')));
  }
  const left = sum.goal - sum.eaten.kcal + sum.burned;
  const pct = Math.min(100, Math.max(0, (sum.eaten.kcal / (sum.goal + sum.burned || 1)) * 100));

  m.append(h('section', { class: 'card' },
    h('div', { class: 'row between' }, h('h3', {}, 'Calories du jour'), h('small', {}, "Aujourd'hui")),
    h('div', { class: 'big' }, num(left), ' ', h('small', {}, left >= 0 ? 'kcal restantes' : 'kcal en trop')),
    h('div', { class: 'bar' + (left < 0 ? ' over' : '') }, h('i', { style: `width:${pct}%` })),
    h('div', { class: 'stats' },
      h('div', { class: 'stat' }, 'Mangé', h('b', {}, num(sum.eaten.kcal))),
      h('div', { class: 'stat' }, 'Brûlé (salle)', h('b', {}, '~' + num(sum.burned))),
      h('div', { class: 'stat' }, 'Objectif', h('b', {}, num(sum.goal)))),
    h('div', { class: 'stats' },
      h('div', { class: 'stat' }, 'Protéines', h('b', {}, num(sum.eaten.protein) + ' g')),
      h('div', { class: 'stat' }, 'Glucides', h('b', {}, num(sum.eaten.carbs) + ' g')),
      h('div', { class: 'stat' }, 'Lipides', h('b', {}, num(sum.eaten.fat) + ' g')))));

  // salle : 4 semaines
  const dates = new Set(wk.map((x) => x.date));
  const dow = (new Date().getDay() + 6) % 7;
  const monday = shift(t, -dow);
  const start = shift(monday, -21);
  const weekCount = [...dates].filter((d) => d >= monday && d <= t).length;
  const cells = ['L', 'M', 'M', 'J', 'V', 'S', 'D'].map((d) => h('span', { class: 'h' }, d));
  for (let i = 0; i < 28; i++) {
    const d = shift(start, i);
    cells.push(h('span', { class: (dates.has(d) ? 'on ' : '') + (d === t ? 'td ' : '') + (d > t ? 'fut' : '') }, String(+d.slice(8))));
  }
  m.append(h('section', { class: 'card' },
    h('div', { class: 'row between' }, h('h3', {}, 'Salle'),
      h('small', {}, `${weekCount} séance${weekCount > 1 ? 's' : ''} cette semaine`)),
    h('div', { class: 'dots' }, cells),
    h('button', { class: 'btn pri', onclick: () => { S.tab = 'workout'; S.date = t; S.wView = 'day'; render(); } },
      sum.trained ? 'Continuer la séance du jour' : 'Démarrer une séance')));

  // poids
  const last = ws.at(-1), prev = ws.at(-2);
  m.append(h('section', { class: 'card', onclick: () => { S.tab = 'weight'; render(); } },
    h('div', { class: 'row between' }, h('h3', {}, 'Poids'), last && h('small', {}, short(last.date))),
    last ? h('div', { class: 'row between' },
      h('div', { class: 'big' }, num(last.kg, 1), ' ', h('small', {}, 'kg')),
      prev && h('span', { class: 'tag' }, (last.kg - prev.kg >= 0 ? '+' : '') + num(last.kg - prev.kg, 1) + ' kg'))
      : h('p', { class: 'muted' }, 'Aucune pesée pour le moment. Touche ici pour en ajouter une.')));
};

/* ---------- séance ---------- */
const fmtSets = (sets, cardio) => {
  if (cardio) return sets.map((s) => `${num(s.minutes)} min`).join(' · ');
  const loaded = sets.some((s) => s.weight > 0);
  return sets.map((s) => (s.weight > 0 ? `${s.reps}×${num(s.weight, 1)}` : `${s.reps} reps`)).join(' · ') + (loaded ? ' kg' : '');
};
const PERIODS = [['1m', '1 mois', 30], ['3m', '3 mois', 90], ['1y', '1 an', 365], ['all', 'Tout', 0]];

views.workout = async (m) => {
  m.append(seg([['day', 'Séance'], ['hist', 'Historique'], ['prog', 'Progression']], S.wView, (v) => { S.wView = v; render(); }));
  if (S.wView === 'hist') return historyView(m);
  if (S.wView === 'prog') return progressView(m);
  m.append(dateNav());
  const w = await api('/workouts/' + S.date);
  if (w.exercises.length) {
    const n = w.exercises.reduce((a, b) => a + b.sets.length, 0);
    m.append(h('div', { class: 'row between' },
      h('small', {}, `${w.exercises.length} exercice${w.exercises.length > 1 ? 's' : ''} · ${n} série${n > 1 ? 's' : ''}`),
      h('span', { class: 'tag' }, `~${num(w.kcal)} kcal brûlées`)));
  }
  w.exercises.forEach((b) => m.append(exCard(w, b)));
  if (!w.exercises.length) m.append(h('p', { class: 'muted center' }, 'Pas de séance ce jour-là. Ajoute un exercice ou lance une séance type.'));
  m.append(h('div', { class: 'grid2' },
    h('button', { class: 'btn pri', onclick: () => pickExercise(guard(async (ex) => {
      await api('/sets', 'POST', { date: S.date, exercise_id: ex.id });
      render();
    })) }, '+ Exercice'),
    h('button', { class: 'btn', onclick: openRoutines }, 'Séances types')));
  if (w.exercises.length) m.append(h('button', { class: 'btn ghost', onclick: saveAsRoutine }, 'Enregistrer cette séance comme séance type'));
  if (w.id) m.append(h('button', { class: 'link', onclick: guard(async () => {
    if (await ask('Supprimer la séance ?', 'Tous les exercices et séries de ce jour seront supprimés.', 'Supprimer', true)) {
      await api('/workouts/' + w.id, 'DELETE'); render();
    }
  }) }, 'Supprimer la séance'));
};

function exCard(w, b) {
  const e = b.exercise, cardio = e.type === 'cardio';
  const card = h('section', { class: 'card' });
  card.append(h('div', { class: 'ex-h' },
    h('div', {}, h('button', { class: 'ex-name', onclick: () => showHistory(e.id) }, e.name), h('div', {}, h('small', {}, e.muscle))),
    h('button', { class: 'link', onclick: guard(async () => {
      if (await ask(`Retirer « ${e.name} » ?`, 'Toutes les séries de cet exercice seront supprimées de cette séance.', 'Retirer', true)) {
        await api(`/workouts/${w.id}/exercises/${e.id}`, 'DELETE'); render();
      }
    }) }, 'Retirer')));

  if (b.last) {
    card.append(h('div', { class: 'last' }, `Dernière fois (${short(b.last.date)}) : `, h('b', {}, fmtSets(b.last.sets, cardio)),
      !cardio && b.pr > 0 ? ` · Record : ${num(b.pr, 1)} kg` : ''));
  } else {
    card.append(h('div', { class: 'last' }, 'Première fois sur cet exercice.'));
  }

  b.sets.forEach((s, i) => {
    let repsI, wI, minI;
    const save = guard(() => api('/sets/' + s.id, 'PUT', cardio ? { minutes: minI.value } : { reps: repsI.value, weight: wI.value }));
    const row = h('div', { class: 'set' }, h('span', { class: 'n' }, i + 1));
    if (cardio) {
      minI = h('input', { class: 'inp num', type: 'number', inputmode: 'decimal', min: 0, value: s.minutes, onchange: save });
      row.append(minI, h('span', { class: 'u' }, 'min'));
    } else {
      repsI = h('input', { class: 'inp num', type: 'number', inputmode: 'numeric', min: 0, value: s.reps, onchange: save });
      wI = h('input', { class: 'inp num', type: 'number', inputmode: 'decimal', min: 0, step: 0.5, value: s.weight, onchange: save });
      row.append(repsI, h('span', { class: 'u' }, 'reps'), wI, h('span', { class: 'u' }, 'kg'));
    }
    // pas de croix sur la première série : pour tout enlever, utilise « Retirer »
    row.append(i > 0
      ? h('button', { class: 'del', 'aria-label': 'Supprimer la série', onclick: guard(async () => { await api('/sets/' + s.id, 'DELETE'); render(); }) }, '×')
      : h('span', { class: 'sp' }));
    card.append(row);
  });

  card.append(h('button', { class: 'btn sm', onclick: guard(async () => {
    const l = b.sets.at(-1);
    await api('/sets', 'POST', { date: S.date, exercise_id: e.id, reps: l.reps, weight: l.weight, minutes: l.minutes });
    render();
  }) }, '+ Série'));

  card.append(h('input', { class: 'note', placeholder: 'Note (réglage machine, sensation…)', value: e.note || '',
    onchange: guard((ev) => api('/exercises/' + e.id, 'PUT', { note: ev.target.value })) }));
  return card;
}

async function showHistory(id) {
  const sh = sheet('Historique', h('p', { class: 'muted' }, 'Chargement…'));
  try {
    const d = await api(`/exercises/${id}/history`);
    const cardio = d.exercise.type === 'cardio';
    sh.set(h('div', { class: 'card' },
      h('div', { class: 'row between' }, h('h3', {}, d.exercise.name), !cardio && d.pr > 0 && h('span', { class: 'tag' }, 'Record ' + num(d.pr, 1) + ' kg')),
      d.exercise.note && h('div', { class: 'last' }, d.exercise.note),
      d.sessions.length ? d.sessions.map((s) => h('div', { class: 'item' },
        h('small', { style: 'width:64px' }, short(s.date)), h('div', { class: 't' }, fmtSets(s.sets, cardio))))
        : h('p', { class: 'muted' }, 'Aucune donnée.')));
  } catch (e) { sh.set(h('p', { class: 'err' }, e.message)); }
}

async function historyView(m) {
  const list = await api('/workouts?limit=60');
  if (!list.length) return m.append(h('p', { class: 'muted center' }, 'Aucune séance enregistrée.'));
  list.forEach((w) => m.append(h('section', { class: 'card', onclick: () => { S.date = w.date; S.wView = 'day'; render(); } },
    h('div', { class: 'row between' }, h('h3', {}, label(w.date)), h('span', { class: 'tag' }, `~${num(w.kcal)} kcal`)),
    h('small', {}, `${w.sets} série${w.sets > 1 ? 's' : ''} · ${w.exercises.join(', ')}`))));
}

/* ---------- progression des poids ---------- */
async function progressView(m) {
  const list = await api('/progress/exercises');
  if (!list.length) return m.append(h('p', { class: 'muted center' }, 'Fais ta première séance pour voir ta progression ici.'));
  if (!list.some((e) => e.id === S.progEx)) S.progEx = list[0].id;
  const cur = list.find((e) => e.id === S.progEx);
  const data = await api(`/exercises/${cur.id}/progress`);
  const unit = { weight: 'kg', reps: 'reps', minutes: 'min' }[data.metric];
  const dec = data.metric === 'weight' ? 1 : 0;
  const kind = { weight: 'Poids le plus lourd de chaque séance', reps: 'Maximum de répétitions par séance', minutes: 'Durée totale par séance' }[data.metric];

  m.append(h('button', { class: 'btn pick', onclick: () => pickProgress(list) }, h('span', {}, cur.name), h('span', { class: 'muted' }, '  ▾')));
  m.append(seg(PERIODS.map((p) => [p[0], p[1]]), S.progPeriod, (v) => { S.progPeriod = v; render(); }));

  const per = PERIODS.find((p) => p[0] === S.progPeriod);
  const since = per[2] ? shift(today(), -per[2]) : '';
  const pts = data.sessions.filter((s) => !since || s.date >= since);
  const record = Math.max(...data.sessions.map((s) => s.value));
  const lastS = pts.at(-1);
  const delta = pts.length > 1 ? lastS.value - pts[0].value : null;

  m.append(h('section', { class: 'card' },
    h('div', { class: 'stats' },
      h('div', { class: 'stat' }, 'Record', h('b', {}, `${num(record, dec)} ${unit}`)),
      h('div', { class: 'stat' }, 'Dernière séance', h('b', {}, lastS ? `${num(lastS.value, dec)} ${unit}` : '–')),
      h('div', { class: 'stat' }, 'Évolution', h('b', {}, delta == null ? '–' : `${delta >= 0 ? '+' : ''}${num(delta, dec)} ${unit}`)))));
  m.append(h('section', { class: 'card' }, h('h3', {}, 'Courbe'), h('small', { class: 'muted' }, kind),
    lineChart(pts.map((s) => ({ date: s.date, v: s.value })), { unit, dec, empty: pts.length ? 'Une seule séance sur cette période : la courbe apparaîtra à la suivante.' : 'Aucune séance sur cette période.' })));
  if (pts.length) {
    m.append(h('section', { class: 'card' }, h('h3', {}, `Séances (${pts.length})`),
      [...pts].reverse().map((s) => h('div', { class: 'item' },
        h('small', { style: 'width:64px' }, short(s.date)), h('div', { class: 't' }, fmtSets(s.sets, data.metric === 'minutes'))))));
  }
}

function pickProgress(list) {
  const q = h('input', { class: 'inp', type: 'search', placeholder: 'Rechercher un exercice…' });
  const box = h('div', {});
  const sh = sheet('Choisir un exercice', col(q, box));
  const draw = () => {
    const t = q.value.toLowerCase().trim();
    const f = list.filter((e) => !t || e.name.toLowerCase().includes(t) || e.muscle.toLowerCase().includes(t));
    put(box, f.length ? f.map((e) => h('div', { class: 'item' },
      h('button', { class: 'row-btn', onclick: () => { S.progEx = e.id; sh.close(); render(); } },
        h('div', {}, e.name), h('small', {}, `${e.muscle ? e.muscle + ' · ' : ''}${e.sessions} séance${e.sessions > 1 ? 's' : ''}`))))
      : h('p', { class: 'muted center' }, 'Aucun exercice.'));
  };
  q.addEventListener('input', draw);
  draw();
}

/* ---------- exercices ---------- */
const MUSCLE_ORDER = ['Pectoraux', 'Dos', 'Épaules', 'Biceps', 'Triceps', 'Jambes', 'Fessiers', 'Mollets', 'Abdos', 'Cardio'];
async function pickExercise(onPick) {
  const exs = await api('/exercises');
  const q = h('input', { class: 'inp', placeholder: 'Rechercher un exercice…', type: 'search' });
  const list = h('div', {});
  const sh = sheet('Choisir un exercice', col(q, list));
  const draw = () => {
    const t = q.value.toLowerCase().trim();
    const f = exs.filter((e) => !t || e.name.toLowerCase().includes(t) || e.muscle.toLowerCase().includes(t));
    const groups = {};
    f.forEach((e) => (groups[e.muscle || 'Autres'] ||= []).push(e));
    const keys = Object.keys(groups).sort((a, b) => (MUSCLE_ORDER.indexOf(a) + 1 || 99) - (MUSCLE_ORDER.indexOf(b) + 1 || 99));
    put(list,
      keys.flatMap((k) => [h('div', { class: 'sect' }, k), ...groups[k].map((e) =>
        h('div', { class: 'item' }, h('button', { class: 'row-btn', onclick: () => { sh.close(); onPick(e); } }, e.name)))]),
      h('button', { class: 'btn', style: 'margin-top:12px;width:100%', onclick: () => createExercise(sh, onPick, q.value) }, '+ Créer un exercice'));
  };
  q.addEventListener('input', draw);
  draw();
}

function createExercise(sh, onPick, name) {
  let type = 'strength';
  const n = h('input', { class: 'inp', value: name || '', placeholder: 'Ex. Développé Hammer' });
  const mu = h('input', { class: 'inp', placeholder: 'Ex. Pectoraux' });
  const met = h('input', { class: 'inp', type: 'number', inputmode: 'decimal', step: 0.5, value: 5 });
  const typeBox = h('div');
  const drawType = () => put(typeBox, seg([['strength', 'Musculation'], ['cardio', 'Cardio']], type, (v) => { type = v; met.value = v === 'cardio' ? 7 : 5; drawType(); }));
  drawType();
  sh.set(col(
    h('label', { class: 'field' }, 'Nom', n), h('label', { class: 'field' }, 'Groupe musculaire', mu), typeBox,
    h('label', { class: 'field' }, 'Intensité (MET) – sert au calcul des calories', met),
    h('button', { class: 'btn pri', onclick: guard(async () => {
      const ex = await api('/exercises', 'POST', { name: n.value, muscle: mu.value, type, met: met.value });
      sh.close(); onPick(ex);
    }) }, 'Créer et ajouter')));
}

/* ---------- séances types ---------- */
async function openRoutines() {
  const sh = sheet('Séances types', h('p', { class: 'muted' }, 'Chargement…'));
  const draw = guard(async () => {
    const list = await api('/routines');
    sh.set(col(
      h('small', { class: 'muted' }, `Une séance type est ajoutée à : ${label(S.date)}.`),
      list.length ? list.map((r) => h('div', { class: 'card' },
        h('div', { class: 'row between' }, h('b', {}, r.name), h('button', { class: 'link', onclick: guard(() => routineEditor(sh, r.id, draw)) }, 'Modifier')),
        h('small', { class: 'muted' }, r.exercises.map((x) => `${x.name} (${x.sets.length})`).join(' · ')),
        h('button', { class: 'btn pri sm', onclick: guard(async () => {
          const res = await api(`/routines/${r.id}/start`, 'POST', { date: S.date });
          sh.close(); toast(`${res.added} séries ajoutées`); render();
        }) }, 'Lancer cette séance')))
        : h('p', { class: 'muted center' }, 'Aucune séance type pour le moment.'),
      h('button', { class: 'btn', onclick: guard(() => routineEditor(sh, null, draw)) }, '+ Nouvelle séance type')));
  });
  draw();
}

async function routineEditor(sh, id, back) {
  let d = { id: null, name: '', exercises: [] };
  if (id) {
    const r = await api('/routines/' + id);
    d = { id: r.id, name: r.name, exercises: r.exercises.map((x) => ({ exercise_id: x.exercise_id, name: x.name, type: x.type, sets: x.sets.map((s) => ({ ...s })) })) };
  }
  const numIn = (obj, key, mode, step) => h('input', { class: 'inp num', type: 'number', inputmode: mode, min: 0, step, value: obj[key],
    oninput: (e) => { obj[key] = e.target.value === '' ? 0 : +e.target.value; } });
  const draw = () => {
    const nameI = h('input', { class: 'inp', placeholder: 'Ex. Push, Jambes, Haut du corps…', value: d.name, oninput: (e) => { d.name = e.target.value; } });
    const blocks = d.exercises.map((x, xi) => {
      const cardio = x.type === 'cardio';
      return h('div', { class: 'card' },
        h('div', { class: 'row between' }, h('b', {}, x.name), h('button', { class: 'link', onclick: () => { d.exercises.splice(xi, 1); draw(); } }, 'Retirer')),
        x.sets.map((s, si) => h('div', { class: 'set' }, h('span', { class: 'n' }, si + 1),
          cardio ? [numIn(s, 'minutes', 'decimal'), h('span', { class: 'u' }, 'min')]
            : [numIn(s, 'reps', 'numeric'), h('span', { class: 'u' }, 'reps'), numIn(s, 'weight', 'decimal', 0.5), h('span', { class: 'u' }, 'kg')],
          si > 0 ? h('button', { class: 'del', 'aria-label': 'Supprimer la série', onclick: () => { x.sets.splice(si, 1); draw(); } }, '×') : h('span', { class: 'sp' }))),
        h('button', { class: 'btn sm', onclick: () => { x.sets.push({ ...x.sets.at(-1) }); draw(); } }, '+ Série'));
    });
    sh.set(col(
      h('label', { class: 'field' }, 'Nom de la séance type', nameI),
      blocks,
      h('button', { class: 'btn', onclick: () => pickExercise((ex) => {
        d.exercises.push({ exercise_id: ex.id, name: ex.name, type: ex.type,
          sets: [ex.type === 'cardio' ? { reps: 0, weight: 0, minutes: 20 } : { reps: 10, weight: 0, minutes: 0 }] });
        draw();
      }) }, '+ Ajouter un exercice'),
      h('button', { class: 'btn pri', onclick: guard(async () => {
        await api('/routines', 'POST', { id: d.id, name: d.name, exercises: d.exercises.map((x) => ({ exercise_id: x.exercise_id, sets: x.sets })) });
        toast('Séance type enregistrée'); back();
      }) }, 'Enregistrer'),
      d.id && h('button', { class: 'btn danger', onclick: guard(async () => {
        if (await ask(`Supprimer « ${d.name} » ?`, 'Les séances déjà faites ne changent pas.', 'Supprimer', true)) {
          await api('/routines/' + d.id, 'DELETE'); toast('Séance type supprimée'); back();
        }
      }) }, 'Supprimer cette séance type'),
      h('button', { class: 'btn ghost', onclick: () => back() }, '‹ Retour')));
  };
  draw();
}

function saveAsRoutine() {
  const n = h('input', { class: 'inp', placeholder: 'Nom (ex. Push)' });
  const sh = sheet('Enregistrer comme séance type', col(
    h('small', { class: 'muted' }, `Les exercices et séries de « ${label(S.date)} » (répétitions et kilos) sont copiés. Tu pourras les modifier ensuite.`),
    n,
    h('button', { class: 'btn pri', onclick: guard(async () => {
      await api('/routines/from-workout', 'POST', { date: S.date, name: n.value });
      sh.close(); toast('Séance type enregistrée');
    }) }, 'Enregistrer')));
  n.focus();
}

/* ---------- repas ---------- */
const MEALS = [['breakfast', 'Petit-déjeuner'], ['lunch', 'Déjeuner'], ['dinner', 'Dîner'], ['snack', 'Collations']];

views.food = async (m) => {
  m.append(dateNav());
  const d = await api('/log?date=' + S.date);
  const pct = Math.min(100, (d.totals.kcal / (d.goal || 1)) * 100);
  m.append(h('section', { class: 'card' },
    h('div', { class: 'row between' }, h('div', { class: 'big' }, num(d.totals.kcal), ' ', h('small', {}, `/ ${num(d.goal)} kcal`))),
    h('div', { class: 'bar' + (d.totals.kcal > d.goal ? ' over' : '') }, h('i', { style: `width:${pct}%` })),
    h('div', { class: 'stats' },
      h('div', { class: 'stat' }, 'Protéines', h('b', {}, num(d.totals.protein) + ' g')),
      h('div', { class: 'stat' }, 'Glucides', h('b', {}, num(d.totals.carbs) + ' g')),
      h('div', { class: 'stat' }, 'Lipides', h('b', {}, num(d.totals.fat) + ' g')))));

  MEALS.forEach(([key, name]) => {
    const items = d.items.filter((i) => i.meal === key);
    const sum = items.reduce((a, b) => a + b.kcal, 0);
    m.append(h('section', { class: 'card' },
      h('div', { class: 'row between' }, h('h3', {}, name), h('small', {}, num(sum) + ' kcal')),
      items.map((i) => h('div', { class: 'item' },
        h('div', { class: 't' }, h('div', {}, i.name), h('small', {}, `${num(i.grams)} g · P ${num(i.protein)} · G ${num(i.carbs)} · L ${num(i.fat)}`)),
        h('span', { class: 'k' }, num(i.kcal)),
        h('button', { class: 'icon-btn', 'aria-label': 'Supprimer', onclick: guard(async () => { await api('/log/' + i.id, 'DELETE'); render(); }) }, '×'))),
      h('button', { class: 'btn sm', onclick: () => addFood(key, name) }, '+ Ajouter')));
  });
};

const fm = (k, p, c, f) => `${num(k)} kcal · P ${num(p, 1)} · G ${num(c, 1)} · L ${num(f, 1)}`;

function star(f) {
  const b = h('button', { class: 'star' + (f.fav ? ' on' : ''), 'aria-label': 'Favori', onclick: guard(async () => {
    f.fav = f.fav ? 0 : 1;
    await api('/foods/' + f.id, 'PUT', { fav: f.fav });
    b.className = 'star' + (f.fav ? ' on' : '');
    b.textContent = f.fav ? '★' : '☆';
  }) }, f.fav ? '★' : '☆');
  return b;
}

// Liste d'aliments : recherche, favoris, récents, mes aliments et recettes.
function foodBrowser(onOpen) {
  const q = h('input', { class: 'inp', type: 'search', placeholder: 'Rechercher un aliment ou une marque…' });
  const tabsEl = h('div'), hint = h('small', { class: 'muted' }), list = h('div');
  let tab = 'recent', timer, seq = 0;
  const row = (f) => h('div', { class: 'item' },
    h('button', { class: 'row-btn', onclick: () => onOpen(f) }, h('div', {}, f.name), h('small', {}, `${f.brand ? f.brand + ' · ' : ''}${num(f.kcal)} kcal/100 g`)),
    star(f));
  const sect = (t) => h('div', { class: 'sect' }, t);
  const fill = (foods, empty) => put(list, foods.length ? foods.map(row) : h('p', { class: 'muted center' }, empty));

  async function show() {
    const t = q.value.trim();
    put(tabsEl, !t && seg([['fav', '★ Favoris'], ['recent', 'Récents'], ['mine', 'Mes aliments']], tab, (v) => { tab = v; show(); }));
    if (t) {
      const my = ++seq;
      hint.textContent = 'Recherche…';
      try {
        const r = await api('/foods/search?q=' + encodeURIComponent(t));
        if (my !== seq) return;
        hint.textContent = r.offline ? 'Open Food Facts injoignable : résultats enregistrés sur le téléphone uniquement.' : '';
        fill(r.items, "Aucun résultat. Tu peux créer l'aliment.");
      } catch (e) { hint.textContent = e.message; }
      return;
    }
    hint.textContent = '';
    ++seq;
    if (tab === 'fav') fill(await api('/foods/favorites'), 'Aucun favori. Touche l\'étoile ☆ à côté d\'un aliment ou d\'une recette pour le retrouver ici.');
    else if (tab === 'recent') fill(await api('/foods/recent'), 'Aucun aliment récent.');
    else {
      const mine = await api('/foods/mine');
      const rec = mine.filter((f) => f.recipe_id), own = mine.filter((f) => !f.recipe_id);
      if (!mine.length) fill([], "Tu n'as pas encore créé d'aliment ni de recette.");
      else put(list, rec.length && sect('Recettes'), rec.map(row), own.length && sect('Aliments'), own.map(row));
    }
  }
  q.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(show, q.value.trim() ? 350 : 0); });
  api('/foods/favorites').then((f) => { tab = f.length ? 'fav' : 'recent'; show(); }).catch(() => show());
  return { node: col(q, tabsEl, hint, list), show };
}

function addFood(meal, mealName) {
  const toQty = (f) => qtyStep(sh, meal, f);
  const home = () => sh.home();
  const br = foodBrowser(toQty);
  const homeNode = col(
    h('div', { class: 'grid3' },
      h('button', { class: 'btn pri', onclick: () => scanBarcode(sh, toQty, (code) => createFood(sh, { barcode: code, onSaved: toQty, onBack: home }), home) }, 'Scanner'),
      h('button', { class: 'btn', onclick: () => createFood(sh, { onSaved: toQty, onBack: home }) }, '+ Aliment'),
      h('button', { class: 'btn', onclick: guard(() => recipeEditor(sh, { onSaved: toQty, onBack: home })) }, '+ Recette')),
    br.node);
  const sh = sheet('Ajouter · ' + mealName, homeNode);
  sh.home = () => { sh.set(homeNode); br.show(); };
  sh.refresh = br.show;
}

function qtyStep(sh, meal, f) {
  const g = h('input', { class: 'inp', type: 'number', inputmode: 'decimal', min: 1, value: f.serving || 100 });
  const out = h('div', { class: 'stats' });
  const calc = () => {
    const k = (+g.value || 0) / 100;
    put(out,
      h('div', { class: 'stat' }, 'Calories', h('b', {}, num(f.kcal * k))),
      h('div', { class: 'stat' }, 'Protéines', h('b', {}, num(f.protein * k, 1) + ' g')),
      h('div', { class: 'stat' }, 'Glucides', h('b', {}, num(f.carbs * k, 1) + ' g')),
      h('div', { class: 'stat' }, 'Lipides', h('b', {}, num(f.fat * k, 1) + ' g')));
  };
  g.addEventListener('input', calc);
  calc();
  const isRecipe = !!f.recipe_id;
  sh.set(h('div', { class: 'card' },
    h('div', { class: 'row between' }, h('h3', {}, f.name), star(f)),
    h('small', {}, `${f.brand ? f.brand + ' · ' : ''}${num(f.kcal)} kcal · P ${num(f.protein, 1)} · G ${num(f.carbs, 1)} · L ${num(f.fat, 1)} /100 g`),
    h('label', { class: 'field' }, 'Quantité (g ou ml)', g),
    h('div', { class: 'row' },
      f.serving > 0 && h('button', { class: 'btn sm', onclick: () => { g.value = f.serving; calc(); } }, `${isRecipe ? '1 portion' : 'Portion'} (${num(f.serving)} g)`),
      h('button', { class: 'btn sm', onclick: () => { g.value = 100; calc(); } }, '100 g')),
    out,
    h('button', { class: 'btn pri', onclick: guard(async () => {
      await api('/log', 'POST', { date: S.date, meal, food_id: f.id, grams: g.value });
      sh.close(); render();
    }) }, 'Ajouter au journal'),
    f.custom && h('div', { class: 'grid2' },
      h('button', { class: 'btn sm', onclick: guard(async () => {
        if (isRecipe) await recipeEditor(sh, { id: f.recipe_id, onSaved: (nf) => qtyStep(sh, meal, nf), onBack: () => qtyStep(sh, meal, f) });
        else createFood(sh, { existing: f, onSaved: (nf) => qtyStep(sh, meal, nf), onBack: () => qtyStep(sh, meal, f) });
      }) }, 'Modifier'),
      h('button', { class: 'btn sm danger', onclick: guard(async () => {
        if (await ask(`Supprimer « ${f.name} » ?`, 'Les repas déjà enregistrés ne changent pas.', 'Supprimer', true)) {
          await api('/foods/' + f.id, 'DELETE'); toast('Supprimé'); sh.home();
        }
      }) }, 'Supprimer')),
    h('button', { class: 'btn ghost', onclick: () => sh.home() }, '‹ Retour')));
  g.focus(); g.select();
}

// Création / modification d'un aliment. Saisie pour 100 g ou par portion (comme sur l'étiquette).
function createFood(sh, { barcode = '', existing = null, onSaved, onBack }) {
  let mode = 'g100';
  const e = existing;
  const mk = (cap, attrs) => {
    const input = h('input', { class: 'inp', ...attrs });
    const c = h('span', {}, cap);
    return { wrap: h('label', { class: 'field' }, c, input), input, cap: c };
  };
  const nm = mk('Nom', { placeholder: 'Ex. Riz basmati cuit', value: e?.name || '' });
  const brand = mk('Marque (optionnel)', { value: e?.brand || '' });
  const portion = mk('', { type: 'number', inputmode: 'decimal', value: e?.serving || '' });
  const kcal = mk('', { type: 'number', inputmode: 'decimal', value: e ? e.kcal : '' });
  const prot = mk('', { type: 'number', inputmode: 'decimal', value: e ? e.protein : '' });
  const carb = mk('', { type: 'number', inputmode: 'decimal', value: e ? e.carbs : '' });
  const fat = mk('', { type: 'number', inputmode: 'decimal', value: e ? e.fat : '' });
  const code = mk('Code-barres (optionnel)', { inputmode: 'numeric', value: e?.barcode || barcode || '' });
  const setLabels = () => {
    const per = mode === 'portion', suf = per ? ' / portion' : ' / 100 g';
    portion.cap.textContent = per ? "Poids d'une portion (g) *" : 'Portion habituelle en g (optionnel)';
    kcal.cap.textContent = 'Calories' + suf; prot.cap.textContent = 'Protéines' + suf; carb.cap.textContent = 'Glucides' + suf; fat.cap.textContent = 'Lipides' + suf;
  };
  const modeBox = h('div');
  const drawMode = () => put(modeBox, !e && seg([['g100', 'Valeurs pour 100 g'], ['portion', 'Valeurs par portion']], mode, (v) => { mode = v; drawMode(); setLabels(); }));
  drawMode(); setLabels();

  const save = guard(async () => {
    let body = { name: nm.input.value, brand: brand.input.value, barcode: code.input.value, serving: portion.input.value,
      kcal: kcal.input.value, protein: prot.input.value, carbs: carb.input.value, fat: fat.input.value };
    if (mode === 'portion') {
      const gr = +portion.input.value;
      if (!(gr > 0)) throw new Error('Indique le poids de la portion en grammes');
      const conv = (v) => (v === '' ? '' : Math.round((+v / gr) * 100 * 10) / 10); // converti en valeurs pour 100 g
      body = { ...body, kcal: conv(body.kcal), protein: conv(body.protein), carbs: conv(body.carbs), fat: conv(body.fat), serving: gr };
    }
    const food = e ? await api('/foods/' + e.id, 'PUT', body) : await api('/foods', 'POST', body);
    onSaved(food);
  });
  sh.set(col(
    barcode && !e && h('p', { class: 'muted' }, 'Produit introuvable : tu peux le créer, il sera retrouvé au prochain scan.'),
    e && h('h3', {}, 'Modifier l\'aliment'),
    modeBox, nm.wrap, brand.wrap, portion.wrap,
    h('div', { class: 'grid2' }, kcal.wrap, prot.wrap), h('div', { class: 'grid2' }, carb.wrap, fat.wrap), code.wrap,
    h('button', { class: 'btn pri', onclick: save }, 'Enregistrer'),
    h('button', { class: 'btn ghost', onclick: () => onBack() }, '‹ Retour')));
}

// Recette : plusieurs ingrédients, poids final réglable, enregistrée comme un aliment (valeurs pour 100 g).
async function recipeEditor(sh, { id = null, onSaved, onBack }) {
  let d = { id: null, name: '', items: [], portions: 1, total: '', touched: false };
  if (id) {
    const r = await api('/recipes/' + id);
    d = { id: r.id, name: r.name, items: r.items.map((i) => ({ ...i })), portions: r.portions, total: r.total_grams, touched: true };
  }
  const sumOf = () => d.items.reduce((a, i) => {
    const k = i.grams / 100;
    a.g += i.grams; a.kcal += i.kcal * k; a.p += i.protein * k; a.c += i.carbs * k; a.f += i.fat * k;
    return a;
  }, { g: 0, kcal: 0, p: 0, c: 0, f: 0 });

  const draw = () => {
    if (!d.touched) { const g = sumOf().g; d.total = g ? Math.round(g * 10) / 10 : ''; } // par défaut : somme des ingrédients
    const totals = h('div', { class: 'last' });
    const upd = () => {
      const s = sumOf(), tot = +d.total > 0 ? +d.total : s.g, por = Math.max(1, +d.portions || 1);
      put(totals,
        h('div', {}, h('b', {}, 'Total : '), fm(s.kcal, s.p, s.c, s.f)),
        por > 1 && tot > 0 && h('div', {}, h('b', {}, `Par portion (${num(tot / por)} g) : `), fm(s.kcal / por, s.p / por, s.c / por, s.f / por)),
        tot > 0 && h('div', {}, h('b', {}, 'Pour 100 g : '), fm((s.kcal / tot) * 100, (s.p / tot) * 100, (s.c / tot) * 100, (s.f / tot) * 100)));
    };
    const totalI = h('input', { class: 'inp', type: 'number', inputmode: 'decimal', min: 1, value: d.total,
      oninput: (ev) => { d.touched = true; d.total = ev.target.value; upd(); } });
    const portI = h('input', { class: 'inp', type: 'number', inputmode: 'decimal', min: 1, step: 1, value: d.portions,
      oninput: (ev) => { d.portions = ev.target.value; upd(); } });
    const recalc = () => { if (!d.touched) { const g = sumOf().g; d.total = g ? Math.round(g * 10) / 10 : ''; totalI.value = d.total; } upd(); };
    const nameI = h('input', { class: 'inp', placeholder: 'Ex. Poulet riz brocoli', value: d.name, oninput: (ev) => { d.name = ev.target.value; } });
    const rows = d.items.map((i, ix) => h('div', { class: 'item' },
      h('div', { class: 't' }, h('div', {}, i.name), h('small', {}, `${num(i.kcal)} kcal/100 g`)),
      h('input', { class: 'inp num', style: 'width:84px;flex:none', type: 'number', inputmode: 'decimal', min: 0, value: i.grams,
        oninput: (ev) => { i.grams = +ev.target.value || 0; recalc(); } }),
      h('span', { class: 'u' }, 'g'),
      h('button', { class: 'icon-btn', 'aria-label': 'Retirer', onclick: () => { d.items.splice(ix, 1); draw(); } }, '×')));
    upd();
    sh.set(col(
      h('h3', {}, id ? 'Modifier la recette' : 'Nouvelle recette'),
      h('label', { class: 'field' }, 'Nom', nameI),
      h('div', { class: 'sect' }, 'Ingrédients'),
      rows.length ? rows : h('p', { class: 'muted' }, 'Aucun ingrédient pour le moment.'),
      h('button', { class: 'btn', onclick: () => pickIngredient() }, '+ Ajouter un ingrédient'),
      h('div', { class: 'grid2' },
        h('label', { class: 'field' }, 'Nombre de portions', portI),
        h('label', { class: 'field' }, 'Poids final (g)', totalI)),
      h('small', { class: 'muted' }, 'Le poids final est par défaut la somme des ingrédients : corrige-le après cuisson. Tu ajoutes ensuite la recette à un repas en grammes.'),
      totals,
      h('button', { class: 'btn pri', onclick: guard(async () => {
        const food = await api('/recipes', 'POST', { id: d.id, name: d.name, items: d.items, total_grams: d.total, portions: d.portions });
        toast('Recette enregistrée');
        onSaved(food);
      }) }, 'Enregistrer la recette'),
      h('button', { class: 'btn ghost', onclick: () => onBack() }, '‹ Retour')));
  };

  const ingredientQty = (f) => {
    const g = h('input', { class: 'inp', type: 'number', inputmode: 'decimal', min: 1, value: f.serving || 100 });
    const out = h('div', { class: 'last' });
    const upd = () => put(out, fm((f.kcal * (+g.value || 0)) / 100, (f.protein * (+g.value || 0)) / 100, (f.carbs * (+g.value || 0)) / 100, (f.fat * (+g.value || 0)) / 100));
    g.addEventListener('input', upd); upd();
    sh.set(col(
      h('h3', {}, f.name), h('small', { class: 'muted' }, `${num(f.kcal)} kcal / 100 g`),
      h('label', { class: 'field' }, 'Quantité dans la recette (g)', g), out,
      h('button', { class: 'btn pri', onclick: () => {
        const grams = +g.value;
        if (!(grams > 0)) return toast('Indique une quantité');
        d.items.push({ name: f.name, grams, kcal: f.kcal, protein: f.protein, carbs: f.carbs, fat: f.fat });
        draw();
      } }, 'Ajouter à la recette'),
      h('button', { class: 'btn ghost', onclick: () => pickIngredient() }, '‹ Retour')));
    g.focus(); g.select();
  };
  const pickIngredient = () => {
    const br = foodBrowser(ingredientQty);
    sh.set(col(
      h('button', { class: 'btn ghost', onclick: () => draw() }, '‹ Retour à la recette'),
      h('button', { class: 'btn', onclick: () => scanBarcode(sh, ingredientQty,
        (code) => createFood(sh, { barcode: code, onSaved: ingredientQty, onBack: pickIngredient }), pickIngredient) }, 'Scanner un code-barres'),
      br.node));
  };
  draw();
}

// Renvoie 'ok', 'missing' (produit inconnu) ou 'error' (réseau...)
async function lookup(code, onFood, onMissing) {
  try {
    onFood(await api('/foods/barcode/' + code));
    return 'ok';
  } catch (e) {
    toast(e.message);
    if (/introuvable/i.test(e.message)) { onMissing(code); return 'missing'; }
    return 'error';
  }
}

function scanBarcode(sh, onFood, onMissing, onBack) {
  const video = h('video', { playsinline: true, muted: true });
  const hint = h('small', { class: 'muted' }, 'Place le code-barres dans le cadre.');
  const manual = h('input', { class: 'inp', inputmode: 'numeric', placeholder: 'Ou tape le code-barres' });
  let stream, timer, done = false;
  const stop = () => { clearInterval(timer); stream?.getTracks().forEach((t) => t.stop()); };
  const found = async (code) => {
    if (done) return;
    done = true; stop();
    if (await lookup(code, onFood, onMissing) === 'error') done = false; // permet de réessayer
  };
  sh.onClose(stop);
  sh.set(h('div', { class: 'scan', style: 'display:flex;flex-direction:column;gap:10px' },
    h('div', { class: 'frame' }, video), hint,
    h('div', { class: 'row' }, manual, h('button', { class: 'btn', onclick: () => manual.value.trim() && found(manual.value.trim()) }, 'OK')),
    window.Android && h('button', { class: 'btn', onclick: () => window.Android.scanBarcode() }, 'Relancer le scan'),
    h('button', { class: 'btn ghost', onclick: () => { done = true; stop(); onBack(); } }, '‹ Retour')));

  (async () => {
    if (window.Android) { // scanner natif de l'appli Android
      video.parentNode.style.display = 'none';
      hint.textContent = 'Ouverture du scanner…';
      window.__native.onScan = (c) => { if (c) found(c); else hint.textContent = 'Scan annulé. Relance le scan ou saisis le code.'; };
      window.__native.onScanError = (msg) => { hint.textContent = `Scanner indisponible (${msg}). Saisis le code à la main.`; };
      window.Android.scanBarcode();
      return;
    }
    if (!window.isSecureContext) { hint.textContent = "La caméra exige HTTPS (ou localhost). Saisis le code à la main."; return; }
    if (!('BarcodeDetector' in window)) { hint.textContent = 'Ce navigateur ne sait pas lire les codes-barres. Saisis le code à la main.'; return; }
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
      video.srcObject = stream;
      await video.play();
      const det = new BarcodeDetector({ formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e'] });
      timer = setInterval(async () => {
        try { const r = await det.detect(video); if (r[0]) found(r[0].rawValue); } catch { /* frame suivante */ }
      }, 300);
    } catch { hint.textContent = "Impossible d'accéder à la caméra (permission refusée ?). Saisis le code à la main."; }
  })();
}

/* ---------- poids ---------- */
views.weight = async (m) => {
  const [ws, cfg] = await Promise.all([api('/weights'), api('/settings')]);
  S.cfg = cfg;
  let wd = today();
  const kg = h('input', { class: 'inp', type: 'number', inputmode: 'decimal', step: 0.1, placeholder: 'Poids en kg', value: ws.at(-1)?.kg || '' });
  m.append(h('section', { class: 'card' }, h('h3', {}, 'Nouvelle pesée'),
    dayPicker(wd, (v) => { wd = v; }), kg,
    h('button', { class: 'btn pri', onclick: guard(async () => { await api('/weights', 'POST', { date: wd, kg: kg.value }); render(); }) }, 'Enregistrer')));
  m.append(h('section', { class: 'card' }, h('h3', {}, 'Évolution'),
    lineChart(ws.slice(-90).map((w) => ({ date: w.date, v: w.kg })), { unit: 'kg', goal: cfg.goal_weight, dec: 1, empty: 'Ajoute au moins 2 pesées pour voir la courbe.' })));
  if (ws.length) {
    m.append(h('section', { class: 'card' }, h('h3', {}, 'Historique'),
      [...ws].reverse().slice(0, 30).map((w) => h('div', { class: 'item' },
        h('div', { class: 't' }, label(w.date)), h('span', { class: 'k' }, num(w.kg, 1) + ' kg'),
        h('button', { class: 'icon-btn', 'aria-label': 'Supprimer', onclick: guard(async () => { await api('/weights/' + w.id, 'DELETE'); render(); }) }, '×')))));
  }
};

// Courbe simple. pts : [{ date: 'AAAA-MM-JJ', v: nombre }]
function lineChart(pts, { unit = '', goal = 0, dec = 1, empty = 'Pas assez de données.' } = {}) {
  if (pts.length < 2) return h('p', { class: 'muted center' }, empty);
  const W = 320, H = 160, L = 34, B = 20;
  const vals = pts.map((p) => p.v).concat(goal > 0 ? [goal] : []);
  let lo = Math.min(...vals), hi = Math.max(...vals);
  const pd = (hi - lo) * 0.2 || 1; lo -= pd; hi += pd;
  const t0 = new Date(pts[0].date).getTime(), span = Math.max(new Date(pts.at(-1).date).getTime() - t0, 1);
  const X = (d) => L + ((new Date(d).getTime() - t0) / span) * (W - L - 8);
  const Y = (v) => 8 + (1 - (v - lo) / (hi - lo)) * (H - B - 8);
  const line = pts.map((p) => `${X(p.date).toFixed(1)},${Y(p.v).toFixed(1)}`).join(' ');
  const g = goal > 0 ? `<line x1="${L}" x2="${W - 8}" y1="${Y(goal)}" y2="${Y(goal)}" stroke="#8d93a0" stroke-dasharray="4 4"/><text x="${W - 8}" y="${Y(goal) - 4}" fill="#8d93a0" font-size="9" text-anchor="end">objectif ${goal} ${unit}</text>` : '';
  return h('div', { html: `<svg class="chart" viewBox="0 0 ${W} ${H}">
    <text x="0" y="${Y(hi - pd) + 3}" fill="#8d93a0" font-size="9">${(hi - pd).toFixed(dec)}</text>
    <text x="0" y="${Y(lo + pd) + 3}" fill="#8d93a0" font-size="9">${(lo + pd).toFixed(dec)}</text>${g}
    <polyline points="${line}" fill="none" stroke="#4ade80" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"/>
    ${pts.map((p) => `<circle cx="${X(p.date).toFixed(1)}" cy="${Y(p.v).toFixed(1)}" r="2.6" fill="#4ade80"/>`).join('')}
    <text x="${L}" y="${H - 4}" fill="#8d93a0" font-size="9">${short(pts[0].date)}</text>
    <text x="${W - 8}" y="${H - 4}" fill="#8d93a0" font-size="9" text-anchor="end">${short(pts.at(-1).date)}</text></svg>` });
}

/* ---------- réglages & sauvegarde ---------- */
async function openSettings() {
  const c = await api('/settings');
  const f = (lbl, key, step = 1) => { const i = h('input', { class: 'inp', type: 'number', inputmode: 'decimal', step, value: c[key] || '' }); return [h('label', { class: 'field' }, lbl, i), i]; };
  const [a, goal] = f('Objectif calories par jour (kcal)', 'kcal_goal', 50);
  const [b, gw] = f('Poids objectif (kg, optionnel)', 'goal_weight', 0.1);
  const [c2, w] = f('Poids de référence (kg) si aucune pesée', 'weight', 0.1);
  const [d, sm] = f('Minutes par série de muscu (repos inclus)', 'set_minutes', 0.5);
  const sh = sheet('Réglages', col(a, b, c2, d,
    h('small', { class: 'muted' }, 'Calories brûlées = MET × poids × durée. C\'est une estimation, pas une mesure.'),
    h('button', { class: 'btn pri', onclick: guard(async () => {
      await api('/settings', 'PUT', { kcal_goal: goal.value, goal_weight: gw.value || 0, weight: w.value, set_minutes: sm.value });
      sh.close(); render();
    }) }, 'Enregistrer'),
    window.Android && h('div', { class: 'sect' }, 'Dossier de données'),
    window.Android && h('small', { class: 'muted' }, c.folder
      ? 'Actif : chaque modification est copiée dans ton dossier (fichier gym-tracker.json).'
      : 'Choisis un dossier (ex. Documents/GymTracker). Tes données y sont enregistrées automatiquement et survivent à une désinstallation.'),
    window.Android && h('button', { class: 'btn' + (c.folder ? '' : ' pri'), onclick: () => { sh.close(); window.Android.chooseFolder(); } },
      c.folder ? 'Changer de dossier' : 'Choisir le dossier'),
    h('div', { class: 'sect' }, 'Sauvegarde'),
    h('small', { class: 'muted' }, c.last_backup
      ? `Dernière sauvegarde : ${new Date(c.last_backup).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' })}.`
      : 'Aucune sauvegarde pour le moment.'),
    c.memory_only && h('small', { class: 'err' }, 'Le stockage est indisponible : les données seront perdues à la fermeture.'),
    h('button', { class: 'btn', onclick: guard(() => doBackup('download')) }, window.Android ? 'Enregistrer une copie…' : 'Enregistrer dans Téléchargements'),
    !window.Android && navigator.share && h('button', { class: 'btn', onclick: guard(() => doBackup('share')) }, 'Envoyer vers Drive / Fichiers…'),
    h('button', { class: 'btn', onclick: doRestore }, 'Restaurer une sauvegarde')));
}

async function doBackup(mode) {
  const data = await api('/export');
  const name = `gym-tracker-${today()}.json`;
  if (window.Android) { window.Android.saveCopy(JSON.stringify(data), name); return; } // résultat dans __native.onSaved
  const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
  if (mode === 'share') {
    const file = new File([blob], name, { type: 'application/json' });
    if (navigator.canShare?.({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title: name });
        await api('/backup-done', 'POST');
        return toast('Sauvegarde envoyée');
      } catch (e) { if (e.name === 'AbortError') return; }
    }
    toast('Partage indisponible : fichier téléchargé à la place');
  }
  const a = h('a', { href: URL.createObjectURL(blob), download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  await api('/backup-done', 'POST');
  if (mode !== 'share') toast('Enregistré dans Téléchargements : ' + name);
}

async function restoreText(text, skipConfirm) {
  let data;
  try { data = JSON.parse(text); } catch { throw new Error('Fichier invalide'); }
  if (!skipConfirm && !(await ask('Restaurer cette sauvegarde ?',
    `Toutes les données actuelles seront remplacées par la sauvegarde (${data.workouts?.length || 0} séances, ${data.weights?.length || 0} pesées).`, 'Remplacer', true))) return;
  await api('/import', 'POST', data);
  document.querySelectorAll('.backdrop').forEach((b) => b.remove());
  toast('Données restaurées');
  render();
}

function doRestore() {
  if (window.Android) { window.Android.restoreFromFile(); return; } // résultat dans __native.onRestore
  const inp = h('input', { type: 'file', accept: 'application/json,.json', onchange: guard(async () => {
    if (inp.files[0]) await restoreText(await inp.files[0].text());
  }) });
  inp.click();
}

/* ---------- pont avec l'appli Android (inactif dans un navigateur) ---------- */
window.__native = {
  onScan: () => {}, onScanError: () => {},
  // bouton retour : ferme la fenêtre ouverte au lieu de quitter l'appli (les dialogues « persistants » bloquent le retour)
  onBack() {
    const b = [...document.querySelectorAll('.backdrop')].pop();
    if (!b) return false;
    b.querySelector('.x')?.click();
    return true;
  },
  onSaved: guard(async (ok) => {
    if (ok) { await api('/backup-done', 'POST'); toast('Copie enregistrée'); render(); }
  }),
  onRestore: guard(async (text) => { if (text) await restoreText(text); }),
  onFolder: guard(async (info) => {
    if (!info) return;
    let choice = 'keep';
    if (info.hasFile) {
      choice = await choose('Données trouvées dans ce dossier', 'Un fichier gym-tracker.json existe déjà ici. Que veux-tu faire ?', [
        { label: 'Charger ce fichier (remplace mes données actuelles)', value: 'load', kind: 'pri' },
        { label: 'Garder mes données actuelles (le fichier sera écrasé)', value: 'keep' },
      ], { persistent: true });
    }
    if (choice === 'load') await restoreText(window.Android.readBackup(), true);
    else { Local.mirrorNow(); toast('Dossier activé'); }
    render();
  }),
};

if ('serviceWorker' in navigator && !window.Android) navigator.serviceWorker.register('sw.js').catch(() => {});
Local.ready.then(render);
