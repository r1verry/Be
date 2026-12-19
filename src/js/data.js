/* Демонстраційні дані. ВЛАСНИК: замініть на справжні (або підключіть базу даних). */
(function () {
  var TZ = (window.SITE_CONFIG && window.SITE_CONFIG.timezone) || 'Europe/Kyiv';

  function tzOffsetMs(ts) {
    var p = new Intl.DateTimeFormat('en-US', { timeZone: TZ, hour12: false, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
      .formatToParts(ts).reduce(function (a, x) { a[x.type] = x.value; return a; }, {});
    return Date.UTC(+p.year, +p.month - 1, +p.day, (+p.hour) % 24, +p.minute, +p.second) - ts;
  }
  function kyivToTs(key, time) {
    var d = key.split('-').map(Number), t = time.split(':').map(Number);
    var guess = Date.UTC(d[0], d[1] - 1, d[2], t[0], t[1]);
    return guess - tzOffsetMs(guess - tzOffsetMs(guess));
  }
  function dayKey(ts) { return new Date(ts).toLocaleDateString('en-CA', { timeZone: TZ }); }
  function addDays(key, n) { var d = key.split('-').map(Number); return new Date(Date.UTC(d[0], d[1] - 1, d[2] + n)).toISOString().slice(0, 10); }
  function weekday(key) { var d = key.split('-').map(Number); return new Date(Date.UTC(d[0], d[1] - 1, d[2])).getUTCDay() || 7; } // 1=Пн..7=Нд
  function weekStart(key) { return addDays(key, 1 - weekday(key)); }

  var templates = [
    { wd: [1, 3], time: '16:00', dur: 60, kind: 'group', aud: 'kids', fmt: 'offline', teacher: 't1', level: 'A1', cap: 8 },
    { wd: [2, 4], time: '17:30', dur: 60, kind: 'group', aud: 'teens', fmt: 'offline', teacher: 't2', level: 'A2', cap: 8 },
    { wd: [1, 4], time: '19:00', dur: 90, kind: 'group', aud: 'adults', fmt: 'online', teacher: 't3', level: 'B1', cap: 10 },
    { wd: [2, 5], time: '18:30', dur: 60, kind: 'individual', aud: 'adults', fmt: 'online', teacher: 't4', level: 'B2', cap: 1 },
    { wd: [3, 5], time: '15:00', dur: 60, kind: 'individual', aud: 'kids', fmt: 'offline', teacher: 't1', level: 'A1', cap: 1 },
    { wd: [6], time: '11:00', dur: 60, kind: 'group', aud: 'teens', fmt: 'online', teacher: 't2', level: 'B1', cap: 8 },
    { wd: [6], time: '12:30', dur: 90, kind: 'group', aud: 'adults', fmt: 'offline', teacher: 't3', level: 'A2', cap: 10 },
    { wd: [7], time: '17:00', dur: 60, kind: 'individual', aud: 'teens', fmt: 'online', teacher: 't2', level: 'A2', cap: 1 }
  ];

  function demoLessons() {
    var out = [], today = dayKey(Date.now()), now = Date.now();
    for (var i = 0; i < 21; i++) {
      var key = addDays(today, i), wd = weekday(key);
      templates.forEach(function (tp, n) {
        if (tp.wd.indexOf(wd) < 0) return;
        var ts = kyivToTs(key, tp.time);
        if (ts <= now) return;
        out.push({
          id: 'demo-' + key + '-' + n, starts_at: new Date(ts).toISOString(), duration_min: tp.dur,
          format: tp.fmt, kind: tp.kind, audience: tp.aud, level: tp.level, teacher_id: tp.teacher,
          center_id: 'vinnytsia-1', capacity: tp.cap, booked: (i * 5 + n * 3) % (tp.cap + 1)
        });
      });
    }
    return out;
  }

  window.SITE_DATA = {
    util: { tzOffsetMs: tzOffsetMs, kyivToTs: kyivToTs, dayKey: dayKey, addDays: addDays, weekStart: weekStart },
    demoLessons: demoLessons,
    levels: ['A1', 'A2', 'B1', 'B2'],
    // Приклади без імен і фото. Замініть на справжніх викладачів.
    teachers: [
      { id: 't1', dirs: ['kids', 'general'], auds: ['kids'], fmts: ['offline', 'online'], hours: { ua: 'Пн–Пт, 15:00–19:00', en: 'Mon–Fri, 3–7 pm' } },
      { id: 't2', dirs: ['school', 'speaking'], auds: ['teens'], fmts: ['offline', 'online'], hours: { ua: 'Вт–Сб, 11:00–19:00', en: 'Tue–Sat, 11 am–7 pm' } },
      { id: 't3', dirs: ['general', 'speaking'], auds: ['adults'], fmts: ['offline', 'online'], hours: { ua: 'Пн–Чт, 18:00–21:00; Сб, 11:00–14:00', en: 'Mon–Thu, 6–9 pm; Sat, 11 am–2 pm' } },
      { id: 't4', dirs: ['exam', 'general'], auds: ['adults', 'teens'], fmts: ['online'], hours: { ua: 'Вт, Пт, 17:00–21:00', en: 'Tue, Fri, 5–9 pm' } }
    ],
    // Напрямки — приклади. Замініть на справжні програми й рівні центру.
    courses: [
      { id: 'general', levels: 'A1–B2' },
      { id: 'speaking', levels: 'A2–B2' },
      { id: 'kids', levels: 'A1–A2' },
      { id: 'school', levels: 'A1–B1' },
      { id: 'exam', levels: 'B1–B2' }
    ],
    // Демонстраційні відгуки (НЕ від реальних учнів). Видаляються автоматично, коли підключено базу.
    demoReviews: [
      { rating: 5, ua: 'Тут буде відгук учня або батьків. Це демонстраційний текст.', en: 'A student’s or parent’s review will appear here. This is demo text.' },
      { rating: 4, ua: 'Ще один приклад відгуку. Справжні відгуки з’являться після модерації.', en: 'Another sample review. Real reviews will appear after moderation.' },
      { rating: 5, ua: 'Місце для відгуку дорослого учня. Демонстраційний текст.', en: 'A spot for an adult learner’s review. Demo text.' }
    ]
  };
})();
