<script>
  import { lang, t } from '../lib/i18n.ts';
  import Icon from './Icon.svelte';
</script>

<!-- Both languages stay written on each side of the switch, so nothing has to be guessed. -->
<button
  class="side-row"
  role="switch"
  aria-checked={$lang === 'en'}
  aria-label="English"
  title={$t('Langue')}
  onclick={() => lang.set($lang === 'en' ? 'fr' : 'en')}
>
  <span class="side-row-icon"><Icon name="globe" /></span>
  <span class="side-row-label">{$t('Langue')}</span>
  <span class={['lang-code', { on: $lang === 'fr' }]}>FR</span>
  <span class={['switch-track', { active: $lang === 'en' }]}><span class="switch-thumb"></span></span>
  <span class={['lang-code', { on: $lang === 'en' }]}>EN</span>
</button>

<style>
  .lang-code { font-size: 12px; color: var(--text-3); }
  .lang-code.on { color: var(--text-1); font-weight: 600; }
</style>
