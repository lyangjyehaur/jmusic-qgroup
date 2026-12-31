import type { BrowserContext, Page } from '@playwright/test';
import { test, expect } from './fixtures';
import { selectControl, expectControlValue } from './kimi-controls';
import { denyDraftWrites, damageDraft, durableRows } from './draft-helpers';

const origin='http://127.0.0.1:'+(process.env.REBUILD_TEST_PORT??5082),base='/beta/activities/listen';
const button=(page:Page,name:string)=>page.getByRole('button',{name,exact:true});
async function login(context:BrowserContext,user='alice'){await context.addCookies([{name:'kanban_session',value:'fixture-'+user,url:origin,httpOnly:true,sameSite:'Lax'}]);}
async function openSettlement(page:Page){await page.goto(base+'?view=settlement');await button(page,'核對並發布結算').click();await expect(page.getByRole('dialog',{name:'核對逐人結算',exact:true})).toBeVisible();}
async function prepareSettlement(page:Page,amount='10'){await page.getByLabel('費用金額',{exact:true}).fill(amount);await page.getByRole('checkbox',{name:'已逐人核對名單、費用約定、出席與付款歸屬。',exact:true}).check();}
async function previewSettlement(page:Page){await button(page,'預覽逐人結算').click();await expect(page.getByRole('region',{name:'逐人結算預覽',exact:true})).toBeVisible();}
async function publish(page:Page){await page.getByRole('checkbox',{name:'已核對本版金額、圖片與群通知，確認發布。',exact:true}).check();await button(page,'發布逐人結算').click();await expect(page.getByRole('dialog')).toHaveCount(0);}
async function prepareFinance(page:Page,kind:string,amount:string){await selectControl(page.getByLabel('款項類型',{exact:true}),kind);await page.getByLabel('金額（人民幣）',{exact:true}).fill(amount);}
async function previewFinance(page:Page){await button(page,'預覽款項操作').click();await expect(page.getByRole('region',{name:'款項操作預覽',exact:true})).toBeVisible();}
async function saveFinance(page:Page){await page.getByRole('checkbox',{name:/已核對金額、流向與依據/}).check();await page.getByRole('button',{name:/^(保存帳本操作|送出付款申報)$/}).click();await expect(page.getByText('帳本操作已保存。',{exact:true})).toBeVisible();}

test.describe('Beta settlement',()=>{
  test.use({settlementExamples:true});
  test('activity record shows only the current attendee share, not the total paid for guests',async({page,context})=>{
    await login(context);
    await page.goto(base);
    await expect(page.getByRole('heading',{name:'活動已結束'})).toBeVisible();
    await expect(page.locator('.beta-my-share')).toHaveCount(0);
    await openSettlement(page);
    await prepareSettlement(page,'30');
    await previewSettlement(page);
    await publish(page);
    await page.goto(base);
    await expect(page.locator('.beta-my-share')).toContainText('¥10.00');
    await page.getByRole('link',{name:'查看費用明細',exact:true}).click();
    await expect(page.getByRole('heading',{name:'第 1 版 · 逐人結算',exact:true})).toBeVisible();
  });

  test('the host enters from detail and adjusts one share before publishing',async({page,context})=>{
    await login(context);await page.goto(base);
    await page.getByRole('link',{name:'準備結算',exact:true}).click();
    const dialog=page.getByRole('dialog',{name:'核對逐人結算'});
    await dialog.getByLabel('費用金額',{exact:true}).fill('30');
    await dialog.getByText(/^名單與付款歸屬/).click();
    const person=dialog.locator('.settlement-person').first();
    await person.getByRole('button').first().click();
    await person.getByRole('button',{name:'半份',exact:true}).click();
    await expect(person).toContainText('補原因');
    await person.getByLabel('核對原因',{exact:true}).fill('提早離場');
    await dialog.getByRole('checkbox',{name:/已逐人核對名單/}).check();
    await previewSettlement(page);
    await expect(dialog.locator('.beta-split-preview li').first()).toContainText('0.5 份');
    await expect(button(page,'發布逐人結算')).toBeDisabled();
  });

  test('mobile review separates editing from publishing and clears consent after returning',async({page,context})=>{
    await page.setViewportSize({width:320,height:710});await login(context);await openSettlement(page);
    await expect(button(page,'預覽逐人結算')).toBeInViewport();await expect(button(page,'發布逐人結算')).toHaveCount(0);
    await prepareSettlement(page,'7.25');await previewSettlement(page);
    await expect(button(page,'發布逐人結算')).toBeDisabled();await expect(button(page,'返回修改')).toBeInViewport();
    await page.getByRole('checkbox',{name:/已核對本版金額/}).check();
    await button(page,'返回修改').click();await expectControlValue(page.getByLabel('費用金額',{exact:true}),'7.25');
    await previewSettlement(page);await expect(button(page,'發布逐人結算')).toBeDisabled();
  });

  test('publishes with exact allocation and a receipt, then reads frozen history and original images in Beta',async({page,context})=>{
    await login(context);await openSettlement(page);
    const dialog=page.getByRole('dialog',{name:'核對逐人結算',exact:true});for(const width of [320,390,1440]){await page.setViewportSize({width,height:844});await expect(dialog).toHaveCSS('width',width<=390?width+'px':'900px');if(width<=390)await expect(dialog).toHaveCSS('height','844px');expect(await dialog.evaluate(node=>node.scrollWidth<=node.clientWidth)).toBe(true);}
    await prepareSettlement(page,'0.05');
    await expect(dialog.locator('.beta-split-estimate')).toContainText('¥0.01 – ¥0.02');
    await dialog.getByText('調整費用、分攤與憑證',{exact:true}).click();
    const image=await page.evaluate(()=>{const canvas=document.createElement('canvas');canvas.width=20;canvas.height=20;canvas.getContext('2d')!.fillRect(0,0,20,20);return canvas.toDataURL().split(',')[1]!;});
    await page.getByLabel('消費憑證（最多三項附圖）',{exact:true}).setInputFiles({name:'receipt.png',mimeType:'image/png',buffer:Buffer.from(image,'base64')});
    await previewSettlement(page);await expect(page.locator('.beta-split-preview li').filter({hasText:'小青'}).first()).toContainText('¥0.02');await publish(page);
    await expect(page.getByRole('heading',{name:'第 1 版 · 逐人結算',exact:true})).toBeVisible();await expect(page.getByRole('heading',{name:'結算',exact:true})).toBeFocused();
    await button(page,'核對並發布結算').click();await page.getByLabel('費用金額',{exact:true}).fill('0.08');await page.getByLabel('發布／修改原因（最多 300 字）',{exact:true}).fill('核對憑證');await page.getByRole('checkbox',{name:/已逐人核對名單/}).check();await previewSettlement(page);await publish(page);
    await button(page,'第 1 版 · 0.05 元').click();await expect(page.getByRole('heading',{name:'第 1 版 · 逐人結算',exact:true})).toBeVisible();
    await page.getByRole('link',{name:'查看消費憑證',exact:true}).click();await expect(page).toHaveURL(/\/beta\/activities\/listen\?.*assets=1/);await expect(page.getByRole('img',{name:'消費憑證 · 消費',exact:true})).toBeVisible();
    for(const width of [320,390,1440]){await page.setViewportSize({width,height:844});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);}
    await button(page,'回到第 1 版結算').click();await button(page,'最新版本').click();await expect(page.getByRole('heading',{name:'第 2 版 · 逐人結算',exact:true})).toBeVisible();
    await page.goto(base+'?view=settlement&version=1&assets=1&marker=kept');await button(page,'核對並發布結算').click();await page.getByLabel('費用金額',{exact:true}).fill('0.09');await page.getByLabel('發布／修改原因（最多 300 字）',{exact:true}).fill('再次核對');await page.getByRole('checkbox',{name:/已逐人核對名單/}).check();await previewSettlement(page);await publish(page);
    await expect(page.getByRole('heading',{name:'第 3 版 · 逐人結算',exact:true})).toBeVisible();expect(new URL(page.url()).searchParams.has('version')).toBe(false);expect(new URL(page.url()).searchParams.has('assets')).toBe(false);expect(new URL(page.url()).searchParams.get('marker')).toBe('kept');
    await expect(page.getByRole('link',{name:'收付款帳本',exact:true})).toHaveAttribute('href',base+'?view=finance&marker=kept');
  });
  test('close waits for the last draft commit and refuses to lose input when storage fails',async({page,context})=>{
    await login(context);await openSettlement(page);await prepareSettlement(page,'7.25');await button(page,'關閉結算核對').click();await expect(page.getByRole('dialog')).toHaveCount(0);await expect(button(page,'核對並發布結算')).toBeFocused();
    await button(page,'核對並發布結算').click();await button(page,'恢復本機原稿').click();await expectControlValue(page.getByLabel('費用金額',{exact:true}),'7.25');
    await denyDraftWrites(page,'activity-draft:settlement:');await page.getByLabel('費用金額',{exact:true}).fill('8.25');await button(page,'關閉結算核對').click();await expect(page.getByRole('dialog')).toBeVisible();await expect(page.getByText('無法保存原稿及操作編號，尚未送出。',{exact:true})).toBeVisible();await expectControlValue(page.getByLabel('費用金額',{exact:true}),'8.25');
  });
  test('unknown publication stays pending through close and reload and retries the same request from Beta inbox',async({page,context})=>{
    await login(context);await openSettlement(page);await prepareSettlement(page);await previewSettlement(page);
    const requests:{key:string;body:string}[]=[];
    await page.route('**/api/v2/activities/listen/settlement',async route=>{if(route.request().method()!=='POST')return route.continue();requests.push({key:route.request().headers()['idempotency-key']!,body:route.request().postData()!});const response=await route.fetch();await route.fulfill(requests.length===1?{response,body:'{'}:{response});});
    await page.getByRole('checkbox',{name:/已核對本版金額/}).check();await button(page,'發布逐人結算').click();await expect(button(page,'重試發布結算')).toBeVisible();await button(page,'關閉結算核對').click();
    await page.goto('/beta/inbox');await page.getByRole('link',{name:'逐人結算',exact:true}).click();await expect(page).toHaveURL(base+'?view=settlement&edit=1');await expect(button(page,'重試發布結算')).toBeVisible();
    page.on('dialog',d=>void d.accept());await page.reload();await expect(button(page,'重試發布結算')).toBeVisible();expect(requests).toHaveLength(1);await button(page,'重試發布結算').click();await expect(page.getByRole('dialog')).toHaveCount(0);expect(requests).toHaveLength(2);expect(requests[1]).toEqual(requests[0]);
  });
  test('damaged drafts remain preservable and malformed history links never fetch or publish a version',async({page,context})=>{
    await login(context);await openSettlement(page);await prepareSettlement(page);await button(page,'關閉結算核對').click();await damageDraft(page,'activity-draft:settlement:','ORIGINAL_DAMAGED_SETTLEMENT');await button(page,'核對並發布結算').click();await expect(page.getByText('無法讀取原稿，請先保全原稿再繼續。',{exact:false})).toBeVisible();await button(page,'保全原稿後繼續').click();expect((await durableRows(page,'versions')).map(row=>row.raw)).toContain('ORIGINAL_DAMAGED_SETTLEMENT');await button(page,'關閉結算核對').click();
    let writes=0,historyReads=0;page.on('request',request=>{if(request.method()==='POST')writes++;if(/\/settlement\/history\/(?:0|1e2)(?:\?|$)/.test(request.url()))historyReads++;});
    for(const version of ['0','1e2']){await page.goto(base+'?view=settlement&version='+version);await expect(page.getByText('結算版本格式不正確，請重新選擇。',{exact:true})).toBeVisible();}expect(writes).toBe(0);expect(historyReads).toBe(0);
  });
});

test.describe('Beta ledger',()=>{
  test.use({financeExamples:true});
  test('reports privately, confirms, records an expense and reimbursement, closes and reopens the same ledger',async({page,context})=>{
    await login(context,'bob');await page.goto(base+'?view=finance&preset=report');await page.getByLabel('金額（人民幣）',{exact:true}).fill('5');await previewFinance(page);await saveFinance(page);await expect(page.getByRole('region',{name:'款項申報',exact:true})).toContainText('1 待核對');
    await login(context);await page.goto(base+'?view=finance');await page.locator('.finance-report .disclosure-trigger').click();await button(page,'核對確認申報').click();await previewFinance(page);await saveFinance(page);
    await selectControl(page.getByLabel('操作',{exact:true}),'record');await prepareFinance(page,'expense','10');await selectControl(page.getByLabel('資金來源／退回去向',{exact:true}),'payer');await selectControl(page.getByLabel('款項歸屬',{exact:true}),{label:'小青'});await page.getByLabel('店家',{exact:true}).fill('店家');await previewFinance(page);await saveFinance(page);
    await prepareFinance(page,'reimbursement','5');await selectControl(page.getByLabel('資金來源／退回去向',{exact:true}),'pool');await selectControl(page.getByLabel('款項歸屬',{exact:true}),{label:'小青'});await previewFinance(page);await saveFinance(page);
    await selectControl(page.getByLabel('操作',{exact:true}),'close');await previewFinance(page);await saveFinance(page);await expect(page.locator('.my-bill-summary')).toContainText('已結清');await selectControl(page.getByLabel('操作',{exact:true}),'reopen');await page.getByLabel('操作原因（最多 300 字）',{exact:true}).fill('新憑證');await previewFinance(page);await saveFinance(page);await expect(page.locator('.my-bill-summary')).toContainText('收付核對中');await expect(page.locator('.finance-entry')).toHaveCount(5);
  });
  test('direct report retries an unreadable response in place without a second payment',async({page,context})=>{
    await login(context,'bob');await page.goto('/?event=listen&action=report');
    await page.getByLabel('金額（人民幣）',{exact:true}).fill('5');
    await previewFinance(page);
    const sent:{key:string;body:string}[]=[];
    await page.route('**/api/v2/activities/listen/finance',async route=>{
      if(route.request().method()!=='POST')return route.continue();
      sent.push({key:route.request().headers()['idempotency-key']!,body:route.request().postData()!});
      const response=await route.fetch();
      await route.fulfill(sent.length===1?{response,body:'{'}:{response});
    });
    await page.getByRole('checkbox',{name:/已核對金額、流向與依據/}).check();
    await button(page,'送出付款申報').click();
    await expect(button(page,'重試帳款操作')).toBeEnabled();
    await expect(button(page,'送出付款申報')).toHaveCount(0);
    expect(sent).toHaveLength(1);
    await button(page,'重試帳款操作').click();
    await expect(page.getByRole('region',{name:'款項申報',exact:true})).toContainText('1 待核對');
    expect(sent).toHaveLength(2);expect(sent[1]).toEqual(sent[0]);
  });
  test('keeps unknown ledger commands through tab navigation and explicit inbox retry',async({page,context})=>{
    await login(context);await page.goto(base+'?view=finance');await button(page,'登記款項').click();await prepareFinance(page,'collection','5');await previewFinance(page);
    const requests:{key:string;body:string}[]=[];
    await page.route('**/api/v2/activities/listen/finance',async route=>{if(route.request().method()!=='POST')return route.continue();requests.push({key:route.request().headers()['idempotency-key']!,body:route.request().postData()!});const response=await route.fetch();await route.fulfill(requests.length===1?{response,body:'{'}:{response});});
    await page.getByRole('checkbox',{name:/已核對金額、流向與依據/}).check();await button(page,'保存帳本操作').click();await expect(button(page,'重試帳款操作')).toBeVisible();await button(page,'逐人結算').click();await button(page,'保留操作並離開').click();await expect(page).toHaveURL(base+'?view=settlement');
    await page.goto('/beta/inbox');await page.getByRole('link',{name:'收付款帳本',exact:true}).click();await expect(page).toHaveURL(base+'?view=finance');await expect(button(page,'重試帳款操作')).toBeVisible();expect(requests).toHaveLength(1);await button(page,'重試帳款操作').click();await expect(page.getByText('帳本操作已保存。',{exact:true})).toBeVisible();expect(requests).toHaveLength(2);expect(requests[1]).toEqual(requests[0]);
  });
  test('refreshes changed ledger data while retaining the draft and requiring a new review',async({page,context})=>{
    await login(context);await page.goto(base+'?view=finance');await button(page,'登記款項').click();await prepareFinance(page,'collection','7.25');await previewFinance(page);
    const session=await(await context.request.get('/api/v2/session')).json(),view=await(await context.request.get('/api/v2/activities/listen/finance',{headers:{'X-Account-Scope':session.scope}})).json();
    const operation={command:'report',id:'dddddddddddddddd',transaction:{kind:'collection',amount:'1',occurred_at:'2026-11-16T00:00:00Z',payer_id:view.reportable_ids[0],custodian_id:view.default_custodian_id,method:'other',note:'',reason:'',custom_parties:[]}},headers={Origin:origin,'X-Account-Scope':session.scope,'X-CSRF-Token':session.csrf};
    const preview=await context.request.post('/api/v2/activities/listen/finance/preview',{headers,data:{revision:view.revision,operation}});expect(preview.status()).toBe(200);
    const saved=await context.request.post('/api/v2/activities/listen/finance',{headers:{...headers,'Idempotency-Key':crypto.randomUUID()},data:{revision:view.revision,operation,preview_token:(await preview.json()).preview_token,confirm:true}});expect(saved.status()).toBe(200);
    await button(page,'更新帳本').click();await expect(page.getByRole('region',{name:'款項申報',exact:true})).toContainText('1 待核對');await expectControlValue(page.getByLabel('金額（人民幣）',{exact:true}),'7.25');await expect(page.getByRole('region',{name:'款項操作預覽',exact:true})).toHaveCount(0);await expect(button(page,'保存帳本操作')).toBeDisabled();await expect(button(page,'核對最新帳本，保留輸入')).toBeVisible();
    await button(page,'核對最新帳本，保留輸入').click();await expectControlValue(page.getByLabel('金額（人民幣）',{exact:true}),'7.25');await previewFinance(page);await saveFinance(page);
  });
  test('preserves damaged finance records, blocks failed durable commits and rejects an account-switched send',async({page,context})=>{
    await login(context);await page.goto(base+'?view=finance');await button(page,'登記款項').click();await prepareFinance(page,'collection','5');await previewFinance(page);await login(context,'bob');await page.getByRole('checkbox',{name:/已核對金額、流向與依據/}).check();await button(page,'保存帳本操作').click();await expect(page.getByText('目前帳號已變更；請重新整理並確認帳號',{exact:true})).toBeVisible();
    await login(context);page.on('dialog',d=>void d.accept());await page.reload();await button(page,'恢復本機原稿').click();await previewFinance(page);await denyDraftWrites(page,'activity-draft:finance:');let writes=0;page.on('request',request=>{if(request.method()==='POST'&&request.url().endsWith('/finance'))writes++;});await page.getByRole('checkbox',{name:/已核對金額、流向與依據/}).check();await button(page,'保存帳本操作').click();await expect(page.getByText('無法保存原稿及操作編號，尚未送出。',{exact:true})).toBeVisible();expect(writes).toBe(0);
    await page.reload();await damageDraft(page,'activity-draft:finance:','DAMAGED_FINANCE');await page.reload();await button(page,'保全原稿後繼續').click();expect((await durableRows(page,'versions')).map(row=>row.raw)).toContain('DAMAGED_FINANCE');
  });
  test('keeps read-only visits and report presets free of writes at narrow and wide widths',async({page})=>{
    let writes=0;page.on('request',request=>{if(request.method()==='POST')writes++;});await page.goto(base+'?view=finance&preset=report');await expect(page.getByRole('region',{name:'已確認帳本',exact:true})).toBeVisible();await expect(button(page,'保存帳本操作')).toHaveCount(0);for(const width of [320,390,1440]){await page.setViewportSize({width,height:844});await expect(page.locator('.beta-fee-facts')).toHaveCSS('display','grid');await expect(page.locator('.my-bill-summary small')).toHaveCSS('display','block');await expect(page.locator('.beta-fee-status')).toContainText('收付核對中');
      await expect(page.locator('.beta-fee-facts dd').first()).toHaveText('¥10.00');
      await expect(page.locator('.beta-fee-personal')).toHaveCount(0);
      await expect(page.locator('.ledger-summary')).not.toContainText('未發布');
      expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);}expect(writes).toBe(0);
  });
});
