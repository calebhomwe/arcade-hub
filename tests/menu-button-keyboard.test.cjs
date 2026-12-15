/* Math games: the "Menu" button on the game-over screen works from the keyboard and with assistive technology.
 *
 * It used to listen for pointerdown only, so focusing it and pressing Enter or Space did nothing, and the same key
 * reached the global shortcut instead: it started a new run (math-run) or spent 25 gold on a revive (math-battle).
 * Mouse and touch must still go to the title exactly once (pointerdown handles them; the click fallback ignores them).
 *
 *   PLAYWRIGHT_MODULE_DIR=$(npm root -g) node tests/menu-button-keyboard.test.cjs
 */
const http=require('http'),fs=require('fs'),path=require('path');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE_DIR?path.join(process.env.PLAYWRIGHT_MODULE_DIR,'playwright'):'playwright');
const ROOT=path.resolve(__dirname,'..');
const MIME={'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.png':'image/png','.svg':'image/svg+xml','.mp3':'audio/mpeg','.wav':'audio/wav','.woff2':'font/woff2'};
const srv=http.createServer((q,r)=>{const f=path.join(ROOT,decodeURIComponent(q.url.split('?')[0]));if(!f.startsWith(ROOT)||!fs.existsSync(f)||fs.statSync(f).isDirectory()){r.writeHead(404);return r.end();}r.writeHead(200,{'content-type':MIME[path.extname(f)]||'application/octet-stream'});fs.createReadStream(f).pipe(r);});
const GAMES=['math-run','math-battle','math-blast','math-snake'];
(async()=>{await new Promise(r=>srv.listen(0,'127.0.0.1',r));
 const b=await chromium.launch();let bad=0;
 for(const g of GAMES){
  const ctx=await b.newContext({viewport:{width:390,height:844},hasTouch:true,isMobile:true});await ctx.route(/calebhomwe\.github\.io/,r=>r.abort());
  const p=await ctx.newPage();const errs=[];p.on('pageerror',e=>errs.push(String(e).slice(0,140)));
  await p.goto(`http://127.0.0.1:${srv.address().port}/games/${g}.html`);await p.waitForTimeout(900);
  const setup=()=>p.evaluate(()=>{
    window.__calls={toTitle:0,other:[]};
    const orig=window.toTitle; window.toTitle=function(){window.__calls.toTitle++;};
    for(const n of ['startGame','revive','resetRun','resumeGame']) if(typeof window[n]==='function'){const o=window[n];window[n]=function(){window.__calls.other.push(n);};}
    try{state='over';}catch(e){}
    const btn=document.getElementById('menuBtn'); let e=btn; while(e){ if(e.classList)e.classList.remove('hidden'); if(e.style&&e.style.display==='none')e.style.display=''; e=e.parentElement; }
    try{const rv=document.getElementById('reviveBtn'); if(rv)rv.disabled=false;}catch(e){}
    return !!btn;
  });
  const calls=()=>p.evaluate(()=>window.__calls);
  const row=(label,ok,extra)=>{console.log((ok?'  PASS ':'  FAIL ')+label+(ok?'':'  '+JSON.stringify(extra)));if(!ok)bad++;};
  console.log('== '+g);
  for(const key of ['Enter','Space']){
    await setup(); await p.focus('#menuBtn'); await p.keyboard.press(key);
    const c=await calls(); row(`keyboard ${key}: Menu goes to the title, once, and does not start/revive`, c.toTitle===1&&c.other.length===0, c);
  }
  await setup(); await p.click('#menuBtn'); let c=await calls(); row('mouse click: Menu goes to the title exactly once', c.toTitle===1&&c.other.length===0, c);
  await setup(); await p.tap('#menuBtn'); c=await calls(); row('touch tap: Menu goes to the title exactly once', c.toTitle===1&&c.other.length===0, c);
  row('no page errors', errs.length===0, errs);
  await ctx.close();
 }
 await b.close();srv.close();console.log(bad?`\n${bad} FAILED`:'\nall passed');process.exit(bad?1:0);})().catch(e=>{console.error(e);process.exit(2);});
