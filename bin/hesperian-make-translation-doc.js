#!/usr/bin/env node
/*
    Generate a Word document for translators from a locale's HTML files.

    Run from an app directory (e.g. hesperian-mobile-SafeBirth/).
    Reads:  app-config.json
            www/locales/{lang}/*.html  (default: en)
            www/locales/{lang}/resources/countries/*-organizations.json (if present)
            www/img/
    Writes: {lang}_{NAME}-v{VERSION}.docx in the current directory.

    Link text is blue and underlined; notes for authors (link targets,
    [Accordion], "Search terms:", file names) are highlighted in magenta.

    Usage:
      hesperian-make-translation-doc [--lang <code>]

    Options:
      --lang <code>   Locale code to process (default: en)
*/

'use strict';

const fs = require('fs');
const path = require('path');
const cheerio = require('cheerio');
const Jimp = require('jimp');
const { Document, Packer, Paragraph, TextRun, ImageRun, HeadingLevel, Table, TableRow, TableCell, WidthType } = require('docx');

// ── Constants ────────────────────────────────────────────────────────────────

// Image sizing constrains the LONGER dimension so tall and wide images both
// render as similar thumbnails — matches the visual feel of the hand-crafted
// document, where images appear at ~0.5–1″.
const CONTENT_IMG_PX = 96;    // 1 inch at 96 DPI — page content images
const ACCORDION_ICON_PX = 64; // ~0.67 inch — accordion menu icons

// Embedded image data is downscaled to this longer-dim before being placed in
// the docx. 2× display size gives some retina/zoom headroom while keeping the
// file small (vs the source PNGs at 500–2000px, which bloated the doc ~7×).
const EMBED_MAX_PX = 192;

// The two colors authors use in their documents:
//   link text (what a link says, to translate) — blue, underlined
//   notes for authors, not to translate (inside [ ]) — magenta highlight
const LINK_COLOR = '0432FF';
const NOTE_HIGHLIGHT = 'magenta';

// Matches /pages/B03-eating_well or /pages/B03-eating_well/nausea
const PAGE_ID_RE = /^\/pages\/([A-Z]\d+)(?:-[^/]+)?(?:\/(.+))?$/;

// Tags treated as block-level in the walker
const BLOCK_TAGS = new Set(['p', 'div', 'ul', 'ol', 'img', 'table', 'h1', 'h2', 'h3', 'h4', 'h5', 'blockquote', 'section', 'article', 'figure', 'figcaption']);

// ── CLI args ─────────────────────────────────────────────────────────────────

function parseArgs(argv) {
    const args = { lang: 'en' };
    for (let i = 2; i < argv.length; i++) {
        if (argv[i] === '--lang') {
            args.lang = argv[++i];
        } else if (!argv[i].startsWith('-')) {
            args.lang = argv[i];
        } else {
            console.error(`Unknown argument: ${argv[i]}`);
            process.exit(1);
        }
    }
    return args;
}

const cliArgs = parseArgs(process.argv);

// ── App config ───────────────────────────────────────────────────────────────

const appConfig = JSON.parse(fs.readFileSync('app-config.json', 'utf8'));

// ── Link annotation ──────────────────────────────────────────────────────────

// The note for a link, without the brackets: "link to https://…",
// "tel link to 18332212559", "WhatsApp link to 22950083733", "link to B12".
function convertLink(href) {
    href = (href || '').trim();
    if (!href) return null;
    if (/^tel:/i.test(href)) {
        return `tel link to ${href.replace(/^tel:\s*/i, '')}`;
    }
    if (/^mailto:/i.test(href)) {
        return `link to ${href.replace(/^mailto:\s*/i, '')}`;
    }
    const wa = href.match(/^https?:\/\/(?:api\.)?wa\.me\/(\+?\d+)/i);
    if (wa) {
        return `WhatsApp link to ${wa[1]}`;
    }
    if (href.startsWith('http://') || href.startsWith('https://')) {
        return `link to ${href}`;
    }
    const m = href.match(PAGE_ID_RE);
    if (m) {
        return m[2] ? `link to ${m[1]} > ${m[2]}` : `link to ${m[1]}`;
    }
    // Non-ID routes like /pages/calculator
    const seg = href.replace(/^\/pages\//, '').split('/')[0];
    return seg ? `link to ${seg}` : null;
}

// " [note]" as items: plain brackets, highlighted note
function noteItems(note) {
    return note ? [{ text: ' [' }, { text: note, note: true }, { text: ']' }] : [];
}

function linkNoteItems(href) {
    return noteItems(convertLink(href));
}

// ── Organizations (country pages) ────────────────────────────────────────────
//
// Country pages list organizations by ID (<li data-org="…">); their names,
// notes and contacts are in resources/countries/*-organizations.json.

let organizations = {};

function loadOrganizations(lang) {
    const dir = path.join('www', 'locales', lang, 'resources', 'countries');
    for (const f of ['global-organizations.json', 'local-organizations.json']) {
        const file = path.join(dir, f);
        if (!fs.existsSync(file)) continue;
        try {
            Object.assign(organizations, JSON.parse(fs.readFileSync(file, 'utf8')));
        } catch (e) {
            process.stderr.write(`  [warn] ${file}: ${e.message}\n`);
        }
    }
}

// ── Other terms (resources.js) ───────────────────────────────────────────────
//
// Words the app shows that are not in the pages (menus, buttons, tour steps)
// come from www/locales/{lang}/resources/resources.js. They go in tables:
// a page that uses some groups names them (data-resources="countryPages
// countryInfo" on the page) and gets their table under its heading; every
// other group is in "Other terms we need" at the end.

let resourceGroups = []; // [{ key: "countryInfo", entries: [{ key, text }] }], in file order
const claimedGroups = new Set();

// resources.js is an ES module importing its neighbours without extensions,
// so bundle it (esbuild comes with the app's vite) and evaluate the result.
function loadResources(lang) {
    const file = path.join('www', 'locales', lang, 'resources', 'resources.js');
    if (!fs.existsSync(file)) return;
    let resources;
    try {
        const esbuild = require('esbuild');
        const { outputFiles } = esbuild.buildSync({
            entryPoints: [file], bundle: true, format: 'cjs', platform: 'node', write: false, logLevel: 'silent',
        });
        const mod = { exports: {} };
        new Function('module', 'exports', 'require', outputFiles[0].text)(mod, mod.exports, require);
        resources = mod.exports.resources;
    } catch (e) {
        process.stderr.write(`  [warn] could not read ${file}, no "Other terms" tables: ${e.message}\n`);
        return;
    }
    if (!resources) return;
    // "common" (the library's own words) is split into its groups
    const tops = Object.entries(resources).flatMap(([k, v]) =>
        k === 'common' && v && typeof v === 'object' ? Object.entries(v).map(([k2, v2]) => [`common.${k2}`, v2]) : [[k, v]]);
    resourceGroups = tops
        .map(([key, value]) => ({ key, entries: resourceEntries(value, key) }))
        .filter((g) => g.entries.length);
}

// The words in one group, as { key, text }. Links, URLs and non-words are left out.
function resourceEntries(value, key) {
    if (typeof value === 'string') {
        const text = value.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
        const leaf = key.split('.').pop();
        if (!text || leaf === 'link' || leaf === 'url' || /^(https?:|\/|\.\/)\S*$/.test(text)) return [];
        return [{ key, text }];
    }
    // a menu entry is named by its link: sidelinks[/pages/A02-country_localizations/].title
    if (Array.isArray(value)) {
        return value.flatMap((v, i) => resourceEntries(v, `${key}[${v && typeof v === 'object' && typeof v.link === 'string' ? v.link : i}]`));
    }
    if (value && typeof value === 'object') return Object.entries(value).flatMap(([k, v]) => resourceEntries(v, `${key}.${k}`));
    return [];
}

function cell(children, width) {
    return new TableCell({ children, width: { size: width, type: WidthType.PERCENTAGE } });
}

function termsTable(entries) {
    const header = cliArgs.lang === 'en' ? 'Text in English to translate' : `Text to translate (${cliArgs.lang})`;
    const rows = [
        new TableRow({
            tableHeader: true,
            children: [header, 'Translated text'].map((t) => cell([new Paragraph({ children: [new TextRun({ text: t, bold: true })] })], 50)),
        }),
        ...entries.map((e) => new TableRow({
            children: [
                cell([new Paragraph({ children: itemsToRuns([{ text: e.text }, ...noteItems(e.key)]) })], 50),
                cell([new Paragraph('')], 50),
            ],
        })),
    ];
    return new Table({ rows, width: { size: 100, type: WidthType.PERCENTAGE } });
}

// One table of the groups' words (each row names its key), after an
// "Other terms we need" note unless the caller has its own heading
function emitTerms(groups, out, { label = true } = {}) {
    if (!groups.length) return;
    if (label) out.push(new Paragraph({ children: itemsToRuns([{ text: 'Other terms we need', note: true }]) }));
    out.push(termsTable(groups.flatMap((g) => g.entries)));
    out.push(new Paragraph(''));
}

// The groups a page names in data-resources (and marks them as placed)
function pageGroups($root) {
    const keys = ($root.attr('data-resources') || '').split(/\s+/).filter(Boolean);
    return keys.flatMap((k) => {
        const g = resourceGroups.find((x) => x.key === k);
        if (!g) {
            process.stderr.write(`  [warn] data-resources: no group "${k}" in resources.js\n`);
            return [];
        }
        claimedGroups.add(k);
        return [g];
    });
}

// ── Image cache (resized buffers) ────────────────────────────────────────────
//
// Source PNGs are 500–2000px wide. We embed them as ~96px thumbnails, so
// shipping full resolution bloats the docx ~7×. preloadImages() walks all HTML
// files once, finds every referenced <img src>, and runs jimp to downscale to
// EMBED_MAX_PX (longer-dim). The resized PNG buffer is cached and reused by
// every makeImageRun() call — synchronous lookup keeps the walker simple.

const imageCache = new Map(); // src (e.g. "img/pic_10.png") → { buffer, width, height }

async function preloadImages(pages) {
    const srcs = new Set();
    for (const page of pages) {
        const html = fs.readFileSync(page.path, 'utf8');
        const $ = cheerio.load(html);
        $('img[src]').each((_, el) => {
            const s = $(el).attr('src');
            if (s) srcs.add(s);
        });
    }

    let resized = 0, skipped = 0, failed = 0;
    await Promise.all([...srcs].map(async (src) => {
        const fullPath = path.join('www', src);
        if (!fs.existsSync(fullPath)) { skipped++; return; }
        try {
            const img = await Jimp.read(fullPath);
            const { width: w0, height: h0 } = img.bitmap;
            const longer = Math.max(w0, h0);
            if (longer > EMBED_MAX_PX) {
                img.scale(EMBED_MAX_PX / longer);
            }
            const buffer = await img.getBufferAsync(Jimp.MIME_PNG);
            imageCache.set(src, {
                buffer,
                width: img.bitmap.width,
                height: img.bitmap.height,
            });
            resized++;
        } catch (e) {
            process.stderr.write(`  [warn] failed to resize ${fullPath}: ${e.message}\n`);
            failed++;
        }
    }));
    console.log(`Preloaded ${resized} images (${skipped} missing, ${failed} failed)`);
}

// ── Image helpers ────────────────────────────────────────────────────────────

function makeImageRun(src, isIcon) {
    if (!src) return null;
    const cached = imageCache.get(src);
    if (!cached) {
        // Cache miss = image not preloaded (file missing or load failed).
        // preloadImages already warned to stderr; just return null here so the
        // caller emits its [IMAGE NOT FOUND: …] placeholder.
        return null;
    }
    const maxPx = isIcon ? ACCORDION_ICON_PX : CONTENT_IMG_PX;
    const longerDim = Math.max(cached.width, cached.height);
    const scale = Math.min(1, maxPx / longerDim);
    const width = Math.round(cached.width * scale);
    const height = Math.round(cached.height * scale);
    return new ImageRun({
        data: cached.buffer,
        transformation: { width, height },
        type: 'png', // jimp always outputs PNG via MIME_PNG
    });
}

// Returns a Paragraph containing the image, or a placeholder text paragraph.
function imgParagraph(src, isIcon) {
    const run = makeImageRun(src, isIcon);
    if (run) return new Paragraph({ children: [run] });
    return new Paragraph({ children: [new TextRun(`[IMAGE NOT FOUND: ${src || 'missing src'}]`)] });
}

// Emits an image paragraph plus (optionally) an alt-text paragraph.
function emitImg($el, $, out, isIcon) {
    const src = $el.attr('src') || '';
    if (!src) {
        process.stderr.write('  [warn] img element missing src\n');
        out.push(new Paragraph({ children: [new TextRun('[IMAGE MISSING SRC]')] }));
        return;
    }
    out.push(imgParagraph(src, isIcon));
    const alt = ($el.attr('alt') || '').trim();
    if (alt) {
        out.push(new Paragraph({ children: [new TextRun(`alt= "${alt}"`)] }));
    }
}

// ── Rich text parser (inline content → Item[]) ───────────────────────────────
//
// Items are an intermediate representation, deferred to TextRun creation so we
// can trim whitespace at paragraph boundaries (which docx TextRun won't allow
// after construction). Each item is one of:
//   { text: string, bold?, italics?, link?, note? }   link: link text; note: [note]
//   { break: true }
//   { image: ImageRun }

// Items for one node (text or element), keeping its own formatting.
// fmt is the formatting inherited from enclosing <strong>/<em>/<a>.
function inlineItems(node, $, fmt = {}) {
    if (node.type === 'text') {
        const raw = node.data || '';
        if (raw.includes('{{')) return [];
        const text = raw.replace(/\s+/g, ' '); // normalize, do NOT trim — preserves joining spaces
        return text.trim() ? [{ text, ...fmt }] : [];
    }
    if (node.type !== 'tag') return [];
    const $child = $(node);
    switch (node.name.toLowerCase()) {
        case 'strong': case 'b':
            return parseRichText($child, $, { ...fmt, bold: true });
        case 'em': case 'i':
            return parseRichText($child, $, { ...fmt, italics: true });
        case 'a': {
            const items = parseRichText($child, $, { ...fmt, link: true });
            if (!items.some((i) => i.text && i.text.trim())) return [];
            return [...items, ...linkNoteItems($child.attr('href'))];
        }
        case 'br':
            return [{ break: true }];
        case 'img': {
            // Inline image — embed without alt text (alt is lost in inline context)
            const run = makeImageRun($child.attr('src') || '', false);
            return run ? [{ image: run }] : [];
        }
        default:
            return parseRichText($child, $, fmt);
    }
}

// Items for an element's contents
function parseRichText($el, $, fmt = {}) {
    const items = [];
    $el.contents().each((_, node) => {
        items.push(...inlineItems(node, $, fmt));
    });
    return items;
}

// Trim leading/trailing whitespace from text items at the boundaries of a
// paragraph. Stops at the first non-text item (image, break) — those are kept
// as-is. Drops items that become empty after trimming.
function trimItems(items) {
    let out = items.slice();
    while (out.length > 0 && typeof out[0].text === 'string') {
        const t = out[0].text.replace(/^\s+/, '');
        if (t) { out[0] = { ...out[0], text: t }; break; }
        out.shift();
    }
    while (out.length > 0 && typeof out[out.length - 1].text === 'string') {
        const last = out[out.length - 1];
        const t = last.text.replace(/\s+$/, '');
        if (t) { out[out.length - 1] = { ...last, text: t }; break; }
        out.pop();
    }
    return out;
}

function itemsToRuns(items) {
    return items.map((item) => {
        if (item.image) return item.image;
        if (item.break) return new TextRun({ text: '', break: 1 });
        const opts = { text: item.text };
        if (item.bold) opts.bold = true;
        if (item.italics) opts.italics = true;
        if (item.link) {
            opts.color = LINK_COLOR;
            opts.underline = {};
        }
        if (item.note) opts.highlight = NOTE_HIGHLIGHT;
        return new TextRun(opts);
    });
}

// "Search terms: …" with the label highlighted
function searchTermsParagraph(keywords) {
    return new Paragraph({
        children: itemsToRuns([{ text: 'Search terms:', note: true }, { text: ` ${keywords}` }]),
    });
}

// Builds a Paragraph from items, trimming edge whitespace. Returns null if the
// items list is empty after trimming (so callers can skip the push).
function paragraphFromItems(items, paraOpts = {}) {
    const trimmed = trimItems(items);
    if (trimmed.length === 0) return null;
    return new Paragraph({ children: itemsToRuns(trimmed), ...paraOpts });
}

// ── Accordion item emitter ────────────────────────────────────────────────────

function emitAccordionItem($li, $, out) {
    const iconSrc = $li.find('.item-media img').attr('src');
    if (iconSrc) out.push(imgParagraph(iconSrc, true));

    const itemTitle = $li.find('.item-title').first().text().trim();
    if (itemTitle) {
        out.push(new Paragraph({
            heading: HeadingLevel.HEADING_3,
            children: itemsToRuns([{ text: itemTitle }, ...noteItems('Accordion')]),
        }));
    }

    const kw = ($li.attr('data-keywords') || '').trim();
    if (kw) out.push(searchTermsParagraph(kw));

    const $content = $li.find('.accordion-item-content').first();
    if ($content.length) walk($, $content, out);
}

// ── List item emitter ─────────────────────────────────────────────────────────
// Handles <li> content that may mix text, inline elements, and nested block elements.

function emitListItem($li, $, out) {
    let firstBulletPending = true;
    let pendingItems = [];

    function flushItems() {
        const opts = firstBulletPending ? { bullet: { level: 0 } } : {};
        const para = paragraphFromItems(pendingItems, opts);
        if (para) { out.push(para); firstBulletPending = false; }
        pendingItems = [];
    }

    $li.contents().each((_, node) => {
        if (node.type === 'text') {
            pendingItems.push(...inlineItems(node, $));
        } else if (node.type === 'tag') {
            const tag = node.name.toLowerCase();
            const $child = $(node);

            if (BLOCK_TAGS.has(tag)) {
                flushItems();
                if (tag === 'img') {
                    emitImg($child, $, out, false);
                } else if (tag === 'p') {
                    // Image-only <p>: emit each img with alt text
                    if ($child.children('img').length > 0 && $child.text().trim() === '') {
                        $child.children('img').each((_, img) => emitImg($(img), $, out, false));
                    } else {
                        const para = paragraphFromItems(parseRichText($child, $));
                        if (para) out.push(para);
                    }
                } else {
                    walk($, $child, out);
                }
            } else {
                // Inline element
                pendingItems.push(...inlineItems(node, $));
            }
        }
    });

    flushItems();
}

// ── Organization emitter (country pages) ──────────────────────────────────────
// <li data-org="id"> → name [link], note, one line per contact. The <li>'s own
// text, data-url and data-hide-note override the organization file for this
// country, as in the app.

function emitOrganization($li, $, out) {
    const id = $li.attr('data-org');
    const org = organizations[id];
    if (!org) {
        process.stderr.write(`  [warn] unknown organization "${id}"\n`);
        out.push(new Paragraph({ children: itemsToRuns(noteItems(`unknown organization ${id}`)) }));
        return;
    }
    const url = $li.attr('data-url') !== undefined ? $li.attr('data-url') : org.url;
    const override = $li.text().trim();
    const note = $li.attr('data-hide-note') !== undefined ? '' : override || org.note;

    out.push(new Paragraph({
        children: itemsToRuns([
            { text: org.name, bold: true, link: !!url },
            ...(url ? linkNoteItems(url) : []),
            ...noteItems(`organization ${id}`),
        ]),
    }));
    if (note) out.push(new Paragraph({ children: [new TextRun(note)] }));
    for (const c of org.contacts || []) {
        const items = [];
        if (c.where) items.push({ text: `${c.where} ` });
        if (c.label) items.push({ text: `${c.label}: ` });
        items.push({ text: c.text || c.href, link: true }, ...linkNoteItems(c.href));
        out.push(new Paragraph({ children: itemsToRuns(items) }));
    }
}

// ── Main walker ───────────────────────────────────────────────────────────────

function walk($, $node, out) {
    let pendingItems = []; // buffer for "naked" inline content between block elements

    function flushInline() {
        const para = paragraphFromItems(pendingItems);
        if (para) out.push(para);
        pendingItems = [];
    }

    $node.contents().each((_, node) => {
        // Text node
        if (node.type === 'text') {
            const raw = node.data || '';
            if (raw.includes('{{')) { flushInline(); return; }
            pendingItems.push(...inlineItems(node, $));
            return;
        }
        if (node.type !== 'tag') return;

        const $el = $(node);
        const tag = node.name.toLowerCase();

        // Skip Handlebars injection points
        if ($el.attr('data-template-name')) { flushInline(); return; }

        const classes = (node.attribs.class || '').split(/\s+/);

        // Inline elements: collect into pending buffer
        if (!BLOCK_TAGS.has(tag)) {
            pendingItems.push(...inlineItems(node, $));
            return;
        }

        // Block element: flush any pending inline content first
        flushInline();

        // ── Specialised block handlers ──────────────────────────────────────

        // Button navigation array — emit each button as a single indented
        // paragraph: [thumbnail image] [hyperlink-styled caption] [link annotation].
        // Matches the visual treatment in the hand-crafted document.
        if (classes.includes('button-array')) {
            $el.find('a.caption-container').each((_, a) => {
                const $a = $(a);
                const imgSrc = $a.find('img').attr('src');
                const caption = $a.find('.caption').text().trim();
                const href = $a.attr('href') || '';

                const children = [];
                const imgRun = imgSrc ? makeImageRun(imgSrc, false) : null;
                if (imgRun) children.push(imgRun);
                const items = caption ? [{ text: imgRun ? ` ${caption}` : caption, link: true }] : [];
                children.push(...itemsToRuns([...items, ...linkNoteItems(href)]));
                if (children.length > 0) {
                    out.push(new Paragraph({
                        children,
                        indent: { left: 720 }, // 0.5 inch (1440 twips per inch)
                    }));
                }
            });
            return;
        }

        // Accordion list wrapper (div.accordion-list)
        if (classes.includes('accordion-list')) {
            $el.find('> ul > li.accordion-item').each((_, li) => {
                emitAccordionItem($(li), $, out);
            });
            return;
        }

        // A searchable part of a page with its own heading (a country on the
        // country page): heading, then its search terms, then the rest
        if ($el.attr('data-section') && $el.children('h2').length) {
            const $h = $el.children('h2').first();
            const heading = paragraphFromItems(parseRichText($h, $), { heading: HeadingLevel.HEADING_3 });
            if (heading) out.push(heading);
            const kw = ($el.attr('data-keywords') || '').trim();
            if (kw) out.push(searchTermsParagraph(kw));
            const $rest = $el.clone();
            $rest.children('h2').first().remove();
            walk($, $rest, out);
            return;
        }

        // Organizations listed by ID (country pages)
        if (tag === 'ul' && $el.attr('data-role') === 'orgs') {
            $el.children('li[data-org]').each((_, li) => emitOrganization($(li), $, out));
            return;
        }

        // Headings inside the page content
        if (/^h[1-5]$/.test(tag)) {
            const para = paragraphFromItems(parseRichText($el, $, { bold: true }));
            if (para) out.push(para);
            return;
        }

        // Paragraph
        if (tag === 'p') {
            // Image-only <p>: emit each img with alt text separately
            if ($el.children('img').length > 0 && $el.text().trim() === '') {
                $el.children('img').each((_, img) => emitImg($(img), $, out, false));
                return;
            }
            const para = paragraphFromItems(parseRichText($el, $));
            if (para) out.push(para);
            return;
        }

        // Unordered list — check for accordion items (can appear without outer .accordion-list)
        if (tag === 'ul') {
            if ($el.children('li.accordion-item').length > 0) {
                $el.children('li.accordion-item').each((_, li) => emitAccordionItem($(li), $, out));
            } else {
                $el.children('li').each((_, li) => emitListItem($(li), $, out));
            }
            return;
        }

        // Ordered list (treated identically to ul for translator purposes)
        if (tag === 'ol') {
            $el.children('li').each((_, li) => emitListItem($(li), $, out));
            return;
        }

        // Standalone image
        if (tag === 'img') {
            emitImg($el, $, out, false);
            return;
        }

        // Default: recurse into divs, sections, content-blocks, etc.
        walk($, $el, out);
    });

    flushInline();
}

// ── Page emitter ──────────────────────────────────────────────────────────────

// Derives a page heading like "B03. Eating well" or just "Pregnancy calculator"
// for non-ID pages. data-id values matching `^[A-Z]\d+` (e.g. "B03-eating_well")
// produce the "ID. Title" form; anything else (e.g. "calculator", "privacy",
// missing) falls back to title-only with a humanized filename fallback.
function pageHeadingText($root, pageMeta) {
    const dataId = $root.attr('data-id') || '';
    const dataTitle = $root.attr('data-title') || '';
    const idMatch = dataId.match(/^([A-Z]\d+)/);
    const title = dataTitle
        || pageMeta.filename
            .replace(/\.html$/, '')
            .replace(/^[A-Z]\d+-?/, '')
            .replace(/[_-]+/g, ' ')
            .replace(/^./, (c) => c.toUpperCase());
    return idMatch ? `${idMatch[1]}. ${title}` : title;
}

function emitPage(pageMeta, out) {
    const html = fs.readFileSync(pageMeta.path, 'utf8');
    const $ = cheerio.load(html);
    const $root = $('[data-page]').first();

    const keywords = ($root.attr('data-keywords') || '').trim();
    const heading = pageHeadingText($root, pageMeta);

    out.push(new Paragraph({
        heading: HeadingLevel.HEADING_2,
        children: [new TextRun(heading)],
    }));
    // the file authors edit
    out.push(new Paragraph({ children: itemsToRuns([{ text: pageMeta.filename, note: true }]) }));

    if (keywords) out.push(searchTermsParagraph(keywords));
    emitTerms(pageGroups($root), out);

    const $content = $root.find('.searchbar-hide-on-search').first();
    if ($content.length) walk($, $content, out);

    out.push(new Paragraph({ children: [new TextRun('')] })); // spacer between pages
}

// ── Entry point ───────────────────────────────────────────────────────────────

function loadPages(lang) {
    const dir = path.join('www', 'locales', lang);
    if (!fs.existsSync(dir)) {
        console.error(`Error: ${dir} not found. Run this script from an app directory.`);
        process.exit(1);
    }
    return fs.readdirSync(dir)
        .filter((f) => f.endsWith('.html'))
        .sort()
        .map((f) => ({
            filename: f,
            id: f.split('-')[0],
            path: path.join(dir, f),
        }));
}

async function main() {
    const lang = cliArgs.lang;
    const pages = loadPages(lang);
    loadOrganizations(lang);
    loadResources(lang);
    console.log(`Generating translation document for: ${appConfig.description} v${appConfig.version} [${lang}]`);
    console.log(`Resizing images...`);
    await preloadImages(pages);
    console.log(`Processing ${pages.length} pages...`);

    const out = [
        new Paragraph({
            heading: HeadingLevel.HEADING_1,
            children: [new TextRun(appConfig.description)],
        }),
    ];

    for (const page of pages) {
        process.stdout.write(`  ${page.filename}...`);
        try {
            emitPage(page, out);
            process.stdout.write(' done\n');
        } catch (e) {
            process.stdout.write(` ERROR: ${e.message}\n`);
            console.error(e.stack);
        }
    }

    // Words from resources.js that no page claimed
    const rest = resourceGroups.filter((g) => !claimedGroups.has(g.key));
    if (rest.length) {
        out.push(new Paragraph({ heading: HeadingLevel.HEADING_2, children: [new TextRun('Other terms we need')] }));
        out.push(new Paragraph({ children: itemsToRuns([{ text: 'resources/resources.js', note: true }]) }));
        emitTerms(rest, out, { label: false });
    }

    const doc = new Document({
        sections: [{ properties: {}, children: out }],
    });

    const outName = `${lang}_${appConfig.name}-v${appConfig.version}.docx`;
    const buf = await Packer.toBuffer(doc);
    fs.writeFileSync(outName, buf);
    console.log(`\nWrote ${outName} (${out.length} content elements)`);
}

main().catch((e) => { console.error(e); process.exit(1); });
