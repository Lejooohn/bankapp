import { SvelteMap } from 'svelte/reactivity';
import { api } from '../lib/api.js';
import { CATEGORY_ICONS } from '../lib/category-icons.ts';

// One palette, fixed hex values: a category looks the same on every device.
// Chosen to stay apart from each other, in the light and the dark theme alike.
export const CATEGORY_PALETTE = [
  '#DC2626', // red
  '#EA580C', // orange
  '#D97706', // amber
  '#65A30D', // lime
  '#16A34A', // green
  '#0D9488', // teal
  '#0891B2', // cyan
  '#0EA5E9', // sky
  '#2563EB', // blue
  '#4F46E5', // indigo
  '#7C3AED', // violet
  '#C026D3', // fuchsia
  '#DB2777', // pink
  '#92400E', // brown
  '#64748B', // slate
];

// Colour and icon the user chose, by category name (loaded from the server).
// Reactive: a change repaints every badge.
const chosen = new SvelteMap();

export const ICON_NAMES = Object.keys(CATEGORY_ICONS);

// First guess of an icon from the name, so a category has a shape before anyone picks one.
const ICON_GUESSES = [
  ['house', /logement|loyer|copro|immobilier|maison|habitation|domicile/],
  ['shield-check', /assurance|mutuelle|prevoyance/],
  ['heart-pulse', /sante|medecin|docteur|hopital|dentiste|optique/],
  ['pill', /pharmacie|medicament/],
  ['landmark', /credit|pret|emprunt|banque|bancaire|frais bancaire/],
  ['piggy-bank', /epargne|placement|investissement|livret|per\b/],
  ['hand-coins', /salaire|revenu|prime|remboursement|allocation|caf\b/],
  ['percent', /impot|taxe|fiscal|tresor/],
  ['zap', /energie|electricite|edf|engie|gaz/],
  ['droplet', /eau\b|water/],
  ['wifi', /internet|box\b|fibre|telecom/],
  ['smartphone', /mobile|telephone|portable/],
  ['repeat', /abonnement|streaming|forfait/],
  ['shopping-cart', /course|supermarche|alimentation|courses|epicerie/],
  ['utensils', /restaurant|resto|repas|cantine|fast.?food/],
  ['coffee', /cafe|boulangerie|snack/],
  ['wine', /bar\b|alcool|boisson|sortie/],
  ['fuel', /carburant|essence|diesel/],
  ['car', /voiture|auto\b|parking|peage|garage|entretien auto/],
  ['train-front', /transport|train|sncf|metro|bus\b|navigo/],
  ['plane', /voyage|vacance|avion|hotel|sejour/],
  ['shopping-bag', /magasin|boutique|achat|shopping|amazon|en ligne/],
  ['shirt', /vetement|mode\b|habillement/],
  ['gift', /cadeau|don\b|anniversaire/],
  ['dumbbell', /sport|salle|fitness|gym|crossfit/],
  ['graduation-cap', /ecole|etude|scolaire|formation|universite|garde/],
  ['baby', /enfant|bebe|creche|nounou/],
  ['paw-print', /animaux|animal|chien|chat|veterinaire/],
  ['clapperboard', /cinema|film|spectacle|culture/],
  ['music', /musique|concert/],
  ['gamepad-2', /jeu|loisir|gaming/],
  ['book-open', /livre|lecture|presse/],
  ['scissors', /coiffeur|beaute|esthetique/],
  ['wrench', /bricolage|travaux|reparation|renovation|outil/],
  ['briefcase', /pro\b|travail|bureau|entreprise/],
  ['banknote', /retrait|especes|dab/],
  ['receipt', /facture|divers|autre/],
];

function plain(name) {
  return name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

export function guessCategoryIcon(name) {
  const n = plain(name);
  return ICON_GUESSES.find(([, re]) => /** @type {RegExp} */ (re).test(n))?.[0] ?? 'tag';
}

// The icon on screen: the chosen one, else a guess.
export function categoryIcon(name) {
  if (!name) return 'tag';
  return chosen.get(name)?.icon || guessCategoryIcon(name);
}


function hash(name) {
  let h = 2166136261;
  for (const ch of name.normalize('NFD').toLowerCase()) {
    h ^= ch.charCodeAt(0);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

// Without a chosen colour, the name decides: stable, and the same on every device.
export function defaultCategoryColor(name) {
  return CATEGORY_PALETTE[hash(name) % CATEGORY_PALETTE.length];
}

export function categoryColor(name) {
  if (!name) return null;
  return chosen.get(name)?.color || defaultCategoryColor(name);
}

// For a new category: the palette colour the fewest existing categories wear, so it stands out.
export function freshCategoryColor(existingNames) {
  const used = new Map(CATEGORY_PALETTE.map(c => [c, 0]));
  for (const n of existingNames) {
    const c = categoryColor(n);
    if (used.has(c)) used.set(c, used.get(c) + 1);
  }
  return [...used.entries()].sort((a, b) => a[1] - b[1])[0][0];
}

export function setCategoryColors(map) {
  chosen.clear();
  for (const [name, look] of Object.entries(map || {})) chosen.set(name, look);
}

// Remember what the server now holds for a category; a field left out keeps its value.
export function rememberCategoryLook(name, look) {
  chosen.set(name, { ...(chosen.get(name) || {}), ...look });
}

export function forgetCategory(name) {
  chosen.delete(name);
}

export function rememberCategoryColor(name, color) {
  rememberCategoryLook(name, { color });
}

export async function loadCategoryColors() {
  try {
    setCategoryColors(await api.get('/api/category-colors'));
  } catch (e) {
    console.error('Failed to load category colors:', e);
  }
}


export function catStyle(name) {
  return tint(categoryColor(name));
}

export function tint(solid) {
  if (!solid) return '';
  // Tinted with the category color and pulled towards the text color: readable in both themes
  return `background: color-mix(in srgb, ${solid} 15%, transparent); border: 1px solid transparent; color: color-mix(in oklab, ${solid} var(--label-mix), var(--text-1));`;
}

// Quiet variant for dense lists: a status dot in the category color next to plain text.
export function catDotStyle(name) {
  const solid = categoryColor(name);
  return solid ? `--dot: ${solid};` : '';
}
