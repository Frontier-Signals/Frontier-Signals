// Optional: install Playwright or set PLAYWRIGHT_MODULE to its installed path.
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const { pathToFileURL } = require('node:url');
const http = require('node:http');
const { createHash } = require('node:crypto');
const root = path.resolve(__dirname, '..');
const output = path.join(root, 'output/pdf/catalogue-verification');
fs.mkdirSync(output, { recursive: true });
const server = http.createServer((request, response) => {
    const filename = path.resolve(root, '.' + new URL(request.url, 'http://localhost').pathname);
    if (!filename.startsWith(root + path.sep)) return response.writeHead(403).end();
    fs.readFile(filename, (error, bytes) => {
        if (error) return response.writeHead(404).end();
        const type = { '.js': 'text/javascript', '.html': 'text/html', '.css': 'text/css', '.jpeg': 'image/jpeg', '.jpg': 'image/jpeg', '.png': 'image/png' };
        response.setHeader('Content-Type', type[path.extname(filename)] || 'application/octet-stream');
        response.end(bytes);
    });
});

(async () => {
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    let browser;
    try {
        browser = await chromium.launch({ headless: true, channel: process.env.PLAYWRIGHT_CHANNEL || 'msedge' });
        for (const direct of [true, false]) {
            const context = await browser.newContext({ timezoneId: direct ? 'America/Denver' : 'Asia/Kolkata', viewport: { width: 1600, height: 1100 } });
            const page = await context.newPage();
            const errors = [];
            page.on('pageerror', error => errors.push(String(error)));
            await page.route('**/*', route => /^(file:|data:|http:\/\/127\.0\.0\.1:)/.test(route.request().url()) ? route.continue() : route.abort());
            await page.addInitScript(() => {
                globalThis.catalogueText = [];
                const originalFill = CanvasRenderingContext2D.prototype.fillText;
                CanvasRenderingContext2D.prototype.fillText = function(text, ...args) {
                    if (this.canvas.width === 2000) globalThis.catalogueText.push(String(text));
                    return originalFill.call(this, text, ...args);
                };
                const original = CanvasRenderingContext2D.prototype.getImageData;
                CanvasRenderingContext2D.prototype.getImageData = function(...args) {
                    const result = original.apply(this, args);
                    if (result.width === 1000) globalThis.textureReady = true;
                    return result;
                };
            });
            await page.goto(direct ? pathToFileURL(path.join(root, 'pole-shift-star-chart.html')).href : `http://127.0.0.1:${server.address().port}/pole-shift-star-chart.html`);
            await page.waitForFunction(() => globalThis.textureReady);
            await page.getByRole('button', { name: 'Ben Davidson', exact: true }).click();
            await page.locator('#pssc-catalogue-year').fill('2027');
            await page.locator('#pssc-catalogue-time').fill('22:00');
            if (!direct) {
                await page.locator('#pssc-theme').selectOption('parchment');
                await page.locator('#pssc-projection').selectOption('stereographic');
                await page.locator('#pssc-catalogue-preset').selectOption('field');
                assert.equal(await page.locator('#pssc-catalogue-altitude').inputValue(), '15');
                assert.equal(await page.locator('#pssc-catalogue-magnitude').inputValue(), '3.5');
            } else {
                await page.locator('#pssc-catalogue-altitude').fill('10');
                await page.locator('#pssc-catalogue-magnitude').fill('4');
            }
            // Choose a highlight and non-default extent to check complete restoration.
            await page.locator('#pssc-visible-mode').selectOption('full');
            await page.locator('#pssc-object-search').selectOption('polaris');
            const snapshot = async () => {
                const result = await page.evaluate(() => ({ inputs: [...document.querySelectorAll('input,select')].filter(element => !element.id.startsWith('pssc-catalogue')).map(element => [element.id, element.value, element.checked]), image: document.querySelector('#pssc-map-canvas').toDataURL() }));
                result.image = createHash('sha256').update(result.image).digest('hex');
                return result;
            };
            const original = await snapshot();
            for (const mode of ['standard', 'compact', 'night', 'direction']) {
                await page.locator('#pssc-catalogue-mode').selectOption(mode);
                if (mode === 'night' || mode === 'direction') {
                    await page.locator('#pssc-catalogue-date').fill('2027-12-31');
                    await page.locator('#pssc-catalogue-time').fill(mode === 'night' ? '18:00' : '22:00');
                }
                await page.evaluate(() => { globalThis.catalogueText = []; });
                const downloadEvent = page.waitForEvent('download', { timeout: 90000 });
                await page.locator('#pssc-catalogue-generate').click();
                const download = await downloadEvent;
                assert.equal(await download.failure(), null);
                const filename = path.join(output, `${direct ? 'file' : 'http'}-${mode}.pdf`);
                await download.saveAs(filename);
                const charts = { standard: 12, compact: 4, night: 6, direction: 4 }[mode];
                const content = fs.readFileSync(filename).toString('latin1');
                const pages = Number(content.match(/\/Type \/Pages \/Count (\d+)/)[1]);
                assert.ok(pages > charts + 2);
                assert.ok(content.includes('Reference-star observations'));
                assert.match(await page.locator('#pssc-catalogue-status').innerText(), new RegExp(`${pages} PDF pages`));
                if (mode === 'direction') {
                    const text = await page.evaluate(() => globalThis.catalogueText);
                    assert.ok(text.some(line => /North celestial pole: 34.22.*below horizon/.test(line)));
                    assert.ok(text.some(line => /South celestial pole: 34.22.*above horizon/.test(line)));
                    assert.ok(text.some(line => /Sidereal tracks|No bright circumpolar/.test(line)));
                }
                assert.deepEqual(await snapshot(), original);
                console.log(`PASS ${direct ? 'FILE' : 'HTTP'} ${mode}: ${fs.statSync(filename).size} bytes; live chart unchanged.`);
            }
            if (direct) {
                await page.getByRole('button', { name: 'Default', exact: true }).click();
                const northSnapshot = await snapshot();
                await page.evaluate(() => { globalThis.catalogueText = []; });
                const downloadEvent = page.waitForEvent('download');
                await page.locator('#pssc-catalogue-generate').click();
                const download = await downloadEvent;
                await download.saveAs(path.join(output, 'file-north-direction.pdf'));
                const text = await page.evaluate(() => globalThis.catalogueText);
                assert.ok(text.some(line => /North celestial pole: 40.00.*above horizon/.test(line)));
                assert.ok(text.some(line => /South celestial pole: 40.00.*below horizon/.test(line)));
                assert.deepEqual(await snapshot(), northSnapshot);
                await page.getByRole('button', { name: 'Ben Davidson', exact: true }).click();
                await page.locator('#pssc-catalogue-mode').selectOption('compact');
                await page.locator('#pssc-catalogue-time').fill('22:00');
                await page.locator('#pssc-catalogue-tables').uncheck();
                let tableDownload = page.waitForEvent('download');
                await page.locator('#pssc-catalogue-generate').click();
                await (await tableDownload).saveAs(path.join(output, 'file-no-tables.pdf'));
                assert.match(await page.locator('#pssc-catalogue-status').innerText(), /6 PDF pages/);
                await page.locator('#pssc-catalogue-tables').check();
                await page.locator('#pssc-catalogue-altitude').fill('89');
                await page.locator('#pssc-catalogue-magnitude').fill('-2');
                tableDownload = page.waitForEvent('download');
                await page.locator('#pssc-catalogue-generate').click();
                await (await tableDownload).saveAs(path.join(output, 'file-empty-tables.pdf'));
                assert.match(await page.locator('#pssc-catalogue-status').innerText(), /10 PDF pages/);
                await page.locator('#pssc-catalogue-altitude').fill('10');
                await page.locator('#pssc-catalogue-magnitude').fill('4');
            }
            let downloaded = false;
            const beforeCancellation = await snapshot();
            page.on('download', () => { downloaded = true; });
            await page.locator('#pssc-catalogue-mode').selectOption('standard');
            await page.locator('#pssc-catalogue-generate').click();
            await page.locator('#pssc-catalogue-cancel').click();
            await page.waitForFunction(() => document.querySelector('#pssc-catalogue-status').textContent.includes('cancelled'));
            assert.equal(downloaded, false);
            assert.deepEqual(await snapshot(), beforeCancellation);
            await page.locator('#pssc-habitat-lat-input').fill('15');
            await page.locator('#pssc-habitat-lat-input').dispatchEvent('change');
            await page.locator('#pssc-habitat-lon-input').fill('90');
            await page.locator('#pssc-habitat-lon-input').dispatchEvent('change');
            await page.locator('#pssc-catalogue-generate').click();
            assert.match(await page.locator('#pssc-catalogue-status').innerText(), /undefined at a geographic pole/);
            assert.deepEqual(errors, []);
            await context.close();
        }
    } finally {
        if (browser) await browser.close();
        server.close();
    }
})().catch(error => { console.error(error); process.exitCode = 1; });
