import { describe, expect, it } from 'vitest';
import { betaFinanceDestination, betaFinanceTodo, betaSettlementVersion } from './beta-finance-navigation';

describe('Beta finance navigation',()=>{
  it('keeps historical versions, return parameters and entry anchors',()=>{
    expect(betaFinanceDestination('/activities/event%2Fa/settlement?version=2&from=inbox#bill')).toBe('/beta/activities/event%2Fa?version=2&from=inbox&view=settlement#bill');
    expect(betaFinanceDestination('/activities/e/finance?preset=report#finance-entry-original')).toBe('/beta/activities/e?preset=report&view=finance#finance-entry-original');
  });
  it('keeps the explicit source group of a recovered operation',()=>{
    const group='/g/g_'+'a'.repeat(32);
    expect(betaFinanceDestination(group+'/activities/e/settlement/edit')).toBe(group+'/beta/activities/e?view=settlement&edit=1');
    expect(betaFinanceDestination('/activities/e/settlement/edit')).toBe('/beta/activities/e?view=settlement&edit=1');
  });
  it('leaves legacy result inspection and other operations at their original targets',()=>{
    for(const path of ['/me/legacy-operation-results/original','/activities/e/lifecycle?preset=finish&next=settlement','/activities/e/settlement/images?version=1','https://example.com/activities/e/finance'])expect(betaFinanceDestination(path)).toBe(path);
  });
  it('opens payment reporting without inventing an amount or sending anything',()=>{
    expect(betaFinanceTodo({eventId:'a/b',kind:'payment',title:'活動',amountCents:123})).toBe('/beta/activities/a%2Fb?view=finance&preset=report');
    expect(betaFinanceTodo({eventId:'e',kind:'settlement',title:'活動'})).toBe('/beta/activities/e?view=settlement&edit=1');
    expect(betaFinanceTodo({eventId:'e',kind:'refund',title:'活動'})).toBe('/beta/activities/e?view=finance');
    expect(betaFinanceTodo({eventId:'e',kind:'conditions',title:'活動'})).toBeNull();
  });
  it.each(['0','-1','1.0','1e2',' 1','01','9007199254740992','garbage'])('rejects invalid historical version %s',value=>{
    expect(betaSettlementVersion(value)).toBe(false);
  });
  it('distinguishes latest from a valid frozen version',()=>{
    expect(betaSettlementVersion(null)).toBeNull();
    expect(betaSettlementVersion('2')).toBe(2);
  });
});
