// Run after changing any chart asset, and publish the updated HTML with it.
// The content fingerprint gives browsers a new URL for a changed asset bundle.
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const root = path.resolve(__dirname, '..');
const files = ['pole-shift-star-chart.css', 'pole-shift-star-chart-assets.js', 'pole-shift-catalogue.js', 'pole-shift-star-chart.js'];
const hash = createHash('sha256');
for (const name of files) { hash.update(name); hash.update(fs.readFileSync(path.join(root, name))); }
const version = hash.digest('hex').slice(0, 12);
const filename = path.join(root, 'pole-shift-star-chart.html');
let html = fs.readFileSync(filename, 'utf8');
for (const name of files) {
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const expression = new RegExp(`((?:src|href)=")${escaped}(?:\\?[^"<>]*)?(")`, 'g');
    let matches = 0;
    html = html.replace(expression, (_, before, after) => { matches++; return `${before}${name}?v=${version}${after}`; });
    if (matches !== 1) throw new Error(`Expected one page reference to ${name}, found ${matches}`);
}
fs.writeFileSync(filename, html);
console.log(`Updated chart asset fingerprint: ${version}`);
