// Bedient de app zoals een speler dat doet en controleert de puntentelling.
// Andere versie testen: APP=versies/2.20/index.html npm test
const {test,before,after,beforeEach}=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const {chromium}=require('playwright');

const url=pathToFileURL(path.join(__dirname,'..',process.env.APP||'index.html')).href;
let browser,page,errors,dialogs,acceptDialogs;

before(async()=>{browser=await chromium.launch()});
after(async()=>{await browser.close()});
beforeEach(async()=>{
 const context=await browser.newContext({serviceWorkers:'block'});
 page=await context.newPage();
 page.setDefaultTimeout(5000);
 errors=[];dialogs=[];acceptDialogs=true;
 page.on('pageerror',e=>errors.push(e.message));
 page.on('dialog',d=>{dialogs.push(d.message());return acceptDialogs?d.accept():d.dismiss()});
 await page.goto(url);
});

const maker=k=>page.selectOption('#maker',k);
const points=(k,n)=>page.fill('#points'+k,String(n));
const roem=(k,n)=>page.click(`[data-roem="${n}"][data-team=${k}]`);
const flag=(f,k)=>page.click(`[data-flag=${f}][data-team=${k}]`);
const process_=()=>page.click('#processBtn');
const rounds=()=>page.evaluate(()=>(db.current||db.pots.at(-1))?.rounds||[]);
const status=()=>page.textContent('#roundStatus');
async function expectRound(wij,zij,extra={}){
 await process_();
 const r=(await rounds()).at(-1);
 assert.ok(r,'ronde is niet verwerkt');
 assert.deepEqual({wij:r.scoreWij,zij:r.scoreZij,nat:r.nat,pit:r.pit,verz:r.verz},{wij,zij,nat:null,pit:null,verz:null,...extra});
 assert.deepEqual(errors,[]);
}

test('gewone ronde',async()=>{await points('wij',100);await expectRound(100,62)});
test('82-80 is net gehaald',async()=>{await points('wij',82);await expectRound(82,80)});
test('81-81 is nat',async()=>{await points('wij',81);await expectRound(0,162,{nat:'wij'})});
test('ZIJ als troefmaker nat',async()=>{await maker('zij');await points('zij',80);await expectRound(162,0,{nat:'zij'})});
test('nat door roem tegenpartij, roem gaat mee',async()=>{await points('wij',91);await roem('zij',20);await expectRound(0,182,{nat:'wij'})});
test('gered door eigen roem',async()=>{await points('wij',70);await roem('wij',50);await expectRound(120,92)});
test('NAT-knop',async()=>{await flag('nat','wij');await roem('wij',20);await roem('zij',50);await expectRound(0,232,{nat:'wij'});assert.deepEqual(dialogs,[])});
test('PIT troefmaker',async()=>{await flag('pit','wij');await roem('wij',70);await expectRound(332,0,{pit:'wij'})});
test('vier boeren: 2 x 100',async()=>{await points('wij',100);await roem('wij',100);await roem('wij',100);await expectRound(300,62)});
test('verzaken troefmaker telt niet als nat',async()=>{await flag('verz','wij');await roem('wij',20);await expectRound(0,282,{verz:'wij'})});
test('verzaken tegenpartij',async()=>{await flag('verz','zij');await expectRound(262,0,{verz:'zij'})});

for(const [m,p] of [['wij','zij'],['zij','wij']])test('tegenpit: '+p+' 262 en '+m+' nat, ook in klassement en uitslag',async()=>{
 await maker(m);await flag('pit',p);await roem(p,20);
 assert.match(await status(),/TEGENPIT/);
 await expectRound(p==='wij'?282:0,p==='zij'?282:0,{pit:p,nat:m});
 const out=await page.evaluate(()=>{
  const pot={...db.current,finished:true,winner:'wij',mode:'vrienden'};
  db.pots=[pot];leaderboardMode='vrienden';
  const pairs=stats().pairs,sum=potSummary(pot);
  return Object.fromEntries(['wij','zij'].map(k=>{
   const s=pairs.find(x=>x.name===pot.teams[k].slice().sort().join(' & '));
   return [k,[s.nat,s.pit,sum[k].nat,sum[k].pit,sum[k].roem]];
  }));
 });
 assert.deepEqual(out[m],[1,0,1,0,0]);
 assert.deepEqual(out[p],[0,1,0,1,120]);
});

for(const f of ['pit','nat','verz'])test(f+' gaat uit als je daarna punten typt',async()=>{
 await flag(f,'wij');await points('wij',100);
 assert.equal(await page.inputValue('#pointszij'),'');
 await expectRound(100,62);
});
test('nat gaat uit als de troefmaker wisselt',async()=>{
 await flag('nat','wij');await maker('zij');
 assert.equal(await page.inputValue('#pointswij'),'');
 await process_();assert.equal((await rounds()).length,0);
});

for(const n of [163,200,-5,'100.5'])test('ongeldige kaartpunten '+n,async()=>{
 await points('wij',n);assert.match(await status(),/0 tot en met 162/);
 await process_();assert.equal((await rounds()).length,0);
});
test('samen geen 162',async()=>{await points('wij',100);await points('zij',70);await process_();assert.equal((await rounds()).length,0)});

test('162-0 zonder PIT: annuleren verwerkt niets, daarna kan PIT',async()=>{
 acceptDialogs=false;await points('wij',162);assert.match(await status(),/Tik dan op PIT/);
 await process_();assert.equal(dialogs.length,1);assert.equal((await rounds()).length,0);
 await flag('pit','wij');await expectRound(262,0,{pit:'wij'});assert.equal(dialogs.length,1);
});
test('162-0 zonder PIT: bevestigen telt gewoon',async()=>{await points('wij',162);await expectRound(162,0);assert.equal(dialogs.length,1)});
test('0-162 zonder PIT: bevestigen is nat',async()=>{await points('wij',0);await expectRound(0,162,{nat:'wij'});assert.equal(dialogs.length,1)});

test('troefbeurt blijft op volgorde na handmatig wisselen',async()=>{
 const seen=[];
 for(let i=0;i<4;i++){seen.push(await page.inputValue('#maker'));if(i===1)await maker('wij');await points('wij',100);await process_()}
 assert.deepEqual(seen,['wij','zij','wij','zij']);
});
test('laatste ronde herstellen en aanpassen',async()=>{
 await flag('pit','zij');await process_();
 await page.click('#undoRoundBtn');
 assert.equal((await rounds()).length,0);
 assert.match(await status(),/TEGENPIT/);
 await points('wij',100);await expectRound(100,62);
});
test('gegevens blijven bewaard na herladen',async()=>{
 await points('wij',100);await process_();const before_=await rounds();
 await page.reload();assert.deepEqual(await rounds(),before_);
 assert.equal(await page.inputValue('#maker'),'zij');
});

for(const [name,w,z,winner] of [['precies 1500',1400,1000,'wij'],['1499 speelt door',1399,1000,null],['beide boven 1500',1410,1490,'zij'],['gelijkspel',1400,1438,'Gelijkspel']])
test('einde potje: '+name,async()=>{
 await page.evaluate(([w,z])=>{ensurePot();db.current.rounds=[{nr:1,scoreWij:w,scoreZij:z,maker:'wij'}];render()},[w,z]);
 await maker('wij');await points('wij',100);await process_();
 assert.equal(await page.evaluate(()=>db.pots.at(-1)?.winner??null),winner);
 assert.deepEqual(errors,[]);
});
