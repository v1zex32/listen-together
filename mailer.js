// Надсилання листів. Два варіанти (Render на безкоштовному плані блокує звичайну пошту SMTP, тому лише через HTTP):
// 1) EmailJS — надсилає з твоєї Gmail, власний домен не потрібен (безкоштовно до 200 листів на місяць).
//    Змінні: EMAILJS_SERVICE_ID, EMAILJS_TEMPLATE_ID, EMAILJS_PUBLIC_KEY, EMAILJS_PRIVATE_KEY.
//    У шаблоні: To Email = {{to_email}}, Subject = {{subject}}, Content = {{{message}}}.
// 2) Brevo — потрібен власний домен. Змінні: BREVO_API_KEY і MAIL_FROM.
// Без ключа реєстрація проходить без підтвердження пошти. Для перевірки на своєму комп'ютері можна задати
// DEV_FAKE_MAIL=1 — тоді код не надсилається, а пишеться в журнал сервера.
const KEY = process.env.BREVO_API_KEY || '';
const FROM = process.env.MAIL_FROM || '';
const API = process.env.BREVO_API_URL || 'https://api.brevo.com/v3/smtp/email';

const TEXT = {
  uk: { subject: 'Код для Listen Together: {code}', body: 'Твій код підтвердження: <b style="font-size:24px;letter-spacing:4px">{code}</b><br><br>Він діє 15 хвилин. Якщо ти не реєструвався в Listen Together, просто ігноруй цей лист.' },
  en: { subject: 'Your Listen Together code: {code}', body: 'Your confirmation code: <b style="font-size:24px;letter-spacing:4px">{code}</b><br><br>It is valid for 15 minutes. If you didn’t sign up for Listen Together, just ignore this email.' },
  es: { subject: 'Tu código de Listen Together: {code}', body: 'Tu código de confirmación: <b style="font-size:24px;letter-spacing:4px">{code}</b><br><br>Es válido durante 15 minutos. Si no te registraste en Listen Together, ignora este correo.' },
  zh: { subject: 'Listen Together 验证码：{code}', body: '你的验证码：<b style="font-size:24px;letter-spacing:4px">{code}</b><br><br>15 分钟内有效。如果你没有注册 Listen Together，请忽略此邮件。' },
};

const EJS = { service: process.env.EMAILJS_SERVICE_ID, template: process.env.EMAILJS_TEMPLATE_ID,
  pub: process.env.EMAILJS_PUBLIC_KEY, priv: process.env.EMAILJS_PRIVATE_KEY, api: process.env.EMAILJS_API_URL || 'https://api.emailjs.com/api/v1.0/email/send' };
const emailjsOn = () => !!(EJS.service && EJS.template && EJS.pub && EJS.priv);
const enabled = () => emailjsOn() || !!(KEY && FROM);

async function sendViaEmailjs(email, subject, html) {
  const r = await fetch(EJS.api, {
    method: 'POST', signal: AbortSignal.timeout(8000), headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ service_id: EJS.service, template_id: EJS.template, user_id: EJS.pub, accessToken: EJS.priv,
      template_params: { to_email: email, subject, message: html } }),
  });
  if (!r.ok) console.error('EmailJS відповів', r.status, (await r.text()).slice(0, 300));
  return r.ok;
}

async function sendCode(email, code, lang) {
  const t = TEXT[lang] || TEXT.uk;
  if (!enabled()) { console.log(`[лист не надіслано: сервіс листів не налаштований] код для ${email}: ${code}`); return true; }
  const subject = t.subject.replace('{code}', code);
  const html = `<div style="font-family:Arial,sans-serif;font-size:16px">${t.body.replace('{code}', code)}</div>`;
  if (emailjsOn()) { try { return await sendViaEmailjs(email, subject, html); } catch (e) { console.error('Не вдалося надіслати лист:', e.message); return false; } }
  try {
    const r = await fetch(API, {
      method: 'POST', signal: AbortSignal.timeout(8000),
      headers: { 'api-key': KEY, 'Content-Type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({
        sender: { email: FROM, name: 'Listen Together' }, to: [{ email }],
        subject: t.subject.replace('{code}', code),
        htmlContent: `<div style="font-family:Arial,sans-serif;font-size:16px">${t.body.replace('{code}', code)}</div>`,
      }),
    });
    if (!r.ok) console.error('Brevo відповів', r.status, (await r.text()).slice(0, 300));
    return r.ok;
  } catch (e) { console.error('Не вдалося надіслати лист:', e.message); return false; }
}

module.exports = { sendCode, enabled };
