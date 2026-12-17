const { test } = require('node:test');
const assert = require('node:assert/strict');
const catalogue = require('../pole-shift-catalogue.js');

const options = { year: 2027, solarTime: '22:00', mode: 'standard', longitude: -99.259, latitude: -34.22,
    metadata: { pole: '15 N, 90 E', habitat: '40 N, 100 W', shiftedHabitat: '34.22 S, 99.259 W', style: 'Frontier contrast', projection: 'Navigation polar' } };

test('optimized editions have exactly 12 or 4 charts with four shared dates', () => {
    const standard = catalogue.plan(options);
    assert.equal(standard.length, 12);
    for (let i = 0; i < standard.length; i += 3) {
        assert.deepEqual(standard.slice(i, i + 3).map(entry => entry.id), ['overview', 'navigation', 'detail']);
        assert.equal(new Set(standard.slice(i, i + 3).map(entry => entry.utc.getTime())).size, 1);
    }
    const compact = catalogue.plan({ ...options, mode: 'compact' });
    assert.equal(compact.length, 4);
    assert.ok(compact.every(entry => entry.id === 'overview'));
    assert.deepEqual(compact.map(entry => entry.month), ['March', 'June', 'September', 'December']);
    assert.match(compact[0].season, /^Autumn/);
    assert.match(catalogue.plan({ ...options, latitude: 40 })[0].season, /^Spring/);
    assert.equal(catalogue.plan({ ...options, latitude: 0 })[0].season, 'Equatorial reference');
});

test('UTC instants round-trip to the same solar observing date/hour for all longitudes', () => {
    for (const longitude of [-180, -99.259, -15, 0, 15, 179.999, 180]) {
        for (const solarTime of ['00:00', '22:00', '23:59']) {
            for (const entry of catalogue.plan({ ...options, longitude, solarTime })) {
                const solar = new Date(entry.utc.getTime() + longitude * 240000);
                assert.ok(Math.abs(solar.getTime() - Date.parse(`${entry.solarDate}T${solarTime}:00Z`)) <= 1);
            }
        }
    }
    assert.equal(catalogue.plan({ ...options, longitude: -180 })[0].utc.toISOString(), '2027-03-22T10:00:00.000Z');
});

test('invalid dates, editions and undefined polar longitude are rejected', () => {
    for (const change of [{ year: 2027.5 }, { year: 1899 }, { solarTime: '24:00' }, { solarTime: '' }, { mode: 'all' }, { longitude: NaN }, { longitudeDefined: false }]) {
        assert.throws(() => catalogue.plan({ ...options, ...change }));
    }
});

test('PDF byte offsets, pages, progress and cancellation are correct', async () => {
    const progress = [], rendered = [];
    const pdf = await catalogue.generate({ ...options, mode: 'compact' }, entry => {
        rendered.push(entry.id);
        return { width: 1, height: 1, bytes: new Uint8Array([255, 216, 255, 217]) };
    }, { progress: done => progress.push(done) });
    const bytes = Buffer.from(await pdf.arrayBuffer());
    const text = bytes.toString('latin1');
    assert.ok(text.startsWith('%PDF-1.4'));
    assert.ok(text.includes('/Count 6'));
    assert.equal((text.match(/\/Subtype \/Image/g) || []).length, 4);
    const xref = Number(text.match(/startxref\n(\d+)/)[1]);
    assert.equal(bytes.subarray(xref, xref + 4).toString(), 'xref');
    for (const match of text.matchAll(/(\d{10}) 00000 n/g)) {
        assert.match(bytes.subarray(Number(match[1]), Number(match[1]) + 18).toString('latin1'), /^\d+ 0 obj\n/);
    }
    assert.deepEqual(rendered, ['overview', 'overview', 'overview', 'overview']);
    assert.deepEqual(progress, [0, 1, 2, 3, 4]);
    const controller = new AbortController();
    await assert.rejects(catalogue.generate(options, () => { throw new Error('must not render'); }, {
        signal: controller.signal, progress: () => controller.abort(),
    }), { name: 'AbortError' });
});

test('one-night navigation follows six two-hour instants across solar midnight and year end', () => {
    const entries = catalogue.plan({ ...options, mode: 'night', solarDate: '2027-12-31', solarTime: '18:00' });
    assert.equal(entries.length, 6);
    assert.deepEqual(entries.map(entry => entry.solarTime), ['18:00', '20:00', '22:00', '00:00', '02:00', '04:00']);
    assert.equal(entries[3].solarDate, '2028-01-01');
    for (let i = 0; i < entries.length; i++) {
        const solar = new Date(entries[i].utc.getTime() + options.longitude * 240000);
        assert.equal(solar.toISOString().slice(0, 16), `${entries[i].solarDate}T${entries[i].solarTime}`);
        if (i) assert.equal(entries[i].utc.getTime() - entries[i - 1].utc.getTime(), 7200000);
    }
    for (const solarDate of ['2027-02-30', '2027-13-01', '', undefined]) {
        assert.throws(() => catalogue.plan({ ...options, mode: 'night', solarDate }));
    }
});

test('direction finder produces four views of exactly the same UTC instant', () => {
    const entries = catalogue.plan({ ...options, mode: 'direction', solarDate: '2027-06-21' });
    assert.deepEqual(entries.map(entry => entry.id), ['direction-overview', 'north-pole', 'south-pole', 'star-tracks']);
    assert.equal(new Set(entries.map(entry => entry.utc.getTime())).size, 1);
    for (const entry of entries) {
        const solar = new Date(entry.utc.getTime() + options.longitude * 240000);
        assert.equal(solar.toISOString().slice(0, 16), '2027-06-21T22:00');
    }
});

test('circumpolar classification matches independent extrema over a complete sidereal rotation', () => {
    const rad = Math.PI / 180;
    for (const latitude of [-75, -34.22, 0, 40, 75]) {
        for (const dec of [-80, -60, -20, 0, 20, 60, 80]) {
            const samples = Array.from({ length: 721 }, (_, i) => Math.sin(latitude * rad) * Math.sin(dec * rad) + Math.cos(latitude * rad) * Math.cos(dec * rad) * Math.cos(i * Math.PI / 360));
            const expected = Math.min(...samples) > 1e-10 ? 'circumpolar' : Math.max(...samples) < -1e-10 ? 'never-rises' : 'rises-and-sets';
            assert.equal(catalogue.classifyStar(dec, latitude), expected);
        }
    }
    assert.equal(catalogue.classifyStar(89.2641, -34), 'never-rises');
    assert.equal(catalogue.classifyStar(-63, -34), 'circumpolar');
});

test('pole close-up geometry keeps poles centered and altitude based on the habitat horizon', () => {
    const north = { x: 0, y: 0, z: 1 }, south = { x: 0, y: 0, z: -1 };
    const zenith = { x: Math.cos(-34 * Math.PI / 180), y: 0, z: Math.sin(-34 * Math.PI / 180) };
    const n = catalogue.polarCoordinates(north, north, zenith), s = catalogue.polarCoordinates(south, south, zenith);
    assert.equal(Math.hypot(n.x, n.y), 0);
    assert.ok(Math.abs(n.altitude + 34) < 1e-10);
    assert.ok(Math.abs(s.altitude - 34) < 1e-10);
    const angle = 50 * Math.PI / 180;
    const rim = catalogue.polarCoordinates({ x: Math.sin(angle), y: 0, z: Math.cos(angle) }, north, zenith);
    assert.ok(Math.abs(Math.hypot(rim.x, rim.y) - 1) < 1e-10);
    assert.equal(catalogue.polarCoordinates(south, north, zenith), null);
    const horizon = catalogue.polarCoordinates({ x: Math.sin(34 * Math.PI / 180), y: 0, z: Math.cos(34 * Math.PI / 180) }, north, zenith);
    assert.ok(Math.abs(horizon.altitude) < 1e-10);
});

test('observation altitude and true azimuth agree with independent 3D horizon vectors', () => {
    const rad = Math.PI / 180;
    for (let i = 0; i < 300; i++) {
        const latitude = -80 + i * 17.3 % 160, lst = i * 53.1 % 360;
        const star = { name: 'Reference', ra: i * 29.7 % 360, dec: -85 + i * 19.1 % 170, mag: 2 };
        const v = [Math.cos(star.dec * rad) * Math.cos(star.ra * rad), Math.cos(star.dec * rad) * Math.sin(star.ra * rad), Math.sin(star.dec * rad)];
        const up = [Math.cos(latitude * rad) * Math.cos(lst * rad), Math.cos(latitude * rad) * Math.sin(lst * rad), Math.sin(latitude * rad)];
        const east = [-Math.sin(lst * rad), Math.cos(lst * rad), 0];
        const north = [-Math.sin(latitude * rad) * Math.cos(lst * rad), -Math.sin(latitude * rad) * Math.sin(lst * rad), Math.cos(latitude * rad)];
        const dot = a => a.reduce((sum, value, index) => sum + value * v[index], 0);
        const actual = catalogue.observe(star, latitude, lst);
        assert.ok(Math.abs(actual.altitude - Math.asin(dot(up)) / rad) < 1e-9);
        const azimuth = (Math.atan2(dot(east), dot(north)) / rad + 360) % 360;
        assert.ok(Math.abs(actual.azimuth - azimuth) < 1e-9);
    }
    assert.equal(catalogue.observe({ ra: 90, dec: 0, mag: 1 }, 0, 0).azimuth, 90);
    assert.equal(catalogue.observe({ ra: 270, dec: 0, mag: 1 }, 0, 0).azimuth, 270);
    assert.equal(catalogue.observe({ ra: 0, dec: 40, mag: 1 }, 40, 0).azimuth, null);
});

test('limits are inclusive, brighter means smaller magnitude, and invalid settings are rejected', () => {
    const limits = catalogue.settings({ minAltitude: 15, maxMagnitude: 3.5 });
    assert.equal(catalogue.eligible({ mag: 3.5 }, 15, limits), true);
    assert.equal(catalogue.eligible({ mag: -1.46 }, 45, limits), true);
    assert.equal(catalogue.eligible({ mag: 3.51 }, 45, limits), false);
    assert.equal(catalogue.eligible({ mag: 1 }, 14.99, limits), false);
    for (const change of [{ minAltitude: -1 }, { minAltitude: 90 }, { minAltitude: NaN }, { maxMagnitude: 7 }, { maxMagnitude: NaN }, { preset: 'invalid' }]) assert.throws(() => catalogue.plan({ ...options, ...change }));
    assert.equal(catalogue.plan({ ...options, preset: 'field' })[2].labelMode, 'standard');
});

test('observation tables are grouped by UTC, paginate all eligible stars, and handle no targets', async () => {
    const referenceStars = Array.from({ length: 65 }, (_, i) => ({ name: `Reference ${i}`, ra: 0, dec: 0, mag: 1 }));
    const opts = { ...options, latitude: 0, longitude: 0, includeTables: true, referenceStars, siderealAt: () => 0 };
    const entries = catalogue.plan(opts);
    const groups = catalogue.observationGroups(opts, entries);
    assert.equal(groups.length, 4);
    assert.equal(groups[0].rows.length, 65);
    assert.deepEqual(groups[0].charts, [3, 4, 5]);
    const image = () => ({ width: 1, height: 1, bytes: new Uint8Array([255, 216, 255, 217]) });
    const pdf = await catalogue.generate(opts, image);
    assert.deepEqual(pdf.catalogueSummary, { charts: 12, tablePages: 12, pages: 26 });
    assert.ok((await pdf.text()).includes('Undefined \\(zenith\\)'));
    const empty = await catalogue.generate({ ...opts, mode: 'compact', maxMagnitude: -2 }, image);
    assert.deepEqual(empty.catalogueSummary, { charts: 4, tablePages: 4, pages: 10 });
    assert.match(await empty.text(), /No named reference stars meet these limits/);
});

test('altitude clipping keeps exact threshold intersections and separates hidden arcs', () => {
    const rad = Math.PI / 180, up = { x: 0, y: 0, z: 1 };
    const vector = altitude => ({ x: Math.cos(altitude * rad), y: 0, z: Math.sin(altitude * rad) });
    const clipped = catalogue.clipAltitude([vector(30), vector(0), vector(40)], up, 15);
    assert.ok(clipped.includes(null));
    for (const v of clipped.filter(Boolean)) assert.ok(Math.asin(v.z) / rad >= 15 - 1e-8);
    assert.ok(clipped.filter(Boolean).some(v => Math.abs(Math.asin(v.z) / rad - 15) < 1e-8));
});
