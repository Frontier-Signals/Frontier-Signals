// Optional regression for idle/busy controls and cached/missing assets.
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'pole-shift-star-chart.html'), 'utf8');
const versions = [...html.matchAll(/(?:src|href)="pole-shift[^"?]+\?v=([a-f\d]{12})"/g)];
assert.equal(versions.length, 4);
assert.equal(new Set(versions.map(match => match[1])).size, 1);

(async () => {
    const browser = await chromium.launch({ headless: true, channel: process.env.PLAYWRIGHT_CHANNEL || 'msedge' });
    try {
        for (const scenario of ['normal', 'older-css', 'missing-catalogue', 'scripts-disabled']) {
            const context = await browser.newContext({ javaScriptEnabled: scenario !== 'scripts-disabled', viewport: { width: 1400, height: 1000 } });
            const page = await context.newPage();
            await page.route('**/*', route => {
                const url = route.request().url();
                const name = path.posix.basename(new URL(url).pathname);
                if (scenario === 'missing-catalogue' && name === 'pole-shift-catalogue.js') return route.abort();
                if (scenario === 'older-css' && name === 'pole-shift-star-chart.css') {
                    const body = fs.readFileSync(path.join(root, name), 'utf8')
                        .replace(/#pssc-catalogue-cancel\[hidden\], #pssc-catalogue-progress\[hidden\]\s*\{[^}]*\}/g, '')
                        .replace(/\.pssc-control-row\[hidden\]\s*\{[^}]*\}/g, '');
                    return route.fulfill({ contentType: 'text/css', body });
                }
                return /^(file:|data:)/.test(url) ? route.continue() : route.abort();
            });
            if (!['scripts-disabled', 'missing-catalogue'].includes(scenario)) {
                await page.addInitScript(() => {
                    const read = CanvasRenderingContext2D.prototype.getImageData;
                    CanvasRenderingContext2D.prototype.getImageData = function(...args) {
                        const result = read.apply(this, args);
                        if (result.width === 1000) globalThis.textureReady = true;
                        return result;
                    };
                });
            }
            await page.goto(pathToFileURL(path.join(root, 'pole-shift-star-chart.html')).href);
            const generate = page.locator('#pssc-catalogue-generate');
            const cancel = page.locator('#pssc-catalogue-cancel');
            const progress = page.locator('#pssc-catalogue-progress');
            assert.equal(await cancel.isVisible(), false);
            assert.equal(await page.locator('#pssc-catalogue-date-row').isVisible(), false);
            if (scenario === 'scripts-disabled') {
                assert.equal(await generate.isDisabled(), true);
                assert.ok(await page.locator('noscript').isVisible());
            } else if (scenario === 'missing-catalogue') {
                assert.equal(await generate.isDisabled(), true);
                assert.match(await page.locator('#pssc-catalogue-status').innerText(), /could not load/);
            } else {
                await page.waitForFunction(() => globalThis.textureReady);
                assert.equal(await generate.isDisabled(), false);
                for (const mode of ['night', 'direction', 'standard', 'compact']) {
                    await page.locator('#pssc-catalogue-mode').selectOption(mode);
                    const dated = ['night', 'direction'].includes(mode);
                    assert.equal(await page.locator('#pssc-catalogue-date-row').isVisible(), dated);
                    assert.equal(await page.locator('#pssc-catalogue-year-row').isVisible(), !dated);
                    assert.equal(await cancel.isVisible(), false);
                    if (dated) assert.match(await page.locator('#pssc-catalogue-date').inputValue(), /^\d{4}-\d{2}-\d{2}$/);
                }
                if (scenario === 'normal') {
                    const scheme = await page.locator('#pssc-catalogue-time').evaluate(element => getComputedStyle(element).colorScheme);
                    assert.equal(scheme, 'dark');
                }
                await page.locator('#pssc-catalogue-mode').selectOption('standard');
                await generate.click();
                assert.equal(await generate.isDisabled(), true);
                assert.equal(await generate.innerText(), 'Generating PDF...');
                assert.equal(await cancel.isVisible(), true);
                assert.equal(await progress.isVisible(), true);
                await cancel.click();
                await page.waitForFunction(() => document.querySelector('#pssc-catalogue-status').textContent.includes('cancelled'));
                assert.equal(await cancel.isVisible(), false);
                assert.equal(await generate.isDisabled(), false);
                assert.equal(await generate.innerText(), 'Download PDF Catalogue');
                await page.locator('#pssc-catalogue-mode').selectOption('compact');
                const downloadEvent = page.waitForEvent('download');
                await generate.click();
                assert.equal(await (await downloadEvent).failure(), null);
                assert.equal(await cancel.isVisible(), false);
                assert.equal(await progress.isVisible(), false);
                assert.equal(await generate.isDisabled(), false);
                await page.locator('#pssc-catalogue-altitude').fill('90');
                await generate.click();
                assert.match(await page.locator('#pssc-catalogue-status').innerText(), /minimum altitude/);
                assert.equal(await cancel.isVisible(), false);
                assert.equal(await generate.isDisabled(), false);
            }
            console.log(`PASS ${scenario}: correct initial controls, date visibility, and recovery states.`);
            await context.close();
        }
    } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
