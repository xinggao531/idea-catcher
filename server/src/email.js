// Sends account emails through Resend (https://resend.com). Without
// RESEND_API_KEY the link is printed to the server log instead, which is fine
// for local testing but means "forgot password" can't reach real users.

export async function sendEmail({ to, subject, text, html }) {
  const key = process.env.RESEND_API_KEY;
  if (!key) {
    console.log(`[email not sent: RESEND_API_KEY missing] to=${to} subject=${subject}\n${text}`);
    return { sent: false };
  }
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: process.env.EMAIL_FROM || 'Train of Thought <onboarding@resend.dev>',
      to: [to],
      subject,
      text,
      html,
    }),
  });
  if (!res.ok) {
    console.error(`[email failed] ${res.status} ${await res.text().catch(() => '')}`);
    return { sent: false };
  }
  return { sent: true };
}

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

export function linkEmail({ heading, body, link, button, footer }) {
  return {
    text: `${heading}\n\n${body}\n\n${link}\n\n${footer}`,
    html: `<div style="font-family:-apple-system,system-ui,sans-serif;max-width:480px;margin:auto;padding:24px;color:#24212a">
<h2 style="margin:0 0 12px">${esc(heading)}</h2>
<p>${esc(body)}</p>
<p><a href="${esc(link)}" style="display:inline-block;background:#e2574c;color:#fff;padding:12px 18px;border-radius:10px;text-decoration:none;font-weight:600">${esc(button)}</a></p>
<p style="color:#776f80;font-size:13px">${esc(footer)}</p></div>`,
  };
}
