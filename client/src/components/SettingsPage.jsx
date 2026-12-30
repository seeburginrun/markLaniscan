import { useEffect, useState } from 'react';
import { apiClient } from '../api/client.js';

const FIELD = 'w-full rounded bg-slate-800 border border-slate-700 px-2 py-1.5 text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500';
const SECRETS = ['alertWebhookUrl', 'unifiApiKey'];

function Row({ label, hint, children }) {
  return (
    <label className="grid sm:grid-cols-3 gap-1 sm:gap-4 py-3 border-b border-slate-800 last:border-0">
      <span className="text-sm">
        {label}
        {hint && <span className="block text-xs text-slate-500">{hint}</span>}
      </span>
      <span className="sm:col-span-2">{children}</span>
    </label>
  );
}

function Section({ title, children }) {
  return (
    <section className="mb-6">
      <h2 className="text-sm font-semibold text-slate-300 mb-1">{title}</h2>
      <div className="rounded-md border border-slate-800 bg-slate-900/60 px-4">{children}</div>
    </section>
  );
}

// The settings you can change while markLaniscan runs. The password and port stay in the template.
export default function SettingsPage() {
  const [loaded, setLoaded] = useState(null);
  const [form, setForm] = useState(null);
  const [state, setState] = useState({ busy: false, text: '', error: false });

  function show(settings) {
    setLoaded(settings);
    setForm({ ...settings, alertWebhookUrl: '', unifiApiKey: '' });
  }

  useEffect(() => {
    apiClient.get('/settings').then(({ data }) => show(data)).catch(() => setState({ busy: false, text: 'Couldn’t load the settings.', error: true }));
  }, []);

  if (!form) return <p className={`text-sm ${state.error ? 'text-offline' : 'text-slate-400'}`}>{state.text || 'Loading…'}</p>;

  const set = (key) => (e) => {
    const { type, checked, value } = e.target;
    setForm((f) => ({ ...f, [key]: type === 'checkbox' ? checked : type === 'number' ? (value === '' ? '' : Number(value)) : value }));
  };

  // Only what changed: an empty secret field means "keep the saved one"
  function changes() {
    const out = {};
    for (const [key, value] of Object.entries(form)) {
      if (SECRETS.includes(key)) {
        if (value !== '' || form[`${key}Remove`]) out[key] = form[`${key}Remove`] ? '' : value;
      } else if (key in loaded && !key.endsWith('Set') && value !== loaded[key]) {
        out[key] = value;
      }
    }
    return out;
  }

  async function save(event) {
    event.preventDefault();
    const body = changes();
    if (!Object.keys(body).length) return setState({ busy: false, text: 'Nothing has changed.', error: false });
    setState({ busy: true, text: 'Saving…', error: false });
    try {
      const { data } = await apiClient.put('/settings', body);
      show(data);
      setState({ busy: false, text: 'Saved. The next scan uses them.', error: false });
    } catch (error) {
      setState({ busy: false, text: error.response?.data?.message || 'Not saved.', error: true });
    }
  }

  async function reset() {
    if (!window.confirm('Throw away the settings saved here and go back to the template’s?')) return;
    setState({ busy: true, text: 'Resetting…', error: false });
    try {
      const { data } = await apiClient.delete('/settings');
      show(data);
      setState({ busy: false, text: 'Back to the template’s settings.', error: false });
    } catch (error) {
      setState({ busy: false, text: error.response?.data?.message || 'Not reset.', error: true });
    }
  }

  const secret = (key, setKey, placeholder) => (
    <span className="flex flex-col gap-1">
      <input type="password" autoComplete="off" className={FIELD} value={form[key]} disabled={form[`${key}Remove`]} placeholder={loaded[setKey] ? 'Saved. Type a new one to replace it' : placeholder} onChange={set(key)} />
      {loaded[setKey] && (
        <span className="flex items-center gap-2 text-xs text-slate-400">
          <input type="checkbox" checked={Boolean(form[`${key}Remove`])} onChange={set(`${key}Remove`)} className="accent-sky-500" />
          Remove it
        </span>
      )}
    </span>
  );

  return (
    <form onSubmit={save} className="max-w-3xl">
      <p className="text-sm text-slate-400 mb-4">
        Settings saved here win over the template’s.{' '}
        {!loaded.persistent && 'There’s no data folder, so they last until markLaniscan restarts.'}
      </p>

      <Section title="Scanning">
        <Row label="Scan range" hint="Your network, such as 192.168.1.0/24. Up to a /16">
          <input className={FIELD} value={form.scanRange} onChange={set('scanRange')} />
        </Row>
        <Row label="Scan every (minutes)" hint="0 turns automatic scans off">
          <input type="number" min="0" max="10080" className={FIELD} value={form.scanIntervalMinutes} onChange={set('scanIntervalMinutes')} />
        </Row>
        <Row label="Ping timeout (ms)">
          <input type="number" min="100" max="10000" className={FIELD} value={form.pingTimeoutMs} onChange={set('pingTimeoutMs')} />
        </Row>
        <Row label="Pings at once">
          <input type="number" min="1" max="256" className={FIELD} value={form.pingConcurrency} onChange={set('pingConcurrency')} />
        </Row>
        <Row label="Hostname lookups" hint="Off makes scans faster">
          <input type="checkbox" checked={form.dnsLookupEnabled} onChange={set('dnsLookupEnabled')} className="accent-sky-500" />
        </Row>
        <Row label="Automatic port checks" hint="After each scan, checks up to 8 devices a week for common open ports. Helps tell what devices are and finds their web pages">
          <input type="checkbox" checked={form.autoPortCheck} onChange={set('autoPortCheck')} className="accent-sky-500" />
        </Row>
        <Row label="Online maker lookup" hint="Sends the first half of unknown MAC addresses to api.macvendors.com">
          <input type="checkbox" checked={form.vendorLookupOnline} onChange={set('vendorLookupOnline')} className="accent-sky-500" />
        </Row>
      </Section>

      <Section title="Alerts">
        <Row label="Alert URL" hint="Gets a JSON POST for new devices and for watched devices going offline or coming back">
          {secret('alertWebhookUrl', 'alertWebhookUrlSet', 'Such as a Home Assistant webhook')}
        </Row>
        <Row label="Quiet hours" hint="Alerts wait until these are over, then arrive as one message. Empty turns them off">
          <input className={FIELD} value={form.alertQuietHours} onChange={set('alertQuietHours')} placeholder="22:00-07:00" />
        </Row>
      </Section>

      <Section title="UniFi">
        <Row label="Ask UniFi for its clients">
          <input type="checkbox" checked={form.unifiEnabled} onChange={set('unifiEnabled')} className="accent-sky-500" />
        </Row>
        <Row label="Address" hint="The console, such as 192.168.1.1">
          <input className={FIELD} value={form.unifiHost} onChange={set('unifiHost')} />
        </Row>
        <Row label="Port">
          <input type="number" min="1" max="65535" className={FIELD} value={form.unifiPort} onChange={set('unifiPort')} />
        </Row>
        <Row label="API key" hint="From UniFi OS: Settings, Control Plane, Integrations">
          {secret('unifiApiKey', 'unifiApiKeySet', 'The API key')}
        </Row>
        <Row label="Site" hint="default, or a site’s ID">
          <input className={FIELD} value={form.unifiSiteId} onChange={set('unifiSiteId')} />
        </Row>
        <Row label="Check the certificate" hint="Only if the console has a trusted certificate">
          <input type="checkbox" checked={form.unifiVerifySsl} onChange={set('unifiVerifySsl')} className="accent-sky-500" />
        </Row>
      </Section>

      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" disabled={state.busy} className="rounded bg-sky-600 hover:bg-sky-500 disabled:opacity-60 px-4 py-1.5 text-sm font-medium focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-300">
          Save
        </button>
        {loaded.saved && (
          <button type="button" disabled={state.busy} onClick={reset} className="rounded border border-slate-600 hover:bg-slate-800 disabled:opacity-60 px-4 py-1.5 text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500">
            Reset to template values
          </button>
        )}
        <span role="status" className={`text-sm ${state.error ? 'text-offline' : 'text-slate-400'}`}>{state.text}</span>
      </div>
    </form>
  );
}
