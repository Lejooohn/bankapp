<script lang="ts">
  import { fromAction } from 'svelte/attachments';
  import HoldButton from './HoldButton.svelte';
  import { escape } from '../lib/escape.ts';
  import { self, stopPropagation } from '../lib/events';
  import { lang, t } from '../lib/i18n.ts';
  interface Props {
    title?: string;
    message?: string;
    confirmText?: any;
    confirmClass?: string;
    isLoading?: boolean;
    zIndex?: number;
    children?: import('svelte').Snippet;
    oncancel?: (payload?: any) => void;
    onconfirm?: (payload?: any) => void;
  }

  let {
    title = '',
    message = '',
    confirmText = $t('Supprimer'),
    confirmClass = 'btn-danger-ghost',
    isLoading = false,
    zIndex = undefined,
    children,
    oncancel,
    onconfirm
  }: Props = $props();

  function handleOverlayClick() {
    if (window.getSelection().toString() === '') {
      oncancel?.();
    }
  }
</script>

<div class="modal-overlay" style:z-index={zIndex} onclick={self(handleOverlayClick)} {@attach fromAction(escape, () => handleOverlayClick)} role="presentation">
  <div class="modal-box" onclick={stopPropagation()} onkeydown={stopPropagation()} role="presentation" style="width:360px;">
    <h2 class="modal-title">{title}</h2>
    {#if children}{@render children()}{:else}
      <p style="font-size:13.5px; color:var(--text-2); line-height:1.5;">{message}</p>
    {/if}
    <div class="modal-footer">
      <button class="btn btn-ghost" onclick={() => oncancel?.()}>{$t('Annuler')}</button>
      <HoldButton class={confirmClass} onconfirm={() => onconfirm?.()} disabled={isLoading}>
        {isLoading ? $t('Suppression…') : confirmText}
      </HoldButton>
    </div>
  </div>
</div>
