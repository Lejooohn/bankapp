<script lang="ts">
  import { fromAction } from 'svelte/attachments';
  import { escape } from '../lib/escape.ts';
  import { SvelteSet } from 'svelte/reactivity';
  import { self, stopPropagation } from '../lib/events';
  import { onMount } from 'svelte';
  import { lang, t } from '../lib/i18n.ts';
  import { api } from '../lib/api.js';
  import { toast } from '../lib/toast.ts';
  import CategoryChip from './CategoryChip.svelte';
  import Icon from './Icon.svelte';
  import NoUpdatesModal from './NoUpdatesModal.svelte';

  // knownCategories: names that exist in the account; null while unknown, so nothing is flagged by mistake.
  let { account, preview = [], knownCategories = null, onapplied, oncancel }: { account: any; preview?: any[]; knownCategories?: string[] | null; onapplied?: (payload?: any) => void; oncancel?: (payload?: any) => void } = $props();

  type View = 'all' | 'new' | 'replace';
  let view = $state<View>('all');
  let details = $state<any[]>([]);
  let loading = $state(true);
  let isApplying = $state(false);
  let error = $state('');
  let showNoUpdatesModal = $state(false);
  // Svelte only sees changes made to its own Set, not to the built-in one.
  const open = new SvelteSet<string>();
  // Operations the user unchecked. One operation matched by two rules is one box, checked or not in both.
  const excluded = new SvelteSet<string>();

  onMount(async () => {
    if (!preview.some((r) => r.count > 0)) {
      loading = false;
      showNoUpdatesModal = preview.length > 0;
      return;
    }
    try {
      details = await api.get(`/api/accounts/${account.id}/apply-rules-conflicts`);
    } catch (e) {
      console.error(e);
      error = e.message || $t('Erreur de connexion');
    }
    loading = false;
  });

  const patterns = (p: string | null) => (p ? p.split('|').filter(Boolean) : []);
  const isMissing = (category: string) => knownCategories !== null && !knownCategories.includes(category);

  let rules = $derived(
    preview
      .filter((r) => r.count > 0)
      .map((rule) => {
        const found = details.find((d) => d.id === rule.id);
        const fresh = found?.matches ?? [];
        const replaced = found?.conflicts ?? [];
        // The lists stop at 100 per kind: the rest is applied without being shown.
        return { ...rule, fresh, replaced, all: [...fresh, ...replaced], unlisted: Math.max(rule.count - fresh.length - replaced.length, 0) };
      }),
  );
  const shown = (rule: any, v: View) => (v === 'new' ? rule.fresh : v === 'replace' ? rule.replaced : rule.all);
  let visible = $derived(rules.filter((r) => view === 'all' || shown(r, view).length > 0));

  const ids = (list: any[]) => new Set<string>(list.map((tx) => tx.id));
  let counts = $derived({
    all: ids(rules.flatMap((r) => r.all)).size,
    new: ids(rules.flatMap((r) => r.fresh)).size,
    replace: ids(rules.flatMap((r) => r.replaced)).size,
  });
  // A rule with every listed operation unchecked is left out as a whole, unlisted ones included.
  const isOff = (rule: any) => rule.all.length > 0 && rule.all.every((tx) => excluded.has(tx.id));
  let selected = $derived(
    [...ids(rules.flatMap((r) => r.all))].filter((id) => !excluded.has(id)).length +
      rules.reduce((sum, r) => sum + (isOff(r) ? 0 : r.unlisted), 0),
  );
  let missingCount = $derived(rules.filter((r) => isMissing(r.category)).length);

  function setView(next: View) {
    view = next;
    open.clear();
    // A filtered view is there to be read: its rules come open.
    if (next !== 'all') for (const rule of rules) open.add(rule.id);
  }

  function toggleOpen(id: string) {
    if (!open.delete(id)) open.add(id);
  }

  function setChecked(list: any[], checked: boolean) {
    for (const tx of list) {
      if (checked) excluded.delete(tx.id);
      else excluded.add(tx.id);
    }
  }

  const checkedCount = (list: any[]) => list.filter((tx) => !excluded.has(tx.id)).length;
  let visibleOps = $derived(visible.flatMap((r) => shown(r, view)));
  let allVisibleChecked = $derived(checkedCount(visibleOps) === visibleOps.length);
  let allOpen = $derived(visible.every((r) => open.has(r.id)));

  function toggleAllOpen() {
    const close = allOpen;
    for (const rule of visible) {
      if (close) open.delete(rule.id);
      else open.add(rule.id);
    }
  }

  async function apply() {
    isApplying = true;
    error = '';
    try {
      const excludeRuleIds = rules.filter(isOff).map((r) => r.id);
      const { updated } = await api.post(`/api/accounts/${account.id}/apply-rules`, {
        excludeIds: excluded.size > 0 ? [...excluded] : undefined,
        excludeRuleIds: excludeRuleIds.length > 0 ? excludeRuleIds : undefined,
      });
      if (updated === 0) showNoUpdatesModal = true;
      else {
        toast($t('Règles appliquées'));
        onapplied?.({ updated });
      }
    } catch (e) {
      console.error(e);
      error = e.message || $t('Erreur de connexion');
    } finally {
      isApplying = false;
    }
  }

  function handleNoUpdatesClose() {
    showNoUpdatesModal = false;
    oncancel?.();
  }

  function handleOverlayClick() {
    if (window.getSelection().toString() === '') oncancel?.();
  }

  let locale = $derived($lang === 'fr' ? 'fr-FR' : 'en-US');
  const money = (amount: number | string) => new Intl.NumberFormat(locale, { style: 'currency', currency: 'EUR' }).format(Number(amount));
  const day = (date: string) => new Date(`${String(date).slice(0, 10)}T12:00:00`).toLocaleDateString(locale, { day: 'numeric', month: 'short', year: 'numeric' });
  const operations = (n: number) => `${n} ${n > 1 ? $t('opérations') : $t('opération')}`;
</script>

<div class="modal-overlay" onclick={self(handleOverlayClick)} {@attach fromAction(escape, () => handleOverlayClick)} role="presentation">
  <div class="modal-box apply-box" onclick={stopPropagation()} onkeydown={stopPropagation()} role="dialog" aria-modal="true" aria-labelledby="apply-title" tabindex="-1">
    <header class="head">
      <div>
        <h2 id="apply-title">{$t('Appliquer les règles')}</h2>
        <p class="sub">{$t('Vérifiez les changements, puis décochez ceux que vous ne voulez pas.')}</p>
      </div>
      <button class="btn-icon" onclick={() => oncancel?.()} aria-label={$t('Fermer')} title={$t('Fermer')}><Icon name="x" /></button>
    </header>

    {#if !loading && rules.length > 0}
      <div class="tabs" role="group" aria-label={$t('Filtrer')}>
        {#each [['all', $t('Toutes'), counts.all], ['new', $t('Sans catégorie'), counts.new], ['replace', $t('Remplacements'), counts.replace]] as [key, label, count] (key)}
          <button class={['tab', { active: view === key, warn: key === 'replace' && Number(count) > 0 }]} aria-pressed={view === key} onclick={() => setView(key as View)}>
            <span class="tab-count">{count}</span>
            <span>{label}</span>
          </button>
        {/each}
      </div>
      <div class="tools">
        <button class="link" onclick={() => setChecked(visibleOps, !allVisibleChecked)}>{allVisibleChecked ? $t('Tout décocher') : $t('Tout cocher')}</button>
        <button class="link" onclick={toggleAllOpen}>{allOpen ? $t('Tout replier') : $t('Tout déplier')}</button>
      </div>
    {/if}

    <div class="body">
      {#if error}<div class="error-banner" role="alert">{error}</div>{/if}
      {#if view === 'replace' && counts.replace > 0}
        <p class="notice">{$t('Ces opérations ont déjà une catégorie : une case cochée la remplace.')}</p>
      {/if}
      {#if missingCount > 0}
        <p class="notice danger">{$t('Des règles visent une catégorie qui n’existe pas : les appliquer la créera.')}</p>
      {/if}

      {#if loading}
        <div class="state-loading"><span class="spinner"></span></div>
      {:else if preview.length === 0}
        <div class="state-empty">{$t('Aucune règle configurée.')}</div>
      {:else if visible.length === 0}
        <div class="state-empty">{$t('Aucune opération dans cette vue.')}</div>
      {:else}
        {#each visible as rule (rule.id)}
          {const list = $derived(shown(rule, view))}
          {const on = $derived(checkedCount(list))}
          {const expanded = $derived(open.has(rule.id))}
          <section class={['rule', { expanded, off: on === 0 && list.length > 0 }]}>
            <div class="rule-head">
              <input
                type="checkbox"
                checked={on === list.length}
                indeterminate={on > 0 && on < list.length}
                onchange={() => setChecked(list, on !== list.length)}
                aria-label={`${$t('Appliquer')} : ${rule.category}`}
              />
              <button class="rule-toggle" aria-expanded={expanded} onclick={() => toggleOpen(rule.id)}>
                <span class="rule-text">
                  <span class="rule-title">
                    <CategoryChip name={rule.category} variant="chip" />
                    {#if isMissing(rule.category)}<span class="badge danger">{$t('Catégorie inexistante')}</span>{/if}
                  </span>
                  <span class="rule-when">
                    {#if patterns(rule.tiers_pattern).length}{$t('Tiers')} : <b>{patterns(rule.tiers_pattern).join(', ')}</b>{/if}
                    {#if patterns(rule.details_pattern).length}
                      {#if patterns(rule.tiers_pattern).length}{' · '}{/if}{$t('Détails')} : <b>{patterns(rule.details_pattern).join(', ')}</b>
                    {/if}
                  </span>
                </span>
                <span class="rule-counts">
                  <span class="badge">{on}/{operations(list.length + rule.unlisted)}</span>
                  {#if view === 'all' && rule.replaced.length > 0}
                    <span class="badge warn">{rule.replaced.length} {rule.replaced.length > 1 ? $t('remplacements') : $t('remplacement')}</span>
                  {/if}
                </span>
                <span class="chevron" aria-hidden="true">›</span>
              </button>
            </div>

            {#if expanded}
              <ul class="ops">
                {#each list as tx (tx.id)}
                  <li>
                    <label class={['op', { off: excluded.has(tx.id) }]}>
                      <input type="checkbox" checked={!excluded.has(tx.id)} onchange={(e) => setChecked([tx], e.currentTarget.checked)} />
                      <span class="op-date">{day(tx.date)}</span>
                      <span class="op-main">
                        <span class="op-tiers">{tx.tiers}</span>
                        {#if tx.details}<span class="op-details">{tx.details}</span>{/if}
                        {#if tx.category}
                          <span class="op-change">
                            <span class={['old', { kept: excluded.has(tx.id) }]}>{tx.category}</span>
                            <span aria-hidden="true">→</span>
                            <span class="new">{rule.category}</span>
                          </span>
                        {/if}
                      </span>
                      <span class={['op-amount', { pos: Number(tx.amount) > 0 }]}>{money(tx.amount)}</span>
                    </label>
                  </li>
                {/each}
              </ul>
              {#if rule.unlisted > 0}
                <p class="unlisted">{$t('Et {n} autres opérations, non listées. Décochez toute la règle pour les écarter.').replace('{n}', String(rule.unlisted))}</p>
              {/if}
            {/if}
          </section>
        {/each}
      {/if}
    </div>

    <footer class="foot">
      <span class="total" aria-live="polite">{operations(selected)} {selected > 1 ? $t('sélectionnées') : $t('sélectionnée')}</span>
      <button class="btn btn-ghost" onclick={() => oncancel?.()}>{$t('Annuler')}</button>
      <button class="btn btn-primary" onclick={apply} disabled={isApplying || loading || selected === 0 || (rules.length > 0 && details.length === 0)}>
        {#if isApplying}<span class="spinner"></span>{/if}
        {isApplying ? $t('Application…') : $t('Appliquer')}
      </button>
    </footer>
  </div>
</div>

{#if showNoUpdatesModal}
  <NoUpdatesModal onClose={handleNoUpdatesClose} />
{/if}

<style>
  .modal-overlay { z-index: 200; }
  .apply-box { width: min(760px, calc(100vw - 24px)); max-height: 90vh; padding: 0; display: flex; flex-direction: column; overflow: hidden; }
  .head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; padding: 20px 24px 12px; }
  h2 { font-size: 18px; font-weight: 500; color: var(--text-1); }
  .sub { margin-top: 4px; font-size: 13px; color: var(--text-2); }

  .tabs { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; padding: 0 24px; }
  .tab {
    display: flex; flex-direction: column; align-items: flex-start; gap: 2px;
    padding: 8px 12px; text-align: left; cursor: pointer; font-family: var(--font-ui); font-size: 13px; color: var(--text-2);
    background: transparent; border: 1px solid var(--border); border-radius: 10px;
    transition: background-color 150ms var(--ease), border-color 150ms var(--ease);
  }
  .tab:hover { background: var(--card-hover); }
  .tab.active { background: var(--cobalt-light); border-color: var(--cobalt); color: var(--text-1); }
  .tab-count { font-size: 22px; font-weight: 500; line-height: 28px; color: var(--text-1); }
  .tab.warn .tab-count { color: var(--warn-text); }

  .tools { display: flex; justify-content: space-between; padding: 12px 24px 8px; border-bottom: 1px solid var(--border); }
  .link { background: none; border: none; cursor: pointer; font-family: var(--font-ui); font-size: 13px; font-weight: 500; color: var(--cobalt); }
  .link:hover { text-decoration: underline; }

  .body { flex: 1; min-height: 160px; overflow-y: auto; padding: 12px 24px; background: var(--surface); }
  .notice { margin-bottom: 10px; padding: 8px 12px; font-size: 13px; border-radius: 8px; border: 1px solid var(--warn-border); background: var(--warn-bg); color: var(--warn-text); }
  .notice.danger { border-color: var(--danger-border); background: var(--danger-bg); color: var(--danger-text); }

  .rule { margin-bottom: 8px; background: var(--card); border: 1px solid var(--border); border-radius: 10px; overflow: hidden; }
  .rule.off .rule-text { opacity: 0.55; }
  .rule-head { display: flex; align-items: center; gap: 12px; padding-left: 14px; }
  input[type='checkbox'] { flex-shrink: 0; width: 16px; height: 16px; cursor: pointer; }
  .rule-toggle {
    flex: 1; min-width: 0; display: flex; align-items: center; gap: 12px; padding: 12px 14px 12px 0;
    background: none; border: none; cursor: pointer; text-align: left; font-family: var(--font-ui); color: var(--text-1);
  }
  .rule-toggle:hover .chevron { color: var(--text-1); }
  .rule-text { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 6px; }
  .rule-title { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; }
  .rule-when { font-size: 12.5px; color: var(--text-3); overflow-wrap: anywhere; }
  .rule-when b { font-weight: 500; color: var(--text-2); }
  .rule-counts { display: flex; flex-direction: column; align-items: flex-end; gap: 4px; }
  .badge { padding: 1px 8px; font-size: 12px; white-space: nowrap; border-radius: 999px; background: var(--chip-neutral-bg); color: var(--text-2); }
  .badge.warn { background: var(--warn-bg); color: var(--warn-text); }
  .badge.danger { background: var(--danger-bg); color: var(--danger-text); }
  .chevron { font-size: 20px; line-height: 1; color: var(--text-3); transition: transform 180ms var(--ease); }
  .expanded .chevron { transform: rotate(90deg); }

  .ops { list-style: none; border-top: 1px solid var(--border); animation: drop-in 200ms var(--ease) backwards; }
  .op { display: flex; align-items: center; gap: 12px; padding: 10px 14px; cursor: pointer; border-bottom: 1px solid var(--border); }
  .ops li:last-child .op { border-bottom: none; }
  .op:hover { background: var(--card-hover); }
  .op.off .op-date, .op.off .op-tiers, .op.off .op-details, .op.off .op-amount, .op.off .new { opacity: 0.45; }
  .op-date { width: 88px; flex-shrink: 0; font-family: var(--font-mono); font-size: 12px; color: var(--text-3); }
  .op-main { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
  .op-tiers { font-size: 14px; font-weight: 500; color: var(--text-1); overflow-wrap: anywhere; }
  .op-details { font-size: 12px; color: var(--text-3); overflow-wrap: anywhere; }
  .op-change { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-top: 2px; font-size: 12px; color: var(--text-3); }
  .old { text-decoration: line-through; }
  .old.kept { text-decoration: none; font-weight: 500; color: var(--text-1); }
  .new { font-weight: 500; color: var(--text-1); }
  .op-amount { flex-shrink: 0; font-family: var(--font-mono); font-size: 13.5px; font-weight: 500; color: var(--debit); }
  .op-amount.pos { color: var(--credit); }
  .unlisted { padding: 8px 14px; font-size: 12.5px; color: var(--text-3); border-top: 1px solid var(--border); }

  .foot { display: flex; align-items: center; gap: 8px; padding: 14px 24px; border-top: 1px solid var(--border); }
  .total { margin-right: auto; font-size: 13px; color: var(--text-2); }

  @media (max-width: 600px) {
    .op-date { display: none; }
    .foot { flex-wrap: wrap; }
    .total { width: 100%; }
  }
</style>
