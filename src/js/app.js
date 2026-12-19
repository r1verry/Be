(function () {
  'use strict';
  var CFG = window.SITE_CONFIG, D = window.SITE_DATA, I = window.SITE_I18N, U = D.util;
  var TZ = CFG.timezone || 'Europe/Kyiv';
  var DEMO = !(CFG.apiUrl && CFG.supabaseUrl && CFG.supabaseAnonKey);
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };

  var state = { lang: 'ua', lessons: [], load: 'loading', view: 'week', week: 0, f: { teacher: '', audience: '', format: '', center: '', level: '' }, reviews: [], revLoad: 'loading', mapShown: {} };

  /* ---------- i18n ---------- */
  function t(key, vars) {
    var e = I.STR[key], s = e ? (e[state.lang] || e.ua) : key;
    if (vars) Object.keys(vars).forEach(function (k) { s = s.replace('{' + k + '}', vars[k]); });
    return s;
  }
  function pick(o) { return o ? (o[state.lang] || o.ua || '') : ''; }
  function applyStatic() {
    $$('[data-i18n]').forEach(function (el) {
      if (el.dataset.ua === undefined) el.dataset.ua = el.textContent;
      el.textContent = state.lang === 'ua' ? el.dataset.ua : (I.EN[el.dataset.i18n] || el.dataset.ua);
    });
    $$('[data-i18n-attr]').forEach(function (el) {
      el.dataset.i18nAttr.split(';').forEach(function (pair) {
        var p = pair.split(':'), a = p[0], k = p[1], sk = 'ua' + a;
        if (el.dataset[sk] === undefined) el.dataset[sk] = el.getAttribute(a) || '';
        el.setAttribute(a, state.lang === 'ua' ? el.dataset[sk] : (I.EN[k] || el.dataset[sk]));
      });
    });
    document.documentElement.lang = state.lang === 'ua' ? 'uk' : 'en';
    document.title = t('meta.title');
    $$('[data-lang]').forEach(function (b) { b.setAttribute('aria-pressed', String(b.dataset.lang === state.lang)); });
  }
  function setLang(l) {
    state.lang = l;
    try { localStorage.setItem('bs_lang', l); } catch (e) {}
    applyStatic(); renderAll();
  }

  /* ---------- Дати ---------- */
  function loc() { return state.lang === 'ua' ? 'uk-UA' : 'en-GB'; }
  function timeStr(ts) { return new Date(ts).toLocaleTimeString('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit' }); }
  function dayLabel(key, long) { return new Date(U.kyivToTs(key, '12:00')).toLocaleDateString(loc(), { timeZone: TZ, weekday: long ? 'long' : 'short', day: 'numeric', month: 'short' }); }

  /* ---------- Мережа ---------- */
  function fetchJson(url, opts) {
    var ctl = new AbortController(), tm = setTimeout(function () { ctl.abort(); }, 15000);
    opts = opts || {}; opts.signal = ctl.signal;
    return fetch(url, opts).then(function (r) {
      return r.json().catch(function () { return null; }).then(function (j) { clearTimeout(tm); if (!r.ok && !(j && j.error)) throw new Error('http ' + r.status); return j; });
    }, function (e) { clearTimeout(tm); throw e; });
  }
  function rpc(name) {
    return fetchJson(CFG.supabaseUrl + '/rest/v1/rpc/' + name, { method: 'POST', headers: { apikey: CFG.supabaseAnonKey, Authorization: 'Bearer ' + CFG.supabaseAnonKey, 'Content-Type': 'application/json' }, body: '{}' });
  }
  function send(action, payload) {
    if (DEMO) return Promise.resolve({ demo: true });
    return fetchJson(CFG.apiUrl, { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: CFG.supabaseAnonKey, Authorization: 'Bearer ' + CFG.supabaseAnonKey }, body: JSON.stringify({ action: action, lang: state.lang, payload: payload }) })
      .then(function (j) { return j || { ok: false, error: 'server' }; }, function () { return { ok: false, error: 'network' }; });
  }
  function uuid() { return (window.crypto && crypto.randomUUID) ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) { var r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 3 | 8)).toString(16); }); }

  /* ---------- Розклад ---------- */
  function loadSchedule(silent) {
    if (DEMO) { state.lessons = D.demoLessons(); state.load = state.lessons.length ? 'ok' : 'empty'; renderSchedule(); renderLessonSelect(); return Promise.resolve(); }
    if (!silent) { state.load = 'loading'; renderSchedule(); }
    return rpc('get_schedule').then(function (rows) {
      state.lessons = (rows || []).map(function (r) { return { id: r.id, starts_at: r.starts_at, duration_min: r.duration_min, format: r.format, kind: r.kind, audience: r.audience, level: r.level, teacher_id: r.teacher_id, center_id: r.center_id, capacity: r.capacity, booked: r.booked }; });
      state.load = state.lessons.length ? 'ok' : 'empty';
    }).catch(function () { if (!silent || !state.lessons.length) state.load = 'error'; }).then(function () { renderSchedule(); renderLessonSelect(); });
  }
  function free(l) { return Math.max(0, l.capacity - l.booked); }
  function visibleLessons() {
    var f = state.f, now = Date.now();
    return state.lessons.filter(function (l) {
      return Date.parse(l.starts_at) > now && (!f.teacher || l.teacher_id === f.teacher) && (!f.audience || l.audience === f.audience) &&
        (!f.format || l.format === f.format) && (!f.center || l.center_id === f.center) && (!f.level || l.level === f.level);
    }).sort(function (a, b) { return Date.parse(a.starts_at) - Date.parse(b.starts_at); });
  }
  function lessonHtml(l) {
    var fr = free(l), seatCls = fr === 0 ? 'none' : fr <= 2 ? 'low' : 'ok';
    var seatTxt = fr === 0 ? t('seats.none') : t('seats.n', { n: fr });
    var center = CFG.centers.filter(function (c) { return c.id === l.center_id; })[0];
    var place = l.format === 'online' ? t('fmt.online') : (center ? pick(center.address) : t('fmt.offline'));
    return '<div class="lesson' + (fr === 0 ? ' full' : '') + '"><div><b>' + timeStr(Date.parse(l.starts_at)) + '</b> · ' + t('dur', { n: l.duration_min }) + '</div>' +
      '<div class="meta">' + esc(t('kind.' + l.kind)) + ' · ' + esc(t('fmt.' + l.format)) + ' · ' + esc(t('aud.' + l.audience)) + (l.level ? ' · ' + esc(l.level) : '') + '<br>' + esc(t('teacher.n', { n: l.teacher_id.replace(/\D/g, '') })) + ' · ' + esc(place) + '</div>' +
      '<div><span class="seats ' + seatCls + '">' + esc(seatTxt) + '</span></div>' +
      '<button type="button" class="btn ' + (fr ? 'btn-primary' : 'btn-ghost') + ' btn-sm" data-pick="' + esc(l.id) + '">' + esc(fr ? t('sch.book') : t('sch.request')) + '</button></div>';
  }
  function renderSchedule() {
    var out = $('#schedOut'), wk = $('#weekNav');
    $('#schedBanner').textContent = DEMO ? t('sch.demoBanner') : '';
    $('#schedBanner').classList.toggle('show', DEMO);
    wk.hidden = state.view !== 'week';
    $$('[data-view]').forEach(function (b) { b.setAttribute('aria-pressed', String(b.dataset.view === state.view)); });
    if (state.load === 'loading') { out.innerHTML = '<div class="state">' + esc(t('sch.loading')) + '</div>'; return; }
    if (state.load === 'error') { out.innerHTML = '<div class="state"><p>' + esc(t('sch.error')) + '</p><button type="button" class="btn btn-primary btn-sm" data-retry>' + esc(t('sch.retry')) + '</button></div>'; return; }
    var ls = visibleLessons();
    if (state.load === 'empty' || !ls.length) { out.innerHTML = '<div class="state">' + esc(state.load === 'empty' ? t('sch.empty') : t('sch.emptyF')) + '</div>'; if (state.view === 'week') weekLabel(); return; }
    var byDay = {}; ls.forEach(function (l) { var k = U.dayKey(Date.parse(l.starts_at)); (byDay[k] = byDay[k] || []).push(l); });
    var today = U.dayKey(Date.now()), h = '';
    if (state.view === 'week') {
      var ws = U.addDays(U.weekStart(today), state.week * 7);
      for (var i = 0; i < 7; i++) {
        var k = U.addDays(ws, i), arr = byDay[k] || [];
        h += '<div class="day' + (k === today ? ' today' : '') + '"><h3>' + esc(dayLabel(k)) + '</h3>' + (arr.length ? arr.map(lessonHtml).join('') : '<p class="none">' + esc(t('sch.noday')) + '</p>') + '</div>';
      }
      out.innerHTML = '<div class="week">' + h + '</div>'; weekLabel();
    } else {
      Object.keys(byDay).sort().forEach(function (k) { h += '<div class="listday"><h3>' + esc(dayLabel(k, true)) + '</h3>' + byDay[k].map(lessonHtml).join('') + '</div>'; });
      out.innerHTML = h;
    }
  }
  function weekLabel() {
    var ws = U.addDays(U.weekStart(U.dayKey(Date.now())), state.week * 7);
    $('#wkLabel').textContent = dayLabel(ws) + ' – ' + dayLabel(U.addDays(ws, 6));
    $('#wkPrev').disabled = state.week <= 0;
    $('#wkNext').disabled = state.week >= 3;
  }

  /* ---------- Селекти ---------- */
  function fill(sel, items, keep) {
    var v = keep === false ? '' : sel.value;
    sel.innerHTML = items.map(function (o) { return '<option value="' + esc(o[0]) + '"' + (o[2] ? ' disabled' : '') + '>' + esc(o[1]) + '</option>'; }).join('');
    if ([].some.call(sel.options, function (o) { return o.value === v && !o.disabled; })) sel.value = v;
  }
  function centerOpts(any) {
    var o = any ? [['', t('opt.any')]] : [];
    CFG.centers.forEach(function (c) {
      var open = c.status === 'open' && pick(c.address);
      o.push([c.id, open ? pick(c.city) + ', ' + pick(c.address) : t('ctr.soon'), !open]);
    });
    return o;
  }
  function audOpts(first) { return [['', first]].concat(['kids', 'teens', 'adults'].map(function (a) { return [a, t('aud.' + a)]; })); }
  function fmtOpts() { return [['', t('opt.anyf')], ['offline', t('fmt.offline')], ['online', t('fmt.online')]]; }
  function teacherOpts(first) { return [['', first]].concat(D.teachers.map(function (x) { return [x.id, t('teacher.n', { n: x.id.replace(/\D/g, '') })]; })); }
  function renderSelects() {
    fill($('#flTeacher'), teacherOpts(t('opt.any')));
    fill($('#flAud'), audOpts(t('opt.any')));
    fill($('#flFormat'), fmtOpts());
    fill($('#flCenter'), centerOpts(true));
    fill($('#flLevel'), [['', t('opt.any')]].concat(D.levels.map(function (l) { return [l, l]; })));
    fill($('#bkCenter'), centerOpts(false));
    fill($('#bkFormat'), fmtOpts());
    fill($('#bkAud'), audOpts(t('opt.choose')));
    fill($('#bkTeacher'), teacherOpts(t('opt.auto')));
    renderLessonSelect();
  }
  var wantLesson = '';
  function renderLessonSelect() {
    var f = $('#bookForm'); if (!f) return;
    var cur = wantLesson || f.lesson.value; wantLesson = '';
    var c = f.center.value, fm = f.format.value, a = f.audience.value, te = f.teacher.value;
    var list = visibleLessonsAll().filter(function (l) {
      return l.id === cur || (free(l) > 0 && (!c || l.center_id === c) && (!fm || l.format === fm) && (!a || l.audience === a) && (!te || l.teacher_id === te));
    });
    var o = [['', t('opt.choose')]].concat(list.map(function (l) { return [l.id, dayLabel(U.dayKey(Date.parse(l.starts_at)), true) + ', ' + timeStr(Date.parse(l.starts_at)) + ' · ' + t('kind.' + l.kind) + ' · ' + t('fmt.' + l.format) + (free(l) ? '' : ' · ' + t('seats.none'))]; }));
    o.push(['request', t('bk.noTime')]);
    fill(f.lesson, o); f.lesson.value = o.some(function (x) { return x[0] === cur; }) ? cur : '';
    toggleExtras();
  }
  function visibleLessonsAll() { var n = Date.now(); return state.lessons.filter(function (l) { return Date.parse(l.starts_at) > n; }).sort(function (a, b) { return Date.parse(a.starts_at) - Date.parse(b.starts_at); }); }
  function toggleExtras() {
    var f = $('#bookForm'), minor = f.audience.value === 'kids' || f.audience.value === 'teens';
    $('#guardianWrap').hidden = !minor; $('#guardianConsent').hidden = !minor;
    $('#prefWrap').hidden = f.lesson.value !== 'request';
  }

  /* ---------- Рендер блоків ---------- */
  function avatar() { return '<div class="avatar" role="img" aria-label="' + esc(t('tch.avatar')) + '"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="4.5"/><path d="M3 23c0-5.5 4-9 9-9s9 3.500 9 9z"/></svg></div>'; }
  function renderCourses() {
    $('#coursesOut').innerHTML = D.courses.map(function (c) { return '<article class="card"><span class="tag">' + esc(t('tag.example')) + '</span><h3>' + esc(t('course.' + c.id)) + '</h3><p>' + esc(t('course.' + c.id + '.d')) + '</p><p class="muted">' + esc(t('f.level')) + ': ' + esc(c.levels) + '</p></article>'; }).join('');
  }
  function renderTeachers() {
    $('#teachersOut').innerHTML = D.teachers.map(function (x) {
      return '<article class="card">' + avatar() + '<span class="tag">' + esc(t('tag.example')) + '</span><h3>' + esc(t('teacher.n', { n: x.id.replace(/\D/g, '') })) + '</h3><p>' + esc(t('tch.role')) + '</p><dl class="dl">' +
        '<dt>' + esc(t('tch.dirs')) + ':</dt><dd>' + esc(x.dirs.map(function (d) { return t('course.' + d); }).join(', ')) + '</dd>' +
        '<dt>' + esc(t('f.audience')) + ':</dt><dd>' + esc(x.auds.map(function (a) { return t('aud.' + a); }).join(', ')) + '</dd>' +
        '<dt>' + esc(t('f.format')) + ':</dt><dd>' + esc(x.fmts.map(function (a) { return t('fmt.' + a); }).join(', ')) + '</dd>' +
        '<dt>' + esc(t('tch.hours')) + ':</dt><dd>' + esc(pick(x.hours)) + '</dd></dl>' +
        '<a class="btn btn-ghost btn-sm" href="#booking" data-teacher="' + esc(x.id) + '">' + esc(t('sch.book')) + '</a></article>';
    }).join('');
  }
  function stars(n) { return '<span class="stars" role="img" aria-label="' + esc(t('rev.of', { n: n })) + '">' + '★'.repeat(n) + '☆'.repeat(5 - n) + '<small>' + n + '/5</small></span>'; }
  function renderReviews() {
    var out = $('#revOut'), sum = $('#revSummary'), items;
    if (DEMO) {
      sum.textContent = t('rev.demoNote');
      out.innerHTML = D.demoReviews.map(function (r) { return '<article class="card"><span class="tag">' + esc(t('tag.demoReview')) + '</span><p>' + stars(r.rating) + '</p><p>' + esc(r[state.lang]) + '</p></article>'; }).join('');
      return;
    }
    if (state.revLoad === 'loading') { sum.textContent = ''; out.innerHTML = '<div class="state">' + esc(t('sch.loading')) + '</div>'; return; }
    if (state.revLoad === 'error') { sum.textContent = ''; out.innerHTML = '<div class="state">' + esc(t('rev.error')) + '</div>'; return; }
    items = state.reviews;
    if (!items.length) { sum.textContent = ''; out.innerHTML = '<div class="state">' + esc(t('rev.empty')) + '</div>'; return; }
    var avg = items.reduce(function (s, r) { return s + r.rating; }, 0) / items.length;
    sum.textContent = t('rev.avg', { a: avg.toFixed(1).replace('.', state.lang === 'ua' ? ',' : '.'), n: items.length });
    out.innerHTML = items.map(function (r) { return '<article class="card"><p>' + stars(r.rating) + '</p><p>' + esc(r.text) + '</p><p class="muted">— ' + esc(r.display_name) + '</p></article>'; }).join('');
  }
  function loadReviews() {
    if (DEMO) { renderReviews(); return; }
    rpc('get_public_reviews').then(function (r) { state.reviews = r || []; state.revLoad = 'ok'; }).catch(function () { state.revLoad = 'error'; }).then(renderReviews);
  }
  function mapUrls(c) {
    var q = encodeURIComponent(c.mapQuery);
    return { route: 'https://www.google.com/maps/dir/?api=1&destination=' + q, view: 'https://www.google.com/maps/search/?api=1&query=' + q, embed: 'https://www.google.com/maps?q=' + q + '&output=embed' };
  }
  function renderCenters() {
    $('#centersOut').innerHTML = CFG.centers.map(function (c) {
      var open = c.status === 'open' && pick(c.address) && c.mapQuery;
      if (!open) return '<article class="card placeholder"><span class="tag soon">' + esc(t('ctr.soon')) + '</span><h3>' + esc(t('ctr.second')) + '</h3><p class="muted">' + esc(t('ctr.tbd')) + '</p></article>';
      var u = mapUrls(c), shown = state.mapShown[c.id];
      return '<article class="card"><h3>' + esc(pick(c.city)) + '</h3><p>' + esc(pick(c.address)) + '</p>' + (c.phone ? '<p><a href="tel:' + esc(c.phone.replace(/[^+\d]/g, '')) + '">' + esc(c.phone) + '</a></p>' : '') +
        '<div class="mapbox">' + (shown ? '<iframe title="' + esc(t('ctr.mapTitle')) + '" loading="lazy" referrerpolicy="no-referrer-when-downgrade" src="' + esc(u.embed) + '"></iframe>' :
        '<a class="pin" href="' + esc(u.view) + '" target="_blank" rel="noopener"><i aria-hidden="true"></i><span>' + esc(pick(c.address)) + '</span></a>') + '</div>' +
        '<div class="row"><a class="btn btn-primary btn-sm" href="' + esc(u.route) + '" target="_blank" rel="noopener">' + esc(t('ctr.route')) + '</a>' +
        (shown ? '' : '<button type="button" class="btn btn-ghost btn-sm" data-map="' + esc(c.id) + '">' + esc(t('ctr.showMap')) + '</button>') + '</div></article>';
    }).join('');
  }
  function renderFooter() {
    var k = CFG.contacts, h = '<p><strong>' + esc(t('foot.contacts')) + '</strong></p>';
    CFG.centers.forEach(function (c) { if (c.status === 'open' && pick(c.address)) h += '<p>' + esc(pick(c.city)) + ', ' + esc(pick(c.address)) + '</p>'; });
    if (k.phone) h += '<p><a href="tel:' + esc(k.phone.replace(/[^+\d]/g, '')) + '">' + esc(k.phone) + '</a></p>';
    if (k.email) h += '<p><a href="mailto:' + esc(k.email) + '">' + esc(k.email) + '</a></p>';
    var soc = [['instagram', 'Instagram'], ['facebook', 'Facebook'], ['telegram', 'Telegram'], ['tiktok', 'TikTok']].filter(function (s) { return /^https:\/\//.test(k[s[0]] || ''); });
    if (soc.length) h += '<p>' + soc.map(function (s) { return '<a href="' + esc(k[s[0]]) + '" target="_blank" rel="noopener">' + s[1] + '</a>'; }).join(' · ') + '</p>';
    $('#footContacts').innerHTML = h;
  }
  function renderBanners() {
    var b = $('#bookBanner'); b.textContent = DEMO ? t('bk.demoBanner') : ''; b.classList.toggle('show', DEMO);
  }
  function renderAll() {
    renderSelects(); renderSchedule(); renderCourses(); renderTeachers(); renderReviews(); renderCenters(); renderFooter(); renderBanners();
    $$('form').forEach(refreshStatus); $$('form').forEach(refreshErrors);
  }

  /* ---------- Форми ---------- */
  function setStatus(form, kind, key, vars) { form._st = { kind: kind, key: key, vars: vars }; refreshStatus(form); }
  function refreshStatus(form) {
    var el = $('.form-status', form); if (!el) return;
    if (!form._st) { el.textContent = ''; el.className = 'form-status'; return; }
    el.className = 'form-status ' + form._st.kind; el.textContent = t(form._st.key, form._st.vars);
  }
  function showErrors(form, errs) {
    form._errs = errs; refreshErrors(form);
    var first = Object.keys(errs)[0];
    if (first) { var f = form.elements[first]; var el = f && (f.length && !f.tagName ? f[0] : f); if (el && el.focus) el.focus(); }
  }
  function refreshErrors(form) {
    var errs = form._errs || {};
    $$('[data-err]', form).forEach(function (sp) {
      var k = sp.dataset.err; sp.textContent = errs[k] ? t(errs[k]) : '';
      sp.id = sp.id || (form.id + '-e-' + k);
      var inp = form.elements[k]; var list = inp && inp.tagName ? [inp] : (inp ? [].slice.call(inp) : []);
      list.forEach(function (i) { if (errs[k]) { i.setAttribute('aria-invalid', 'true'); i.setAttribute('aria-describedby', sp.id); } else { i.removeAttribute('aria-invalid'); i.removeAttribute('aria-describedby'); } });
    });
  }
  function phoneDigits(v) {
    var d = String(v || '').replace(/\D/g, '');
    if (d.charAt(0) === '0') d = '38' + d;
    if (d && d.indexOf('380') !== 0 && '380'.indexOf(d.slice(0, 3)) !== 0) d = '380' + d;
    return d.slice(0, 12);
  }
  function fmtPhone(v) {
    var d = phoneDigits(v); if (!d) return '';
    var p = [d.slice(0, 3), d.slice(3, 5), d.slice(5, 8), d.slice(8, 10), d.slice(10, 12)].filter(Boolean);
    return '+' + p.join(' ');
  }
  var phoneOk = function (v) { return phoneDigits(v).length === 12; };
  var emailOk = function (v) { return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v); };
  function val(form, name) { var e = form.elements[name]; return e ? (e.type === 'checkbox' ? e.checked : String(e.value || '').trim()) : ''; }

  function guarded(form, btn, fn) {
    if (form._busy) return; form._busy = true;
    if (btn) { btn.disabled = true; btn.classList.add('loading'); }
    var done = function () { form._busy = false; if (btn) { btn.disabled = false; btn.classList.remove('loading'); } };
    return Promise.resolve(fn()).then(done, function () { done(); setStatus(form, 'bad', 'err.server'); });
  }
  function errMsg(res) { return { full: 'err.full', network: 'err.network', consent: 'err.consentSrv', past: 'err.past', notfound: 'err.notfound', late: 'err.late', validation: 'err.validation', limit: 'err.limit' }[res.error] || 'err.server'; }

  function bookSubmit(e) {
    e.preventDefault();
    var f = e.target, errs = {}, lesson = val(f, 'lesson'), aud = val(f, 'audience'), minor = aud === 'kids' || aud === 'teens';
    if (!aud) errs.audience = 'v.required';
    if (!lesson) errs.lesson = 'v.lesson';
    if (lesson === 'request' && val(f, 'preferred').length < 3) errs.preferred = 'v.required';
    if (val(f, 'name').length < 2) errs.name = 'v.name';
    if (!phoneOk(val(f, 'phone'))) errs.phone = 'v.phone';
    if (val(f, 'email') && !emailOk(val(f, 'email'))) errs.email = 'v.email';
    if (minor && val(f, 'guardian').length < 2) errs.guardian = 'v.guardian';
    if (!val(f, 'consent')) errs.consent = 'v.consent';
    f._st = null; refreshStatus(f);
    if (Object.keys(errs).length) { showErrors(f, errs); return; }
    showErrors(f, {});
    if (val(f, 'website')) return; // honeypot
    if (DEMO) { setStatus(f, 'info', 'demo.notSent'); return; }
    f._rid = f._rid || uuid();
    return guarded(f, $('#bkSubmit'), function () {
      setStatus(f, 'info', 'sending');
      return send(lesson === 'request' ? 'request' : 'book', {
        request_id: f._rid, lesson_id: lesson === 'request' ? null : lesson, center_id: val(f, 'center'), format: val(f, 'format'), teacher_id: val(f, 'teacher'),
        audience: aud, name: val(f, 'name'), phone: '+' + phoneDigits(val(f, 'phone')), contact_method: val(f, 'method'), email: val(f, 'email'),
        guardian_name: minor ? val(f, 'guardian') : '', guardian_confirmed: minor ? val(f, 'consent') : false, preferred_time: val(f, 'preferred'), consent: true, website: ''
      }).then(function (res) {
        if (res.ok) {
          f._rid = null; f.hidden = true; $('#bookCode').textContent = res.code || '—';
          $('#bookCode').parentNode.hidden = !res.code; var s = $('#bookSuccess'); s.hidden = false;
          $('#bkTitleOk').textContent = t(lesson === 'request' ? 'bk.okReqTitle' : 'bk.okTitle'); s.focus();
          f.reset(); toggleExtras(); loadSchedule(true); return;
        }
        if (res.error === 'full') loadSchedule(true);
        if (res.error !== 'network' && res.error !== 'server') f._rid = null;
        setStatus(f, 'bad', errMsg(res));
      });
    });
  }
  function simpleSubmit(form, action, rules, build, okKey) {
    form.addEventListener('submit', function (e) {
      e.preventDefault(); var errs = rules(form); form._st = null; refreshStatus(form);
      if (Object.keys(errs).length) { showErrors(form, errs); return; }
      showErrors(form, {});
      if (val(form, 'website')) return;
      if (DEMO) { setStatus(form, 'info', 'demo.notSent'); return; }
      form._rid = form._rid || uuid();
      return guarded(form, $('button[type=submit]', form), function () {
        setStatus(form, 'info', 'sending');
        var p = build(form); p.request_id = form._rid; p.consent = true; p.website = '';
        return send(action, p).then(function (res) {
          if (res.ok) { form._rid = null; form.reset(); setStatus(form, 'ok', okKey); return; }
          if (res.error !== 'network' && res.error !== 'server') form._rid = null;
          setStatus(form, 'bad', errMsg(res));
        });
      });
    });
  }

  /* ---------- Події ---------- */
  function bind() {
    $$('[data-lang]').forEach(function (b) { b.addEventListener('click', function () { setLang(b.dataset.lang); }); });
    var nav = $('#nav'), tg = $('#navToggle');
    tg.addEventListener('click', function () { var o = nav.classList.toggle('open'); tg.setAttribute('aria-expanded', String(o)); });
    nav.addEventListener('click', function (e) { if (e.target.closest('a')) { nav.classList.remove('open'); tg.setAttribute('aria-expanded', 'false'); } });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && nav.classList.contains('open')) { nav.classList.remove('open'); tg.setAttribute('aria-expanded', 'false'); tg.focus(); } });

    var fl = $('#filters');
    fl.addEventListener('change', function () { state.f = { teacher: fl.teacher.value, audience: fl.audience.value, format: fl.format.value, center: fl.center.value, level: fl.level.value }; renderSchedule(); });
    fl.addEventListener('reset', function () { setTimeout(function () { state.f = { teacher: '', audience: '', format: '', center: '', level: '' }; renderSchedule(); }, 0); });
    $$('[data-view]').forEach(function (b) { b.addEventListener('click', function () { state.view = b.dataset.view; renderSchedule(); }); });
    $('#wkPrev').addEventListener('click', function () { if (state.week > 0) { state.week--; renderSchedule(); } });
    $('#wkNext').addEventListener('click', function () { if (state.week < 3) { state.week++; renderSchedule(); } });
    $('#schedOut').addEventListener('click', function (e) {
      if (e.target.closest('[data-retry]')) { loadSchedule(false); return; }
      var b = e.target.closest('[data-pick]'); if (!b) return;
      var l = state.lessons.filter(function (x) { return x.id === b.dataset.pick; })[0]; if (!l) return;
      var f = $('#bookForm'); $('#bookSuccess').hidden = true; f.hidden = false;
      f.center.value = l.center_id; f.format.value = l.format; f.audience.value = l.audience; f.teacher.value = l.teacher_id;
      wantLesson = free(l) > 0 ? l.id : 'request'; renderLessonSelect();
      if (!free(l)) f.preferred.value = dayLabel(U.dayKey(Date.parse(l.starts_at)), true) + ', ' + timeStr(Date.parse(l.starts_at));
      location.hash = '#booking'; setTimeout(function () { f.lesson.focus({ preventScroll: true }); }, 400);
    });
    $('#teachersOut').addEventListener('click', function (e) { var a = e.target.closest('[data-teacher]'); if (a) { var f = $('#bookForm'); f.teacher.value = a.dataset.teacher; renderLessonSelect(); } });
    $('#centersOut').addEventListener('click', function (e) { var b = e.target.closest('[data-map]'); if (b) { state.mapShown[b.dataset.map] = true; renderCenters(); } });

    var bf = $('#bookForm');
    ['center', 'format', 'audience', 'teacher'].forEach(function (n) { bf[n].addEventListener('change', function () { bf.lesson.value = ''; renderLessonSelect(); }); });
    bf.lesson.addEventListener('change', toggleExtras);
    bf.addEventListener('submit', bookSubmit);
    $('#bookAgain').addEventListener('click', function () { $('#bookSuccess').hidden = true; bf.hidden = false; bf.lesson.focus(); });
    $$('input[name=phone]').forEach(function (i) { i.addEventListener('input', function () { i.value = fmtPhone(i.value); }); });

    simpleSubmit($('#reviewForm'), 'review', function (f) {
      var e = {}; if (!f.elements.rating.value) e.rating = 'v.rating';
      if (val(f, 'display_name').length < 2) e.display_name = 'v.name';
      if (val(f, 'text').length < 10) e.text = 'v.text';
      if (!val(f, 'consent')) e.consent = 'v.consent'; return e;
    }, function (f) { return { rating: Number(f.elements.rating.value), display_name: val(f, 'display_name'), text: val(f, 'text') }; }, 'rev.sent');
    simpleSubmit($('#askForm'), 'message', function (f) {
      var e = {}, c = val(f, 'contact'); if (val(f, 'name').length < 2) e.name = 'v.name';
      if (!(phoneOk(c) || emailOk(c))) e.contact = 'v.contact';
      if (val(f, 'message').length < 5) e.message = 'v.message';
      if (!val(f, 'consent')) e.consent = 'v.consent'; return e;
    }, function (f) { var c = val(f, 'contact'); return { name: val(f, 'name'), contact: emailOk(c) ? c : '+' + phoneDigits(c), message: val(f, 'message') }; }, 'ask.sent');

    var cf = $('#cancelForm');
    cf.addEventListener('submit', function (e) {
      e.preventDefault(); var errs = {}; cf._st = null; refreshStatus(cf);
      if (val(cf, 'code').length < 4) errs.code = 'v.code';
      if (!phoneOk(val(cf, 'phone'))) errs.phone = 'v.phone';
      if (Object.keys(errs).length) { showErrors(cf, errs); return; } showErrors(cf, {});
      if (DEMO) { setStatus(cf, 'info', 'demo.notCancelled'); return; }
      return guarded(cf, $('button[type=submit]', cf), function () {
        setStatus(cf, 'info', 'sending');
        return send('cancel', { code: val(cf, 'code').toUpperCase(), phone: '+' + phoneDigits(val(cf, 'phone')) }).then(function (res) {
          if (res.ok) { cf.reset(); setStatus(cf, 'ok', 'cx.done'); loadSchedule(true); } else setStatus(cf, 'bad', errMsg(res));
        });
      });
    });

    var dlg = $('#privacy');
    $$('[data-open-privacy]').forEach(function (a) { a.addEventListener('click', function (e) { e.preventDefault(); if (dlg.showModal) dlg.showModal(); else dlg.setAttribute('open', ''); }); });
    $('#privClose').addEventListener('click', function () { if (dlg.close) dlg.close(); else dlg.removeAttribute('open'); });
    dlg.addEventListener('click', function (e) { if (e.target === dlg && dlg.close) dlg.close(); });
  }

  function reveal() {
    var els = $$('.section>.wrap, .hero-copy');
    if (!('IntersectionObserver' in window)) return;
    els.forEach(function (el) { el.classList.add('reveal'); });
    var io = new IntersectionObserver(function (en) { en.forEach(function (x) { if (x.isIntersecting) { x.target.classList.add('in'); io.unobserve(x.target); } }); }, { threshold: 0.05 });
    els.forEach(function (el) { io.observe(el); });
    setTimeout(function () { els.forEach(function (el) { el.classList.add('in'); }); }, 2500);
  }

  function init() {
    try { var l = localStorage.getItem('bs_lang'); if (l === 'ua' || l === 'en') state.lang = l; } catch (e) {}
    applyStatic(); bind(); renderAll(); reveal();
    loadSchedule(false); loadReviews();
    if (!DEMO) {
      setInterval(function () { if (!document.hidden) loadSchedule(true); }, Math.max(10, CFG.refreshSeconds || 30) * 1000);
      document.addEventListener('visibilitychange', function () { if (!document.hidden) loadSchedule(true); });
    }
  }
  try { init(); } catch (err) { if (window.console) console.error(err); }
})();
