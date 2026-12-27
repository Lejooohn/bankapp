<script lang="ts">
  import { fromAction } from 'svelte/attachments';
  import { escape } from '../lib/escape.ts';
  import { onMount } from 'svelte';
  import { ipAddressSchema } from '@bankapp/shared';
  import { t } from '../lib/i18n.ts';
  import { toast } from '../lib/toast.ts';
  import * as api from '../lib/api.js';
  import { stopPropagation } from '../lib/events';

  let { onclose }: { onclose: () => void } = $props();

  let bans: { ip: string; until: string }[] = $state([]);
  let available = $state(true);
  let loading = $state(true);
  let busy = $state(false);
  let error = $state('');
  let ip = $state('');
  let hours = $state(24);

  async function load() {
    try {
      const result = await api.getIpBans();
      bans = result.bans;
      available = result.available;
    } catch (err: any) {
      error = err.message;
    } finally {
      loading = false;
    }
  }

  async function change(action: () => Promise<unknown>, done: string) {
    busy = true;
    error = '';
    try {
      await action();
      toast($t(done));
      await load();
    } catch (err: any) {
      error = $t(err.message);
    } finally {
      busy = false;
    }
  }

  function ban() {
    const address = ip.trim();
    if (!ipAddressSchema.safeParse(address).success) {
      error = $t('Adresse IP invalide');
      return;
    }
    change(async () => { await api.banIp(address, hours); ip = ''; }, 'Adresse bannie');
  }

  onMount(load);
</script>

<div class="overlay" onclick={onclose} {@attach fromAction(escape, () => onclose)} role="presentation">
  <div class="card" onclick={stopPropagation()} onkeydown={stopPropagation()} role="dialog" aria-modal="true" tabindex="-1">
    <header>
      <h2>{$t('Adresses bannies')}</h2>
      <button class="plain" onclick={onclose}>{$t('Fermer')}</button>
    </header>

    <p class="help">{$t('Le serveur web bannit les robots de lui-même. Une adresse bannie ne peut plus accéder à l\'application.')}</p>

    {#if available}
      <form class="tools" onsubmit={(e) => { e.preventDefault(); ban(); }}>
        <input type="text" bind:value={ip} placeholder={$t('Adresse IP')} aria-label={$t('Adresse IP')} />
        <select bind:value={hours} aria-label={$t('Durée')}>
          <option value={1}>{$t('1 heure')}</option>
          <option value={24}>{$t('1 jour')}</option>
          <option value={168}>{$t('7 jours')}</option>
          <option value={720}>{$t('30 jours')}</option>
        </select>
        <button type="submit" class="plain" disabled={busy || !ip.trim()}>{$t('Bannir')}</button>
      </form>
    {/if}

    {#if error}<p class="status fail">{error}</p>{/if}

    {#if loading}
      <p class="status">{$t('Chargement...')}</p>
    {:else if !available}
      <p class="status">{$t('Indisponible : le serveur web de production ne répond pas.')}</p>
    {:else if bans.length === 0}
      <p class="status">{$t('Aucune adresse bannie')}</p>
    {:else}
      <ul>
        {#each bans as b (b.ip)}
          <li>
            <span class="ip">{b.ip}</span>
            <span class="until">{$t('jusqu\'au')} {new Date(b.until).toLocaleString('sv-SE')}</span>
            <button class="plain" disabled={busy} onclick={() => change(() => api.unbanIp(b.ip), 'Adresse débloquée')}>{$t('Débloquer')}</button>
          </li>
        {/each}
      </ul>
    {/if}
  </div>
</div>

<style>
  .overlay { position: fixed; inset: 0; background: rgba(0, 0, 0, 0.5); display: flex; align-items: center; justify-content: center; z-index: 200; }
  .card { background: var(--card); color: var(--text-1); border-radius: 12px; box-shadow: 0 20px 60px var(--shadow-modal); width: min(560px, 95vw); max-height: 85vh; display: flex; flex-direction: column; font-family: var(--font-ui); }
  header { display: flex; justify-content: space-between; align-items: center; padding: 14px 20px; border-bottom: 1px solid var(--border); }
  h2 { margin: 0; font-size: 1.1rem; font-weight: 600; }
  .help { margin: 0; padding: 12px 20px 0; font-size: 0.85rem; color: var(--text-2); }
  .tools { display: flex; flex-wrap: wrap; gap: 10px; padding: 12px 20px; border-bottom: 1px solid var(--border); font-size: 0.9rem; }
  input { flex: 1; min-width: 180px; }
  input, select { padding: 7px 10px; border: 1px solid var(--border); border-radius: 6px; background: var(--input-bg); color: var(--text-1); }
  .plain { padding: 7px 12px; border: 1px solid var(--border); border-radius: 6px; background: var(--card-hover); color: var(--text-1); cursor: pointer; }
  .plain:disabled { opacity: 0.5; cursor: default; }
  .status { padding: 20px; margin: 0; text-align: center; color: var(--text-2); }
  .fail { color: #dc2626; }
  ul { list-style: none; margin: 0; padding: 4px 20px 12px; overflow: auto; }
  li { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; padding: 8px 0; border-bottom: 1px solid var(--border); }
  .ip { flex: 1; font-family: var(--font-mono, monospace); word-break: break-all; }
  .until { font-size: 0.85rem; color: var(--text-2); }
</style>
