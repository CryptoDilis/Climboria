import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const origin='http://127.0.0.1:4173';
const browser=await chromium.launch({headless:true,args:['--no-sandbox']});
try{
 for(const config of [
  {name:'desktop',viewport:{width:1160,height:760}},
  {name:'landscape touch',viewport:{width:844,height:390},hasTouch:true,isMobile:true}
 ]){
  const {name,...options}=config;
  const context=await browser.newContext(options);
  const page=await context.newPage();
  const errors=[],writes=[];
  page.on('pageerror',error=>errors.push(error.message));
  // This read-only catalog test needs no external provider, wallet or hero model.
  await page.route('**/*',route=>{
   const request=route.request();
   if(!['GET','HEAD'].includes(request.method()))writes.push(request.method());
   return request.url().startsWith(origin+'/')?route.continue():route.abort();
  });
  await page.goto(origin+'/game/index.html',{waitUntil:'domcontentloaded'});
  const opener=page.locator('#menuMarketplace');
  await opener.click();
  const dialog=page.getByRole('dialog',{name:'Marketplace'});
  const guide=dialog.locator('#gear-enhancement-guide');
  await guide.waitFor({state:'visible'});
  assert.equal(await dialog.locator('.menu-shop-item').count(),14);
  await guide.locator('summary').click();
  const weapon=guide.getByLabel('Weapon',{exact:true});
  const level=guide.getByLabel('Enhancement level',{exact:true});
  assert.equal(await weapon.locator('option').count(),14);
  assert.equal(await level.locator('option').count(),16);
  await weapon.selectOption('baseball-bat');
  await level.selectOption('14');
  const text=id=>guide.locator('#gear-enhancement-'+id).innerText();
  assert.equal(await text('damage'),'76.50');
  assert.equal(await text('bonus'),'+70%');
  assert.equal(await text('cost'),'10,000 CP');
  assert.equal(await text('chance'),'1%');
  await level.selectOption('15');
  assert.equal(await text('damage'),'83.25');
  assert.equal(await text('cost'),'MAX');
  assert.equal(await text('chance'),'MAX');
  await weapon.selectOption('heavy-hammer');
  assert.equal(await text('damage'),'120.25');
  assert.equal(await guide.locator('button').count(),0);
  assert.ok(await guide.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'guide horizontal overflow');
  await dialog.getByLabel('Category').selectOption('shield');
  await guide.waitFor({state:'hidden'});
  assert.equal(await dialog.locator('.menu-shop-item').count(),3);
  assert.ok(await dialog.getByText('75% base block · 10 kg',{exact:true}).isVisible());
  for(const block of [45,65,85])assert.ok(await dialog.getByText('Proposed +15 block: '+block+'% · not active',{exact:true}).isVisible());
  await dialog.getByLabel('Category').selectOption('clothing');
  await guide.waitFor({state:'hidden'});
  assert.equal(await dialog.locator('.menu-shop-item').count(),17);
  const tshirt=dialog.locator('.menu-shop-item').filter({has:page.getByText('T-Shirt',{exact:true})});
  await tshirt.waitFor({state:'visible'});
  assert.equal(await tshirt.count(),1);
  assert.ok(await tshirt.getByText('1 base defense rating (initial balance) · 0.18 kg',{exact:true}).isVisible());
  assert.ok(await tshirt.getByText('Initial resistance ratings: Impact 0 · Cut 1 · Pierce 0',{exact:true}).isVisible());
  assert.ok(await dialog.getByText('Initial resistance ratings: Impact 8 · Cut 10 · Pierce 8',{exact:true}).isVisible());
  assert.ok(await dialog.getByText('15 base defense rating (initial balance) · 2.5 kg',{exact:true}).isVisible());
  assert.equal(await dialog.locator('.menu-shop-item button').count(),0);
  await dialog.getByLabel('Category').selectOption('accessory');
  await guide.waitFor({state:'hidden'});
  assert.equal(await dialog.locator('.menu-shop-item').count(),10);
  const ring=dialog.locator('.menu-shop-item').filter({has:page.getByText('Lucky Ring',{exact:true})});
  await ring.waitFor({state:'visible'});
  assert.equal(await ring.count(),1);
  assert.ok(await ring.getByText('Luck+ 2 rating (initial balance) · 0.012 kg',{exact:true}).isVisible());
  assert.ok(await dialog.getByText('Luck+ 3 rating (initial balance) · 0.045 kg',{exact:true}).isVisible());
  assert.equal(await dialog.locator('.menu-shop-item button').count(),0);
  await dialog.getByLabel('Category').selectOption('material');
  await guide.waitFor({state:'hidden'});
  assert.equal(await dialog.locator('.menu-shop-item').count(),15);
  const scrap=dialog.locator('.menu-shop-item').filter({has:page.getByText('Scrap Metal',{exact:true})});
  await scrap.waitFor({state:'visible'});
  assert.equal(await scrap.count(),1);
  assert.ok(await scrap.getByText('metal · 0.25 kg / unit (initial balance)',{exact:true}).isVisible());
  const gold=dialog.locator('.menu-shop-item').filter({has:page.getByText('Gold',{exact:true})});
  assert.ok(await gold.getByText('precious metal · 0.05 kg / unit (initial balance)',{exact:true}).isVisible());
  assert.equal(await dialog.locator('.menu-shop-item button').count(),0);
  await dialog.getByLabel('Category').selectOption('weapon');
  await guide.waitFor({state:'visible'});
  assert.equal(await text('damage'),'120.25');
  // Escape on a native select can dismiss its popup rather than reach the
  // modal. Test the modal keyboard contract from a focusable non-select.
  await guide.locator('summary').focus();
  assert.equal(await guide.locator('summary').evaluate(el=>el===document.activeElement),true);
  await page.keyboard.press('Escape');
  await dialog.waitFor({state:'hidden'});
  assert.equal(await opener.evaluate(el=>el===document.activeElement),true);
  // Separately exercise the explicit close action, including touch.
  await opener.click();
  await dialog.waitFor({state:'visible'});
  const close=dialog.getByRole('button',{name:'Close catalog'});
  if(options.hasTouch)await close.tap();else await close.click();
  await dialog.waitFor({state:'hidden'});
  assert.equal(await opener.evaluate(el=>el===document.activeElement),true);
  assert.deepEqual(writes,[]);
  assert.deepEqual(errors,[]);
  console.log('PASS: actual Game Gear Catalog enhancement guide — '+name);
  await context.close();
 }
}finally{await browser.close();}
