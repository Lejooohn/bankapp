// Zod request schemas shared across route modules. Validation stays in the route handlers.

import { z } from 'zod';
import { DATE_ORDERS } from './import-mapped.js';
import { BACKUP_CATEGORIES, MANUAL_FILENAME_RE } from '../services/backup-files.js';
import { ipAddressSchema } from '@bankapp/shared';

// Lengths follow the columns: past them PostgreSQL would answer with a server error.
const MONEY_MAX = 999_999_999_999; // NUMERIC(15,2)
const money = () => z.number().min(-MONEY_MAX).max(MONEY_MAX);
const day = (message = 'Format de date invalide') => z.iso.date(message);
const username = z.string().min(3, 'Username doit contenir au moins 3 caractères').max(50)
  .regex(/^[^\p{Cc}]*$/u, 'Caractère non autorisé');
// What a sign-in accepts, wide enough for any password set before the policy had a maximum.
const passwordInput = z.string().min(1, 'Mot de passe requis').max(1024);

// Query of the operation list: `since` returns every operation from that day on, whatever the page size.
export const transactionListQuerySchema = z.object({
  since: z.iso.date('Format de date invalide').optional(),
});

const columnSchema = z.number().int().min(0).max(199);
const csvMappingSchema = z.object({
  date: columnSchema,
  tiers: columnSchema,
  details: columnSchema.nullable().default(null),
  category: columnSchema.nullable().default(null),
  amount: columnSchema.nullable().default(null),
  debit: columnSchema.nullable().default(null),
  credit: columnSchema.nullable().default(null),
  date_order: z.enum(DATE_ORDERS),
}).refine(m => (m.amount !== null) !== (m.debit !== null && m.credit !== null), {
  message: 'Choisissez une colonne montant, ou une colonne débit et une colonne crédit',
});

// Statement import: the content of the file (OFX or CSV), read by services/import-read.ts.
export const importCsvSchema = z.object({
  csv: z.string('CSV requis').min(1, 'CSV requis'),
  filename: z.string().max(1000).optional(),
  format: z.enum(['bankperfect', 'csv']).optional(),               // default: recognized from the content
  mapping: csvMappingSchema.optional(),                            // columns of a CSV, default: the saved ones
  ofx_account: z.string().regex(/^[0-9a-f]{64}$/).optional(),      // which account of an OFX file
  preview: z.boolean().default(false),                              // compare only, write nothing
  include_lines: z.array(z.number().int()).max(100_000).default([]), // import them although they look known
  exclude_lines: z.array(z.number().int()).max(100_000).default([]), // leave them out although they are new
});

// Path of an import to undo.
export const importIdSchema = z.uuid();

// Level of a full dump. Optional for names that only exist in one place (older clients).
export const backupCategorySchema = z.enum(BACKUP_CATEGORIES).optional();

// Manual backups to delete: the file names the user saw, so a backup made since is never included.
export const deleteManualBackupsSchema = z.object({
  filenames: z.array(z.string().regex(MANUAL_FILENAME_RE, 'Nom de fichier de sauvegarde invalide')).min(1).max(1000),
});

// Auth routes (public, no user context required)
export const loginSchema = z.object({
  username: z.string().min(1, 'Username requis').max(50),
  password: passwordInput,
});

export const verifyPasswordSchema = loginSchema;

// Password policy aligned with PCI DSS v4.0 requirement 8.3.6:
// minimum 12 characters, containing both alphabetic and numeric characters.
export const passwordSchema = z.string()
  .min(12, 'Mot de passe doit contenir au moins 12 caractères')
  .regex(/[a-z]/, 'Doit contenir au moins une minuscule')
  .regex(/[A-Z]/, 'Doit contenir au moins une majuscule')
  .regex(/[0-9]/, 'Doit contenir au moins un chiffre')
  .max(128, 'Mot de passe trop long (128 caractères au maximum)');

export const changePasswordSchema = z.object({
  current_password: passwordInput,
  new_password: passwordSchema,
});

export const registerSchema = z.object({
  username,
  password: passwordSchema,
  email: z.string().email('Email invalide').max(100).optional(),
});

export const themeScheduleSchema = z.object({
  enabled: z.boolean(),
  darkHours: z.array(z.boolean()).length(24),
});

export const adminUsernameSchema = z.object({ username });

export const adminPasswordSchema = z.object({
  password: passwordSchema,
});

// ── Helpers ───────────────────────────────────────────────────────────────────

// ── Validation schemas ────────────────────────────────────────────────────────

export const accountSchema = z.object({
  name: z.string().min(1, 'Le nom est requis').max(100),
  bank_name: z.string().max(100).nullable().optional(),
  balance: money().optional().default(0),
  account_type: z.enum(['checking', 'savings', 'investment']).optional().default('checking'),
});

export const transactionSchema = z.object({
  date: day(),
  tiers: z.string().min(1).max(255).default('Autre'),
  details: z.string().max(10_000).nullable().optional(),
  amount: money(),
  category: z.string().max(100).nullable().optional(),
  transaction_type: z.string().max(50).nullable().optional(),
  is_reconciled: z.boolean().optional().default(false),
});

export const ruleSchema = z.object({
  tiers_pattern: z.string().max(255).optional().nullable(),
  details_pattern: z.string().max(255).nullable().optional(),
  category: z.string().min(1, 'La catégorie est requise').max(100),
}).refine(
  (data) => (data.tiers_pattern && data.tiers_pattern.trim().length > 0) || (data.details_pattern && data.details_pattern.trim().length > 0),
  { message: 'Au moins le tiers ou les détails doivent être remplis', path: ['tiers_pattern'] }
);

// Patterns added to an existing rule.
export const addPatternsSchema = z.object({
  tiers: z.string().max(255).nullable().optional(),
  details: z.string().max(255).nullable().optional(),
}).refine(d => !!d.tiers || !!d.details, { message: 'Au moins un pattern est requis' });

export const patchRuleSchema = z.object({
  tiers_pattern: z.string().max(255).nullable().optional(),
  details_pattern: z.string().max(255).nullable().optional(),
  category: z.string().min(1).max(100).optional(),
}).refine(
  (data) => {
    const hasTiers = data.tiers_pattern && data.tiers_pattern.trim().length > 0;
    const hasDetails = data.details_pattern && data.details_pattern.trim().length > 0;
    return hasTiers || hasDetails;
  },
  { message: 'Au moins le tiers ou les détails doivent être remplis', path: ['tiers_pattern'] }
);

export const transferSchema = z.object({
  date: day(),
  amount: money().positive('Le montant doit être positif'),
  tiers: z.string().min(1, 'Descriptif requis').max(255).default('Transfert'),
  details: z.string().max(10_000).nullable().optional(),
  target_account_id: z.string().uuid('ID compte cible invalide'),
  category: z.string().max(100).nullable().optional(),
  transaction_type: z.string().max(50).default('Virement émis'),
});

export const patchTransactionSchema = z.object({
  date: day().optional(),
  tiers: z.string().min(1).max(255).optional(),
  details: z.string().max(10_000).nullable().optional(),
  amount: money().optional(),
  category: z.string().max(100).nullable().optional(),
  transaction_type: z.string().max(50).nullable().optional(),
  is_reconciled: z.boolean().optional(),
});

export const scheduleSchema = z.object({
  description: z.string().min(1, 'Description requise').max(255),
  amount: money().positive('Montant doit être positif'),
  transaction_type: z.string().min(1, 'Type requis').max(50),
  category: z.string().max(100).nullable().optional(),
  details: z.string().max(10_000).nullable().optional(),
  frequency: z.enum(['MONTHLY', 'QUARTERLY', 'BIANNUAL', 'ANNUAL']),
  start_date: day('Format date invalide'),
  end_date: day('Format date invalide').nullable().optional(),
  max_occurrences: z.number().int().positive().max(10_000).nullable().optional(),
  day_of_month: z.number().int().min(1).max(31).default(1),
  skip_weekends: z.boolean().default(true),
  target_account_id: z.string().uuid().nullable().optional(),
});

// Partial update: an absent field is kept as stored, an explicit null clears a nullable field.
// No defaults here, a default would overwrite the stored value.
export const patchScheduleSchema = z.object({
  description: z.string().min(1, 'Description requise').max(255).optional(),
  amount: money().positive('Montant doit être positif').optional(),
  transaction_type: z.string().min(1, 'Type requis').max(50).optional(),
  category: z.string().max(100).nullable().optional(),
  details: z.string().max(10_000).nullable().optional(),
  frequency: z.enum(['MONTHLY', 'QUARTERLY', 'BIANNUAL', 'ANNUAL']).optional(),
  start_date: day('Format date invalide').optional(),
  end_date: day('Format date invalide').nullable().optional(),
  day_of_month: z.number().int().min(1, 'Le jour du mois doit être un entier entre 1 et 31').max(31, 'Le jour du mois doit être un entier entre 1 et 31').optional(),
  skip_weekends: z.boolean().optional(),
  target_account_id: z.string().uuid().nullable().optional(),
  is_active: z.boolean().optional(),
});

// Second factor (TOTP or recovery code). The code is normalised by the handler.
export const mfaVerifySchema = z.object({
  mfa_token: z.string().min(1).max(200),
  code: z.string().min(1).max(32),
  remember: z.boolean().optional().default(false),
});

export const mfaCodeSchema = z.object({
  code: z.string().min(1).max(32),
});

// Enrolment and confirmation re-check the password: a session token alone must not be able to
// install a second factor on the account.
export const mfaSetupSchema = z.object({
  password: passwordInput,
  code: z.string().min(1).max(32).optional(),
});

export const mfaDisableSchema = z.object({
  password: passwordInput,
  code: z.string().min(1).max(32),
});

// Categories: name, optional colour (#RRGGBB), rename.
const categoryColorField = z.string().regex(/^#[0-9A-Fa-f]{6}$/, 'Couleur invalide');
const categoryIconField = z.string().regex(/^[a-z0-9-]{1,40}$/, 'Icône invalide');
export const createCategorySchema = z.object({
  name: z.string().trim().min(1, 'Le nom est requis').max(100),
  color: categoryColorField.optional(),
  icon: categoryIconField.optional(),
});
export const updateCategorySchema = z.object({
  newName: z.string().trim().min(1, 'Le nouveau nom est requis').max(100).optional(),
  color: categoryColorField.nullable().optional(),
  icon: categoryIconField.nullable().optional(),
}).refine(v => v.newName !== undefined || v.color !== undefined || v.icon !== undefined, { message: 'Rien à modifier' });
export const categorySuggestQuerySchema = z.object({
  tiers: z.string().trim().min(2).max(255),
});

// ── Request bodies and queries of the account, bulk-operation and export routes ──────────────────────────

// Empty strings are kept as "not given", as the handlers always did (name || null).
export const patchAccountSchema = z.object({
  name: z.string().max(100).optional(),
  bank_name: z.string().max(100).nullable().optional(),
  description: z.string().max(2000).nullable().optional(),
});

export const reorderAccountSchema = z.object({ direction: z.enum(['up', 'down']) });

const isoDate = z.iso.date('Format de date invalide');

export const deleteRangeSchema = z.object({ start: isoDate, end: isoDate });

// Operation ids of a bulk action: the ids the user selected (an account can hold several thousand operations).
export const transactionIdsSchema = z.object({
  ids: z.array(z.string().uuid('Identifiant invalide')).min(1).max(20000),
});

export const categorizeBulkSchema = transactionIdsSchema.extend({
  category: z.string().max(100).nullable().optional(),
});

// The export modal sends empty strings for filters that are not set.
const optionalDate = z.union([isoDate, z.literal('')]).optional();
export const exportQuerySchema = z.object({
  format: z.enum(['csv', 'pdf']),
  from: optionalDate,
  to: optionalDate,
  category: z.string().max(255).optional(),
  search: z.string().max(255).optional(),
  excludeText: z.enum(['true', 'false']).optional(),
  type: z.string().max(255).optional(),
});

export const accessLogQuerySchema = z.object({
  q: z.string().max(200).optional(),
  errors: z.enum(['1']).optional(),
  limit: z.coerce.number().int().min(1).max(2000).default(500),
});

export const banIpSchema = z.object({ ip: ipAddressSchema, hours: z.number().int().min(1).max(720) });

export const applyRulesSchema = z.object({
  excludeIds: z.array(z.string().uuid('Identifiant invalide')).max(20000).optional(),
  excludeRuleIds: z.array(z.string().uuid('Identifiant invalide')).max(1000).optional(),
});

// Query of the search route. A repeated parameter arrives as a list: refused here rather than failing later.
const text = z.string().max(255).optional();
export const searchQuerySchema = z.object({
  q: text, mode: text, category: text, min: text, max: text, amountOp: text, amountVal: text,
  reconciled: text, excludeText: text, limit: text, offset: text,
  startDate: z.union([z.iso.date('Format de date invalide'), z.literal('')]).optional(),
  endDate: z.union([z.iso.date('Format de date invalide'), z.literal('')]).optional(),
});

// Month a schedule run or simulation is asked for.
export const monthQuerySchema = z.object({
  month: z.coerce.number().int().min(1).max(12).optional(),
  year: z.coerce.number().int().min(2000).max(2100).optional(),
});
