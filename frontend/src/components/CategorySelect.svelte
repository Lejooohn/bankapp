<script lang="ts">
  import { fromAction } from 'svelte/attachments';
  import { escape } from '../lib/escape.ts';
  import { t } from '../lib/i18n.ts';
  import { stopPropagation } from '../lib/events';
  import { api } from '../lib/api.js';
  import Icon from './Icon.svelte';
  import { catStyle, categoryIcon, freshCategoryColor, rememberCategoryLook } from '../utils/categoryColor.svelte.js';
  import { onMount, tick } from 'svelte';

  interface Props {
    value?: string;
    categories?: any;
    label?: string;
    id?: any;
    className?: string;
    /** With an account, the picker shows the most used categories, can create one and can suggest one. */
    accountId?: string;
    /** Payee typed in the form: the category already used for it is suggested. */
    suggestFor?: string;
  }

  let {
    value = $bindable(''),
    categories = [],
    label = '',
    id = undefined,
    className = '',
    accountId = undefined,
    suggestFor = ''
  }: Props = $props();

  const TOP_COUNT = 6;

  let isOpen = $state(false);
  let dropdownStyle = $state('');
  let buttonRef: HTMLElement | undefined = $state();
  let dropdownRef: HTMLElement | undefined = $state();
  let searchQuery = $state('');
  let searchInputRef: HTMLInputElement | undefined = $state();
  let active = $state(0);
  let counts: Record<string, number> = $state({});
  let created: string[] = $state([]);
  let suggestion = $state('');
  let creating = $state(false);
  let createError = $state('');

  function normalizeString(s) {
    return (s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  }

  let names = $derived([...new Set([...categories, ...created])].sort((a, b) => a.localeCompare(b)));
  let query = $derived(normalizeString(searchQuery.trim()));
  let filtered = $derived(query ? names.filter(n => normalizeString(n).includes(query)) : names);
  let top = $derived(
    query || names.length <= TOP_COUNT + 2
      ? []
      : [...names].filter(n => (counts[n] || 0) > 0).sort((a, b) => counts[b] - counts[a]).slice(0, TOP_COUNT)
  );
  let rest = $derived(filtered.filter(n => !top.includes(n)));
  let canCreate = $derived(
    !!accountId && searchQuery.trim() !== '' && !names.some(n => normalizeString(n) === query)
  );
  // One flat list for the keyboard: "none", the most used, the others, then "create".
  let navItems = $derived([
    { kind: 'none' as const },
    ...top.map(n => ({ kind: 'cat' as const, name: n })),
    ...rest.map(n => ({ kind: 'cat' as const, name: n })),
    ...(canCreate ? [{ kind: 'create' as const }] : [])
  ]);

  function select(cat) {
    value = cat;
    isOpen = false;
    searchQuery = '';
  }

  async function createCategory() {
    const name = searchQuery.trim();
    if (!name || !accountId || creating) return;
    creating = true;
    createError = '';
    try {
      const color = freshCategoryColor(names);
      await api.post(`/api/accounts/${accountId}/categories`, { name, color, icon: categoryIcon(name) });
      rememberCategoryLook(name, { color, icon: categoryIcon(name) });
      created = [...created, name];
      select(name);
    } catch (e) {
      createError = e.message || $t('Erreur');
    } finally {
      creating = false;
    }
  }

  function pick(item) {
    if (item.kind === 'none') select('');
    else if (item.kind === 'cat') select(item.name);
    else createCategory();
  }

  function onSearchKeydown(e: KeyboardEvent) {
    if (e.key === 'ArrowDown') { e.preventDefault(); active = Math.min(active + 1, navItems.length - 1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); active = Math.max(active - 1, 0); }
    else if (e.key === 'Enter') {
      e.preventDefault();
      // With a search typed, Enter takes the first match, not "none".
      const item = searchQuery.trim() && active === 0 ? (navItems[1] ?? navItems[0]) : navItems[active];
      pick(item);
    }
  }

  $effect(() => {
    // New search, back to the top of the list.
    searchQuery;
    active = 0;
    createError = '';
  });

  $effect(() => {
    active;
    if (isOpen) tick().then(() => dropdownRef?.querySelector('.opt.active')?.scrollIntoView({ block: 'nearest' }));
  });

  async function toggleOpen() {
    isOpen = !isOpen;
    searchQuery = '';
    active = 0;
    if (isOpen) {
      await tick();
      checkDropdownPosition();
      searchInputRef?.focus();
    }
  }

  function checkDropdownPosition() {
    if (!buttonRef || !dropdownRef) return;
    const buttonRect = buttonRef.getBoundingClientRect();
    const dropdownHeight = dropdownRef.offsetHeight || 250;
    const spaceBelow = window.innerHeight - buttonRect.bottom;
    const above = spaceBelow < dropdownHeight + 10 && buttonRect.top > spaceBelow;
    const width = Math.min(Math.max(buttonRect.width, 340), window.innerWidth - 16);
    const left = Math.max(8, Math.min(buttonRect.left, window.innerWidth - width - 8));
    const top = above ? Math.max(8, buttonRect.top - dropdownHeight - 6) : buttonRect.bottom + 6;
    dropdownStyle = `position: fixed; left: ${left}px; top: ${top}px; width: ${width}px;`;
  }

  async function loadCounts() {
    if (!accountId) return;
    try {
      const rows = await api.get(`/api/accounts/${accountId}/categories/stats`);
      counts = Object.fromEntries(rows.map(r => [r.name, r.transaction_count]));
    } catch (e) { console.error(e); }
  }

  // The payee decides: after a pause in typing, ask which category it usually gets.
  let suggestTimer: ReturnType<typeof setTimeout> | undefined;
  $effect(() => {
    const tiers = (suggestFor || '').trim();
    const account = accountId;
    clearTimeout(suggestTimer);
    if (!account || tiers.length < 2) { suggestion = ''; return; }
    suggestTimer = setTimeout(async () => {
      try {
        const r = await api.get(`/api/accounts/${account}/categories/suggest?tiers=${encodeURIComponent(tiers)}`);
        suggestion = r?.category || '';
      } catch { suggestion = ''; }
    }, 350);
    return () => clearTimeout(suggestTimer);
  });

  onMount(() => {
    loadCounts();
    document.addEventListener('click', handleOutsideClick, true);
    window.addEventListener('scroll', updateDropdownPosition, true);
    window.addEventListener('resize', updateDropdownPosition);
    return () => {
      document.removeEventListener('click', handleOutsideClick, true);
      window.removeEventListener('scroll', updateDropdownPosition, true);
      window.removeEventListener('resize', updateDropdownPosition);
    };
  });

  function handleOutsideClick(e) {
    if (buttonRef && !buttonRef.contains(e.target) && dropdownRef && !dropdownRef.contains(e.target)) {
      isOpen = false;
    }
  }

  function updateDropdownPosition(e?: Event) {
    // Scrolling inside the list must not move the list.
    if (e && dropdownRef && e.target instanceof Node && dropdownRef.contains(e.target)) return;
    if (isOpen) checkDropdownPosition();
  }

  let showSuggestion = $derived(!!suggestion && suggestion !== value && names.includes(suggestion));
  const idx = (item) => navItems.indexOf(item);
</script>

<div class="category-select-wrapper">
  <button
    {id}
    bind:this={buttonRef}
    class="category-select-button {className}"
    onclick={toggleOpen}
    type="button"
    aria-haspopup="listbox"
    aria-expanded={isOpen}
  >
    <span class="category-select-label">
      {#if value}
        <span class="cat-badge cat-chip" style={catStyle(value)}>
          <Icon name={categoryIcon(value)} size={14} />{value}
        </span>
      {:else}
        <span class="category-select-placeholder">{label}</span>
      {/if}
    </span>
    <span class={['category-select-icon', { open: isOpen }]}>▼</span>
  </button>

  {#if showSuggestion && !isOpen}
    <div class="suggest-row">
      <span class="suggest-hint">{$t('Habituellement')}</span>
      <button type="button" class="cat-badge cat-chip suggest-chip" style={catStyle(suggestion)} onclick={() => select(suggestion)}>
        <Icon name={categoryIcon(suggestion)} size={14} />{suggestion}
      </button>
    </div>
  {/if}

  {#if isOpen}
    <div
      bind:this={dropdownRef}
      class="category-select-dropdown"
      {@attach fromAction(escape, () => () => { isOpen = false; buttonRef?.focus(); })}
      style={dropdownStyle}
      role="listbox"
    >
      <input
        bind:this={searchInputRef}
        bind:value={searchQuery}
        type="text"
        placeholder={accountId ? $t('Chercher ou créer…') : $t('Filtrer...')}
        class="category-search-input"
        onkeydown={onSearchKeydown}
        onmousedown={stopPropagation()}
        onclick={stopPropagation()}
        autocomplete="off"
      />

      {#if showSuggestion && !query}
        <div class="group-title">{$t('Habituellement pour ce tiers')}</div>
        <div class="chips">
          <button type="button" class="opt cat-badge cat-chip" style={catStyle(suggestion)} onclick={() => select(suggestion)}>
            <Icon name={categoryIcon(suggestion)} size={14} />{suggestion}
          </button>
        </div>
      {/if}

      <button
        type="button"
        class={['opt none-opt', { active: active === 0, selected: !value }]}
        role="option"
        aria-selected={!value}
        onclick={() => select('')}
        onmousemove={() => (active = 0)}
      >
        {label}{#if !value}<span class="check">✓</span>{/if}
      </button>

      {#if top.length}
        <div class="group-title">{$t('Les plus utilisées')}</div>
        <div class="chips">
          {#each top as cat (cat)}
            {const item = $derived(navItems[1 + top.indexOf(cat)])}
            <button type="button" class={['opt cat-badge cat-chip', { active: active === idx(item), selected: value === cat }]}
              style={catStyle(cat)} role="option" aria-selected={value === cat}
              onclick={() => select(cat)} onmousemove={() => (active = idx(item))}>
              <Icon name={categoryIcon(cat)} size={14} />{cat}{#if value === cat}<span class="check">✓</span>{/if}
            </button>
          {/each}
        </div>
      {/if}

      {#if rest.length}
        {#if top.length}<div class="group-title">{$t('Toutes les catégories')}</div>{/if}
        <div class="chips">
          {#each rest as cat, i (cat)}
            {const item = $derived(navItems[1 + top.length + i])}
            <button type="button" class={['opt cat-badge cat-chip', { active: active === idx(item), selected: value === cat }]}
              style={catStyle(cat)} role="option" aria-selected={value === cat}
              onclick={() => select(cat)} onmousemove={() => (active = idx(item))}>
              <Icon name={categoryIcon(cat)} size={14} />{cat}{#if value === cat}<span class="check">✓</span>{/if}
            </button>
          {/each}
        </div>
      {:else if !canCreate}
        <div class="empty">{$t('Aucune catégorie trouvée')}</div>
      {/if}

      {#if canCreate}
        {const item = $derived(navItems[navItems.length - 1])}
        <button type="button" class={['opt create-opt', { active: active === idx(item) }]} disabled={creating}
          onclick={createCategory} onmousemove={() => (active = idx(item))}>
          <span class="plus">+</span> {$t('Créer')} « {searchQuery.trim()} »
        </button>
        {#if createError}<div class="create-error">{createError}</div>{/if}
      {/if}
    </div>
  {/if}
</div>

<style>
  .category-select-wrapper {
    position: relative;
    display: inline-block;
    width: 100%;
  }

  .category-select-button {
    width: 100%;
    padding: 10px 12px;
    border: 1px solid var(--border);
    border-radius: 6px;
    background: var(--surface);
    color: var(--text-1);
    font-size: 14px;
    font-family: var(--font-ui);
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    transition: all 0.2s;
  }

  .category-select-button:hover { border-color: #3B82F6; background: var(--card); }
  .category-select-button:focus {
    outline: none;
    border-color: #3B82F6;
    box-shadow: 0 0 0 3px rgba(59, 130, 246, 0.1);
  }

  .category-select-label {
    display: flex;
    align-items: center;
    gap: 6px;
    flex: 1;
    text-align: left;
    min-width: 0;
  }

  .category-select-placeholder { opacity: 0.6; }

  .category-select-icon {
    font-size: 12px;
    opacity: 0.5;
    transition: transform 0.2s;
    flex-shrink: 0;
  }
  .category-select-icon.open { transform: rotate(180deg); }

  .cat-chip {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 4px 10px;
    font-size: 13px;
    border-radius: 999px;
    font-family: var(--font-ui);
  }

  .suggest-row {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-top: 6px;
  }
  .suggest-hint { font-size: 12px; color: var(--text-3); }
  .suggest-chip { cursor: pointer; border: 1px dashed currentColor !important; }
  .suggest-chip:hover { filter: brightness(0.95); }

  .category-select-dropdown {
    position: fixed;
    background: var(--card);
    border: 1px solid var(--border);
    border-radius: 10px;
    box-shadow: 0 10px 25px rgba(0, 0, 0, 0.2);
    z-index: 10000;
    max-height: 380px;
    overflow-y: auto;
    overflow-x: hidden;
    padding: 10px;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .category-search-input {
    padding: 8px 10px;
    border: 1px solid var(--border);
    border-radius: 6px;
    background: var(--surface);
    color: var(--text-1);
    font-size: 13px;
    font-family: var(--font-ui);
    width: 100%;
    box-sizing: border-box;
    position: sticky;
    top: 0;
  }
  .category-search-input::placeholder { color: var(--text-2); opacity: 0.6; }
  .category-search-input:focus {
    outline: none;
    border-color: #3B82F6;
    box-shadow: 0 0 0 2px rgba(59, 130, 246, 0.1);
  }

  .group-title {
    font-size: 11px;
    font-weight: 600;
    color: var(--text-3);
    font-family: var(--font-ui);
    margin-top: 2px;
  }

  .chips { display: flex; flex-wrap: wrap; gap: 6px; }

  .opt {
    font-family: var(--font-ui);
    cursor: pointer;
    outline: none;
  }
  button.cat-chip.opt { border: 1px solid transparent; }
  button.cat-chip.opt.active { box-shadow: 0 0 0 2px #3B82F6; }
  button.cat-chip.opt.selected { border-color: currentColor; font-weight: 600; }
  .check { font-size: 11px; font-weight: 700; margin-left: 2px; }

  .none-opt, .create-opt {
    display: flex;
    align-items: center;
    gap: 6px;
    width: 100%;
    text-align: left;
    padding: 7px 10px;
    border-radius: 6px;
    border: 1px solid transparent;
    background: transparent;
    color: var(--text-2);
    font-size: 13px;
  }
  .none-opt.selected { color: var(--text-1); font-weight: 600; }
  .none-opt.active, .create-opt.active { background: rgba(59, 130, 246, 0.12); border-color: rgba(59, 130, 246, 0.4); }
  .create-opt { color: var(--text-1); font-weight: 600; }
  .create-opt .plus { color: #3B82F6; font-size: 16px; line-height: 1; }
  .create-error { color: #DC2626; font-size: 12px; }
  .empty { color: var(--text-3); font-size: 13px; padding: 4px 2px; }
</style>
