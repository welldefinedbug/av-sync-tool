import { lifecycle, rtc, sessionCreation, uncertainApplication } from './browser.mjs';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';

const root = path.resolve(import.meta.dirname, '..');
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };
const server = http.createServer((req, res) => {
  const p = path.join(root, decodeURIComponent(new URL(req.url, 'http://x').pathname));
  const file = fs.existsSync(p) && fs.statSync(p).isDirectory() ? path.join(p, 'index.html') : p;
  if (!file.startsWith(root) || !fs.existsSync(file)) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'content-type': types[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});
await new Promise((r) => server.listen(0, r));
const base = 'http://localhost:' + server.address().port + '/';

let failed = false;
const fail = (m) => { console.error('FAIL:', m); failed = true; };

const browser = await chromium.launch();
const ctx = await browser.newContext();
const errors = [];

const host = await ctx.newPage();
host.on('pageerror', (e) => errors.push(String(e)));
host.on('requestfailed', (r) => { if (r.url().startsWith(base)) errors.push('requestfailed ' + r.url()); });
await host.goto(base);
try {
  await host.waitForSelector('#host-view:not(.hidden)', { timeout: 8000 });
} catch { fail('Yönetici ekranı açılışta görünmedi (boş sayfa)'); }

const invite = await host.locator('#invite-url-preview').textContent();
if (!/#oturum=[a-z0-9]+/.test(invite || '')) fail('Davet linki oluşmadı: ' + invite);

// Özel frekans kontrolü
await host.evaluate(() => document.querySelector('#hz-custom-input') && 0);
if (!(await host.locator('#hz-custom-input').count())) fail('Özel frekans kutusu yok');

// Katılımcı aynı tarayıcıda bağlanır (BroadcastChannel)
const patient = await ctx.newPage();
patient.on('pageerror', (e) => errors.push(String(e)));
await patient.goto(invite.trim().replace(/^https?:\/\/[^#]*/, base));
try {
  await patient.waitForSelector('#patient-view:not(.hidden)', { timeout: 8000 });
} catch { fail('Katılımcı ekranı görünmedi'); }
try {
  await host.waitForFunction(() => /Bağlandı|Hazır/.test(document.getElementById('patient-status-text').textContent), null, { timeout: 8000 });
} catch { fail('Yönetici katılımcı bağlantısını görmedi'); }

// --- Önizleme / Uygula akışı ---
await patient.click('#patient-join-btn');
await host.click('#start-stop-btn');
await host.waitForFunction(() => window.__avDebug().status === 'running', null, { timeout: 5000 });
const pSpeed = () => patient.evaluate(() => window.__avDebug().speed);
const startSpeed = await pSpeed();
await host.click('[data-speed="1.9"]'); // oturum sırasında ayar değişir → çift görünüm kendiliğinden açılır
await host.waitForTimeout(1500);
if ((await pSpeed()) !== startSpeed) fail('Önizlemedeki hız katılımcıya sızdı');
if (!(await host.locator('#preview-bar').isVisible())) fail('Önizleme çubuğu görünmüyor');
// Oturum akarken çift görünüm (canlı + önizleme) açık olmalı
if (!(await host.locator('#host-live-canvas').isVisible())) fail('Çift görünüm açılmadı');
{
  // Etiketler doğru yarıda olmalı: üst = Önizleme, alt = Katılımcıya Görünen
  const pv = await host.locator('#host-preview-canvas').boundingBox();
  const lv = await host.locator('#host-live-canvas').boundingBox();
  const topTxt = (await host.locator('#stage-live-pill').textContent()).trim();
  const botTxt = (await host.locator('#dual-preview-label').textContent()).trim();
  const botBox = await host.locator('#dual-preview-label').boundingBox();
  if (!(pv.y < lv.y)) fail('Önizleme alanı canlı alanın üstünde değil');
  if (topTxt !== 'Önizleme') fail('Üst etiket Önizleme olmalı: ' + topTxt);
  if (botTxt !== 'Katılımcıya Görünen') fail('Alt etiket Katılımcıya Görünen olmalı: ' + botTxt);
  if (!(botBox.y >= lv.y)) fail('Alt etiket canlı alanın içinde değil');
}
// Oturum bitince önizleme sınırsız çalışmamalı: ~10 sn sonra kendiliğinden kapanır, kısa bekleme başlar
await host.waitForFunction(() => window.__avDebug().previewOn === false, null, { timeout: 40000 }).catch(() => fail('Oturum dışı önizleme 10 sn sonra kapanmadı (sınırsız çalışıyor)'));
await host.waitForTimeout(300);
if (await host.locator('#preview-toggle-btn').isEnabled()) fail('Önizleme sonrası kısa bekleme süresi yok');
await host.waitForFunction(() => window.__avDebug().status === 'idle', null, { timeout: 8000 });
await host.click('#start-stop-btn'); // önizleme ayarları başlarken uygulanır
await patient.waitForFunction(() => window.__avDebug().speed === 1.9, null, { timeout: 4000 }).catch(() => fail('Uygula sonrası hız katılımcıya ulaşmadı'));
await patient.waitForFunction(() => Math.abs(window.__avDebug().speedEff - 1.9) < 0.05, null, { timeout: 4000 }).catch(() => fail('Hız yumuşak geçişle hedefe varmadı'));
// "Hemen uygula" modu: değişiklik anında katılımcıya gider, çift görünüm açılmaz
await host.click('#apply-mode-instant');
await host.click('[data-speed="0.7"]');
await patient.waitForFunction(() => window.__avDebug().speed === 0.7, null, { timeout: 3000 }).catch(() => fail('Hemen uygula modunda hız katılımcıya gitmedi'));
if (await host.locator('#host-live-canvas').isVisible()) fail('Hemen uygula modunda çift görünüm açıldı');
if (await host.locator('#preview-toggle-btn').isEnabled()) fail('Hemen uygula modunda oynarken önizleme butonu pasif olmalı');
await host.click('#apply-mode-preview');
await host.click('#start-stop-btn');

// Katılımcı olmadan da önizleme bu ekranda oynar (10 sn sınırlı)
const solo = await ctx.newPage();
await solo.goto(base);
await solo.waitForSelector('#host-view:not(.hidden)');
await solo.click('#preview-toggle-btn');
if ((await solo.evaluate(() => window.__avDebug().previewOn)) !== true) fail('Katılımcısız önizleme açılamadı');
if (await solo.locator('#open-preview-tab-btn').count()) fail('Test sekmesi butonu hâlâ duruyor');
await solo.close();

// --- Mobil yönetici görünümü ---
const mobile = await browser.newContext({ viewport: { width: 390, height: 780 }, hasTouch: true });
const m = await mobile.newPage();
await m.goto(base);
await m.waitForSelector('#host-view:not(.hidden)');
const box = await m.locator('.stage-transport-bar').boundingBox();
if (!box || Math.abs(box.y + box.height - 780) > 2) fail('Mobilde başlat/durdur çubuğu ekranın altına sabit değil');
const overflow = await m.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
if (overflow) fail('Mobilde yatay taşma var');

if (errors.length) fail('Konsol/ağ hataları: ' + errors.join(' | '));
await sessionCreation(browser, base);
await lifecycle(browser, base);
await uncertainApplication(browser, base);
await rtc(browser, base);
await browser.close();
server.close();
if (failed) process.exit(1);
console.log('OK: smoke test geçti');
