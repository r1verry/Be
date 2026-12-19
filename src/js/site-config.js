/*
 * ВЛАСНИК САЙТУ: тут усі налаштування, які потрібно перевірити перед публікацією.
 * Порожнє значення = елемент на сайті не показується (нічого не вигадується).
 * Публічні значення (URL, anon-ключ) можна тримати тут; таємні ключі — НІКОЛИ.
 */
window.SITE_CONFIG = {
  timezone: 'Europe/Kyiv',

  // --- Сервер (Supabase). Поки порожньо — сайт працює в чесному ДЕМО-режимі. ---
  supabaseUrl: '',      // https://xxxx.supabase.co
  supabaseAnonKey: '',  // публічний anon-ключ (адмінський ключ сюди не вставляйте)
  apiUrl: '',           // https://xxxx.supabase.co/functions/v1/api
  refreshSeconds: 30,   // як часто оновлювати розклад

  // --- Контакти ---
  contacts: {
    phone: '',      // лише підтверджений номер, напр. '+380XXXXXXXXX'
    email: '',
    instagram: '',  // повне посилання https://instagram.com/...
    facebook: '',
    telegram: '',
    tiktok: ''
  },

  // --- Центри ---
  centers: [
    {
      id: 'vinnytsia-1',
      status: 'open',
      city:    { ua: 'Вінниця', en: 'Vinnytsia' },
      address: { ua: 'вул. професора Шульги, 2а', en: '2a Professor Shulhy St' },
      mapQuery: 'вулиця професора Шульги 2а, Вінниця, Україна',
      phone: ''
    },
    {
      // Другий центр: заповніть address/mapQuery і змініть status на 'open' — з'явиться маршрут.
      id: 'center-2',
      status: 'soon',
      city:    { ua: '', en: '' },
      address: { ua: '', en: '' },
      mapQuery: '',
      phone: ''
    }
  ]
};
