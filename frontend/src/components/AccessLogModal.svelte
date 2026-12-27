<script lang="ts">
  import { fromAction } from 'svelte/attachments';
  import { escape } from '../lib/escape.ts';
  import { onMount } from 'svelte';
  import { t } from '../lib/i18n.ts';
  import * as api from '../lib/api.js';
  import { stopPropagation } from '../lib/events';

  let { onclose }: { onclose: () => void } = $props();

  let entries: any[] = $state([]);
  let available = $state(true);
  let loading = $state(true);
  let error = $state('');
  let search = $state('');
  let errorsOnly = $state(false);
  let limit = $state(500);
  let request = 0;

  async function load() {
    const current = ++request;
    loading = true;
    error = '';
    try {
      const result = await api.getAccessLogs({ q: search.trim(), errorsOnly, limit });
      if (current !== request) return; // a newer search has been sent since
      entries = result.entries;
      available = result.available;
    } catch (err: any) {
      if (current === request) error = err.message;
    } finally {
      if (current === request) loading = false;
    }
  }

  // The server logs in UTC; shown in the browser's time zone, as YYYY-MM-DD HH:MM:SS.
  const stamp = (time: string) => new Date(time).toLocaleString('sv-SE');
  const tone = (status: number) => (status >= 500 ? 'fail' : status >= 400 ? 'warn' : '');

  onMount(load);
</script>

<div class="overlay" onclick={onclose} {@attach fromAction(escape, () => onclose)} role="presentation">
  <div class="card" onclick={stopPropagation()} onkeydown={stopPropagation()} role="dialog" aria-modal="true" tabindex="-1">
    <header>
      <h2>{$t("Journal d'accès")}</h2>
      <button class="plain" onclick={onclose}>{$t('Fermer')}</button>
    </header>

    <form class="tools" onsubmit={(e) => { e.preventDefault(); load(); }}>
      <input type="search" bind:value={search} placeholder={$t('IP, utilisateur, chemin, code...')} aria-label={$t('Rechercher')} />
      <label><input type="checkbox" bind:checked={errorsOnly} onchange={load} /> {$t('Erreurs seulement')}</label>
      <select bind:value={limit} onchange={load} aria-label={$t('Nombre de lignes')}>
        <option value={100}>100</option>
        <option value={500}>500</option>
        <option value={2000}>2000</option>
      </select>
      <button type="submit" class="plain" disabled={loading}>{$t('Actualiser')}</button>
    </form>

    {#if error}
      <p class="status fail">{error}</p>
    {:else if loading && entries.length === 0}
      <p class="status">{$t('Chargement...')}</p>
    {:else if !available}
      <p class="status">{$t("Aucun journal : le serveur web de production n'écrit rien ici.")}</p>
    {:else if entries.length === 0}
      <p class="status">{$t('Aucun résultat')}</p>
    {:else}
      <div class="lines">
        {#each entries as e, i (i)}
          <div class="line {tone(e.status)}" title="{e.host} · {e.protocol} · {e.referer || '-'}">
            {stamp(e.time)} {e.ip} {e.user || '-'} {e.status} {e.bytes}B {Math.round(e.duration * 1000)}ms "{e.method} {e.uri}" "{e.agent}"
          </div>
        {/each}
      </div>
    {/if}
  </div>
</div>

<style>
  .overlay { position: fixed; inset: 0; background: rgba(0, 0, 0, 0.5); display: flex; align-items: center; justify-content: center; z-index: 200; }
  .card { background: var(--card); color: var(--text-1); border-radius: 12px; box-shadow: 0 20px 60px var(--shadow-modal); width: 95vw; height: 85vh; display: flex; flex-direction: column; font-family: var(--font-ui); }
  header { display: flex; justify-content: space-between; align-items: center; padding: 14px 20px; border-bottom: 1px solid var(--border); }
  h2 { margin: 0; font-size: 1.1rem; font-weight: 600; }
  .tools { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; padding: 10px 20px; border-bottom: 1px solid var(--border); font-size: 0.9rem; }
  input[type='search'] { flex: 1; min-width: 200px; }
  input[type='search'], select { padding: 7px 10px; border: 1px solid var(--border); border-radius: 6px; background: var(--input-bg); color: var(--text-1); }
  label { display: flex; align-items: center; gap: 6px; }
  .plain { padding: 7px 12px; border: 1px solid var(--border); border-radius: 6px; background: var(--card-hover); color: var(--text-1); cursor: pointer; }
  .status { padding: 20px; text-align: center; color: var(--text-2); }
  .lines { flex: 1; overflow: auto; padding: 8px 20px; font-family: var(--font-mono, monospace); font-size: 12px; line-height: 1.7; }
  .line { white-space: pre; }
  .warn { color: #d97706; }
  .fail { color: #dc2626; }
</style>
