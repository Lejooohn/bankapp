<script lang="ts">
  import { fly } from 'svelte/transition';
  import { toasts } from '../lib/toast.ts';
  import { reducedMotion } from '../lib/motion.ts';
  import SuccessCheck from './SuccessCheck.svelte';

  const motion = () => ({ y: 16, duration: reducedMotion() ? 0 : 220 });
</script>

<div class="toaster" role="status" aria-live="polite">
  {#each $toasts as item (item.id)}
    <div class="toast" transition:fly={motion()}>
      <SuccessCheck size={20} />
      <span>{item.message}</span>
    </div>
  {/each}
</div>

<style>
  .toaster {
    position: fixed; right: 16px; bottom: 16px; z-index: 2000;
    display: flex; flex-direction: column; align-items: flex-end; gap: 8px;
    pointer-events: none;
  }
  .toast {
    display: flex; align-items: center; gap: 10px;
    max-width: min(360px, calc(100vw - 32px));
    padding: 10px 14px;
    background: var(--card); color: var(--text-1);
    border: 1px solid var(--border); border-radius: 10px;
    box-shadow: 0 8px 24px var(--shadow-modal);
    font-size: 13.5px;
  }
</style>
