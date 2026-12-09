'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { getAIProvider, saveAIProvider, type AIProviderStatus } from '@/lib/api';

type Provider = AIProviderStatus['provider'];
const vendors = [{ id: 'openai', title: 'OpenAI' }, { id: 'anthropic', title: 'Claude (Anthropic)' }] as const;
const field = 'mt-1 block w-full rounded-lg border border-gray-300 bg-white px-3 py-2.5 text-sm text-gray-900 disabled:bg-gray-50';
const button = 'inline-flex min-h-11 items-center rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50';

/** Manage masked Foody credentials or the billing source and demo grant for one restaurant. */
export default function AIProviderSettings({ restaurantId }: { restaurantId?: number }) {
  const global = restaurantId === undefined;
  const [status, setStatus] = useState<AIProviderStatus>();
  const [provider, setProvider] = useState<Provider>('');
  const [demo, setDemo] = useState(false);
  const [keys, setKeys] = useState({ openai: '', anthropic: '' });
  const [remove, setRemove] = useState({ openai: false, anthropic: false });
  const [importKeys, setImportKeys] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [failure, setFailure] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setFailure(false); setMessage('');
    getAIProvider(restaurantId, controller.signal).then(saved => {
      if (controller.signal.aborted) return;
      setStatus(saved); setProvider(saved.provider || (global ? 'openai' : '')); setDemo(saved.demo_enabled);
    }).catch(() => { if (!controller.signal.aborted) { setFailure(true); setMessage('Could not load the AI account.'); } });
    return () => controller.abort();
  }, [restaurantId, global, attempt]);

  if (!status) return failure ? <div role="alert" className="space-y-3"><p>{message}</p><button className={button} onClick={() => setAttempt(v => v + 1)}>Try again</button></div>
    : <p role="status">Loading AI account…</p>;

  const saved = status;
  const has = { openai: saved.openai_configured, anthropic: saved.anthropic_configured };
  const canImport = global && ((!has.openai && saved.server_openai) || (!has.anthropic && saved.server_anthropic));
  const selectedKey = (!provider && (!global || !demo)) || (!!provider && ((!remove[provider] && has[provider]) || !!keys[provider].trim()
    || (importKeys && (provider === 'openai' ? saved.server_openai : saved.server_anthropic))));
  const changed = provider !== saved.provider || demo !== saved.demo_enabled || importKeys || remove.openai || remove.anthropic || !!(keys.openai.trim() || keys.anthropic.trim());

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || !changed || !selectedKey) return;
    setBusy(true); setFailure(false); setMessage('');
    const secretChanges: { openai_key?: string; anthropic_key?: string } = {};
    for (const vendor of vendors) {
      const id = vendor.id;
      if ((!provider && saved.provider !== provider) || remove[id]) secretChanges[`${id}_key`] = '';
      else if (keys[id].trim()) secretChanges[`${id}_key`] = keys[id].trim();
    }
    try {
      const value = await saveAIProvider(restaurantId, { ...(provider !== saved.provider ? { provider } : {}), ...(demo !== saved.demo_enabled ? { demo_enabled: demo } : {}), ...secretChanges, ...(importKeys ? { import_server_keys: true } : {}) });
      setStatus(value); setProvider(value.provider); setDemo(value.demo_enabled);
      setKeys({ openai: '', anthropic: '' }); setRemove({ openai: false, anthropic: false }); setImportKeys(false);
      setMessage('AI account settings saved.');
    } catch { setFailure(true); setMessage('Could not save the AI account. Check the provider and its API key, then try again.'); }
    finally { setBusy(false); }
  }
  return <form onSubmit={submit} className="max-w-3xl space-y-6 rounded-2xl border border-gray-200 bg-white p-5 sm:p-7">
    <div><h2 className="text-xl font-semibold">{global ? 'Foody AI account' : 'Restaurant AI account'}</h2>
      <p className="mt-1 text-sm text-gray-600">{global ? 'Choose the provider for Foody’s help assistant and approved restaurant demos. Image generation and audio transcription use the OpenAI key on the same paying account.' : 'This account pays for assistants, menu and stock imports, and Recipe Lab. Images and audio require this account’s OpenAI key. A restaurant without keys can use an approved demo.'}</p></div>
    <p role="status" className="rounded-lg bg-gray-50 px-3 py-2 text-sm font-semibold">
      {saved.source === 'none' ? 'No active billing account' : (saved.source === 'foody' ? 'Billed to Foody' : 'Billed to the restaurant') + ' · ' + (saved.effective_provider === 'openai' ? 'OpenAI' : 'Claude (Anthropic)')}
    </p>
    <fieldset disabled={busy} className="space-y-5">
      <label className="block text-sm font-medium">Active provider<select value={provider} className={field} onChange={e => { setProvider(e.target.value as Provider); setMessage(''); }}>
        <option value="">{global ? 'No platform API account' : 'No restaurant API key'}</option>
        {vendors.map(v => <option key={v.id} value={v.id}>{v.title}</option>)}
      </select></label>
      <label className="flex min-h-11 items-center gap-3 text-sm"><input type="checkbox" checked={demo} onChange={e => setDemo(e.target.checked)} />
        {global ? 'Allow Foody to fund approved restaurant demos' : 'Allow this restaurant to use the Foody demo account'}</label>
      {(provider || (global && !saved.provider)) ? <div className="grid gap-4 sm:grid-cols-2">{vendors.map(({ id, title }) => <div key={id} className="rounded-xl border border-gray-200 p-4">
        <label className="block text-sm font-semibold">{title} API key
          <input className={field} type="password" autoComplete="new-password" dir="ltr" spellCheck={false} maxLength={512}
            value={keys[id]} disabled={remove[id]} onChange={e => { setKeys(previous => ({ ...previous, [id]: e.target.value })); setMessage(''); }} />
        </label>
        <p className="mt-2 text-sm text-gray-600">{has[id] ? 'Key saved. Leave empty to keep it.' : 'No key saved.'}</p>
        {has[id] && <label className="mt-2 flex min-h-9 items-center gap-2 text-sm"><input type="checkbox" checked={remove[id]} onChange={e => setRemove(previous => ({ ...previous, [id]: e.target.checked }))} />Remove this key on save</label>}
      </div>)}</div> : (has.openai || has.anthropic) && <p className="text-sm">{global ? 'Saving removes the Foody demo keys.' : 'Saving removes the restaurant’s stored keys.'}</p>}
      {canImport && <label className="flex min-h-11 items-center gap-3 text-sm"><input type="checkbox" checked={importKeys} onChange={e => setImportKeys(e.target.checked)} />
        Use existing Foody server keys for empty slots</label>}
    </fieldset>
    {message && <p role={failure ? 'alert' : 'status'} className="text-sm">{message}</p>}
    <button type="submit" disabled={busy || !changed || !selectedKey} className={button}>{busy ? 'Saving…' : 'Save AI account'}</button>
  </form>;
}
