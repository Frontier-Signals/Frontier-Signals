/* Offline catalogue planning and PDF assembly. No server or CDN required. */
const PoleShiftCatalogue = (() => {
    const profiles = [
        { id: 'overview', title: 'Overview', labelMode: 'essential', skyFilter: 'all', altitudeGrid: false, description: 'Full star field, constellation figures, restrained labels.' },
        { id: 'navigation', title: 'Navigation', labelMode: 'standard', skyFilter: 'navigation', altitudeGrid: true, description: 'Bright navigation stars and asterisms with altitude guides.' },
        { id: 'detail', title: 'Detailed reference', labelMode: 'dense', skyFilter: 'all', altitudeGrid: true, description: 'Full star field with additional named-star and constellation labels.' },
    ];
    const dates = [
        { month: 2, day: 21, name: 'March', north: 'Spring', south: 'Autumn' },
        { month: 5, day: 21, name: 'June', north: 'Summer', south: 'Winter' },
        { month: 8, day: 23, name: 'September', north: 'Autumn', south: 'Spring' },
        { month: 11, day: 21, name: 'December', north: 'Winter', south: 'Summer' },
    ];

    function settings({ minAltitude = 0, maxMagnitude = 6.6, preset = 'selected' } = {}) {
        if (!Number.isFinite(minAltitude) || minAltitude < 0 || minAltitude > 89) throw new Error('Choose a minimum altitude from 0 to 89 degrees.');
        if (!Number.isFinite(maxMagnitude) || maxMagnitude < -2 || maxMagnitude > 6.6) throw new Error('Choose a star magnitude limit from -2 to 6.6.');
        if (!['selected', 'field'].includes(preset)) throw new Error('Choose a valid output preset.');
        return { minAltitude, maxMagnitude, preset };
    }

    function observe(star, latitude, localSiderealDegrees) {
        const rad = Math.PI / 180, phi = latitude * rad, dec = star.dec * rad, h = (localSiderealDegrees - star.ra) * rad;
        const east = -Math.cos(dec) * Math.sin(h);
        const north = Math.cos(phi) * Math.sin(dec) - Math.sin(phi) * Math.cos(dec) * Math.cos(h);
        const up = Math.sin(phi) * Math.sin(dec) + Math.cos(phi) * Math.cos(dec) * Math.cos(h);
        return { ...star, altitude: Math.asin(Math.max(-1, Math.min(1, up))) / rad,
            azimuth: Math.hypot(east, north) < 1e-10 ? null : ((Math.atan2(east, north) / rad) % 360 + 360) % 360 };
    }

    function eligible(star, altitude, limits) {
        return Number.isFinite(star.mag) && star.mag <= limits.maxMagnitude + 1e-10 && altitude >= limits.minAltitude - 1e-9;
    }

    function observationGroups(options, entries) {
        if (!Array.isArray(options.referenceStars) || typeof options.siderealAt !== 'function') throw new Error('Reference-star data are required for observation tables.');
        const limits = settings(options), groups = new Map();
        entries.forEach((entry, index) => {
            const key = entry.utc.getTime();
            if (!groups.has(key)) {
                const lst = options.siderealAt(entry.utc) + options.longitude;
                const rows = options.referenceStars.map(star => observe(star, options.latitude, lst))
                    .filter(star => eligible(star, star.altitude, limits))
                    .sort((a, b) => a.mag - b.mag || a.name.localeCompare(b.name));
                groups.set(key, { utc: entry.utc, solarDate: entry.solarDate, solarTime: entry.solarTime, charts: [], rows });
            }
            groups.get(key).charts.push(index + 3);
        });
        return [...groups.values()];
    }

    function clipAltitude(vectors, zenith, minAltitude) {
        const dot = v => v.x * zenith.x + v.y * zenith.y + v.z * zenith.z;
        const limit = Math.sin(minAltitude * Math.PI / 180), result = [];
        const inside = v => dot(v) >= limit - 1e-12;
        for (let i = 0; i < vectors.length; i++) {
            const b = vectors[i], a = vectors[i - 1];
            if (a && inside(a) !== inside(b)) {
                let low = 0, high = 1;
                for (let n = 0; n < 40; n++) {
                    const t = (low + high) / 2;
                    const v = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t };
                    const norm = Math.hypot(v.x, v.y, v.z);
                    const value = dot(v) / norm;
                    if ((value >= limit) === inside(a)) low = t; else high = t;
                }
                const t = (low + high) / 2, v = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t };
                const norm = Math.hypot(v.x, v.y, v.z);
                if (!inside(a)) result.push(null);
                result.push({ x: v.x / norm, y: v.y / norm, z: v.z / norm });
                if (inside(a)) result.push(null);
            }
            if (inside(b)) result.push(b);
        }
        return result;
    }

    function plan(options) {
        settings(options);
        const { year, solarTime, solarDate, mode, longitude, latitude, longitudeDefined = true } = options;
        if (!Number.isInteger(year) || year < 1900 || year > 2100) throw new Error('Choose a year from 1900 to 2100.');
        if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(solarTime)) throw new Error('Choose a valid habitat solar observing time.');
        if (!['standard', 'compact', 'night', 'direction'].includes(mode)) throw new Error('Choose a valid catalogue type.');
        if (!Number.isFinite(latitude) || Math.abs(latitude) > 90) throw new Error('Choose a valid habitat latitude.');
        if (!longitudeDefined || !Number.isFinite(longitude) || Math.abs(longitude) > 180) throw new Error('Habitat solar time is undefined at a geographic pole. Move the habitat away from the pole.');
        const [hours, minutes] = solarTime.split(':').map(Number);
        const labelMode = profile => options.preset === 'field' ? (profile.labelMode === 'dense' ? 'standard' : 'essential') : profile.labelMode;
        if (mode === 'night' || mode === 'direction') {
            const localDate = new Date(`${solarDate}T00:00:00Z`);
            if (!/^\d{4}-\d{2}-\d{2}$/.test(solarDate || '') || !Number.isFinite(localDate.getTime()) || localDate.toISOString().slice(0, 10) !== solarDate || localDate.getUTCFullYear() < 1900 || localDate.getUTCFullYear() > 2100) throw new Error('Choose a valid habitat solar date from 1900 to 2100.');
            const start = localDate.getTime() + (hours * 60 + minutes) * 60000;
            const variants = mode === 'night'
                ? Array.from({ length: 6 }, (_, index) => ({ ...profiles[1], id: `night-${index}`, title: `Navigation ${index + 1} of 6`, offset: index * 7200000,
                    description: `Two-hour progression from ${solarDate} ${solarTime} habitat solar time.` }))
                : [
                    { ...profiles[1], id: 'direction-overview', title: 'Direction overview', description: 'True horizon directions and bright-star reference patterns.' },
                    { ...profiles[2], id: 'north-pole', title: 'North pole finder', description: '50-degree pole region; shading is below horizon; star targets obey filters.' },
                    { ...profiles[2], id: 'south-pole', title: 'South pole finder', description: '50-degree pole region; no bright star marks the south celestial pole.' },
                    { ...profiles[1], id: 'star-tracks', title: 'Circumpolar star tracks', description: 'Bright circumpolar tracks over one sidereal rotation; arrows show motion.' },
                ];
            return variants.map(profile => {
                const local = new Date(start + (profile.offset || 0));
                return { ...profile, labelMode: labelMode(profile), month: mode === 'night' ? 'One-night' : 'Direction finder', season: mode === 'night' ? 'Two-hour sequence' : 'True geographic directions',
                    solarDate: local.toISOString().slice(0, 10), solarTime: local.toISOString().slice(11, 16),
                    utc: new Date(Math.round(local.getTime() - longitude * 240000)) };
            });
        }
        const variants = mode === 'compact' ? profiles.slice(0, 1) : profiles;
        return dates.flatMap(date => {
            const localInstant = Date.UTC(year, date.month, date.day, hours, minutes);
            const utc = new Date(Math.round(localInstant - longitude * 240000));
            const season = Math.abs(latitude) < 1e-8 ? 'Equatorial reference' : `${latitude >= 0 ? date.north : date.south} (${latitude >= 0 ? 'North' : 'South'})`;
            return variants.map(profile => ({ ...profile, labelMode: labelMode(profile), month: date.name, season,
                solarDate: `${year}-${String(date.month + 1).padStart(2, '0')}-${String(date.day).padStart(2, '0')}`,
                solarTime, utc: new Date(utc.getTime()) }));
        });
    }

    function classifyStar(declination, latitude) {
        const rad = Math.PI / 180;
        const fixed = Math.sin(latitude * rad) * Math.sin(declination * rad);
        const swing = Math.cos(latitude * rad) * Math.cos(declination * rad);
        if (fixed - swing > 1e-10) return 'circumpolar';
        if (fixed + swing < -1e-10) return 'never-rises';
        return 'rises-and-sets';
    }

    function polarCoordinates(vector, pole, zenith, cap = 50) {
        const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
        const angle = Math.acos(Math.max(-1, Math.min(1, dot(vector, pole))));
        if (angle > cap * Math.PI / 180 + 1e-10) return null;
        const along = dot(zenith, pole);
        let north = { x: zenith.x - along * pole.x, y: zenith.y - along * pole.y, z: zenith.z - along * pole.z };
        const length = Math.hypot(north.x, north.y, north.z);
        north = length > 1e-12 ? { x: north.x / length, y: north.y / length, z: north.z / length } : { x: 1, y: 0, z: 0 };
        const east = { x: north.y * pole.z - north.z * pole.y, y: north.z * pole.x - north.x * pole.z, z: north.x * pole.y - north.y * pole.x };
        const x = dot(vector, east), y = dot(vector, north), tangent = Math.hypot(x, y);
        const scale = tangent > 1e-12 ? angle / (cap * Math.PI / 180) / tangent : 0;
        return { x: scale * x, y: -scale * y, altitude: Math.asin(Math.max(-1, Math.min(1, dot(vector, zenith)))) * 180 / Math.PI };
    }

    // Minimal PDF 1.4 writer: searchable vector text and one JPEG chart per page.
    // Binary streams and xref offsets are measured as bytes, not JS string lengths.
    class Pdf {
        constructor() {
            this.objects = [null, null, null];
            this.pages = [];
            this.font = this.add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
            this.bold = this.add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>');
        }
        add(value) { this.objects.push(value); return this.objects.length - 1; }
        stream(bytes, attributes = '') {
            return this.add([encode(`<< /Length ${bytes.length} ${attributes} >>\nstream\n`), bytes, encode('\nendstream')]);
        }
        page(lines, image) {
            let imageRef;
            if (image) imageRef = this.stream(image.bytes, `/Type /XObject /Subtype /Image /Width ${image.width} /Height ${image.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode`);
            const commands = ['0.06 0.12 0.20 rg 0 768 612 24 re f'];
            for (const line of lines) {
                commands.push(`0.06 0.12 0.20 rg BT /${line.bold ? 'FB' : 'F'} ${line.size || 11} Tf 1 0 0 1 ${line.x || 36} ${line.y} Tm (${escapeText(line.text)}) Tj ET`);
            }
            if (imageRef) commands.push('q 540 0 0 540 36 122 cm /Chart Do Q');
            const content = this.stream(encode(commands.join('\n')));
            this.pages.push(this.add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F ${this.font} 0 R /FB ${this.bold} 0 R >> ${imageRef ? `/XObject << /Chart ${imageRef} 0 R >>` : ''} >> /Contents ${content} 0 R >>`));
        }
        finish() {
            this.objects[1] = '<< /Type /Catalog /Pages 2 0 R >>';
            this.objects[2] = `<< /Type /Pages /Count ${this.pages.length} /Kids [${this.pages.map(id => `${id} 0 R`).join(' ')}] >>`;
            const parts = [encode('%PDF-1.4\n%PSSC\n')], offsets = [0];
            let length = parts[0].length;
            for (let id = 1; id < this.objects.length; id++) {
                offsets.push(length);
                const object = this.objects[id];
                const chunks = [encode(`${id} 0 obj\n`), ...(Array.isArray(object) ? object : [encode(object)]), encode('\nendobj\n')];
                parts.push(...chunks);
                length += chunks.reduce((sum, chunk) => sum + chunk.length, 0);
            }
            parts.push(encode(`xref\n0 ${this.objects.length}\n0000000000 65535 f \n${offsets.slice(1).map(offset => `${String(offset).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${this.objects.length} /Root 1 0 R >>\nstartxref\n${length}\n%%EOF\n`));
            return new Blob(parts, { type: 'application/pdf' });
        }
    }
    const encode = text => new TextEncoder().encode(text);
    const ascii = text => String(text).replace(/\u00b0/g, ' deg').replace(/[^\x20-\x7e]/g, '-');
    const escapeText = text => ascii(text).replace(/[\\()]/g, '\\$&');
    const utcText = date => date.toISOString().slice(0, 19).replace('T', ' ') + ' UTC';

    function frontPages(pdf, options, entries) {
        const { metadata: m } = options;
        const night = options.mode === 'night', direction = options.mode === 'direction';
        const special = night || direction;
        const title = night ? 'One-night navigation' : direction ? 'Pole and direction finder' : 'Seasonal sky catalogue';
        pdf.page([
            { text: 'FRONTIER SIGNALS', y: 724, size: 12, bold: true },
            { text: title, y: 675, size: 28, bold: true },
            { text: `${special ? options.solarDate : options.year} | ${entries.length} charts | ${night ? 'Two-hour intervals' : direction ? 'Field reference' : options.mode === 'compact' ? 'Compact edition' : 'Standard edition'}`, y: 642, size: 15 },
            { text: night ? 'Six observing times over ten hours, continuing across solar midnight.' : direction ? 'Find the celestial poles and understand daily star motion.' : 'One habitat. Four seasonal views. A consistent local observing hour.', y: 602 },
            { text: 'YOUR SELECTED MODEL', y: 548, size: 12, bold: true },
            ...[
                `Selected surface pole: ${m.pole}`,
                `Original habitat: ${m.habitat}`,
                `Shifted habitat: ${m.shiftedHabitat}`,
                `Map style: ${m.style}`,
                `Projection: ${m.projection}${direction ? ' | Pole pages: equidistant close-ups' : ' | Visible sky only'}`,
                `Habitat mean solar ${night ? 'start' : 'observing'} time: ${options.solarTime}`,
            ].map((text, index) => ({ text, y: 520 - index * 25 })),
            { text: `Star limits: altitude >= ${options.minAltitude} deg | magnitude <= ${options.maxMagnitude}`, y: 367, size: 10 },
            { text: `Output: ${options.preset === 'field' ? 'Field print (larger labels, strong lines)' : 'Selected map style'} | Observation tables: ${options.includeTables ? 'included' : 'off'}`, y: 348, size: 10 },
            { text: 'TIME AND ORIENTATION', y: 324, size: 12, bold: true },
            { text: 'Each solar date is converted to UTC using the shifted habitat longitude.', y: 296 },
            { text: 'Mean solar time = UTC + 4 minutes per degree east; no daylight saving.', y: 276 },
            { text: 'The surface moves to the chosen pole; the celestial north axis stays fixed.', y: 256 },
            { text: 'Polaris remains the north pole guide and may be below your horizon.', y: 236 },
            { text: 'MODEL LIMITS', y: 184, size: 12, bold: true },
            { text: night ? 'This is a time sequence, not a twilight or darkness prediction.' : direction ? 'Pole close-ups include below-horizon context, shaded and clearly marked.' : 'Representative dates, not exact equinoxes or solstices. Seasons follow', y: 158 },
            { text: night ? 'Some selected hours may fall in daylight, especially at high latitudes.' : direction ? 'All bearings are true geographic directions, not magnetic compass bearings.' : 'the shifted hemisphere. Equatorial habitats use month-based references.', y: 140 },
            { text: 'Fixed catalogue epoch; no long-term precession. Planets and Moon are approximate.', y: 112, size: 10 },
            { text: 'Pole presets are hypothetical. Solar time is mean time, not a sundial reading.', y: 94, size: 10 },
            { text: `1 / ${options.pageCount}`, y: 30, size: 9 },
        ]);
        pdf.page([
            { text: 'Reading your catalogue', y: 724, size: 23, bold: true },
            { text: 'CHART INDEX / REPRODUCIBLE UTC INSTANTS', y: 682, size: 11, bold: true },
            ...entries.map((entry, index) => ({ text: `${String(index + 3).padStart(2, '0')}   ${special ? entry.title.padEnd(27) : `${entry.month.padEnd(10)} ${entry.title.padEnd(19)}`} ${utcText(entry.utc)}`, y: 655 - index * 20, size: 10 })),
            { text: options.includeTables ? `Observation tables start on page ${entries.length + 3}; shared by charts at the same UTC instant.` : 'Observation tables are disabled for this catalogue.', y: 397, size: 10 },
            { text: 'HOW TO USE THE CHARTS', y: 370, size: 12, bold: true },
            { text: direction ? 'Overview: match bright stars to true north, east, south and west.' : night ? 'Each page shows navigation stars two hours after the previous page.' : 'Overview: identify the broad sky pattern with restrained labels.', y: 342 },
            { text: direction ? 'Pole pages: center is the celestial pole; rim is 50 degrees from it.' : 'Navigation: use bright reference stars, asterisms and altitude guides.', y: 320 },
            { text: direction ? 'Top points toward your zenith meridian. Dashed line is your horizon.' : night ? 'The solar date and hour describe the habitat, independent of device time zone.' : 'Detailed reference: identify more named stars and constellation figures.', y: 298 },
            { text: direction ? 'Star markers and connecting figures obey the chosen altitude and magnitude limits.' : night ? 'Read the six charts chronologically; the local solar date can change.' : 'Compact catalogues include one overview for each of the four dates.', y: 276 },
            { text: direction ? 'Tracks page: bright circumpolar stars circle the elevated celestial pole.' : 'The center is overhead; the rim is the horizon. Letters show directions.', y: 242 },
            { text: direction ? 'Dots mark the selected instant; arrows show the next part of the motion.' : 'Altitude rings on navigation and detail pages mark 30 and 60 degrees.', y: 220 },
            { text: direction ? 'Dashed pointer guides are approximate pattern aids, not exact bearings.' : 'Solid lines connect constellation stars. The dashed path is the ecliptic.', y: 198 },
            { text: direction ? 'Overview and track pages show only above-horizon stars. Terrain and refraction' : 'Only stars above the geometric horizon are shown; terrain and refraction', y: 176 },
            { text: 'are excluded. Actual darkness, weather and moonlight affect visibility.', y: 154 },
            { text: direction ? 'Pole close-ups use an equidistant projection; other pages use your selection.' : 'All pages share the selected style, projection, pole and habitat.', y: 116 },
            { text: 'Tables list eligible named reference stars; chart labels may be reduced for clarity.', y: 94, size: 10 },
            { text: `2 / ${options.pageCount}`, y: 30, size: 9 },
        ]);
    }

    function tablePages(pdf, options, groups, startPage) {
        let pageNumber = startPage;
        for (const group of groups) {
            const parts = Math.max(1, Math.ceil(group.rows.length / 28));
            for (let part = 0; part < parts; part++) {
                const rows = group.rows.slice(part * 28, (part + 1) * 28);
                const lines = [
                    { text: 'Reference-star observations', y: 724, size: 22, bold: true },
                    { text: `${group.solarDate} ${group.solarTime} habitat mean solar | ${utcText(group.utc)}`, y: 689, size: 10 },
                    { text: `Charts ${group.charts.join(', ')} | ${group.rows.length} eligible stars | Table ${part + 1} of ${parts}`, y: 666 },
                    { text: `Altitude >= ${options.minAltitude} deg | Star magnitude <= ${options.maxMagnitude} (smaller = brighter)`, y: 642, size: 10 },
                    { text: 'Reference star', x: 36, y: 611, bold: true },
                    { text: 'Magnitude', x: 235, y: 611, bold: true },
                    { text: 'Altitude (deg)', x: 323, y: 611, bold: true },
                    { text: 'True azimuth (deg)', x: 438, y: 611, bold: true },
                    ...rows.flatMap((row, index) => [
                        { text: row.name, x: 36, y: 587 - index * 17, size: 11 },
                        { text: row.mag.toFixed(2), x: 235, y: 587 - index * 17, size: 11 },
                        { text: row.altitude.toFixed(1), x: 323, y: 587 - index * 17, size: 11 },
                        { text: row.azimuth === null ? 'Undefined (zenith)' : (Math.round(row.azimuth * 10) / 10 % 360).toFixed(1), x: 438, y: 587 - index * 17, size: 11 },
                    ]),
                    ...(!rows.length ? [{ text: 'No named reference stars meet these limits at this instant.', y: 560 }] : []),
                    { text: 'True azimuth: 0 = north, 90 = east, 180 = south, 270 = west.', y: 86, size: 10 },
                    { text: 'Geometric star positions; no refraction. Azimuth is undefined at the zenith.', y: 67, size: 10 },
                    { text: 'Planning reference only; not a precision sextant sight-reduction table.', y: 48, size: 10 },
                    { text: `${pageNumber++} / ${options.pageCount}`, y: 25, size: 9 },
                ];
                pdf.page(lines);
            }
        }
    }

    async function generate(options, render, { signal, progress = () => {} } = {}) {
        const entries = plan(options);
        options = { ...options, ...settings(options) };
        const groups = options.includeTables ? observationGroups(options, entries) : [];
        const tableCount = groups.reduce((sum, group) => sum + Math.max(1, Math.ceil(group.rows.length / 28)), 0);
        options.pageCount = entries.length + 2 + tableCount;
        const pdf = new Pdf();
        const check = () => { if (signal && signal.aborted) throw new DOMException('Catalogue cancelled.', 'AbortError'); };
        check();
        frontPages(pdf, options, entries);
        for (const [index, entry] of entries.entries()) {
            check();
            progress(index, entries.length, entry);
            await new Promise(resolve => setTimeout(resolve, 0));
            check();
            const image = await render(entry);
            check();
            const m = options.metadata;
            pdf.page([
                { text: `${entry.month} | ${entry.season}`, y: 734, size: 13, bold: true },
                { text: entry.title, y: 707, size: 21, bold: true },
                { text: `${entry.solarDate} ${entry.solarTime} habitat mean solar | ${utcText(entry.utc)}`, y: 683, size: 10 },
                { text: `Pole: ${m.pole} | Shifted habitat: ${m.shiftedHabitat}`, y: 100, size: 10 },
                { text: `${m.style} | ${entry.id.endsWith('-pole') ? 'Pole-centered equidistant' : m.projection} | ${entry.labelMode} labels | ${entry.skyFilter} objects`, y: 81, size: 10 },
                { text: entry.description, y: 62, size: 10 },
                { text: `Star limits: altitude >= ${options.minAltitude} deg | magnitude <= ${options.maxMagnitude}`, y: 45, size: 9 },
                { text: `${index + 3} / ${options.pageCount}`, y: 25, size: 9 },
            ], image);
        }
        check();
        tablePages(pdf, options, groups, entries.length + 3);
        check();
        progress(entries.length, entries.length);
        const result = pdf.finish();
        result.catalogueSummary = { charts: entries.length, tablePages: tableCount, pages: options.pageCount };
        return result;
    }
    return { plan, generate, Pdf, classifyStar, polarCoordinates, settings, observe, eligible, observationGroups, clipAltitude };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = PoleShiftCatalogue;
