<script lang="ts">
  import { onDestroy, type Snippet } from 'svelte';
  import { t } from '../lib/i18n.ts';

  // A button that acts once held down long enough: a destructive action never fires on a stray click.
  // The fill shows how long is left; letting go before the end cancels.
  let { onconfirm, disabled = false, class: className = '', duration = 1200, children }: {
    onconfirm: () => void;
    disabled?: boolean;
    class?: string;
    duration?: number;
    children: Snippet;
  } = $props();

  let holding = $state(false);
  let timer: ReturnType<typeof setTimeout> | undefined;

  function start() {
    if (disabled || holding) return;
    holding = true;
    timer = setTimeout(() => {
      holding = false;
      onconfirm();
    }, duration);
  }

  function stop() {
    clearTimeout(timer);
    holding = false;
  }

  // Space and Enter hold too; their usual click is cancelled, and the repeats of a held key are ignored
  function onkeydown(e: KeyboardEvent) {
    if (e.key !== ' ' && e.key !== 'Enter') return;
    e.preventDefault();
    if (!e.repeat) start();
  }

  onDestroy(stop);
</script>

<button
  type="button"
  class={['btn hold-button', className, { holding }]}
  style="--hold: {duration}ms"
  {disabled}
  title={$t('Maintenez pour confirmer')}
  aria-description={$t('Maintenez pour confirmer')}
  onpointerdown={(e) => { if (e.button === 0) start(); }}
  onpointerup={stop}
  onpointerleave={stop}
  onpointercancel={stop}
  {onkeydown}
  onkeyup={(e) => { e.preventDefault(); stop(); }}
  onblur={stop}
  oncontextmenu={(e) => e.preventDefault()}
>
  <span class="hold-fill" aria-hidden="true"></span>
  {@render children()}
</button>

<style>
  .hold-button {
    position: relative;
    overflow: hidden;
    user-select: none;
    -webkit-touch-callout: none;
    touch-action: none;
  }
  .hold-fill {
    position: absolute;
    inset: 0;
    background: currentColor;
    opacity: 0.28;
    transform: scaleX(0);
    transform-origin: left;
    transition: transform 200ms var(--ease);
    pointer-events: none;
  }
  /* The fill is the countdown itself: it keeps its duration even when motion is reduced */
  .holding .hold-fill {
    transform: scaleX(1);
    transition: transform var(--hold) linear !important;
  }
</style>
