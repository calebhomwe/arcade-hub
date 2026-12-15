/* Block Blast: a run's best score and XP are banked only once the result is final.
 *
 * The result screen can offer "Undo move", which revives the run. Banking at game over let a player keep a Best they
 * then took back, and collect XP again for every ending they undid. This plays real games to their natural end
 * through the game's own test hook (window.__bb), using poor moves so each one ends quickly.
 *
 *   PLAYWRIGHT_MODULE_DIR=$(npm root -g) node tests/block-blast-bank.test.cjs
 */
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE_DIR ? path.join(process.env.PLAYWRIGHT_MODULE_DIR, 'playwright') : 'playwright');

const ROOT = path.resolve(__dirname, '..');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.woff2': 'font/woff2', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.wav': 'audio/wav' };
const server = http.createServer((req, res) => {
  const f = path.join(ROOT, decodeURIComponent(req.url.split('?')[0]));
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
});

let failed = 0;
const check = (ok, what, extra) => { console.log((ok ? 'PASS ' : 'FAIL ') + what + (ok || extra === undefined ? '' : '  ' + JSON.stringify(extra))); if (!ok) failed++; };

(async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${server.address().port}/games/block-blast.html`;
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  await ctx.route(/calebhomwe\.github\.io/, r => r.abort());           // the portal SDK is not needed here (and is not reachable offline)
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', e => errors.push(String(e)));
  await page.goto(url);
  await page.evaluate(() => { localStorage.clear(); PZ.store.set('blockblast_tut', 1); });   // fresh profile, tutorial already seen
  await page.reload();
  await page.waitForFunction(() => window.__bb);
  // Count the end-of-run XP payout directly. Total XP is not a safe signal: daily quests award XP mid-run, legitimately.
  await page.evaluate(() => { window.__payouts = []; const orig = __bb.prof.addXp; __bb.prof.addXp = function (n, why, silent) { if (why === 'a great game') window.__payouts.push(n); return orig.call(this, n, why, silent); }; });

  const snap = () => page.evaluate(() => ({ best: PZ.store.get('blockblast_best', 0) | 0, payouts: window.__payouts.length, over: __bb.state.over, playing: __bb.state.playing, score: __bb.state.score }));
  // A quest or level-up card can pop over the result, as it can for a player: dismiss it ("Later"), then tap
  const tap = async text => {
    for (let i = 0; i < 8; i++) {
      await page.evaluate(() => document.querySelectorAll('.pz-card-wrap [data-no]').forEach(b => b.click()));
      try { await page.getByText(text).click({ timeout: 2500 }); return; } catch (e) { if (i === 7) throw e; }
    }
  };
  const resultWithUndo = () => page.waitForFunction(() => document.querySelector('#result.on') && /Undo move/.test(document.querySelector('#result').textContent), null, { timeout: 8000 });
  // play the worst legal moves (fewest lines, worst board) until the game ends on its own
  const playToEnd = () => page.evaluate(() => {
    const { BB } = __bb;
    for (let guard = 0; guard < 800 && !__bb.state.over; guard++) {
      const st = __bb.state; let pick = null;
      st.tray.forEach((pc, i) => {
        if (pc.used) return;
        for (let r = 0; r <= BB.N - pc.shape.length; r++) for (let c = 0; c <= BB.N - pc.shape[0].length; c++) {
          if (!BB.canPlace(st.grid, pc.shape, r, c)) continue;
          const res = BB.place(st.grid, pc.shape, r, c, 1), v = BB.evalGrid(res.grid) - 1000 * res.lines;
          if (!pick || v < pick.v) pick = { v, i, r, c };
        }
      });
      if (!pick) break;
      __bb.place(pick.i, pick.r, pick.c);
    }
    return __bb.state.over;
  });

  // 1. a real game over with Undo on offer: nothing is banked yet
  await page.evaluate(() => __bb.newRun('classic'));
  check(await playToEnd(), 'the game ends on its own');
  await resultWithUndo();
  const held = await snap();
  check(held.score > 0, 'the run scored something', held);
  check(held.best === 0, 'best is not banked while Undo is on offer', held);
  check(held.payouts === 0, 'the run payout is not banked while Undo is on offer', held);

  // 2. undoing the ending revives the run and banks nothing; so does undoing it again, and again
  for (let n = 1; n <= 3; n++) {
    await tap('Undo move');
    const u = await snap();
    check(u.over === false && u.playing === true, `undo #${n} revives the run`, u);
    check(u.best === 0 && u.payouts === 0, `undo #${n} banked nothing`, u);
    await playToEnd();
    if (n < 3) await resultWithUndo();
  }

  // 3. the last Undo is spent, so this ending is final: it banks at once, at the score it ended on, exactly once
  await page.waitForFunction(() => document.querySelector('#result.on'), null, { timeout: 8000 });
  const banked = await snap();
  check(!(await page.getByText('Undo move').count()), 'no Undo is offered once all three are spent');
  check(banked.best === banked.score && banked.best > 0, 'a final ending banks its best at once', banked);
  check(banked.payouts === 1, 'a final ending pays out exactly once', banked);
  const afterFinal = banked;

  // 4. leaving the result screen banks a held ending (Play again)
  await page.evaluate(() => __bb.newRun('classic'));
  await playToEnd(); await resultWithUndo();
  const held2 = await snap();
  check(held2.best === afterFinal.best && held2.payouts === 1, 'a second held ending banks nothing yet', held2);
  await tap('Play again');
  const left = await snap();
  check(left.best === Math.max(afterFinal.best, held2.score), 'Play again banks the held best', { afterFinal, held2, left });
  check(left.payouts === 2, 'Play again pays out the held ending, once', left);

  // 5. hiding the page banks a held ending, so a backgrounded tab never loses a real score
  await playToEnd(); await resultWithUndo();
  const held3 = await snap();
  check(held3.payouts === 2, 'a third held ending pays nothing while the page is visible', held3);
  await page.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); document.dispatchEvent(new Event('visibilitychange')); });
  const hidden = await snap();
  check(hidden.best === Math.max(left.best, held3.score) && hidden.payouts === 3, 'hiding the page banks the held ending', { left, held3, hidden });

  // 6. hiding the page made that ending final, so coming back must not let Undo revive it: that would keep the
  //    Best and XP already paid out, and ending the run again would pay them a second time
  check(!(await page.getByText('Undo move').count()), 'hiding the page takes the Undo button away', hidden);
  await page.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => false }); document.dispatchEvent(new Event('visibilitychange')); });
  if (await page.getByText('Undo move').count()) await tap('Undo move');                    // what a returning player would press
  await page.evaluate(() => document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', bubbles: true })));      // and the Undo shortcut
  const back = await snap();
  check(back.over === true && back.playing === false, 'after coming back, Undo cannot revive the banked run', back);
  check(back.best === hidden.best && back.payouts === hidden.payouts, 'trying to undo changes nothing that was paid out', { hidden, back });
  await tap('Play again');
  const again = await snap();
  check(again.payouts === hidden.payouts, 'leaving the final result pays nothing a second time', { hidden, again });

  check(errors.length === 0, 'no page errors', errors);
  await browser.close(); server.close();
  console.log(failed ? `\n${failed} FAILED` : '\nall passed');
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
