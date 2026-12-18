<script>
  import { lang, t } from '../lib/i18n.ts';
  import Icon from './Icon.svelte';

  // Each language is named in itself and picked directly, so nothing has to be guessed from an "FR / EN" switch.
  const languages = [
    { code: 'fr', name: 'Français' },
    { code: 'en', name: 'English' },
  ];
</script>

<div class="side-row lang-row">
  <span class="side-row-icon"><Icon name="globe" /></span>
  <span class="side-row-label">{$t('Langue')}</span>
  <div class="lang-choice" role="group" aria-label={$t('Langue')}>
    {#each languages as l}
      <button type="button" class:on={$lang === l.code} aria-pressed={$lang === l.code} lang={l.code} onclick={() => lang.set(l.code)}>{l.name}</button>
    {/each}
  </div>
</div>

<style>
  .lang-row { cursor: default; }
  .lang-row:hover { background: none; }
  .lang-choice {
    display: inline-flex;
    padding: 2px;
    gap: 2px;
    border: 1px solid var(--border);
    border-radius: 8px;
    background: var(--input-bg);
  }
  .lang-choice button {
    padding: 2px 8px;
    font: inherit;
    font-size: 12px;
    color: var(--text-3);
    background: transparent;
    border: 0;
    border-radius: 6px;
    cursor: pointer;
  }
  .lang-choice button:hover { color: var(--text-1); }
  .lang-choice button.on { color: var(--cobalt); background: var(--cobalt-light); font-weight: 500; }
</style>
