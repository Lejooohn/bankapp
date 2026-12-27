<script lang="ts">
  import { fromAction } from 'svelte/attachments';
  import { escape } from '../lib/escape.ts';
  import { toast } from '../lib/toast.ts';
  import { self } from '../lib/events';

  import { t } from '../lib/i18n.ts';
  import { api } from '../lib/api.js';
  import {
    CATEGORY_PALETTE, ICON_NAMES, categoryColor, categoryIcon, guessCategoryIcon, tint,
    freshCategoryColor, rememberCategoryLook, forgetCategory
  } from '../utils/categoryColor.svelte.js';
  import Icon from './Icon.svelte';

  interface Props {
    account: any;
    editingCategory?: any;
    existingNames?: string[];
    onupdated?: (payload?: any) => void;
    oncreated?: (payload?: any) => void;
    onclose?: (payload?: any) => void;
  }

  let { account, editingCategory = null, existingNames = [], onupdated, oncreated, onclose }: Props = $props();

  let categoryName = $derived(editingCategory ? editingCategory : '');
  let loading = $state(false);
  let error = $state('');
  // Colour on screen: the category's own when renaming, an unused palette colour for a new one.
  let color = $state(editingCategory ? categoryColor(editingCategory) : freshCategoryColor(existingNames));
  let colorChanged = $state(false);
  let previewName = $derived(categoryName.trim() || editingCategory || $t('Nom de la catégorie'));

  // Icon on screen: the picked one; else the category's own when renaming, a guess from the name for a new one.
  let pickedIcon: string | null = $state(null);
  let icon = $derived(pickedIcon ?? (editingCategory ? categoryIcon(editingCategory) : guessCategoryIcon(categoryName)));

  function pickColor(c: string) {
    color = c;
    colorChanged = true;
  }


  async function save() {
    if (!categoryName.trim()) return;

    loading = true;
    error = '';
    try {
      if (editingCategory) {
        const renamed = categoryName.trim() !== editingCategory;
        const body: any = { newName: categoryName.trim() };
        // A rename keeps the look: the colour it had is stored, so it does not jump to the new name's colour.
        if (colorChanged || renamed) body.color = color;
        if (pickedIcon || renamed) body.icon = icon;
        await api.patch(`/api/accounts/${account.id}/categories/${encodeURIComponent(editingCategory)}`, body);
        const finalName = categoryName.trim();
        // Same on screen right away: the colour follows the rename.
        if (renamed) forgetCategory(editingCategory);
        if (colorChanged || renamed) rememberCategoryLook(finalName, { color });
        if (pickedIcon || renamed) rememberCategoryLook(finalName, { icon });
        close();
        toast($t('Catégorie modifiée'));
        onupdated?.();
      } else {
        await api.post(`/api/accounts/${account.id}/categories`, { name: categoryName.trim(), color, icon });
        rememberCategoryLook(categoryName.trim(), { color, icon });
        close();
        toast($t('Catégorie créée'));
        oncreated?.();
      }
    } catch (e) {
      console.error(e);
      error = e.message || 'Error';
    } finally {
      loading = false;
    }
  }

  function close() {
    onclose?.();
  }

  function handleKeydown(e) {
    if (e.key === 'Enter') save();
  }
</script>

<div class="modal-backdrop" onclick={self(close)} {@attach fromAction(escape, () => close)} role="presentation">
  <div class="modal-box" role="dialog" aria-modal="true">
    <!-- Header -->
    <div class="modal-header">
      <span class="modal-title">
        {editingCategory ? $t('Renommer la catégorie') : $t('Nouvelle catégorie')}
      </span>
      <button class="modal-close" onclick={close} aria-label={$t('Fermer')}>×</button>
    </div>

    <!-- Body -->
    <div class="modal-body">
      {#if error}<div class="error-banner">{error}</div>{/if}
      <div class="field-group">
        <label class="field-label" for="category-input">
          {editingCategory ? $t('Nouveau nom') : $t('Nom de la catégorie')}
        </label>
        <input
          id="category-input"
          type="text"
          bind:value={categoryName}
          placeholder={editingCategory || $t('Ex: Alimentation')}
          class="category-input"
          onkeydown={handleKeydown}

        />
      </div>
      <div class="field-group">
        <span class="field-label" id="category-color-label">{$t('Couleur de la catégorie')}</span>
        <div class="swatches" role="radiogroup" aria-labelledby="category-color-label">
          {#each CATEGORY_PALETTE as c (c)}
            <button
              type="button"
              class={['swatch', { on: color === c }]}
              style="background: {c}"
              role="radio"
              aria-checked={color === c}
              aria-label={c}
              onclick={() => pickColor(c)}
            ></button>
          {/each}
        </div>
        <div class="color-foot">
          <span class="cat-badge preview" style={tint(color)}>
            <Icon name={icon} size={15} />{previewName}
          </span>
        </div>
      </div>
      <div class="field-group">
        <span class="field-label" id="category-icon-label">{$t('Icône de la catégorie')}</span>
        <div class="icons" role="radiogroup" aria-labelledby="category-icon-label">
          {#each ICON_NAMES as n (n)}
            <button
              type="button"
              class={['icon-opt', { on: icon === n }]}
              style={icon === n ? `color: ${color}` : ''}
              role="radio"
              aria-checked={icon === n}
              aria-label={n}
              onclick={() => (pickedIcon = n)}
            ><Icon name={n} size={18} /></button>
          {/each}
        </div>
      </div>
    </div>

    <!-- Footer -->
    <div class="modal-footer">
      <button class="btn btn-ghost" onclick={close}>{$t('Annuler')}</button>
      <button class="btn btn-primary" onclick={save} disabled={loading || !categoryName.trim()}>
        {loading ? $t('Sauvegarde…') : editingCategory ? $t('Renommer') : $t('Ajouter')}
      </button>
    </div>
  </div>
</div>

<style>
  .modal-backdrop {
    position: fixed;
    inset: 0;
    z-index: 9000;
    background: rgba(0, 0, 0, 0.4);
    display: flex;
    align-items: center;
    justify-content: center;
    backdrop-filter: blur(2px);
  }

  .modal-box {
    background: var(--card);
    border: 1px solid var(--border);
    border-radius: 12px;
    width: 400px;
    max-width: calc(100vw - 32px);
    box-shadow: 0 20px 60px rgba(0, 0, 0, 0.25);
    overflow: hidden;
  }

  .error-banner {
    background: #fee;
    border: 1px solid #fcc;
    border-radius: 6px;
    padding: 10px 12px;
    font-size: 13px;
    color: #c00;
    margin-bottom: 12px;
  }

  .modal-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 16px 20px;
    border-bottom: 1px solid var(--border);
  }

  .modal-title {
    font-size: 14px;
    font-weight: 600;
    color: var(--text-1);
    font-family: var(--font-ui);
  }

  .modal-close {
    background: none;
    border: none;
    cursor: pointer;
    font-size: 20px;
    color: var(--text-3);
    line-height: 1;
    padding: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    width: 24px;
    height: 24px;
    transition: color 0.1s;
  }

  .modal-close:hover {
    color: var(--text-1);
  }

  .modal-body {
    padding: 20px;
    display: flex;
    flex-direction: column;
    gap: 16px;
  }

  .modal-footer {
    padding: 12px 20px 16px;
    border-top: 1px solid var(--border);
    display: flex;
    gap: 8px;
    justify-content: flex-end;
  }

  .field-group {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .field-label {
    font-size: 11px;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.07em;
    color: var(--text-3);
    font-family: var(--font-ui);
  }

  .category-input {
    padding: 9px 12px;
    border: 1px solid var(--border);
    border-radius: 7px;
    background: var(--input-bg);
    color: var(--text-1);
    font-size: 14px;
    font-family: var(--font-ui);
    outline: none;
    transition: border-color 0.15s;
  }

  .swatches { display: grid; grid-template-columns: repeat(auto-fill, 28px); gap: 10px; }
  .swatch {
    width: 28px;
    height: 28px;
    border-radius: 50%;
    border: 2px solid transparent;
    cursor: pointer;
    padding: 0;
    outline: none;
    transition: transform 0.1s;
  }
  .swatch:hover { transform: scale(1.12); }
  .swatch:focus-visible { box-shadow: 0 0 0 2px var(--card), 0 0 0 4px var(--cobalt); }
  .swatch.on { box-shadow: 0 0 0 2px var(--card), 0 0 0 4px var(--text-1); }
  .color-foot { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-top: 4px; }
  .preview { display: inline-flex; align-items: center; gap: 6px; border-radius: 999px; padding: 4px 10px; font-size: 13px; }
  .icons { display: grid; grid-template-columns: repeat(auto-fill, 34px); gap: 6px; max-height: 148px; overflow-y: auto; }
  .icon-opt {
    width: 34px; height: 34px; padding: 0;
    display: flex; align-items: center; justify-content: center;
    border: 1px solid transparent; border-radius: 8px;
    background: transparent; color: var(--text-2); cursor: pointer;
  }
  .icon-opt:hover { background: var(--surface); color: var(--text-1); }
  .icon-opt:focus-visible { outline: 2px solid var(--cobalt); outline-offset: 1px; }
  .icon-opt.on { background: var(--surface); border-color: currentColor; }
  .link-btn { background: none; border: none; color: var(--cobalt); font-size: 12px; cursor: pointer; font-family: var(--font-ui); }
  .link-btn:hover { text-decoration: underline; }

  .category-input:focus {
    border-color: var(--cobalt);
  }

  .btn {
    padding: 8px 16px;
    border-radius: 7px;
    font-size: 13px;
    font-weight: 500;
    cursor: pointer;
    border: none;
    font-family: var(--font-ui);
    transition: opacity 0.1s, background 0.1s;
  }

  .btn:disabled {
    opacity: 0.6;
    cursor: default;
  }

  .btn-primary {
    background: var(--cobalt);
    color: white;
  }

  .btn-primary:hover:not(:disabled) {
    background: #1e40af;
  }

  .btn-ghost {
    background: transparent;
    color: var(--text-2);
    border: 1px solid var(--border);
  }

  .btn-ghost:hover:not(:disabled) {
    background: var(--surface);
  }
</style>
