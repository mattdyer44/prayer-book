{
const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const load = (() => { const m = {}; return f => m[f] ||= fetch(f).then(r => { if (!r.ok) throw Error(r.status); return r.json(); }).catch(e => { delete m[f]; throw e; }); })();
const data = n => load(`${n}.json`);

/* ---------- settings (this device) and progress (this device, plus the Claude account when there is one) ---------- */
const get = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const put = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
const P = Object.assign({ fs: 20, help: true, rub: true, lit: false, at: 'm', alt: {} }, get('bcp-prefs', {}));
const savePrefs = () => put('bcp-prefs', P);
let done = get('bcp-done', {}); // date -> {v: bool, at: ms}; the newest mark for a date wins
const isDone = d => !!done[d]?.v;
let ref = null, saving = false, again = false;
function mark(d, v) { done[d] = { v, at: Date.now() }; put('bcp-done', done); push(); }
async function push() {
  if (!ref) return;
  if (saving) { again = true; return; }
  saving = true;
  try { await ref.set({ done }); sync('Ticked readings are saved to your Claude account.'); }
  catch { sync('Ticked readings are saved on this device. They could not be saved to your account just now.'); }
  saving = false;
  if (again) { again = false; push(); }
}
const sync = t => { $('sync').textContent = t; };
sync('Ticked readings are saved on this device.');
async function connect() {
  if (!window.claude?.use) return;
  try {
    const [user, db] = await Promise.all([claude.use('user'), claude.use('db')]);
    const id = user && db && await user.id();
    if (!id) return;
    const r = db.doc(`data/users/${id}`.replace(/$/, '/progress'));
    const s = await r.get();
    if (s.metadata?.fromCache && !s.exists) return;
    const far = s.exists ? s.data().done || {} : {};
    let changed = false, ahead = false;
    for (const d in far) if (!done[d] || far[d].at > done[d].at) { done[d] = { ...far[d] }; changed = true; }
    for (const d in done) if (!far[d] || done[d].at > far[d].at) ahead = true;
    ref = r; put('bcp-done', done);
    sync('Ticked readings are saved to your Claude account.');
    if (ahead) push();
    if (changed) document.querySelectorAll('input[data-done]').forEach(i => { i.checked = isDone(i.dataset.done); }), counts();
  } catch {}
}

/* ---------- turning the book's text into HTML ---------- */
const inline = s => esc(s).replace(/\{(\w+)\}/g, '<span class="sc">$1</span>').replace(/\*([^*]+)\*/g, '<em>$1</em>');
function block([k, t, cite], i, lead) {
  const c = cite ? `<span class="cite">${inline(cite)}</span>` : '', id = i == null ? '' : ` id="b${i}"`;
  if (k === 'v') { const m = t.match(/^(\d+) ?([^]*)/); return `<p class="v"${id}><b>${m[1]}</b>${inline(m[2])}</p>`; }
  if (k === 'p') {
    const m = t.match(/^\*(Answer|Minister)\.\*\s*([^]*)/);
    if (m) return `<p class="${m[1] === 'Answer' ? 'resp' : ''}"${id}><span class="who">${m[1]}.</span> ${inline(m[2])}${c}</p>`;
    return `<p${id} class="${lead ? 'lead' : ''}">${inline(t)}${c}</p>`;
  }
  if (k === 'h1' || k === 'h2') return `<h2 class="h2"${id}>${inline(t)}</h2>`;
  if (k === 'h3' || k === 'ps') return `<h3 class="${k}"${id}>${inline(t)}</h3>`;
  return `<p class="${k}"${id}>${inline(t)}</p>`;
}
const blocks = (bs, lead) => bs.map((b, i) => block(b, null, lead && i === 0 && b[0] === 'p' && b[1].length > 160)).join('');

/* ---------- Bible passages ---------- */
let slugs = null;
const books = async () => slugs ||= Object.fromEntries((await data('bible-books')).map(b => [b[0], b]));
const parse = r => { const m = r.match(/^(.+?)(?: (\d+)(?::(\d+)-(\d+))?)?$/); return [m[1], +(m[2] || 1), +(m[3] || 1), +(m[2] || 1), +(m[4] || 0)]; };
const ONE = new Set(['Obadiah', 'Philemon', '2 John', '3 John', 'Jude']);
const label = ([b, c, v, c2, e]) => ONE.has(b) ? b : v === 1 && !e ? `${b} ${c}` : e === v ? `${b} ${c}:${v}` : e ? `${b} ${c}:${v}–${e}` : `${b} ${c}:${v} to the end`;
const labels = refs => refs.map((r, i) => i && refs[i - 1][0] === r[0] ? label(r).slice(r[0].length + 1) : label(r)).join('; ');
const bibleText = s => esc(s).replace(/\bLORD\b/g, '<span class="sc">Lord</span>').replace(/\bGOD\b/g, '<span class="sc">God</span>');
async function passage([b, c, v, , e], asVerses) {
  const ch = (await load('bible.json'))[(await books())[b][1]][c - 1], end = e || ch.length;
  const vs = ch.slice(v - 1, end).map((t, i) => [v + i, t]).filter(x => x[1]);
  return asVerses ? vs.map(([n, t]) => `<p class="v"><b>${n}</b>${bibleText(t)}</p>`).join('')
    : `<p class="pass">${vs.map(([n, t]) => `<sup>${n}</sup>${bibleText(t)}`).join(' ')}</p>`;
}
const readLink = (r, text) => { const p = typeof r === 'string' ? parse(r) : r; return `<a href="#read-${p[0].toLowerCase().replace(/\W+/g, '-')}-${p[1]}">${esc(text || label(p).replace(' to the end', ''))}</a>`; };
const nice = r => esc(r.replace('-', '–'));

/* ---------- today's service ---------- */
let day = todayN(), office = new Date().getHours() < 15 ? 'morning' : 'evening', plan = null, token = 0;
const iso = n => new Date(n * 864e5).toISOString().slice(0, 10);
const fromIso = s => Date.parse(s) / 864e5;
const planRow = n => plan.find(r => r.d === iso(n));
const holyWithLessons = I => I.lessons;
const planLinks = r => [r.ot, r.nt, r.ps].map(x => readLink(x, x.replace('-', '–'))).join(' · ');
const tick = (d, text) => `<label class="done"><input type="checkbox" data-done="${d}" ${isDone(d) ? 'checked' : ''}><span>${text}</span></label>`;
const pickOne = (list, n) => list[((n % list.length) + list.length) % list.length];

async function renderOffice() {
  const my = ++token, I = dayInfo(day), eve = office === 'evening';
  $('sky').className = 'sky' + (eve ? ' eve' : '');
  $('title').textContent = eve ? 'Evening Prayer' : 'Morning Prayer';
  $('date').textContent = `${I.wd}, ${I.mo} ${I.d}${I.y === ymd(todayN())[0] ? '' : ', ' + I.y}`;
  $('pick').value = iso(day);
  $('feast').textContent = I.name;
  $('bm').setAttribute('aria-pressed', !eve); $('be').setAttribute('aria-pressed', eve);
  $('backToday').hidden = day === todayN();
  let O, psalter, propers, holy;
  try { [O, psalter, propers, holy, plan] = await Promise.all(['offices', 'psalter', 'propers', 'holy-lessons', 'plan'].map(data)); await books(); }
  catch { $('steps').innerHTML = '<div class="note" style="margin-top:20px"><p>The prayer book could not load. Check your connection.</p><button class="btn" id="retry">Try again</button></div>'; $('retry').onclick = renderOffice; return; }
  if (my !== token) return;
  const row = planRow(day), sat = dow(day) === 6, first = plan[0].d, lastD = plan[plan.length - 1].d;
  const H = holyWithLessons(I) && holy.find(h => h.id === I.lessons);
  const here = !!row && !H && P.at === (eve ? 'e' : 'm');
  const L = H ? (eve ? H.l.slice(2) : H.l.slice(0, 2)) : here ? [[parse(row.ot)], [parse(row.nt)]] : null;
  const pday = psalter.find(p => p.day === I.psalms), pbook = pday[eve ? 'e' : 'm'];

  $('today').innerHTML = (L ? `<p><strong>Readings:</strong> ${labels(L[0])}; ${labels(L[1])}</p>` : '') +
    `<p><strong>Psalms:</strong> ${here && !P.alt.psalms ? nice(row.ps) : [...new Set(pbook.filter(b => b[0] === 'ps').map(b => b[1].replace('Psalm ', '')))].join(', ')}</p>` +
    (H && row ? `<p class="small">A holy day: the lessons come from the prayer book.</p>` : '');

  const S = O.find(o => o.id === 'sentences'), V = O.find(o => o.id === 'venite'), steps = weekSteps(O);
  const collect = id => propers.find(p => p.id === id);
  const slot = {
    sentence: () => {
      let list = !eve && S.seasons[I.sent] || (I.sent === 'penitence' ? S.general.slice(4) : S.general);
      return block(pickOne(list, day + (eve ? 7 : 0)));
    },
    venite: () => I.feast?.c === 'easter' && I.name === 'Easter Day' ? '<p class="r">On Easter Day these anthems take the place of the Venite.</p>' + blocks(V.easter) : blocks(V.usual),
    psalms: () => {
      const mine = `<h3 class="ps">${here ? nice(row.ps) : ''}</h3><div data-pass="${here ? esc(row.ps) : ''}" data-v="1"></div>`;
      const bookPs = blocks(pbook);
      return here ? altHtml('psalms', [['Whole psalm', mine], [typeof I.psalms === 'number' ? `Book’s psalms, day ${I.psalms}` : 'Book’s psalms', bookPs]]) : bookPs;
    },
    lesson1: () => L ? lesson(L[0]) : note(),
    lesson2: () => L ? lesson(L[1]) + (row && !H ? tick(row.d, 'I’ve done today’s readings') : row ? `<div class="note" style="margin-top:16px"><p>Your reading plan also has ${planLinks(row)} today, if you’d like to keep up.</p>${tick(row.d, 'Done')}</div>` : '') : '',
    collect: () => {
      const c = collect(I.collect), ex = I.extra.map(collect);
      return `<h3 class="h3">${esc(I.feast && I.feast.c === c.id ? I.name : c.title)}</h3>` + blocks(c.collect, true) +
        ex.map(e => `<h3 class="h3">${e.id === 'adv1' ? 'Repeated through Advent' : 'Repeated through Lent'}</h3>` + blocks(e.collect)).join('') +
        `<details><summary><span class="small">Epistle and Gospel: ${esc(c.title)}</span></summary>${blocks(c.epistle, false)}${blocks(c.gospel, false)}</details>`;
    },
    own: () => `<p>Name the people and needs on your mind, and give thanks for the day.</p><p><a href="#book-occasions">Prayers for particular needs</a>, such as the sick, travelers, and the nation.</p>`
  };
  const lesson = refs => refs.map(r => `<h3 class="h3">${esc(label(r))}</h3><div data-pass='${esc(JSON.stringify(r))}'></div>`).join('');
  function note() {
    if (row) return `<div class="note"><p>Your weekday readings are set for ${eve ? 'Morning' : 'Evening'} Prayer: ${planLinks(row)}.</p>${tick(row.d, 'Done')}</div>`;
    if (iso(day) < first) return `<div class="note"><p>Your three-year reading plan starts Monday, January 4, 2027, with ${planLinks(plan[0])}. Until then, read any passage you like here.</p></div>`;
    if (iso(day) > lastD) return '<div class="note"><p>The three-year plan is finished. Read any passage you like here.</p></div>';
    const wk = plan.filter(r => r.d < iso(day) && r.d >= iso(day - 5)), left = wk.filter(r => !isDone(r.d));
    return `<div class="note"><p>${sat ? 'Saturday has no assigned reading.' : 'No reading is assigned today.'} ${left.length ? 'Still open from this week:' : 'You’re caught up for the week.'}</p>${left.map(r => tick(r.d, planLinks(r))).join('')}</div>`;
  }
  const w0 = steps.find(s => WEEK[s.id])?.id;
  const html = steps.filter(s => (!s.only || I.lessons === s.only) && !(s.id === 'lesson2' && !L)).map(s => {
    const inner = s.parts.map(p => p.slot ? slot[p.slot]() : p.alt ? altHtml(office + '-' + s.id, p.alt.map(a => [a.name, blocks(a.blocks, true)])) : blocks(p.blocks, true)).join('');
    const title = s.id === 'lesson1' && !L ? 'Readings' : s.title;
    const head = `<h2>${esc(title)}</h2>`, help = s.help ? `<p class="help">${esc(s.id === 'psalms' && here && !P.alt.psalms ? 'One whole psalm from your reading plan.' : s.id === 'lesson1' && !L ? '' : s.help)}</p>` : '';
    const wk = s.id === w0 ? `<p class="small wkl">${picks(day) ? `Your choice for ${I.wd}.` : ''} <a href="#book-week">${picks(day) ? 'Change your week' : 'Choose prayers for each weekday'}</a></p>` : '';
    return wk + (s.optional ? `<section class="step" id="s-${s.id}" data-t="${esc(title)}"><details ${s.id === 'litany' && P.lit ? 'open' : ''}><summary>${head}</summary>${help}<div class="body">${inner}</div></details>${help && `<p class="help">Optional.</p>`}</section>`
      : `<section class="step" id="s-${s.id}" data-t="${esc(title)}">${head}${help}<div class="body">${inner}</div></section>`);
  }).join('');
  $('steps').innerHTML = html + `<p class="end">Here ends ${eve ? 'Evening' : 'Morning'} Prayer.</p><p class="small" style="text-align:center;margin-top:18px"><a href="#book-app">About this app</a></p>`;
  for (const el of $('steps').querySelectorAll('[data-pass]')) {
    const v = el.dataset.pass; if (!v) continue;
    el.innerHTML = '<p class="small">Loading…</p>';
    passage(v[0] === '[' ? JSON.parse(v) : parse(v), el.dataset.v).then(h => { el.innerHTML = h; }, () => { el.innerHTML = '<p class="small">This passage could not load. Check your connection, then open the page again.</p>'; });
  }
}
/* ---------- which of the later prayers to use on each weekday ---------- */
const WEEK = { authority: 'Civil authority', ministers: 'Ministers and people', conditions: 'All conditions of men', congress: 'Congress', litany: 'The Litany' };
const WD = ['', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
const SUGGEST = { 1: ['authority'], 2: ['ministers'], 3: ['litany'], 4: ['conditions'], 5: ['litany'] };
const picks = n => { const a = (P.week?.[dow(n)] || []).filter(x => WEEK[x]); return a.length ? a : null; };
function weekSteps(O) {
  const all = O.find(o => o.id === office).steps, mine = picks(day);
  if (!mine) return all;
  const find = id => all.find(s => s.id === id) || O.filter(o => o.steps).flatMap(o => o.steps).find(s => s.id === id);
  // chosen prayers show in full; in the evening the Litany stays folded, since it is long
  const chosen = mine.map(id => ({ ...find(id), optional: id === 'litany' && office === 'evening' }));
  const at = all.findIndex(s => WEEK[s.id]);
  return [...all.slice(0, at), ...chosen, ...all.slice(at).filter(s => !WEEK[s.id])];
}
function renderWeek(m) {
  const opts = (on, first, skip) => `<option value="">${first}</option>` + Object.entries(WEEK).filter(([k]) => k !== skip).map(([k, t]) => `<option value="${k}" ${k === on ? 'selected' : ''}>${t}</option>`).join('');
  const row = d => {
    const [a, b] = P.week?.[d] || [];
    return `<tr><th scope="row">${WD[d]}</th><td><select data-wk="${d}" data-n="0" aria-label="${WD[d]} prayer">${opts(a, 'All prayers')}</select>` +
      (a ? `<select data-wk="${d}" data-n="1" aria-label="${WD[d]} second prayer">${opts(b, 'Add a second prayer', a)}</select>` : '') + '</td></tr>';
  };
  m.innerHTML = shell('', '#today', 'Prayer') + `<h1 class="big">Prayers for the week</h1>
    <p style="margin-top:12px">These are the prayers for others near the end of the service. The 1874 book uses them all. In private prayer you can choose one or two for each weekday.</p>
    <table class="wk"><thead><tr><th scope="col">Day</th><th scope="col">Prayer</th></tr></thead><tbody>${[1, 2, 3, 4, 5].map(row).join('')}<tr><th scope="row">Weekend</th><td class="all">All prayers</td></tr></tbody></table>
    <div class="note"><p>The Litany is the traditional choice for Wednesday and Friday.</p></div>
    <div class="row" style="margin-top:16px"><button class="btn" id="wkS">Use a suggested week</button><button class="btn" id="wkA">All prayers every day</button></div>
    <p class="small" style="margin-top:16px">Your choices save by themselves on this device. They apply to Morning and Evening Prayer. In the evening, tap the Litany’s heading to open it. The rest of the service stays the same.</p>`;
  const save = w => { P.week = w; savePrefs(); stale = true; };
  m.querySelectorAll('[data-wk]').forEach(el => { el.onchange = () => {
    const d = el.dataset.wk, n = +el.dataset.n, a = [...(P.week?.[d] || [])];
    if (n) a[1] = el.value; else { a[0] = el.value; if (a[1] === a[0]) a[1] = ''; }
    save({ ...P.week, [d]: a[0] ? a.filter(Boolean) : [] });
    renderWeek(m); m.querySelector(`[data-wk="${d}"][data-n="${n}"]`)?.focus({ preventScroll: true });
  }; });
  $('wkS').onclick = () => { save(JSON.parse(JSON.stringify(SUGGEST))); renderWeek(m); };
  $('wkA').onclick = () => { save({}); renderWeek(m); };
}
function altHtml(key, opts) {
  const on = Math.min(P.alt[key] || 0, opts.length - 1);
  return `<div class="alts" role="group" aria-label="Choose one">${opts.map((o, i) => `<button class="btn ${i === on ? 'on' : ''}" data-alt="${key}" data-i="${i}" aria-pressed="${i === on}">${esc(o[0])}</button>`).join('')}</div>` +
    opts.map((o, i) => `<div data-opt="${key}" ${i === on ? '' : 'hidden'}>${o[1]}</div>`).join('');
}

/* ---------- reading plan ---------- */
let yr = null;
const counts = () => { const c = $('cnt'); if (c && plan) { const n = plan.filter(r => isDone(r.d)).length; c.textContent = `${n} of ${plan.length} days done`; $('pbar').style.width = n / plan.length * 100 + '%'; } };
async function renderPlan() {
  const m = $('plan').firstElementChild;
  try { plan = await data('plan'); } catch { m.innerHTML = '<p>The plan could not load. Check your connection.</p>'; return; }
  const t = iso(todayN());
  if (!yr) yr = Math.min(2029, Math.max(2027, +t.slice(0, 4)));
  const rows = plan.filter(r => r.d.startsWith(yr)), weeks = [];
  rows.forEach((r, i) => { if (i % 5 === 0) weeks.push([]); weeks.at(-1).push(r); });
  m.innerHTML = `<h1 class="big">Three-year reading plan</h1><p class="small" style="margin:8px 0 0">Monday to Friday: an Old Testament chapter, a New Testament chapter, and a psalm. Saturdays are for catching up.</p>
    <div class="bar"><i id="pbar"></i></div><p class="small" id="cnt" style="margin-bottom:4px"></p><p class="small" style="margin:0 0 14px"><a href="#backup">Back up or restore your progress</a></p>
    <div class="row">${[2027, 2028, 2029].map((y, i) => `<button class="btn ${y === yr ? 'on' : ''}" data-yr="${y}" aria-pressed="${y === yr}">Year ${i + 1}</button>`).join('')}</div>` +
    weeks.map((w, i) => {
      const mon = fromIso(w[0].d), now = t >= w[0].d && t <= iso(mon + 6), [, mm, dd] = ymd(mon);
      return `<section class="week ${now ? 'now' : ''}"><h3>Week ${i + 1}, ${MO[mm - 1]} ${dd}${now ? ' (this week)' : ''}</h3>` + w.map(r => {
        const n = fromIso(r.d), I = dayInfo(n);
        return `<div class="day"><label><input type="checkbox" data-done="${r.d}" ${isDone(r.d) ? 'checked' : ''} aria-label="Done, ${I.wd} ${I.mo} ${I.d}"></label><span class="dt">${I.wd.slice(0, 3)} ${I.d}</span><div class="l">${[r.ot, r.nt, r.ps].map(x => readLink(x, x.replace('-', '–'))).join('')}${I.lessons ? `<span class="h">${esc(I.name)}: the prayer book has its own lessons</span>` : ''}</div></div>`;
      }).join('') + '</section>';
    }).join('');
  counts();
  const cur = m.querySelector('.week.now'); if (cur) cur.scrollIntoView(); else scrollTo(0, 0);
}

/* ---------- backup and restore: a small file the reader keeps ---------- */
const BK = 'prayer-book-progress.txt';
const iphone = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
const ticked = () => Object.keys(done).filter(isDone).length;
const nDays = n => `${n} ${n === 1 ? 'day' : 'days'}`;
function lastBackup() {
  const b = get('bcp-backup', null);
  if (!b?.at) return 'No backup has been made on this device yet.';
  return `Last backup from this device: ${new Date(b.at).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })}, with ${nDays(b.n)} checked.`;
}
async function renderBackup() {
  const m = $('plan').firstElementChild;
  try { plan = await data('plan'); } catch { m.innerHTML = '<p>This page could not load. Check your connection and try again.</p>'; return; }
  const n = ticked();
  m.innerHTML = shell('', '#plan', 'Readings') + `<h1 class="big">Back up your progress</h1>
    <p style="margin-top:12px">Your checkmarks save by themselves on this device. A backup is a small file that protects them if you lose or replace it, and lets you move them to another device.</p>
    <div class="note"><p>${nDays(n)} checked on this device.</p><p id="bkLast">${lastBackup()}</p></div>
    <h2 style="margin-top:28px">Back up</h2>
    <ol class="how">${iphone ? `<li>Tap <strong>Back up now</strong>.</li><li>Choose <strong>Save to Files</strong>, then pick a folder in iCloud Drive.</li><li>Tap <strong>Save</strong>. If it asks about an older backup, choose <strong>Replace</strong>.</li>`
      : `<li>Choose <strong>Back up now</strong>. The file goes to your Downloads folder.</li><li>Move it somewhere safe, such as a cloud drive.</li><li>Keep the newest file. You can delete older ones.</li>`}</ol>
    <p><button class="btn on" id="bkGo" ${n ? '' : 'disabled'}>Back up now</button></p><p class="small" id="bkMsg" role="status">${n ? '' : 'There’s nothing to back up until you check off a day.'}</p>
    <h2 style="margin-top:28px">Restore</h2>
    <ol class="how"><li>Open this page on the device you want to use.</li><li>Tap <strong>Choose backup file</strong> and pick <strong>${BK}</strong>.</li></ol>
    <p>Restoring adds the backup to what’s already here. If a day was changed in both places, the newer change is kept.</p>
    <p><button class="btn" id="rsGo">Choose backup file</button><input type="file" id="rsFile" accept=".txt,text/plain" hidden></p><p class="small" id="rsMsg" role="status"></p>
    <p class="small" style="margin-top:24px">The file holds only your checkmarks and their dates. Settings such as text size aren’t included.</p>`;
  $('bkGo').onclick = backUp;
  $('rsGo').onclick = () => $('rsFile').click();
  $('rsFile').onchange = e => { const f = e.target.files[0]; e.target.value = ''; if (f) restore(f); };
}
async function backUp() {
  const n = ticked(), file = new File([JSON.stringify({ app: 'prayer-book', version: 1, saved: new Date().toISOString(), done }, null, 1)], BK, { type: 'text/plain' });
  const ok = t => { put('bcp-backup', { at: Date.now(), n }); $('bkLast').textContent = lastBackup(); $('bkMsg').textContent = t; };
  if (iphone && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); ok('Done. If you chose Save to Files, your backup is in the folder you picked.'); }
    catch (e) { $('bkMsg').textContent = e.name === 'AbortError' ? 'No backup was made.' : 'The backup didn’t work. Please try again.'; }
    return;
  }
  const a = document.createElement('a'), u = URL.createObjectURL(file);
  a.href = u; a.download = BK; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 60000);
  ok('Done. Look for the file in your Downloads folder.');
}
async function restore(file) {
  const say = t => { $('rsMsg').textContent = t; };
  let b; try { b = file.size < 2e6 && JSON.parse(await file.text()); } catch {}
  if (b?.app !== 'prayer-book' || !b.done || typeof b.done !== 'object') return say('That isn’t a prayer book backup. Nothing was changed.');
  const days = new Set(plan.map(r => r.d)), now = Date.now(), before = ticked(); let seen = 0;
  for (const d of Object.keys(b.done)) {
    const x = b.done[d];
    if (!days.has(d) || typeof x?.v !== 'boolean' || !Number.isFinite(x.at)) continue;
    seen++; const at = Math.min(x.at, now);
    if (!done[d] || at > done[d].at) done[d] = { v: x.v, at };
  }
  if (!seen) return say('That backup has no checkmarks in it. Nothing was changed.');
  put('bcp-done', done); push(); stale = true;
  const n = ticked();
  await renderBackup();
  $('rsMsg').textContent = n === before ? `Restored. This device already had everything, with ${nDays(n)} checked.` : `Restored. This device now has ${nDays(n)} checked.`;
}

/* ---------- the book, its search, the calendar and the Bible ---------- */
const shell = (h, back = '#book', bt = 'Book') => `<div class="bk"><a class="btn" href="${back}">‹ ${bt}</a>${h}</div>`;
let q = '';
async function renderBook(sub) {
  const m = $('book').firstElementChild;
  try {
    if (!sub) {
      const B = await data('book'), g = {};
      B.forEach(s => (g[s.group] ||= []).push(s));
      const order = ['Daily prayer', 'Sunday and season', 'Psalms', 'Services of the church', 'Ministry', 'Front matter'];
      m.innerHTML = `<h1 class="big">The Book of Common Prayer</h1><p class="small" style="margin:6px 0 0">Reformed Episcopal Church, 1874, in contemporary language. An unofficial edition.</p>
        <input id="q" type="search" placeholder="Search the book" aria-label="Search the book"><div id="hits"></div>
        <div class="list" id="toc">${order.map(k => `<h2>${k}</h2>` + (k === 'Sunday and season' ? '<a class="i" href="#calendar">Calendar of the church year</a>' : '') + g[k].map(s => `<a class="i" href="#book-${s.id}">${esc(s.title)}</a>`).join('')).join('')}
        <h2>Scripture</h2><a class="i" href="#bible">Berean Standard Bible</a>
        <h2>About</h2><a class="i" href="#book-app">About this app</a></div>`;
      $('q').value = q; $('q').oninput = e => { q = e.target.value; find(B); }; find(B);
      return;
    }
    if (sub === 'week') return renderWeek(m);
    if (sub === 'app') {
      m.innerHTML = shell('') + `<h1 class="big" style="margin-bottom:14px">About this app</h1>
        <p>This is an unofficial, modernized adaptation of the 1874 Book of Common Prayer of the Reformed Episcopal Church. That church did not produce, review, or endorse it.</p>
        <p>The adaptation and this app were made by Matt Dyer with the help of AI. Mistakes are possible. If you find one, please email <a href="mailto:matt@beingredeemed.com?subject=Prayer%20book%20correction">matt@beingredeemed.com</a> with the service or page where you saw it.</p>
        <p>The 1874 Book of Common Prayer is in the public domain. Scripture is from the Berean Standard Bible, which is also in the public domain. The weekday reading plan is new and isn’t part of the 1874 book.</p>
        <p>The app has no ads, accounts, or tracking code. Your checkmarks and settings stay on your device.</p>`;
      return;
    }
    if (sub === 'calendar') return renderCalendar(m);
    if (sub === 'bible') {
      m.innerHTML = shell('') + `<h1 class="big">Berean Standard Bible</h1><div class="list">${(await data('bible-books')).map(b => `<a class="i" href="#read-${b[1]}-1">${esc(b[0])}<span>${b[2]}</span></a>`).join('')}</div>`;
      return;
    }
    const [id, at] = sub.split('--'), s = (await data('book')).find(x => x.id === id);
    if (!s) { location.hash = '#book'; return; }
    const kind = s.blocks.filter(b => b[0] === 'h2').length > 2 ? 'h2' : s.blocks.filter(b => b[0] === 'h3').length > 4 && id !== 'morning-order' ? 'h3' : '';
    const kinds = id === 'psalter' ? ['h1'] : [kind];
    const marks = s.blocks.map((b, i) => [b, i]).filter(([b]) => kinds.includes(b[0]) && !/^\*?We beseech/.test(b[1]));
    m.innerHTML = shell(marks.length > 3 ? `<select id="go" aria-label="Go to"><option value="">Go to…</option>${marks.map(([b, i]) => `<option value="${i}">${esc(b[1].replace(/[*{}]/g, '').slice(0, 70))}</option>`).join('')}</select>` : '') + s.blocks.map((b, i) => block(b, i)).join('');
    if ($('go')) $('go').onchange = e => { if (e.target.value) $('b' + e.target.value).scrollIntoView(); };
    if (at && $('b' + at)) { $('b' + at).classList.add('flash'); $('b' + at).scrollIntoView({ block: 'center' }); return 'kept'; }
  } catch { m.innerHTML = '<p>This page could not load. Check your connection and try again.</p>'; }
}
function find(B) {
  const w = q.trim().toLowerCase(); $('toc').hidden = w.length > 2;
  if (w.length < 3) { $('hits').innerHTML = ''; return; }
  const out = []; let n = 0;
  for (const s of B) s.blocks.forEach((b, i) => {
    const t = b[1].replace(/[*{}]/g, ''), k = t.toLowerCase().indexOf(w);
    if (k < 0) return;
    if (++n > 60) return;
    const a = Math.max(0, k - 50), z = k + w.length + 90;
    out.push(`<a class="hit" href="#book-${s.id}--${i}"><b>${esc(s.title)}</b>${a ? '…' : ''}${esc(t.slice(a, k))}<mark>${esc(t.slice(k, k + w.length))}</mark>${esc(t.slice(k + w.length, z))}${z < t.length ? '…' : ''}</a>`);
  });
  $('hits').innerHTML = `<p class="small">${n ? (n > 60 ? `First 60 of ${n} places` : n === 1 ? '1 place' : n + ' places') : 'Nothing found. Try one word, or a different spelling.'}</p>` + out.join('');
}
let cy = null;
function renderCalendar(m) {
  cy ||= ymd(todayN())[0];
  m.innerHTML = shell('') + `<h1 class="big">Church year ${cy}</h1><div class="row" style="margin-top:12px"><button class="btn" data-cy="-1">‹ ${cy - 1}</button><button class="btn" data-cy="1">${cy + 1} ›</button></div><p class="small" style="margin-top:12px">Tap a day to open its service.</p><div class="list">` +
    year(cy).list.map(f => { const [, a, b] = ymd(f.n); return `<a class="i" href="#today" data-day="${f.n}">${esc(f.name)}<span>${MO[a - 1].slice(0, 3)} ${b}</span></a>`; }).join('') + '</div>';
}
let from = '#plan';
async function renderRead(slug, c) {
  const m = $('book').firstElementChild;
  try {
    const all = await data('bible-books'), k = all.findIndex(b => b[1] === slug), b = all[k];
    if (!b || c < 1 || c > b[2]) { location.hash = '#bible'; return; }
    const go = (kk, cc, t) => `<a class="btn" href="#read-${all[kk][1]}-${cc}">${t}</a>`;
    const prev = c > 1 ? go(k, c - 1, '‹ Chapter ' + (c - 1)) : k ? go(k - 1, all[k - 1][2], '‹ ' + all[k - 1][0]) : '<span></span>';
    const next = c < b[2] ? go(k, c + 1, `Chapter ${c + 1} ›`) : all[k + 1] ? go(k + 1, 1, all[k + 1][0] + ' ›') : '';
    const text = await passage([b[0], c, 1, c, 0], b[0] === 'Psalm');
    const names = { '#plan': 'Readings', '#today': 'Prayer', '#bible': 'Bible' };
    m.innerHTML = shell(b[2] > 1 ? `<select id="ch" aria-label="Chapter">${Array.from({ length: b[2] }, (_, i) => `<option value="${i + 1}" ${i + 1 === c ? 'selected' : ''}>${b[0] === 'Psalm' ? 'Psalm' : 'Chapter'} ${i + 1}</option>`).join('')}</select>` : '', from, names[from]) +
      `<h1 class="big" style="margin-bottom:14px">${esc(b[2] === 1 ? b[0] : `${b[0]} ${c}`)}</h1>${text}<div class="pn">${prev}${next}</div>`;
    if ($('ch')) $('ch').onchange = e => { location.hash = `#read-${slug}-${e.target.value}`; };
  } catch { m.innerHTML = '<p>This chapter could not load. Check your connection and try again.</p>'; }
}

/* ---------- moving around ---------- */
let tab = '', where = {}, drawn = '';
async function route() {
  const h = location.hash.slice(1) || 'today', leaving = drawn;
  if (leaving) where[leaving] = scrollY;
  let t = 'office';
  if (h === 'plan' || h === 'backup') t = 'plan'; else if (/^(book|bible|calendar|read-)/.test(h)) t = 'book';
  if (h === 'morning' || h === 'evening') office = h;
  if (h.startsWith('read-') && !leaving.startsWith('read-') && leaving) from = leaving === 'plan' ? '#plan' : leaving === 'bible' ? '#bible' : '#today';
  for (const x of ['office', 'plan', 'book']) $(x).hidden = x !== t;
  const lit = h === 'book-week' ? 'office' : h.startsWith('read-') ? (from === '#plan' ? 'plan' : from === '#today' ? 'office' : 'book') : t;
  for (const x of ['office', 'plan', 'book']) x === lit ? $('n-' + x).setAttribute('aria-current', 'page') : $('n-' + x).removeAttribute('aria-current');
  $('jump').hidden = t !== 'office';
  drawn = h;
  if (t === 'office') { if (!$('steps').firstChild || stale) { stale = false; await renderOffice(); } if (drawn === h) scrollTo(0, where[h] || 0); return; }
  if (h === 'backup') { await renderBackup(); scrollTo(0, 0); return; }
  if (t === 'plan') { const y = where.plan; await renderPlan(); if (y != null && drawn === h) scrollTo(0, y); return; }
  if (h.startsWith('read-')) { const m = h.match(/^read-(.+)-(\d+)$/); if (m) await renderRead(m[1], +m[2]); scrollTo(0, 0); return; }
  const kept = await renderBook(h === 'book' ? '' : h.replace(/^book-/, ''));
  if (kept !== 'kept' && drawn === h) scrollTo(0, h === 'book' ? where.book || 0 : 0);
}
let stale = true;
const show = () => { stale = false; where.today = 0; scrollTo(0, 0); renderOffice(); };
const go = n => { day = n; show(); };
$('prev').onclick = () => go(day - 1);
$('next').onclick = () => go(day + 1);
$('pick').onchange = e => { const n = fromIso(e.target.value); if (n >= D(1900, 1, 1) && n < D(2200, 1, 1)) go(n); };
$('pick').onclick = e => { try { e.target.showPicker(); } catch {} };
$('backToday').onclick = () => go(todayN());
$('bm').onclick = () => { office = 'morning'; show(); };
$('be').onclick = () => { office = 'evening'; show(); };
$('n-office').onclick = () => { if (drawn === 'today') scrollTo(0, 0); };
document.addEventListener('change', e => { const d = e.target.dataset?.done; if (!d) return; mark(d, e.target.checked); document.querySelectorAll(`input[data-done="${d}"]`).forEach(i => { i.checked = e.target.checked; }); stale = tab !== 'office'; counts(); });
document.addEventListener('click', e => {
  const a = e.target.closest('[data-alt]');
  if (a) { const k = a.dataset.alt; P.alt[k] = +a.dataset.i; savePrefs(); document.querySelectorAll(`[data-alt="${k}"]`).forEach(b => { const on = b === a; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); }); document.querySelectorAll(`[data-opt="${k}"]`).forEach((o, i) => { o.hidden = i !== P.alt[k]; }); return; }
  const y = e.target.closest('[data-yr]'); if (y) { yr = +y.dataset.yr; delete where.plan; renderPlan(); scrollTo(0, 0); return; }
  const c = e.target.closest('[data-cy]'); if (c) { cy += +c.dataset.cy; renderCalendar($('book').firstElementChild); return; }
  const f = e.target.closest('[data-day]'); if (f) { day = +f.dataset.day; stale = true; where.today = 0; }
});
$('jump').onclick = () => {
  $('stepList').innerHTML = [...document.querySelectorAll('.step')].map(s => `<a class="i" href="#" data-to="${s.id}">${esc(s.dataset.t)}</a>`).join('');
  $('dSteps').showModal();
};
$('stepList').onclick = e => { const a = e.target.closest('[data-to]'); if (!a) return; e.preventDefault(); $('dSteps').close(); const s = $(a.dataset.to); s.querySelector('details') && s.dataset.t && (s.firstElementChild.tagName === 'DETAILS') && (s.firstElementChild.open = true); s.scrollIntoView(); };
for (const d of ['dSteps', 'dSet']) $(d).addEventListener('click', e => { if (e.target === $(d)) $(d).close(); });
$('n-set').onclick = () => $('dSet').showModal();
$('setDone').onclick = () => $('dSet').close();
for (const b of ['sWeek', 'sBack']) $(b).onclick = () => $('dSet').close();
function apply() {
  document.documentElement.style.setProperty('--fs', P.fs + 'px');
  document.body.classList.toggle('nohelp', !P.help); document.body.classList.toggle('norub', !P.rub);
  $('sHelp').checked = P.help; $('sRub').checked = P.rub; $('sLit').checked = P.lit; $('sAt').value = P.at;
}
const size = d => { P.fs = Math.min(32, Math.max(16, P.fs + d)); savePrefs(); apply(); };
$('sm').onclick = () => size(-2); $('lg').onclick = () => size(2);
$('sHelp').onchange = e => { P.help = e.target.checked; savePrefs(); apply(); };
$('sRub').onchange = e => { P.rub = e.target.checked; savePrefs(); apply(); };
$('sLit').onchange = e => { P.lit = e.target.checked; savePrefs(); renderOffice(); };
$('sAt').onchange = e => { P.at = e.target.value; savePrefs(); renderOffice(); };
// Left open overnight: move on to the new day
let seen = todayN();
document.addEventListener('visibilitychange', () => { if (!document.hidden && todayN() !== seen) { if (day === seen) { day = todayN(); office = new Date().getHours() < 15 ? 'morning' : 'evening'; drawn.startsWith('today') || !drawn ? show() : (stale = true); } seen = todayN(); } });
addEventListener('hashchange', route);
if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
apply(); route(); connect();

/* ---------- offline copy ---------- */
if ('serviceWorker' in navigator) {
  // When a new version arrives just after opening, show it right away instead of on the next visit
  const had = navigator.serviceWorker.controller, t0 = Date.now(); let used = false;
  for (const e of ['pointerdown', 'keydown']) addEventListener(e, () => { used = true; }, { once: true });
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (had && !used && Date.now() - t0 < 20000) location.reload(); });
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).catch(() => {});
}
}
