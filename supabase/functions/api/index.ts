// Supabase Edge Function «api»: єдина точка запису (заявки, відгуки, питання, скасування) + Telegram.
// Секрети (TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID, ALLOWED_ORIGIN) задаються в Supabase → Edge Functions → Secrets.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';

const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const ORIGIN = Deno.env.get('ALLOWED_ORIGIN') || '';
const CANCEL_H = Number(Deno.env.get('CANCEL_BEFORE_HOURS') || 12);
const cors = {
  'Access-Control-Allow-Origin': ORIGIN || 'null',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Vary': 'Origin'
};
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, 'Content-Type': 'application/json' } });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const str = (v: unknown, max: number) => String(v ?? '').trim().slice(0, max);
const esc = (s: string) => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]!));
const phoneOk = (p: string) => /^\+380\d{9}$/.test(p);
const AUD = ['kids', 'teens', 'adults'];

// Дуже проста пам'ять-обмежувач (на інстанс): не більше 8 запитів/хв з однієї IP.
const hits = new Map<string, number[]>();
function limited(ip: string) { const n = Date.now(), a = (hits.get(ip) || []).filter((t) => n - t < 60000); a.push(n); hits.set(ip, a); return a.length > 8; }

async function notify(text: string) {
  const token = Deno.env.get('TELEGRAM_BOT_TOKEN'), chat = Deno.env.get('TELEGRAM_CHAT_ID');
  if (!token || !chat) { console.warn('Telegram не налаштовано'); return; }
  try {
    const r = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ chat_id: chat, text, parse_mode: 'HTML', disable_web_page_preview: true }) });
    if (!r.ok) console.error('Telegram status', r.status);
  } catch (e) { console.error('Telegram error', e instanceof Error ? e.message : 'unknown'); } // токен не логуємо
}
const fail = (error: string, s = 400) => json({ ok: false, error }, s);

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  if (req.method !== 'POST') return fail('validation', 405);
  if (ORIGIN && req.headers.get('origin') && req.headers.get('origin') !== ORIGIN) return fail('validation', 403);
  if (limited(req.headers.get('x-forwarded-for') || 'x')) return fail('limit', 429);
  let body: any; try { body = await req.json(); } catch { return fail('validation'); }
  const p = body?.payload ?? {}, lang = body?.lang === 'en' ? 'en' : 'ua';
  if (p.website) return json({ ok: true }); // honeypot

  try {
    switch (body.action) {
      case 'book': {
        if (p.consent !== true) return fail('consent');
        if (!UUID.test(p.request_id) || !UUID.test(p.lesson_id) || !AUD.includes(p.audience) || !phoneOk(p.phone) || str(p.name, 100).length < 2) return fail('validation');
        const minor = p.audience !== 'adults';
        if (minor && (str(p.guardian_name, 100).length < 2 || p.guardian_confirmed !== true)) return fail('validation');
        const { data, error } = await sb.rpc('book_lesson', { p_request_id: p.request_id, p_lesson_id: p.lesson_id, p_name: str(p.name, 100), p_phone: p.phone, p_audience: p.audience, p_method: str(p.contact_method, 20), p_email: str(p.email, 120), p_guardian: str(p.guardian_name, 100), p_lang: lang });
        if (error) { const m = error.message || ''; for (const k of ['full', 'past', 'notfound']) if (m.includes(k)) return fail(k, k === 'full' ? 409 : 400); console.error('book', m); return fail('server', 500); }
        const row = Array.isArray(data) ? data[0] : data;
        await notify(`🆕 <b>Нова заявка</b>\nКод: ${esc(row.out_code)}\nУчень: ${esc(str(p.name, 100))} (${esc(p.audience)})\nТелефон: ${esc(p.phone)} · ${esc(str(p.contact_method, 20))}\nЗаняття: ${esc(new Date(row.out_lesson_at).toLocaleString('uk-UA', { timeZone: 'Europe/Kyiv' }))}` + (minor ? `\nБатьки: ${esc(str(p.guardian_name, 100))}` : ''));
        return json({ ok: true, code: row.out_code });
      }
      case 'request': {
        if (p.consent !== true) return fail('consent');
        if (!UUID.test(p.request_id) || !AUD.includes(p.audience) || !phoneOk(p.phone) || str(p.name, 100).length < 2 || str(p.preferred_time, 200).length < 3) return fail('validation');
        if (p.audience !== 'adults' && (str(p.guardian_name, 100).length < 2 || p.guardian_confirmed !== true)) return fail('validation');
        const { error } = await sb.from('inquiries').insert({ request_id: p.request_id, kind: 'request', name: str(p.name, 100), phone: p.phone, email: str(p.email, 120) || null, audience: p.audience, contact_method: str(p.contact_method, 20), guardian_name: str(p.guardian_name, 100) || null, preferred_time: str(p.preferred_time, 200), center_id: str(p.center_id, 40), format: str(p.format, 10), teacher_id: str(p.teacher_id, 10), lang });
        if (error && error.code !== '23505') { console.error('request', error.message); return fail('server', 500); }
        if (!error) await notify(`📝 <b>Запит без вільного часу</b>\nУчень: ${esc(str(p.name, 100))} (${esc(p.audience)})\nТелефон: ${esc(p.phone)} · ${esc(str(p.contact_method, 20))}\nБажаний час: ${esc(str(p.preferred_time, 200))}`);
        return json({ ok: true });
      }
      case 'review': {
        if (p.consent !== true) return fail('consent');
        const rating = Number(p.rating);
        if (!UUID.test(p.request_id) || !(rating >= 1 && rating <= 5) || str(p.display_name, 60).length < 2 || str(p.text, 1000).length < 10) return fail('validation');
        const { error } = await sb.from('reviews').insert({ request_id: p.request_id, rating, display_name: str(p.display_name, 60), text: str(p.text, 1000), status: 'pending' });
        if (error && error.code !== '23505') { console.error('review', error.message); return fail('server', 500); }
        if (!error) await notify(`⭐ <b>Новий відгук на модерації</b>\nОцінка: ${rating}/5\nІм’я: ${esc(str(p.display_name, 60))}\n${esc(str(p.text, 300))}`);
        return json({ ok: true });
      }
      case 'message': {
        if (p.consent !== true) return fail('consent');
        if (!UUID.test(p.request_id) || str(p.name, 100).length < 2 || str(p.contact, 120).length < 5 || str(p.message, 1000).length < 5) return fail('validation');
        const { error } = await sb.from('inquiries').insert({ request_id: p.request_id, kind: 'message', name: str(p.name, 100), contact: str(p.contact, 120), message: str(p.message, 1000), lang });
        if (error && error.code !== '23505') { console.error('message', error.message); return fail('server', 500); }
        if (!error) await notify(`❓ <b>Нове запитання</b>\n${esc(str(p.name, 100))} · ${esc(str(p.contact, 120))}\n${esc(str(p.message, 500))}`);
        return json({ ok: true });
      }
      case 'cancel': {
        if (!phoneOk(p.phone) || str(p.code, 12).length < 4) return fail('validation');
        const { error } = await sb.rpc('cancel_booking', { p_code: str(p.code, 12), p_phone: p.phone, p_hours: CANCEL_H });
        if (error) { const m = error.message || ''; if (m.includes('late')) return fail('late'); if (m.includes('notfound')) return fail('notfound', 404); console.error('cancel', m); return fail('server', 500); }
        await notify(`🚫 <b>Запис скасовано</b>\nКод: ${esc(str(p.code, 12).toUpperCase())}`);
        return json({ ok: true });
      }
      default: return fail('validation');
    }
  } catch (e) { console.error('unhandled', e instanceof Error ? e.message : 'unknown'); return fail('server', 500); }
});
