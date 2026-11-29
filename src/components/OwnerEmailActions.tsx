'use client';

import { useState, type FormEvent } from 'react';
import { sendResetPassword, updateUserEmail } from '@/lib/api';
import { useBrowserLocale } from '@/lib/use-mfa-copy';

const copy = {
  en: {
    send: 'Send link', sending: 'Sending…', saveFirst: 'Save the new address before sending the link.',
    accepted: 'The mail service accepted the message. The owner has 24 hours to choose a password.',
    changed: 'The saved address changed. Reload this page before sending the link.',
    unconfirmed: 'Foody could not confirm that the mail service accepted the message. You can try again.',
    saveFailed: 'Could not save the address. Check the address and try again.',
  },
  fr: {
    send: 'Envoyer le lien', sending: 'Envoi…', saveFirst: 'Enregistre la nouvelle adresse avant d’envoyer le lien.',
    accepted: 'Le service e-mail a accepté le message. Le propriétaire a 24 h pour choisir son mot de passe.',
    changed: 'L’adresse enregistrée a changé. Recharge la page avant d’envoyer le lien.',
    unconfirmed: 'Foody n’a pas pu confirmer la prise en charge du message par le service e-mail. Tu peux réessayer.',
    saveFailed: 'Impossible d’enregistrer l’adresse. Vérifie-la et réessaie.',
  },
  he: {
    send: 'שליחת קישור', sending: 'שולח…', saveFirst: 'יש לשמור את הכתובת החדשה לפני שליחת הקישור.',
    accepted: 'שירות הדוא״ל קיבל את ההודעה. לבעל העסק יש 24 שעות לבחור סיסמה.',
    changed: 'הכתובת השמורה השתנתה. יש לרענן את העמוד לפני שליחת הקישור.',
    unconfirmed: 'לא התקבל אישור משירות הדוא״ל על קבלת ההודעה. אפשר לנסות שוב.',
    saveFailed: 'שמירת הכתובת נכשלה. יש לבדוק את הכתובת ולנסות שוב.',
  },
};

/** Edits the owner’s login address and sends its password link as a separate action. */
export default function OwnerEmailActions({ ownerId, email, onSaved }: {
  ownerId: number; email: string; onSaved: (email: string) => void;
}) {
  const locale = useBrowserLocale();
  const t = copy[locale];
  const [draft, setDraft] = useState(email);
  const [busy, setBusy] = useState<'save' | 'send' | null>(null);
  const [notice, setNotice] = useState<'accepted' | 'changed' | 'unconfirmed' | 'saveFailed' | null>(null);
  const dirty = draft.trim() !== email;

  async function save(event: FormEvent) {
    event.preventDefault();
    if (busy || !dirty) return;
    setBusy('save');
    setNotice(null);
    try {
      const { user } = await updateUserEmail(ownerId, draft.trim());
      onSaved(user.email);
    } catch {
      setNotice('saveFailed');
    } finally {
      setBusy(null);
    }
  }

  async function send() {
    if (busy || dirty || !email) return;
    setBusy('send');
    setNotice(null);
    try {
      const result = await sendResetPassword(ownerId, email);
      setNotice(result.delivery_status === 'accepted' ? 'accepted' : 'unconfirmed');
    } catch (error) {
      setNotice(error instanceof Error && error.message === 'saved_email_changed' ? 'changed' : 'unconfirmed');
    } finally {
      setBusy(null);
    }
  }

  return (
    <form onSubmit={save} className="pt-2">
      <label htmlFor="owner-login-email" className="mb-1 block text-xs font-medium text-gray-500">Update email (after demo)</label>
      <div className="flex flex-wrap items-center gap-2">
        <input id="owner-login-email" type="email" required value={draft} disabled={!!busy}
          onChange={event => { setDraft(event.target.value); setNotice(null); }}
          className="min-w-36 flex-1 rounded-lg border border-gray-300 px-2.5 py-1.5 text-xs" />
        <button type="submit" disabled={!!busy || !dirty} className="btn-primary px-3 py-1.5 text-xs">
          {busy === 'save' ? 'Saving…' : 'Save'}
        </button>
        <button type="button" disabled={!!busy || dirty || !email} onClick={send} lang={locale}
          className="btn-secondary px-3 py-1.5 text-xs">{busy === 'send' ? t.sending : t.send}</button>
      </div>
      {(notice || dirty) && <p role={notice && notice !== 'accepted' ? 'alert' : 'status'} lang={locale} dir="auto" className="mt-2 text-xs">
        {notice ? t[notice] : t.saveFirst}
      </p>}
    </form>
  );
}
