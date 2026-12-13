'use strict';
// Couche de données 100 % locale : tout est stocké dans IndexedDB, sur le téléphone.
// Expose Local.handle(method, path, query, body) avec les mêmes routes que l'ancienne API serveur.

const Local = (() => {
  const OFF = 'https://world.openfoodfacts.org';
  const OFF_FIELDS = 'code,product_name,product_name_fr,brands,nutriments,serving_quantity';
  const DEF = { weight: 75, kcal_goal: 2200, goal_weight: 0, set_minutes: 2.5 };
  const MEALS = ['breakfast', 'lunch', 'dinner', 'snack'];
  const SEED = [
    // [nom, muscle, type, MET]  (MET approximatifs, Compendium of Physical Activities)
    ['Développé couché', 'Pectoraux', 'strength', 5], ['Développé incliné haltères', 'Pectoraux', 'strength', 5],
    ['Écartés poulie', 'Pectoraux', 'strength', 3.5], ['Pompes', 'Pectoraux', 'strength', 4.5], ['Dips', 'Pectoraux', 'strength', 5],
    ['Tractions', 'Dos', 'strength', 5], ['Tirage vertical', 'Dos', 'strength', 4.5], ['Rowing barre', 'Dos', 'strength', 5],
    ['Tirage horizontal', 'Dos', 'strength', 4.5], ['Soulevé de terre', 'Dos', 'strength', 6], ['Rowing haltère', 'Dos', 'strength', 4.5],
    ['Développé militaire', 'Épaules', 'strength', 5], ['Élévations latérales', 'Épaules', 'strength', 3.5],
    ['Oiseau', 'Épaules', 'strength', 3.5], ['Face pull', 'Épaules', 'strength', 3.5],
    ['Curl biceps barre', 'Biceps', 'strength', 3.5], ['Curl haltères', 'Biceps', 'strength', 3.5], ['Curl marteau', 'Biceps', 'strength', 3.5],
    ['Extension triceps poulie', 'Triceps', 'strength', 3.5], ['Barre au front', 'Triceps', 'strength', 3.5], ['Dips banc', 'Triceps', 'strength', 4],
    ['Squat', 'Jambes', 'strength', 6], ['Presse à cuisses', 'Jambes', 'strength', 5], ['Fentes', 'Jambes', 'strength', 5],
    ['Leg extension', 'Jambes', 'strength', 3.5], ['Leg curl', 'Jambes', 'strength', 3.5], ['Soulevé de terre roumain', 'Jambes', 'strength', 5.5],
    ['Hip thrust', 'Fessiers', 'strength', 5], ['Mollets debout', 'Mollets', 'strength', 3.5],
    ['Crunch', 'Abdos', 'strength', 3.5], ['Gainage', 'Abdos', 'strength', 3.5], ['Relevé de jambes', 'Abdos', 'strength', 4],
    ['Course à pied', 'Cardio', 'cardio', 9.8], ['Tapis de course (marche)', 'Cardio', 'cardio', 4.3],
    ['Tapis incliné', 'Cardio', 'cardio', 6], ['Vélo', 'Cardio', 'cardio', 7.5], ['Rameur', 'Cardio', 'cardio', 7],
    ['Elliptique', 'Cardio', 'cardio', 5], ['Corde à sauter', 'Cardio', 'cardio', 11], ['HIIT', 'Cardio', 'cardio', 8],
  ];
  const TABLES = ['exercises', 'workouts', 'sets', 'foods', 'food_log', 'weights'];

  let state = null;
  let idb = null;
  let memoryOnly = false;

  const nid = (t) => (state.seq[t] = (state.seq[t] || 0) + 1);
  function fresh() {
    state = { version: 1, seq: {}, settings: {}, meta: {}, exercises: [], workouts: [], sets: [], foods: [], food_log: [], weights: [], recipes: [], routines: [] };
    for (const [name, muscle, type, met] of SEED) state.exercises.push({ id: nid('exercises'), name, muscle, type, met, note: '', custom: 0 });
  }

  // Anciennes données (versions < 1.1) : on ajoute les nouvelles listes sans toucher au reste.
  function ensureShape() {
    state.seq ||= {}; state.settings ||= {}; state.meta ||= {};
    state.recipes ||= []; state.routines ||= [];
  }

  /* ---------- persistance ---------- */
  const openDb = () => new Promise((res, rej) => {
    const r = indexedDB.open('gym-tracker', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('kv');
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
    r.onblocked = () => rej(new Error('blocked'));
  });
  // Dans l'appli Android, chaque modification est aussi copiée dans le dossier choisi par l'utilisateur.
  const hasFolder = () => { try { return !!window.Android?.hasFolder?.(); } catch { return false; } };
  let mirrorTimer = null;
  function mirrorNow() {
    clearTimeout(mirrorTimer); mirrorTimer = null;
    if (!state || !hasFolder()) return false;
    try {
      const ok = window.Android.writeBackup(JSON.stringify({ ...state, exported: new Date().toISOString() }));
      if (ok) state.meta.lastBackup = Date.now();
      return !!ok;
    } catch { return false; }
  }
  const scheduleMirror = () => { if (hasFolder()) { clearTimeout(mirrorTimer); mirrorTimer = setTimeout(mirrorNow, 1500); } };
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden' && mirrorTimer) mirrorNow(); });
  window.addEventListener('pagehide', () => { if (mirrorTimer) mirrorNow(); });

  function save() {
    scheduleMirror();
    if (!idb) return Promise.resolve();
    return new Promise((res, rej) => {
      const tx = idb.transaction('kv', 'readwrite');
      tx.objectStore('kv').put(state, 'state');
      tx.oncomplete = () => res();
      tx.onerror = tx.onabort = () => rej(tx.error || new Error("Écriture impossible : stockage plein ou bloqué"));
    });
  }
  const ready = (async () => {
    try {
      idb = await openDb();
      state = await new Promise((res, rej) => {
        const q = idb.transaction('kv').objectStore('kv').get('state');
        q.onsuccess = () => res(q.result);
        q.onerror = () => rej(q.error);
      });
    } catch { memoryOnly = true; idb = null; }
    if (!state) { fresh(); await save().catch(() => {}); }
    ensureShape();
    try { navigator.storage?.persist?.(); } catch { /* facultatif */ }
  })();

  /* ---------- helpers ---------- */
  const r1 = (n) => Math.round((+n || 0) * 10) / 10;
  const nz = (v, d = 0) => (v === undefined || v === null || v === '' || !isFinite(+v) ? d : +v);
  const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
  const settings = () => ({ ...DEF, ...state.settings });
  const exById = (id) => state.exercises.find((e) => e.id === id);
  const workoutOf = (date) => state.workouts.find((w) => w.date === date);
  const byDateDesc = (a, b) => b.date.localeCompare(a.date);
  const bodyKg = () => [...state.weights].sort(byDateDesc)[0]?.kg || settings().weight || 75;

  // Calories = MET x poids (kg) x durée (h). Muscu : durée = séries x minutes/série (repos inclus).
  function workoutKcal(wid) {
    const cfg = settings(), kg = bodyKg(), per = new Map();
    for (const s of state.sets) {
      if (s.workout_id !== wid) continue;
      const a = per.get(s.exercise_id) || { n: 0, mins: 0 };
      a.n++; a.mins += s.minutes || 0;
      per.set(s.exercise_id, a);
    }
    let k = 0;
    for (const [eid, a] of per) {
      const e = exById(eid);
      if (!e) continue;
      k += (e.met * kg * (e.type === 'cardio' ? a.mins : a.n * cfg.set_minutes)) / 60;
    }
    return Math.round(k);
  }
  const wDates = () => new Map(state.workouts.map((w) => [w.id, w.date]));
  function lastSession(exId, date) {
    const wd = wDates();
    let best = null;
    for (const s of state.sets) {
      if (s.exercise_id !== exId) continue;
      const d = wd.get(s.workout_id);
      if (d && d < date && (!best || d > best)) best = d;
    }
    if (!best) return null;
    const sets = state.sets.filter((s) => s.exercise_id === exId && wd.get(s.workout_id) === best)
      .sort((a, b) => a.id - b.id).map(({ reps, weight, minutes }) => ({ reps, weight, minutes }));
    return { date: best, sets };
  }
  const prWeight = (exId) => Math.max(0, ...state.sets.filter((s) => s.exercise_id === exId).map((s) => s.weight || 0));
  function cleanupWorkout(id) {
    if (!state.sets.some((s) => s.workout_id === id)) state.workouts = state.workouts.filter((w) => w.id !== id);
  }
  function workoutDetail(date) {
    const w = workoutOf(date);
    if (!w) return { date, id: null, exercises: [], kcal: 0 };
    const map = new Map();
    for (const s of state.sets.filter((x) => x.workout_id === w.id).sort((a, b) => a.id - b.id)) {
      if (!map.has(s.exercise_id)) {
        const e = exById(s.exercise_id);
        map.set(s.exercise_id, {
          exercise: { id: e.id, name: e.name, muscle: e.muscle, type: e.type, note: e.note },
          sets: [], last: lastSession(e.id, date), pr: prWeight(e.id),
        });
      }
      map.get(s.exercise_id).sets.push({ id: s.id, reps: s.reps, weight: s.weight, minutes: s.minutes });
    }
    return { date, id: w.id, exercises: [...map.values()], kcal: workoutKcal(w.id) };
  }
  function totals(date) {
    const t = { kcal: 0, protein: 0, carbs: 0, fat: 0 };
    for (const i of state.food_log) if (i.date === date) { t.kcal += i.kcal; t.protein += i.protein; t.carbs += i.carbs; t.fat += i.fat; }
    return { kcal: Math.round(t.kcal), protein: r1(t.protein), carbs: r1(t.carbs), fat: r1(t.fat) };
  }

  /* ---------- Open Food Facts (appelé directement depuis le téléphone) ---------- */
  async function offJson(url) {
    const r = await fetch(url, { signal: AbortSignal.timeout(8000) });
    if (!r.ok) throw new Error('OFF ' + r.status);
    return r.json();
  }
  function normOff(p) {
    const name = (p.product_name_fr || p.product_name || '').trim();
    const n = p.nutriments || {};
    let kcal = n['energy-kcal_100g'];
    if (kcal == null && n['energy_100g'] != null) kcal = n['energy_100g'] / 4.184;
    if (!name || kcal == null) return null;
    return {
      barcode: p.code ? String(p.code) : null, name, brand: (p.brands || '').split(',')[0].trim(),
      kcal: r1(kcal), protein: r1(n.proteins_100g), carbs: r1(n.carbohydrates_100g), fat: r1(n.fat_100g),
      serving: +p.serving_quantity || 0,
    };
  }
  function saveFood(f) {
    if (f.barcode) {
      const ex = state.foods.find((x) => x.barcode === f.barcode);
      if (ex) return ex;
    }
    const food = { id: nid('foods'), barcode: f.barcode || null, name: f.name, brand: f.brand || '', kcal: f.kcal, protein: f.protein,
      carbs: f.carbs, fat: f.fat, serving: f.serving || 0, custom: f.custom ? 1 : 0, fav: 0, recipe_id: null };
    state.foods.push(food);
    return food;
  }

  /* ---------- routes ---------- */
  const routes = [];
  const R = (m, p, fn) => routes.push([m, new RegExp('^' + p.replace(/:(\w+)/g, '(?<$1>[^/]+)') + '$'), fn]);

  R('GET', '/settings', () => ({
    ...settings(), body_kg: bodyKg(), last_backup: state.meta.lastBackup || 0, memory_only: memoryOnly, folder: hasFolder(),
    has_data: state.workouts.length + state.weights.length + state.food_log.length > 0,
  }));
  R('PUT', '/settings', ({ body }) => {
    for (const k of Object.keys(DEF)) if (body[k] !== undefined && isFinite(+body[k])) state.settings[k] = +body[k];
    return settings();
  });

  // exercices
  R('GET', '/exercises', () => [...state.exercises].sort((a, b) => a.muscle.localeCompare(b.muscle) || a.name.localeCompare(b.name)));
  R('POST', '/exercises', ({ body }) => {
    const name = String(body.name || '').trim();
    if (!name) throw new Error('Nom requis');
    const ex = state.exercises.find((e) => e.name.toLowerCase() === name.toLowerCase());
    if (ex) return ex;
    const type = body.type === 'cardio' ? 'cardio' : 'strength';
    const e = { id: nid('exercises'), name, muscle: String(body.muscle || '').trim(), type, met: nz(body.met, type === 'cardio' ? 7 : 5), note: '', custom: 1 };
    state.exercises.push(e);
    return e;
  });
  R('PUT', '/exercises/:id', ({ params, body }) => {
    const e = exById(+params.id);
    if (!e) throw new Error('Introuvable');
    if (body.note !== undefined) e.note = String(body.note).slice(0, 300);
    if (body.met !== undefined) e.met = nz(body.met, e.met);
    return e;
  });
  R('GET', '/exercises/:id/history', ({ params }) => {
    const e = exById(+params.id);
    if (!e) throw new Error('Introuvable');
    const wd = wDates();
    const dates = [...new Set(state.sets.filter((s) => s.exercise_id === e.id).map((s) => wd.get(s.workout_id)).filter(Boolean))].sort().reverse().slice(0, 20);
    const sessions = dates.map((date) => ({
      date, sets: state.sets.filter((s) => s.exercise_id === e.id && wd.get(s.workout_id) === date)
        .sort((a, b) => a.id - b.id).map(({ reps, weight, minutes }) => ({ reps, weight, minutes })),
    }));
    return { exercise: e, pr: prWeight(e.id), sessions };
  });

  // séances
  R('GET', '/workouts', ({ q }) => [...state.workouts].sort(byDateDesc).slice(0, Math.min(+q.limit || 60, 365)).map((w) => {
    const sets = state.sets.filter((s) => s.workout_id === w.id).sort((a, b) => a.id - b.id);
    return { date: w.date, id: w.id, kcal: workoutKcal(w.id), sets: sets.length,
      exercises: [...new Set(sets.map((s) => exById(s.exercise_id)?.name).filter(Boolean))] };
  }));
  R('GET', '/workouts/:date', ({ params }) => {
    if (!isDate(params.date)) throw new Error('Date invalide');
    return workoutDetail(params.date);
  });
  R('DELETE', '/workouts/:id', ({ params }) => {
    const id = +params.id;
    state.sets = state.sets.filter((s) => s.workout_id !== id);
    state.workouts = state.workouts.filter((w) => w.id !== id);
    return { ok: true };
  });
  R('DELETE', '/workouts/:id/exercises/:eid', ({ params }) => {
    state.sets = state.sets.filter((s) => !(s.workout_id === +params.id && s.exercise_id === +params.eid));
    cleanupWorkout(+params.id);
    return { ok: true };
  });

  // séries
  R('POST', '/sets', ({ body }) => {
    if (!isDate(body.date)) throw new Error('Date invalide');
    const ex = exById(+body.exercise_id);
    if (!ex) throw new Error('Exercice inconnu');
    let w = workoutOf(body.date);
    if (!w) { w = { id: nid('workouts'), date: body.date, notes: '' }; state.workouts.push(w); }
    let { reps, weight, minutes } = body;
    if (reps === undefined && weight === undefined && minutes === undefined) {
      const s = lastSession(ex.id, body.date)?.sets[0];
      if (s) ({ reps, weight, minutes } = s);
      else if (ex.type === 'cardio') { reps = 0; weight = 0; minutes = 20; }
      else { reps = 10; weight = 0; minutes = 0; }
    }
    const s = { id: nid('sets'), workout_id: w.id, exercise_id: ex.id, reps: Math.round(nz(reps)), weight: nz(weight), minutes: nz(minutes) };
    state.sets.push(s);
    return { id: s.id };
  });
  R('PUT', '/sets/:id', ({ params, body }) => {
    const s = state.sets.find((x) => x.id === +params.id);
    if (!s) throw new Error('Introuvable');
    s.reps = Math.round(nz(body.reps, s.reps)); s.weight = nz(body.weight, s.weight); s.minutes = nz(body.minutes, s.minutes);
    return { ok: true };
  });
  R('DELETE', '/sets/:id', ({ params }) => {
    const s = state.sets.find((x) => x.id === +params.id);
    state.sets = state.sets.filter((x) => x.id !== +params.id);
    if (s) cleanupWorkout(s.workout_id);
    return { ok: true };
  });

  // poids
  R('GET', '/weights', () => [...state.weights].sort((a, b) => a.date.localeCompare(b.date)));
  R('POST', '/weights', ({ body }) => {
    const kg = +body.kg;
    if (!isDate(body.date) || !(kg > 20 && kg < 500)) throw new Error('Date ou poids invalide');
    const ex = state.weights.find((w) => w.date === body.date);
    if (ex) ex.kg = kg; else state.weights.push({ id: nid('weights'), date: body.date, kg });
    return { ok: true };
  });
  R('DELETE', '/weights/:id', ({ params }) => { state.weights = state.weights.filter((w) => w.id !== +params.id); return { ok: true }; });

  // aliments
  R('GET', '/foods/recent', () => {
    const seen = new Set(), out = [];
    for (const l of [...state.food_log].sort((a, b) => b.id - a.id)) {
      if (l.food_id == null || seen.has(l.food_id)) continue;
      seen.add(l.food_id);
      const f = state.foods.find((x) => x.id === l.food_id);
      if (f) out.push(f);
      if (out.length >= 15) break;
    }
    return out;
  });
  R('GET', '/foods/barcode/:code', async ({ params }) => {
    const code = params.code.replace(/\D/g, '');
    if (code.length < 6) throw new Error('Code-barres invalide');
    const local = state.foods.find((f) => f.barcode === code);
    if (local) return local;
    let j;
    try { j = await offJson(`${OFF}/api/v2/product/${code}.json?fields=${OFF_FIELDS}`); }
    catch { throw new Error('Open Food Facts est injoignable : vérifie ta connexion. Un produit déjà scanné reste disponible hors ligne.'); }
    const f = j.status === 1 && j.product ? normOff({ ...j.product, code }) : null;
    if (!f) throw new Error('Produit introuvable ou sans valeurs nutritionnelles');
    return saveFood(f);
  });
  R('GET', '/foods/search', async ({ q }) => {
    const term = String(q.q || '').trim();
    if (!term) return { items: [], offline: false };
    const t = term.toLowerCase();
    const items = state.foods.filter((f) => f.name.toLowerCase().includes(t) || f.brand.toLowerCase().includes(t))
      .sort((a, b) => (b.fav || 0) - (a.fav || 0) || b.custom - a.custom || a.name.localeCompare(b.name)).slice(0, 20);
    let offline = false;
    if (term.length >= 3) {
      try {
        const j = await offJson(`${OFF}/cgi/search.pl?search_terms=${encodeURIComponent(term)}&search_simple=1&action=process&json=1&page_size=15&fields=${OFF_FIELDS}`);
        for (const p of j.products || []) {
          const f = normOff(p);
          if (!f) continue;
          const saved = saveFood(f);
          if (!items.some((i) => i.id === saved.id)) items.push(saved);
        }
      } catch { offline = true; }
    }
    return { items, offline };
  });
  R('POST', '/foods', ({ body }) => {
    const name = String(body.name || '').trim();
    if (!name || body.kcal === '' || body.kcal == null || !isFinite(+body.kcal)) throw new Error('Nom et calories requis');
    const barcode = String(body.barcode || '').replace(/\D/g, '') || null;
    if (barcode && state.foods.some((f) => f.barcode === barcode)) throw new Error('Ce code-barres existe déjà');
    return saveFood({ barcode, name, brand: String(body.brand || '').trim(), kcal: nz(body.kcal), protein: nz(body.protein),
      carbs: nz(body.carbs), fat: nz(body.fat), serving: nz(body.serving), custom: true });
  });

  // favoris, aliments perso, recettes
  R('GET', '/foods/favorites', () => state.foods.filter((f) => f.fav).sort((a, b) => a.name.localeCompare(b.name)));
  R('GET', '/foods/mine', () => state.foods.filter((f) => f.custom).sort((a, b) => a.name.localeCompare(b.name)));
  R('PUT', '/foods/:id', ({ params, body }) => {
    const f = state.foods.find((x) => x.id === +params.id);
    if (!f) throw new Error('Introuvable');
    if (body.fav !== undefined) f.fav = body.fav ? 1 : 0;
    if (body.name !== undefined) { // modification des valeurs : seulement pour tes propres aliments (pas les recettes ni Open Food Facts)
      if (!f.custom || f.recipe_id) throw new Error('Cet aliment ne peut pas être modifié');
      const name = String(body.name || '').trim();
      if (!name || body.kcal === '' || body.kcal == null || !isFinite(+body.kcal)) throw new Error('Nom et calories requis');
      const barcode = String(body.barcode || '').replace(/\D/g, '') || null;
      if (barcode && state.foods.some((x) => x.barcode === barcode && x.id !== f.id)) throw new Error('Ce code-barres existe déjà');
      Object.assign(f, { name, brand: String(body.brand || '').trim(), barcode, kcal: nz(body.kcal), protein: nz(body.protein),
        carbs: nz(body.carbs), fat: nz(body.fat), serving: nz(body.serving) });
    }
    return f;
  });
  R('DELETE', '/foods/:id', ({ params }) => {
    const f = state.foods.find((x) => x.id === +params.id);
    if (!f) return { ok: true };
    if (!f.custom) throw new Error('Seuls tes aliments et tes recettes peuvent être supprimés');
    state.foods = state.foods.filter((x) => x.id !== f.id);
    if (f.recipe_id) state.recipes = state.recipes.filter((r) => r.id !== f.recipe_id);
    return { ok: true }; // le journal garde ses valeurs : l'historique ne change pas
  });

  // Une recette est enregistrée comme un aliment (valeurs pour 100 g) : recherche, favoris et journal fonctionnent pareil.
  R('GET', '/recipes/:id', ({ params }) => {
    const r = state.recipes.find((x) => x.id === +params.id);
    if (!r) throw new Error('Recette introuvable');
    return { ...r, fav: state.foods.find((f) => f.id === r.food_id)?.fav || 0 };
  });
  R('POST', '/recipes', ({ body }) => {
    const name = String(body.name || '').trim();
    if (!name) throw new Error('Donne un nom à la recette');
    const items = (Array.isArray(body.items) ? body.items : []).map((i) => ({
      name: String(i.name || '').trim() || 'Ingrédient', grams: nz(i.grams),
      kcal: nz(i.kcal), protein: nz(i.protein), carbs: nz(i.carbs), fat: nz(i.fat), // valeurs pour 100 g
    })).filter((i) => i.grams > 0);
    if (!items.length) throw new Error('Ajoute au moins un ingrédient');
    const sum = { grams: 0, kcal: 0, protein: 0, carbs: 0, fat: 0 };
    for (const i of items) {
      const k = i.grams / 100;
      sum.grams += i.grams; sum.kcal += i.kcal * k; sum.protein += i.protein * k; sum.carbs += i.carbs * k; sum.fat += i.fat * k;
    }
    const total = nz(body.total_grams) > 0 ? nz(body.total_grams) : sum.grams; // poids final (après cuisson)
    const portions = Math.max(1, nz(body.portions, 1));
    let rec = body.id ? state.recipes.find((x) => x.id === +body.id) : null;
    if (!rec) { rec = { id: nid('recipes') }; state.recipes.push(rec); }
    let food = state.foods.find((f) => f.id === rec.food_id);
    if (!food) {
      food = { id: nid('foods'), barcode: null, brand: 'Recette', custom: 1, fav: 0, recipe_id: rec.id };
      state.foods.push(food);
      rec.food_id = food.id;
    }
    Object.assign(rec, { name, items, total_grams: r1(total), portions });
    Object.assign(food, { name, kcal: r1((sum.kcal / total) * 100), protein: r1((sum.protein / total) * 100),
      carbs: r1((sum.carbs / total) * 100), fat: r1((sum.fat / total) * 100), serving: r1(total / portions) });
    return food;
  });

  // journal alimentaire
  R('GET', '/log', ({ q }) => {
    if (!isDate(q.date)) throw new Error('Date invalide');
    return { items: state.food_log.filter((i) => i.date === q.date).sort((a, b) => a.id - b.id), totals: totals(q.date), goal: settings().kcal_goal };
  });
  R('POST', '/log', ({ body }) => {
    const f = state.foods.find((x) => x.id === +body.food_id);
    const grams = +body.grams;
    if (!f || !isDate(body.date) || !MEALS.includes(body.meal) || !(grams > 0)) throw new Error('Données invalides');
    const k = grams / 100;
    const item = { id: nid('food_log'), date: body.date, meal: body.meal, food_id: f.id, name: f.brand ? `${f.name} (${f.brand})` : f.name,
      grams, kcal: r1(f.kcal * k), protein: r1(f.protein * k), carbs: r1(f.carbs * k), fat: r1(f.fat * k), created: Date.now() };
    state.food_log.push(item);
    return { id: item.id };
  });
  R('DELETE', '/log/:id', ({ params }) => { state.food_log = state.food_log.filter((i) => i.id !== +params.id); return { ok: true }; });

  // séances types : listes d'exercices avec leurs propres séries
  const resolveRoutine = (r) => ({
    id: r.id, name: r.name,
    exercises: r.exercises.filter((x) => exById(x.exercise_id)).map((x) => {
      const e = exById(x.exercise_id);
      return { exercise_id: e.id, name: e.name, muscle: e.muscle, type: e.type, sets: x.sets };
    }),
  });
  function cleanRoutineExercises(list) {
    const out = [];
    for (const x of Array.isArray(list) ? list : []) {
      if (!exById(+x.exercise_id)) continue;
      const sets = (Array.isArray(x.sets) ? x.sets : []).map((s) => ({ reps: Math.round(nz(s.reps)), weight: nz(s.weight), minutes: nz(s.minutes) }));
      if (sets.length) out.push({ exercise_id: +x.exercise_id, sets });
    }
    return out;
  }
  function saveRoutine(id, name, exercises) {
    name = String(name || '').trim();
    if (!name) throw new Error('Donne un nom à la séance type');
    const exs = cleanRoutineExercises(exercises);
    if (!exs.length) throw new Error('Ajoute au moins un exercice avec une série');
    let r = id ? state.routines.find((x) => x.id === +id) : null;
    if (!r) { r = { id: nid('routines') }; state.routines.push(r); }
    Object.assign(r, { name, exercises: exs });
    return resolveRoutine(r);
  }
  R('GET', '/routines', () => state.routines.map(resolveRoutine).sort((a, b) => a.name.localeCompare(b.name)));
  R('GET', '/routines/:id', ({ params }) => {
    const r = state.routines.find((x) => x.id === +params.id);
    if (!r) throw new Error('Séance type introuvable');
    return resolveRoutine(r);
  });
  R('POST', '/routines', ({ body }) => saveRoutine(body.id, body.name, body.exercises));
  R('POST', '/routines/from-workout', ({ body }) => {
    if (!isDate(body.date)) throw new Error('Date invalide');
    const d = workoutDetail(body.date);
    if (!d.exercises.length) throw new Error("Cette journée n'a pas d'exercices à enregistrer");
    return saveRoutine(null, body.name, d.exercises.map((b) => ({
      exercise_id: b.exercise.id, sets: b.sets.map(({ reps, weight, minutes }) => ({ reps, weight, minutes })) })));
  });
  R('DELETE', '/routines/:id', ({ params }) => { state.routines = state.routines.filter((r) => r.id !== +params.id); return { ok: true }; });
  R('POST', '/routines/:id/start', ({ params, body }) => {
    const r = state.routines.find((x) => x.id === +params.id);
    if (!r) throw new Error('Séance type introuvable');
    if (!isDate(body.date)) throw new Error('Date invalide');
    let w = workoutOf(body.date);
    if (!w) { w = { id: nid('workouts'), date: body.date, notes: '' }; state.workouts.push(w); }
    let added = 0;
    for (const x of r.exercises) {
      if (!exById(x.exercise_id)) continue;
      for (const s of x.sets) { // valeurs de la séance type, telles quelles (ajoutées à celles déjà présentes)
        state.sets.push({ id: nid('sets'), workout_id: w.id, exercise_id: x.exercise_id, reps: s.reps, weight: s.weight, minutes: s.minutes });
        added++;
      }
    }
    return { added };
  });

  // progression des poids
  R('GET', '/progress/exercises', () => {
    const wd = wDates(), per = new Map();
    for (const s of state.sets) {
      const d = wd.get(s.workout_id);
      if (!d) continue;
      const a = per.get(s.exercise_id) || { dates: new Set(), last: '' };
      a.dates.add(d); if (d > a.last) a.last = d;
      per.set(s.exercise_id, a);
    }
    return [...per].map(([id, a]) => ({ ...exById(id), sessions: a.dates.size, last: a.last })).filter((e) => e.name)
      .map((e) => ({ id: e.id, name: e.name, muscle: e.muscle, type: e.type, sessions: e.sessions, last: e.last }))
      .sort((a, b) => b.last.localeCompare(a.last) || a.name.localeCompare(b.name));
  });
  R('GET', '/exercises/:id/progress', ({ params }) => {
    const e = exById(+params.id);
    if (!e) throw new Error('Introuvable');
    const wd = wDates(), by = new Map();
    for (const s of state.sets) {
      if (s.exercise_id !== e.id) continue;
      const d = wd.get(s.workout_id);
      if (!d) continue;
      if (!by.has(d)) by.set(d, []);
      by.get(d).push(s);
    }
    const anyWeight = [...by.values()].some((ss) => ss.some((s) => s.weight > 0));
    const metric = e.type === 'cardio' ? 'minutes' : anyWeight ? 'weight' : 'reps';
    const sessions = [...by].sort((a, b) => a[0].localeCompare(b[0])).map(([date, ss]) => {
      ss.sort((a, b) => a.id - b.id);
      const value = metric === 'minutes' ? ss.reduce((t, s) => t + s.minutes, 0)
        : metric === 'weight' ? Math.max(...ss.map((s) => s.weight)) : Math.max(...ss.map((s) => s.reps));
      return { date, value: r1(value), sets: ss.map(({ reps, weight, minutes }) => ({ reps, weight, minutes })) };
    });
    return { exercise: e, metric, sessions };
  });

  R('GET', '/summary', ({ q }) => {
    if (!isDate(q.date)) throw new Error('Date invalide');
    const w = workoutOf(q.date);
    return { eaten: totals(q.date), burned: w ? workoutKcal(w.id) : 0, trained: !!w, goal: settings().kcal_goal };
  });

  // sauvegarde / restauration
  R('GET', '/export', () => ({ ...state, exported: new Date().toISOString() }));
  R('POST', '/backup-done', () => { state.meta.lastBackup = Date.now(); return { ok: true }; });
  R('POST', '/import', ({ body }) => {
    if (!body || !TABLES.every((t) => Array.isArray(body[t]))) throw new Error('Fichier de sauvegarde invalide');
    const seq = { ...(body.seq || {}) };
    const all = [...TABLES, 'recipes', 'routines'];
    for (const t of all) seq[t] = Math.max(seq[t] || 0, ...(Array.isArray(body[t]) ? body[t] : []).map((r) => +r.id || 0));
    state = { version: 1, seq, settings: body.settings || {}, meta: { ...(body.meta || {}), lastBackup: Date.now() } };
    for (const t of all) state[t] = Array.isArray(body[t]) ? body[t] : [];
    ensureShape();
    return { ok: true };
  });

  async function handle(method, path, q = {}, body = {}) {
    await ready;
    for (const [m, re, fn] of routes) {
      if (m !== method) continue;
      const match = re.exec(path);
      if (!match) continue;
      const out = await fn({ params: match.groups || {}, q, body });
      // les GET /foods/* mettent aussi en cache les produits trouvés sur Open Food Facts
      if (method !== 'GET' || path.startsWith('/foods/')) await save();
      return structuredClone(out);
    }
    throw new Error('Route inconnue : ' + path);
  }

  return { handle, ready, mirrorNow };
})();
