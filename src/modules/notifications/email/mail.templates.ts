import type { Mail } from './mail.sender.js';

const escape = (s: string) =>
  s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

type Body = {
  to: string;
  subject: string;
  firstName?: string;
  lines: string[];
  action?: { label: string; url: string };
  footer?: { label: string; url: string };
};

/** Plain text and a sober HTML version of the same content. */
function render(b: Body): Mail {
  const text = [
    b.firstName ? `Bonjour ${b.firstName},` : 'Bonjour,',
    '',
    ...b.lines,
    ...(b.action ? ['', `${b.action.label} : ${b.action.url}`] : []),
    ...(b.footer ? ['', '—', `${b.footer.label} : ${b.footer.url}`] : []),
  ].join('\n');
  const html = `<!doctype html><html lang="fr"><body style="margin:0;background:#faf6f1;font-family:Arial,sans-serif;color:#33465a">
<div style="max-width:520px;margin:0 auto;padding:32px 24px">
<p style="font-size:18px;font-weight:bold;color:#33465a;margin:0 0 24px">Mon Compagnon</p>
<p>${b.firstName ? `Bonjour ${escape(b.firstName)},` : 'Bonjour,'}</p>
${b.lines.map((l) => `<p>${escape(l)}</p>`).join('\n')}
${b.action ? `<p style="margin:28px 0"><a href="${escape(b.action.url)}" style="background:#33465a;color:#fff;padding:12px 20px;border-radius:8px;text-decoration:none;display:inline-block">${escape(b.action.label)}</a></p>` : ''}
${b.footer ? `<p style="font-size:12px;color:#8a96a3;margin-top:40px"><a href="${escape(b.footer.url)}" style="color:#8a96a3">${escape(b.footer.label)}</a></p>` : ''}
</div></body></html>`;
  return { to: b.to, subject: b.subject, text, html };
}

export function verificationMail(
  to: string,
  firstName: string,
  url: string,
): Mail {
  return render({
    to,
    subject: 'Confirmez votre adresse e-mail',
    firstName,
    lines: [
      'Pour recevoir les nouvelles de Mon Compagnon par e-mail, confirmez votre adresse.',
      'Ce lien est valable 24 heures.',
    ],
    action: { label: 'Confirmer mon adresse', url },
  });
}

/** Who and when, with a link: the content stays on the platform. */
export function notificationMail(n: {
  to: string;
  firstName: string;
  title: string;
  url: string;
  unsubscribeUrl: string | null;
}): Mail {
  return render({
    to: n.to,
    subject: n.title,
    firstName: n.firstName,
    lines: [`${n.title}.`],
    action: { label: 'Ouvrir Mon Compagnon', url: n.url },
    footer: n.unsubscribeUrl
      ? { label: 'Ne plus recevoir ce type d’e-mail', url: n.unsubscribeUrl }
      : undefined,
  });
}

export function teamUrgentMail(to: string, title: string, url: string): Mail {
  return render({
    to,
    subject: `[Urgence] ${title}`,
    firstName: 'l’équipe',
    lines: [`${title}.`],
    action: { label: 'Voir les alertes', url },
  });
}

/** Code in the subject: readable from the inbox list without opening. */
export function loginCodeMail(to: string, code: string): Mail {
  return render({
    to,
    subject: `${code} est votre code Mon Compagnon`,
    lines: [
      `Votre code de connexion est ${code}.`,
      'Il expire dans 5 minutes. Ne le communiquez à personne.',
      'Si vous n’avez rien demandé, ignorez simplement cet e-mail.',
    ],
  });
}
