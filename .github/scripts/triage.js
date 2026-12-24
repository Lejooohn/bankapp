// Labels a new issue with its area. The forms give it in the "Area" field; otherwise keywords decide, in English
// or French. When nothing matches, the issue is left for a person ("needs triage").
const AREAS = {
  'Import': { label: 'area: import', words: /\b(import|csv|ofx|bankperfect|statement|relev[ée])/i },
  'Transactions': { label: 'area: transactions', words: /\b(transaction|op[ée]ration|transfer|virement|reconcil|point(age|er))/i },
  'Budgets': { label: 'area: budgets', words: /\bbudgets?\b/i },
  'Rules and categories': { label: 'area: rules', words: /\b(rules?|r[èe]gles?|categor|cat[ée]gor)/i },
  'Scheduler': { label: 'area: scheduler', words: /\b(schedul|recurring|[ée]ch[ée]anc|r[ée]current)/i },
  'Statistics': { label: 'area: statistics', words: /\b(statisti|chart|graph|forecast|pr[ée]visionnel)/i },
  'Backups': { label: 'area: backups', words: /\b(backup|restore|sauvegarde|restaur)/i },
  'Security and sign-in': { label: 'area: security', words: /\b(log[- ]?in|sign[- ]?in|password|mot de passe|2fa|totp|two[- ]factor|connexion|banned?|banni)/i },
  'Installation': { label: 'area: installation', words: /\b(docker|compose|install|deploy|d[ée]ploi|upgrade|reverse proxy|synology|nas)\b/i },
  'Interface': { label: 'area: interface', words: /\b(display|affichage|theme|th[èe]me|dark mode|mobile|button|bouton|translat|traduc)/i },
};
const UNKNOWN = 'needs triage';

function labelsFor(title, body = '') {
  const picked = (body || '').match(/^### Area\s+(.+?)\s*$/m)?.[1];
  if (AREAS[picked]) return [AREAS[picked].label];
  // The title says what the issue is about; the body is read only when the title says nothing.
  for (const text of [title, body || '']) {
    const found = Object.values(AREAS).filter((a) => a.words.test(text)).map((a) => a.label);
    if (found.length) return found.slice(0, 2);
  }
  return [UNKNOWN];
}

module.exports = async ({ github, context }) => {
  const { title, body, number } = context.payload.issue;
  const labels = labelsFor(title, body);
  for (const name of labels) {
    try {
      await github.rest.issues.createLabel({ ...context.repo, name, color: name === UNKNOWN ? 'fbca04' : '1d76db' });
    } catch (err) {
      if (err.status !== 422) throw err; // 422: the label exists already
    }
  }
  await github.rest.issues.addLabels({ ...context.repo, issue_number: number, labels });
};
module.exports.labelsFor = labelsFor;
