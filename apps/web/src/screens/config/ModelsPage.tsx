import { useEffect, useState } from 'react';
import type { ApiClient } from '../../api/client';
import type { AddModelInput, ModelsView, ProviderCatalogEntry, ProviderModels } from '../../api/misc';
import { getProviderModels } from '../../api/misc';
import { CopyButton } from '../../components/CopyButton';
import styles from './SystemPages.module.css';

export interface ModelsPageProps {
  client: ApiClient;
  models?: ModelsView;
  providers: string[];
  catalog?: ProviderCatalogEntry[];
  busy: boolean;
  onConnect: (source: string) => void;
  onModeChange: (key: string, value: string) => Promise<void>;
  onSetDefault: (provider: string, model: string) => Promise<void>;
  onRemove: (provider: string, model: string) => Promise<void>;
  onAdd: (input: AddModelInput) => Promise<void>;
}

/** Daily shares the global default. Work can follow it or use another saved model. */
export function ModelsPage(props: ModelsPageProps) {
  const [adding, setAdding] = useState(false);
  if (!props.models) { return <div className={styles.empty}>Loading…</div>; }

  const currentDefault =
    props.models.default.provider && props.models.default.model
      ? `${props.models.default.provider}/${props.models.default.model}`
      : '';

  const viaWorkspace = props.client.serverUrl !== undefined && props.client.baseUrl !== props.client.serverUrl;
  const { modes, controls, options } = props.models;
  const choices = [...new Set([...options, ...(currentDefault ? [currentDefault] : [])])];
  const showAdd = adding || choices.length === 0;

  return (
    <div className={styles.page}>
      <header className={styles.pageHeader}>
        <div>
          <div className={styles.pageTitle}>Models</div>
          <div className={styles.pageSub}>{choices.length ? 'Choose a model and reasoning effort for each mode.' : 'Add your first model, then choose it as your Daily default.'}</div>
        </div>
        {choices.length > 0 && <button className={styles.linkAction} aria-expanded={adding}
          onClick={() => setAdding(!adding)}>{adding ? 'Close' : '+ Add model'}</button>}
      </header>

      {showAdd && <AddModelPanel {...props} viaWorkspace={viaWorkspace} />}
      {modes && choices.length > 0 && <section className={styles.card}>
        <label className={styles.fieldRow}>
          <span className={styles.fieldLabel}>Default mode</span>
          <select className={styles.select} value={String(modes.startInWork)} disabled={props.busy}
            onChange={event => void props.onModeChange('models.start_in_work', event.target.value)}>
            <option value="false">Daily</option>
            <option value="true">Work</option>
          </select>
        </label>
      </section>}

      {choices.length > 0 && (modes ? ['Daily', 'Work'] : ['Daily']).map(name => {
        const work = name === 'Work';
        const model = (work && modes?.workModel) || currentDefault;
        const control = controls?.[model];
        const deep = work ? modes?.workDeep : modes?.dailyDeep;
        return (
          <section className={styles.card} key={name}>
            <div className={styles.cardTitle}>{name}</div>
            <label className={styles.fieldRow}>
              <span className={styles.fieldLabel}>Model</span>
              <select className={styles.select} aria-label={`${name} model`}
                value={work ? modes?.workModel ?? '' : currentDefault} disabled={props.busy}
                onChange={event => {
                  const value = event.target.value;
                  if (work) { void props.onModeChange('models.work_model', value); }
                  else {
                    const slash = value.indexOf('/');
                    if (slash > 0) { void props.onSetDefault(value.slice(0, slash), value.slice(slash + 1)); }
                  }
                }}>
                {work ? <option value="">Same as Daily</option> : !currentDefault && <option value="" disabled>Choose a model</option>}
                {(work ? options : choices).map(option => <option key={option} value={option}>{option}</option>)}
              </select>
            </label>
            {control && <label className={styles.fieldRow}>
              <span className={styles.fieldLabel}>Reasoning</span>
              <select className={styles.select} aria-label={`${name} reasoning`} value={String(deep)} disabled={props.busy}
                onChange={event => void props.onModeChange(work ? 'models.work_deep' : 'models.daily_deep', event.target.value)}>
                <option value="false">{control === 'levels' ? 'Light' : 'Off'}</option>
                <option value="true">{control === 'levels' ? 'Medium' : 'On'}</option>
              </select>
            </label>}
            {!work && <div className={styles.cardNote}>Daily sets the default model across marifold. Profiles can keep their own model.</div>}
          </section>
        );
      })}
      {options.length > 0 && <section className={styles.card}>
        <div className={styles.cardTitle}>Your models</div>
        {props.models.options.map(option => {
          const slash = option.indexOf('/');
          const provider = option.slice(0, slash);
          const model = option.slice(slash + 1);
          return (
            <div key={option} className={styles.optionRow}>
              <span className={styles.optionName}>
                {option}
                {option === currentDefault ? <span className={styles.defaultTag}> default</span> : null}
              </span>
              {option === currentDefault || option === modes?.workModel ? (
                <span className={styles.optionMeta}>{option === modes?.workModel ? 'Work' : 'Daily'}</span>
              ) : <button
                className={`${styles.removeAction} ${styles.removeGlyph}`}
                title={`Remove ${option}`}
                aria-label={`Remove ${option}`}
                disabled={props.busy}
                onClick={() => void props.onRemove(provider, model)}
              >
                ×
              </button>}
            </div>
          );
        })}
      </section>}

    </div>
  );
}

const sources = [
  ['local', 'Local models'], ['chatgpt', 'ChatGPT'], ['xai', 'Grok'], ['api', 'API'], ['custom', 'Custom model'],
] as const;

const agentPrompt = 'Help me add a custom model to marifold. Ask for the model ID, endpoint, protocol and API key environment variable name. Never request or display secrets. Inspect marifold model add --help and marifold model list on the host. Preserve existing providers and defaults. Use a new provider name with --provider-type, --base-url and, when needed, --api-key-env. Ask before making a live validation request.';

function AddModelPanel(props: ModelsPageProps & { viaWorkspace: boolean }) {
  const [source, setSource] = useState('');
  const [selected, setSelected] = useState('');
  const [model, setModel] = useState('');
  const [live, setLive] = useState<ProviderModels>();
  const subscription = source === 'chatgpt' || source === 'xai';
  const available = props.providers.filter(name => {
    const entry = props.catalog?.find(item => item.name === name);
    if (name === 'chatgpt' || name === 'xai') { return name === source; }
    if (!entry || name === 'custom' || entry.kind === 'oauth') { return source === 'custom'; }
    return entry.kind === source;
  });
  const provider = available.includes(selected) ? selected : available.length === 1 ? available[0] : '';
  const command = provider ? `marifold provider reauth ${provider}` : `marifold model add ${source}`;

  useEffect(() => {
    let cancelled = false;
    setLive(undefined);
    setModel('');
    if (provider) {
      getProviderModels(props.client, provider).then(result => {
        if (!cancelled) { setLive(result); }
      }).catch(error => {
        if (!cancelled) { setLive({ provider, reachable: false, models: [], message: String(error) }); }
      });
    }
    return () => { cancelled = true; };
  }, [props.client, provider]);

  return (
    <section className={styles.card}>
      <label className={styles.fieldRow}>
        <span className={styles.fieldLabel}>Add model from</span>
        <select className={styles.select} value={source} onChange={event => {
          setSource(event.target.value);
          setSelected('');
        }}>
          <option value="">Choose a source</option>
          {sources.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
        </select>
      </label>
      {source && !subscription && <div className={styles.fieldRow}>
        {available.length > 0 && <select className={styles.select} aria-label="Connection" value={provider}
          onChange={event => setSelected(event.target.value)}>
          <option value="">Choose a connection</option>
          {available.map(name => <option key={name} value={name}>{name}</option>)}
        </select>}
        {props.viaWorkspace ? <span className={styles.note}>Open Local on the host to add connections.</span> :
          !(source === 'custom' && available.includes('custom')) &&
          <button className={styles.linkAction} onClick={() => props.onConnect(source)}>New connection…</button>}
      </div>}
      {subscription && <div className={styles.fieldRow}>
        <div className={styles.note}>{provider ? 'Reconnect' : 'Sign in'} on the host. {provider ? 'Reload this page afterward.' : 'Restart the service if the new model does not appear.'}<br /><code>{command}</code></div>
        <CopyButton text={command} label="Copy command" className={styles.linkAction} />
      </div>}
      {provider && <>
        <div className={styles.fieldRow}>
          <label className={styles.fieldLabel} htmlFor="add-model-id">Model ID</label>
          <div className={styles.fieldEdit}>
            <input id="add-model-id" className={styles.input} value={model} placeholder="Select or enter a model ID"
              list="model-suggestions" onChange={event => setModel(event.target.value)} />
            <datalist id="model-suggestions">
              {live?.models.map(name => <option key={name} value={name} />)}
            </datalist>
            <button className={styles.saveAction}
              disabled={props.busy || !model.trim() || props.models?.options.includes(`${provider}/${model.trim()}`)}
              onClick={() => void props.onAdd({ provider, model: model.trim() })}>Add</button>
          </div>
        </div>
        <div className={styles.cardNote} role="status">
          {!live ? 'Loading models…' : live.reachable ? `${live.models.length} ${live.models.length === 1 ? 'model' : 'models'} available.` : live.message}
        </div>
      </>}
      {source === 'custom' && <div className={styles.fieldRow}>
        <span className={styles.note}>Have your AI agent configure the model on the host.</span>
        <CopyButton text={agentPrompt} label="Copy prompt" variant="text" className={styles.linkAction} />
      </div>}
    </section>
  );
}
