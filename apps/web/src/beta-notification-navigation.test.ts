import { expect, test } from 'vitest';
import { betaNotificationDestination, betaActivityLegacyDestination } from './beta-notification-navigation';

test.each([
  ['event_finished','?view=settlement'], ['settlement_updated','?view=settlement'],
  ['event_cancelled','?view=finance'], ['finance_updated','?view=finance'],
  ['finance_closed','?view=finance'], ['finance_reopened','?view=finance'],
  ['conditions_changed','?view=roster&mode=conditions'], ['conditions_declined','?view=roster&mode=conditions'],
  ['withdrawal_request','?view=roster'], ['withdrawal_decision','?view=roster'],
  ['promoted','#participants'], ['removed','#participants'],
  ['event_started',''], ['claim_requested','/claims'], ['claim_decided',''], ['cohost_accepted',''], ['unknown',''],
])('notice %s opens its reviewed page without a decision or attendee selection', (kind, suffix) => {
  expect(betaNotificationDestination('e/f', kind)).toBe('/beta/activities/e%2Ff' + suffix);
});

test.each([
  ['?view=roster&mode=signup&preset=party','', '/signup?preset=party'],
  ['?person=second&page=2&view=roster&mode=conditions','', '/conditions?person=second&page=2'],
  ['?view=roster&preset=withdraw','', '/registration?preset=withdraw'],
  ['?view=roster&mode=attendance&preset=onsite','', '/attendance?preset=onsite'],
  ['?view=finance&preset=report','#finance-operation', '/finance?preset=report#finance-operation'],
  ['?version=2&view=settlement','', '/settlement?version=2'],
  ['?view=settlement&edit=1','', '/settlement/edit'],
  ['?view=history&page=2','', '/history?page=2'],
  ['?view=rooms','#participants', '?view=rooms#participants'],
])('manual legacy choice keeps the current activity destination %s %s', (search, hash, suffix) => {
  expect(betaActivityLegacyDestination('/beta/activities/listen', search, hash)).toBe('/activities/listen' + suffix);
});
