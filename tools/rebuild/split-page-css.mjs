import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import postcss from 'postcss';

const groups = ['common', 'activity-list', 'activity', 'music', 'people', 'account', 'admin', 'polls', 'search', 'inbox', 'information', 'legacy', 'ui-kit', 'workspace'];
const shell = /^(?:account-(?:wrap|menu|summary)|top-account|sidebar-account)$/;
function classGroup(name) {
  if (/^(?:header(?:-tools)?|intro|preview|page-toolbar|event-card|event-meta|event-bottom|pill|entry-list|save-message|leave-prompt|activity-detail-grid|inline-alert|spin|top-account|account-wrap|account-summary|more-wrap|popover|mobile-search-button|main-content)$/.test(name)) return 'legacy';
  if (shell.test(name) || ['search-input', 'activity-workspace-base', 'advanced-toggle'].includes(name)) return null;
  if (/^(?:disclosure(?:-|$)|auth-panel|account-field|yj-dialog|music-level-dialog|modal(?:-|$)|table-scroll|table-user|data-table|copy-value|linked-tools|inline-definitions)/.test(name)) return 'workspace';
  if (/^(?:search-|global-result|global-groups)/.test(name)) return 'search';
  if (/^(?:inbox-|notification-|todo-)/.test(name) && !/^(?:inbox-button|unread-count)$/.test(name)) return 'inbox';
  if (/^(?:information-|guide(?:-|$)|contact-|policy$)/.test(name)) return 'information';
  if (/^legacy-/.test(name)) return 'legacy';
  if (/^ui-kit-/.test(name)) return 'ui-kit';
  if (/^(?:editor-|form-(?:grid|layout|fields|section|choice|actions|card|row|span|inline|wide)|paired-fields|span-2|money-input|draft-|review-|sync-preview|save-state|sticky-save-bar|mobile-summary|allocation-|adopt-|advanced-toggle|command-reference|delivery-|qq-message)/.test(name)) return 'workspace';
  if (/^(?:sort-rules|trial-|fee-|finance-|my-bill|history-(?:list|entry)|self-signup|attendee-music|quick-add|selected-user|participant|side-definitions)/.test(name)) return 'activity';
  if (/^(?:activity-overview$|activity-capacity|formation-pending|formation-ready|my-registration)/.test(name)) return 'activity-list';
  if (/^(?:domain-|full-composition|bubble-|selected-list|mobile-selection-save|my-term|library(?:-|$)|discovery-header|catalog-|remove-selection)/.test(name)) return 'music';
  if (/^(?:match(?:-|$)|recommend(?:-|$)|recommendations-|more-matches|partner-)/.test(name)) return 'people';
  if (/^(?:time-poll|my-vote)/.test(name)) return 'polls';
  if (/^(?:auth-|danger-zone|wallpaper-(?:list|preview)|appearance-form)/.test(name)) return 'account';
  if (/^(?:activity-(?:list|row|browse|filter|search|date|main|title-line|meta|card|progress|status|numbers|count)|overview-stats|category-filter|list-page)/.test(name)) return 'activity-list';
  if (/^(?:activity-|event-facts|detail-(?:layout|primary|aside|back)|participant-|roster-|room-|ledger-|attendance-|settlement-|bill-|registration-|signup-|conditions-|formation-|lifecycle-|delegation-|invitation-|claim-|companion-)/.test(name)) return 'activity';
  if (/^(?:music-|term-|my-music|profile-|selection-|picks|pick-|common-terms|share-|matching-|ranking-|trend-|circle-|shout-|tag-cloud|entry-)/.test(name)) return 'music';
  if (/^(?:people-|person-|compare-|partners-)/.test(name)) return 'people';
  if (/^(?:me-|account-|settings-|device-|privacy-|payment-)/.test(name)) return 'account';
  if (/^(?:admin-|backup-|monitor-|bot-|directory-)/.test(name)) return 'admin';
  if (/^(?:poll-|vote-)/.test(name)) return 'polls';
  return null;
}

/** A mixed or generic selector remains shared. Page ownership requires every
 * selector to have an unambiguous page anchor; no rule or state is discarded. */
function outerSelector(selector) {
  // A class inside :is/:where/:not/:has is not a required page anchor.
  // Scoped wrappers are harmless; an outer page class still owns its states.
  let output = '', depth = 0, quote = null;
  for (let i = 0; i < selector.length; i++) {
    const char = selector[i];
    if (depth) {
      if (quote) { if (char === quote && selector[i - 1] !== '\\') quote = null; }
      else if (char === '"' || char === "'") quote = char;
      else if (char === '(') depth++;
      else if (char === ')') depth--;
      continue;
    }
    const match = selector.slice(i).match(/^:[\w-]+\(/);
    if (match) { depth = 1; i += match[0].length - 1; continue; }
    output += char;
  }
  return output;
}
export function ruleGroup(rule) {
  if (rule.selectors.some(selector => /\.(?:list-toolbar|poll-period-filter)(?![\w-])/.test(selector))) return 'common';
  const families = rule.selectors.map(selector => new Set([...outerSelector(selector).matchAll(/\.([\w-]+)/g)].map(match => classGroup(match[1])).filter(Boolean)));
  // Every alternative of these positive form/dialog anchors requires a lazy
  // workspace. Negative predicates and general field/control groups stay shared.
  if (families.every(family => family.size === 0) && rule.selectors.every(selector => !selector.includes(':not(') && [...selector.matchAll(/:is\(([^()]*)\)/g)].some(match =>
    match[1].split(',').every(branch => {
      const names = [...branch.matchAll(/\.([\w-]+)/g)].map(match => match[1]);
      return names.length && names.every(name => classGroup(name) === 'workspace') && names.some(name => /^(?:form-|yj-dialog|draft-confirm-dialog|music-level-dialog)/.test(name));
    })))) return 'workspace';
  for (const family of families) if (family.size > 1) family.delete('workspace');
  if (families.some(family => family.size !== 1)) return 'common';
  const names = new Set(families.flatMap(family => [...family]));
  return names.size === 1 ? [...names][0] : 'common';
}

export function partitionStyles(source) {
  const input = postcss.parse(source), output = Object.fromEntries(groups.map(group => [group, postcss.root()]));
  function select(node, group) {
    if (node.type === 'comment') return null;
    if (node.type === 'rule') return ruleGroup(node) === group ? node.clone() : null;
    if (node.type === 'atrule' && node.nodes) {
      if (/keyframes$/.test(node.name) || node.name === 'font-face') return group === 'common' ? node.clone() : null;
      const copy = node.clone({ nodes: [] });
      for (const child of node.nodes) { const kept = select(child, group); if (kept) copy.append(kept); }
      return copy.nodes.length ? copy : null;
    }
    return group === 'common' ? node.clone() : null;
  }
  for (const group of groups) for (const node of input.nodes) { const kept = select(node, group); if (kept) output[group].append(kept); }
  return Object.fromEntries(groups.map(group => [group, output[group].toString()]));
}

export function writePageStyles(check = false) {
  const root = 'apps/web/src/', directory = root + 'kimi/generated/';
  const sources = ['style.css', 'kimi.css', 'kimi/scoped.css', 'kimi/adapter.css', 'forms.css'];
  const parts = sources.map(name => partitionStyles(readFileSync(root + name, 'utf8')));
  const header = '/* Generated by tools/rebuild/split-page-css.mjs. Edit the original stylesheet. */\n';
  const retained = group => '@layer retained {\n' + parts[0][group] + '\n' + parts[1][group] + '\n}\n';
  const files = {
    'retained-common.css': retained('common'),
    'prototype-common.css': parts[2].common,
    'adapter-common.css': parts[3].common,
    'forms-common.css': parts[4].common,
    ...Object.fromEntries(groups.slice(1).map(group => [group + '.css', retained(group) + parts[2][group] + '\n' + parts[3][group] + '\n' + parts[4][group] + '\n'])),
  };
  if (!check) mkdirSync(directory, { recursive: true });
  for (const [name, content] of Object.entries(files)) {
    const expected = (header + content).trimEnd() + '\n';
    if (check) { if (readFileSync(directory + name, 'utf8') !== expected) throw Error('Generated page stylesheet differs: ' + name); }
    else writeFileSync(directory + name, expected);
  }
  return Object.fromEntries(Object.entries(files).map(([name, content]) => [name, Buffer.byteLength(content)]));
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  if (process.argv.slice(2).some(arg => arg !== '--check')) throw Error('Invalid page stylesheet arguments');
  process.stdout.write(JSON.stringify(writePageStyles(process.argv.includes('--check'))) + '\n');
}
