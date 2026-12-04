/**
 * 截图剧情详情页的「登场角色」区块，验证换装角色归并效果。
 * Usage: node build/_shot_cast.mjs <storyId> <outName>
 */
import puppeteer from 'puppeteer-core';
import fs from 'fs';

const storyId = process.argv[2] || '54';
const outName = process.argv[3] || `cast_${storyId}`;
const base = 'http://localhost:5273';

const CHROME_CANDIDATES = [
    process.env.LOCALAPPDATA + '\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
];
const exe = CHROME_CANDIDATES.find(p => p && fs.existsSync(p));
if (!exe) { console.error('no chrome found'); process.exit(1); }

const browser = await puppeteer.launch({
    executablePath: exe,
    headless: 'new',
    args: ['--no-sandbox', '--window-size=1200,1600'],
    defaultViewport: { width: 1100, height: 1500, deviceScaleFactor: 1.5 },
});
const page = await browser.newPage();
page.on('console', m => { if (m.type() === 'error') console.log('[page]', m.text().slice(0, 120)); });
await page.goto(`${base}/story/${storyId}`, { waitUntil: 'networkidle2', timeout: 60000 });
await new Promise(r => setTimeout(r, 4500));

// 滚动到登场角色区块并截图；顺便抓出区块里的角色名文本
const res = await page.evaluate(() => {
    const h2 = [...document.querySelectorAll('h2')]
        .find(x => x.textContent?.includes('登场角色'));
    if (!h2) return { found: false, names: [] };
    const sec = h2.closest('section') || h2.parentElement;
    // 展开折叠（若有「展开」按钮）
    const btn = [...(sec?.querySelectorAll('button') || [])]
        .find(b => /展开|Expand/.test(b.textContent || ''));
    if (btn) btn.click();
    sec?.scrollIntoView({ block: 'start' });
    const cards = [...(sec?.querySelectorAll('img') || [])]
        .map(i => i.alt || i.title || '').filter(Boolean);
    return { found: true, names: cards };
});
await new Promise(r => setTimeout(r, 1200));
await page.screenshot({ path: `E:/test/nikke-web/_update_check/${outName}.png` });
console.log(JSON.stringify(res));
await browser.close();
