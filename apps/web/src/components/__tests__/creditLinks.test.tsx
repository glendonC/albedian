// @vitest-environment jsdom
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AssetProvenanceRecordSchema } from '@albedian/contracts';
import { LICENCE_PAGE, PROVENANCE_RECORD_URLS, SOURCE_PAGE, creditRows, type CreditBlock, type LoadedRecord } from '../creditRows.js';
import { CreditsPage } from '../CreditsPage.js';

// credits-links-one (UIUX-creditlinks-READY.md L1 to L4, DECIDED-BY-LEAD at 17:03 on 29 Nov; ASSETS' credits-true-check
// items 1 and 2): every source a licence asks to be linked gets its own link. A block whose sources have more than one
// own page keeps its credit once, then one line per page, its source's own title, with its own open-link icon; sources
// sharing a page share a line. One licence name with more than one page stands once per page with its source's title in
// brackets. Each page and licence link below was read live once (HEAD, 200) on 29 Nov: none is guessed.
// credits-links-two (DECIDED-BY-LEAD 21:01 on 29 Nov; FIELD's walk-credits246): a Credits link opens a source's own page
// and never starts a download; a source whose record holds only its data file's address, or a query, takes its page
// from the rows' own table (ASSETS' page-addresses.md, each read live, status 200, text/html, naming its source).

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const here = path.dirname(fileURLToPath(import.meta.url));
const publicRoot = path.resolve(here, '../../../public');
const loaded: LoadedRecord[] = PROVENANCE_RECORD_URLS.map((url) => ({
  url,
  record: AssetProvenanceRecordSchema.parse(JSON.parse(fs.readFileSync(path.join(publicRoot, url), 'utf8'))),
}));
const rows = creditRows(loaded);
const block = (row: string, credit: string): CreditBlock => {
  const found = rows.find((r) => r.name === row)?.blocks.find((b) => b.credits[0] === credit);
  expect(found, `${row}: ${credit}`).toBeDefined();
  return found!;
};

const NASA_MEDIA = 'NASA Images and Media Usage Guidelines';
const NASA_MEDIA_URL = 'https://www.nasa.gov/nasa-brand-center/images-and-media/';
const ECLIPSE_TERMS = 'NASA Eclipse Web Site Reproduction Permission';
const SOLAR = 'Five Millennium Catalog of Solar Eclipses: -1999 to +3000';
const ARCHIVE = 'https://gea.esac.esa.int/archive/';
const MOON_KIT = 'https://svs.gsfc.nasa.gov/4720/';
const LUNAR = 'Five Millennium Catalog of Lunar Eclipses: -1999 to +3000';

// Each row's blocks of several own pages: the pages in the order their sources come, each with the titles of the
// sources whose page it is, and the block's licences
const SEVERAL: Array<{ row: string; credit: string; pages: Array<[string[], string]>; licences: Array<[string, string]> }> = [
  {
    row: 'Star catalogs',
    credit: 'ESA/Gaia/DPAC',
    pages: [
      [['Gaia Data Release 3', 'Gaia DR3 astrophysical parameters: FLAME luminosity', 'Gaia DR3 to Hipparcos-2 best-neighbour crossmatch'], 'https://gea.esac.esa.int/archive/'],
      [['Gaia EDR3 to Hipparcos-2 best-neighbour crossmatch, bulk file'], 'https://cdn.gea.esac.esa.int/Gaia/gedr3/cross_match/hipparcos2_best_neighbour/'],
    ],
    licences: [['Creative Commons Attribution-NonCommercial 3.0 IGO', 'https://creativecommons.org/licenses/by-nc/3.0/igo/']],
  },
  {
    // The bright-star query has its own page now (credits-links-two), so the block's sources have two
    row: 'Star catalogs',
    credit: 'ESA',
    pages: [
      [['Hipparcos, the New Reduction of the Raw Data', 'The Hipparcos and Tycho Catalogues (ESA 1997)'], ARCHIVE],
      [['Hipparcos, the New Reduction of the Raw Data: the 226 stars the G 12 tiles take from Hipparcos'], 'https://www.cosmos.esa.int/web/hipparcos/hipparcos-2'],
    ],
    licences: [['Creative Commons Attribution-NonCommercial 3.0 IGO', 'https://creativecommons.org/licenses/by-nc/3.0/igo/']],
  },
  {
    row: 'Deep-sky objects',
    credit: 'OpenNGC, Mattia Verga (github.com/mattiaverga/OpenNGC)',
    pages: [
      [['OpenNGC database_files/NGC.csv'], 'https://github.com/mattiaverga/OpenNGC/blob/v20260501/database_files/NGC.csv'],
      [['OpenNGC database_files/addendum.csv'], 'https://github.com/mattiaverga/OpenNGC/blob/v20260501/database_files/addendum.csv'],
    ],
    licences: [['Creative Commons Attribution-ShareAlike 4.0 International', 'https://creativecommons.org/licenses/by-sa/4.0/']],
  },
  {
    row: 'Constellations',
    credit: 'd3-celestial, Olaf Frohn (github.com/ofrohn/d3-celestial)',
    pages: [
      [['d3-celestial data/constellations.lines.json'], 'https://github.com/ofrohn/d3-celestial/blob/d2e20e104b86429d90ac8227a5b021262b45d75a/data/constellations.lines.json'],
      [['d3-celestial data/constellations.bounds.json'], 'https://github.com/ofrohn/d3-celestial/blob/d2e20e104b86429d90ac8227a5b021262b45d75a/data/constellations.bounds.json'],
    ],
    licences: [['BSD 3-Clause License', 'https://github.com/ofrohn/d3-celestial/blob/d2e20e104b86429d90ac8227a5b021262b45d75a/LICENSE']],
  },
  {
    row: 'Eclipses',
    credit: "Eclipse Predictions by Fred Espenak and Jean Meeus (NASA's GSFC)",
    pages: [
      [[SOLAR], 'https://eclipse.gsfc.nasa.gov/SEcat5/SEcatalog.html'],
      [[LUNAR], 'https://eclipse.gsfc.nasa.gov/LEcat5/LEcatalog.html'],
    ],
    // ASSETS' item 1: the lunar catalogue's own licence page, no longer the solar one's
    licences: [
      [`${ECLIPSE_TERMS} (${SOLAR})`, 'https://eclipse.gsfc.nasa.gov/SEcat5/SEcatkey.html'],
      [`${ECLIPSE_TERMS} (${LUNAR})`, 'https://eclipse.gsfc.nasa.gov/LEcat5/LEcatkey.html'],
    ],
  },
  {
    row: 'The Earth',
    credit: 'NASA Earth Observatory',
    pages: [
      [['Earth at Night: Black Marble 2016 color map'], 'https://science.nasa.gov/earth/earth-observatory/earth-at-night/maps/'],
      [['Blue Marble: Next Generation, March 2004, base map'], 'https://science.nasa.gov/earth/earth-observatory/blue-marble-next-generation/base-map/'],
    ],
    licences: [[NASA_MEDIA, NASA_MEDIA_URL]],
  },
  {
    row: 'The Earth',
    credit: 'Made with Natural Earth',
    pages: [
      [['Natural Earth 1:10m physical vectors: ocean'], 'https://www.naturalearthdata.com/downloads/10m-physical-vectors/10m-ocean/'],
      [['Natural Earth 1:10m physical vectors: lakes and reservoirs'], 'https://www.naturalearthdata.com/downloads/10m-physical-vectors/10m-lakes/'],
    ],
    licences: [['Natural Earth terms of use: public domain', 'https://www.naturalearthdata.com/about/terms-of-use/']],
  },
  {
    row: 'Spacecraft and spacesuit',
    credit: 'NASA',
    pages: [
      [['NASA 3D Resources'], 'https://github.com/nasa/NASA-3D-Resources'],
      [['NASA Science mission pages'], 'https://science.nasa.gov/'],
    ],
    licences: [[NASA_MEDIA, NASA_MEDIA_URL]],
  },
  {
    row: 'Unicode character data',
    credit: 'Unicode, Inc.',
    pages: [
      [['The Unicode Character Database, version 15.1.0'], 'https://www.unicode.org/Public/15.1.0/ucd/'],
      [['The Unicode Character Database, version 15.0.0'], 'https://www.unicode.org/Public/15.0.0/ucd/'],
      [['The Unicode Character Database, version 16.0.0'], 'https://www.unicode.org/Public/16.0.0/ucd/'],
      [['The Unicode Character Database, version 17.0.0'], 'https://www.unicode.org/Public/17.0.0/ucd/'],
    ],
    // The licence's page, which holds its whole text, in place of its text file (credits-links-two)
    licences: [['Unicode License v3', 'https://www.unicode.org/copyright.html']],
  },
];

describe("creditRows: each source's own link (credits-links-one, L1 to L3)", () => {
  it.each(SEVERAL.map((b) => [`${b.row}: ${b.credit}`, b] as const))('%s: its credit once, then one line and one link per own page', (_name, want) => {
    const got = block(want.row, want.credit);
    expect(got.credits).toEqual([want.credit]);
    expect(got.pages).toEqual(want.pages.map(([titles, href]) => ({ titles, href })));
    // The block's one link gives way to its pages' own
    expect(got.href).toBeNull();
    expect(got.licences).toEqual(want.licences.map(([name, href]) => ({ name, href })));
  });

  it('leaves a block of one own page as built: its one link, no page lines, each licence once by its name (L1)', () => {
    const milkyWay = block('Milky Way photograph', 'ESO/S. Brunier');
    expect(milkyWay.href).toBe('https://www.eso.org/public/images/eso0932a/');
    expect(milkyWay.pages).toEqual([]);
    // One page between them, the kit's own: the Moon's two maps take it, so the block has L1's one link
    const moon = block('The Moon', "NASA's Scientific Visualization Studio");
    expect([moon.href, moon.pages]).toEqual([MOON_KIT, []]);
    expect(moon.licences).toEqual([{ name: NASA_MEDIA, href: NASA_MEDIA_URL }]);
    // A block whose one source had only a data file or a query now links its own page (credits-links-two)
    expect(block('Planets around other stars', 'NASA Exoplanet Archive / Caltech / IPAC').href).toBe('https://exoplanetarchive.ipac.caltech.edu/docs/pscp_about.html');
    expect(block('Star catalogs', 'HYG Database, astronexus').href).toBe('https://github.com/astronexus/HYG-Database/blob/c7f7f883fe678cc7680169a50ccd7dcc49b060ce/hyg/CURRENT/hygdata_v41.csv');
    expect(block('Star catalogs', 'IAU Working Group on Star Names (WGSN)').href).toBe('https://www.pas.rochester.edu/~emamajek/WGSN/');
    expect(block('The Earth', 'NOAA National Centers for Environmental Information').href).toBe('https://www.ncei.noaa.gov/products/etopo-global-relief-model');
  });

  it('links every served source, every one a licence asks to be linked among them: on its block or on its own line', () => {
    for (const source of loaded.flatMap((r) => r.record.sources)) {
      const page = SOURCE_PAGE[source.id] ?? source.url;
      const linked = rows.flatMap((r) => r.blocks).filter((b) => b.credits[0] === source.credit).some((b) => b.href === page || b.pages.some((p) => p.href === page && p.titles.includes(source.title)));
      expect(linked, source.id).toBe(true);
    }
  });

  it("never links a data file: no Credits link's address ends in a data file's name (FIELD's walk-credits246)", () => {
    const DATA_FILE = /\.(csv|tsv|txt|dat|json|geojson|tif|tiff|zip|gz|bz2|xz|fits|fit|npy|npz|bin|parquet|h5|hdf5|ecsv|vot|xml)$/i;
    // The IAU states the IAU-CSN's licence only in that list's own header, plain text the browser shows; no IAU page
    // states it (read live: two IAU addresses answered 404), so its licence link alone stays the list (EXPORT's note)
    const IAU_STATEMENT = 'https://www.pas.rochester.edu/~emamajek/WGSN/IAU-CSN.txt';
    // A public repository's file page (github.com/<owner>/<repo>/blob/<ref>/<path>) is GitHub's page for that file, served
    // as a page (read live: text/html), though its address ends in the file's name
    const FILE_PAGE = /^https:\/\/github\.com\/[^/]+\/[^/]+\/blob\//;
    const links = rows.flatMap((r) => r.blocks.flatMap((b) => [b.href, ...b.pages.map((page) => page.href), ...b.licences.map((l) => l.href), ...b.notices.map((n) => n.href)]));
    // Outside links only: the notices the app serves beside its own files are the licence texts themselves, shown as text
    const outside = links.filter((href): href is string => href !== null && new URL(href, window.location.href).origin !== window.location.origin);
    const files = outside.filter((href) => href !== IAU_STATEMENT && !FILE_PAGE.test(href) && DATA_FILE.test(new URL(href).pathname));
    expect(files).toEqual([]);
    // Every link FIELD found opening a file (walk-credits246) opens a page now
    for (const file of ['ETOPO_2022_v1_60s_N90W180_surface.tif', 'lroc_color_16bit_srgb_8k.tif', 'ldem_16_uint.tif', 'Hipparcos2BestNeighbour.csv.gz', 'ne_10m_ocean.zip', 'ne_10m_lakes.zip', '5MKSEcatalog.txt', '5MKLEcatalog.txt', 'raw.githubusercontent.com']) {
      expect(outside.filter((href) => href.includes(file)), file).toEqual([]);
    }
    expect(links.filter((href) => href === IAU_STATEMENT)).toHaveLength(1);
  });

  it('keeps the page of each source whose record holds only its file or a query, as read live, and of no other source', () => {
    expect(SOURCE_PAGE).toEqual({
      'd3-celestial-constellation-lines': 'https://github.com/ofrohn/d3-celestial/blob/d2e20e104b86429d90ac8227a5b021262b45d75a/data/constellations.lines.json',
      'd3-celestial-constellation-bounds': 'https://github.com/ofrohn/d3-celestial/blob/d2e20e104b86429d90ac8227a5b021262b45d75a/data/constellations.bounds.json',
      'openngc-v20260501-ngc': 'https://github.com/mattiaverga/OpenNGC/blob/v20260501/database_files/NGC.csv',
      'openngc-v20260501-addendum': 'https://github.com/mattiaverga/OpenNGC/blob/v20260501/database_files/addendum.csv',
      'nasa-gsfc-5mkse': 'https://eclipse.gsfc.nasa.gov/SEcat5/SEcatalog.html',
      'nasa-gsfc-5mkle': 'https://eclipse.gsfc.nasa.gov/LEcat5/LEcatalog.html',
      'nasa-exoplanet-archive-pscomppars': 'https://exoplanetarchive.ipac.caltech.edu/docs/pscp_about.html',
      'gaia-edr3-hipparcos2-best-neighbour': 'https://cdn.gea.esac.esa.int/Gaia/gedr3/cross_match/hipparcos2_best_neighbour/',
      'hyg-v41': 'https://github.com/astronexus/HYG-Database/blob/c7f7f883fe678cc7680169a50ccd7dcc49b060ce/hyg/CURRENT/hygdata_v41.csv',
      'iau-csn': 'https://www.pas.rochester.edu/~emamajek/WGSN/',
      'hipparcos-2007-bright-3d': 'https://www.cosmos.esa.int/web/hipparcos/hipparcos-2',
      'nasa-svs-4720-ldem-16': MOON_KIT,
      'nasa-svs-4720-lroc-color-8k': MOON_KIT,
      'natural-earth-10m-ocean': 'https://www.naturalearthdata.com/downloads/10m-physical-vectors/10m-ocean/',
      'natural-earth-10m-lakes': 'https://www.naturalearthdata.com/downloads/10m-physical-vectors/10m-lakes/',
      'noaa-etopo-2022-60s': 'https://www.ncei.noaa.gov/products/etopo-global-relief-model',
    });
    expect(LICENCE_PAGE).toEqual({ 'https://www.unicode.org/license.txt': 'https://www.unicode.org/copyright.html' });
    // Each names a served source, so no page stands for a source the app no longer serves
    const served = new Set(loaded.flatMap((r) => r.record.sources.map((s) => s.id)));
    expect(Object.keys(SOURCE_PAGE).filter((id) => !served.has(id))).toEqual([]);
    expect(Object.keys(LICENCE_PAGE).every((url) => loaded.some((r) => r.record.sources.some((s) => s.license.url === url)))).toBe(true);
  });

  it('gives every source its own licence page, by its name alone where its block names one page for it', () => {
    for (const source of loaded.flatMap((r) => r.record.sources)) {
      const own = rows.flatMap((r) => r.blocks).filter((b) => b.credits[0] === source.credit).flatMap((b) => b.licences);
      const named = own.filter((l) => l.name === source.license.name || l.name.startsWith(`${source.license.name} (`));
      const page = LICENCE_PAGE[source.license.url] ?? source.license.url;
      const mine = named.find((l) => l.href === page && (l.name === source.license.name || l.name.includes(source.title)));
      expect(mine, source.id).toBeDefined();
    }
  });
});

describe('CreditsPage: the pages drawn (L2 to L4)', () => {
  let container: HTMLDivElement;
  let root: Root;
  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    const byUrl = new Map(loaded.map((r) => [r.url, JSON.stringify(r.record)]));
    vi.stubGlobal('fetch', async (input: RequestInfo | URL) => new Response(byUrl.get(String(input)) ?? '', { status: byUrl.has(String(input)) ? 200 : 404 }));
  });
  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  });
  async function renderPage() {
    await act(async () => {
      root.render(createElement(CreditsPage, { onBack: () => {} }));
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
  const rowEl = (name: string) => [...container.querySelectorAll('.credits-row')].find((r) => r.querySelector('.credits-label')?.textContent === name)!;
  const textOf = (el: Element) => el.innerHTML.split('<br>').map((l) => l.replace(/<[^>]+>/g, ''));

  it("draws the eclipse block's credit once, each catalogue's title on its own line with its own link, and each licence page by its title", async () => {
    await renderPage();
    const eclipses = rowEl('Eclipses').querySelector('.credits-block')!;
    const lines = [...eclipses.querySelectorAll(':scope > .credits-lines')];
    expect(lines.map((l) => textOf(l))).toEqual([
      ["Eclipse Predictions by Fred Espenak and Jean Meeus (NASA's GSFC)"],
      [SOLAR],
      [LUNAR],
      [`${ECLIPSE_TERMS} (${SOLAR})`, `${ECLIPSE_TERMS} (${LUNAR})`, ...textOf(lines[3]!).slice(2)],
    ]);
    // Each title line carries its own link out, the same icon, named by its title; the block has no other
    const links = [...eclipses.querySelectorAll('a.credits-link')];
    expect(links.map((a) => [a.parentElement === lines[links.indexOf(a) + 1], a.getAttribute('href'), a.getAttribute('aria-label'), a.getAttribute('rel'), a.getAttribute('target')])).toEqual([
      [true, 'https://eclipse.gsfc.nasa.gov/SEcat5/SEcatalog.html', `${SOLAR}: the source`, 'noopener noreferrer', '_blank'],
      [true, 'https://eclipse.gsfc.nasa.gov/LEcat5/LEcatalog.html', `${LUNAR}: the source`, 'noopener noreferrer', '_blank'],
    ]);
    links.forEach((a) => expect(a.querySelector('svg.look-i')?.getAttribute('aria-hidden')).toBe('true'));
    // Each title line is the icon's own box, so the icon sits at its right, centred on that line (home.css .credits-link)
    expect((lines[1] as HTMLElement).style.position).toBe('relative');
    expect((lines[2] as HTMLElement).style.position).toBe('relative');
    expect([...lines[3]!.querySelectorAll('a.credits-licence')].slice(0, 2).map((a) => a.getAttribute('href'))).toEqual([
      'https://eclipse.gsfc.nasa.gov/SEcat5/SEcatkey.html',
      'https://eclipse.gsfc.nasa.gov/LEcat5/LEcatkey.html',
    ]);
  });

  it('draws sources that share a page on one line with one link', async () => {
    await renderPage();
    const gaia = [...rowEl('Star catalogs').querySelectorAll('.credits-block')].find((b) => b.textContent?.startsWith('ESA/Gaia/DPAC'))!;
    const lines = [...gaia.querySelectorAll(':scope > .credits-lines')];
    expect(textOf(lines[1]!)).toEqual(['Gaia Data Release 3, Gaia DR3 astrophysical parameters: FLAME luminosity, Gaia DR3 to Hipparcos-2 best-neighbour crossmatch']);
    expect(lines[1]!.querySelectorAll('a.credits-link')).toHaveLength(1);
    expect(gaia.querySelectorAll('a.credits-link')).toHaveLength(2);
  });

  it('draws a block of one own page exactly as built: one lines paragraph and one link centred on the block (L1)', async () => {
    await renderPage();
    const milkyWay = rowEl('Milky Way photograph').querySelector('.credits-block')!;
    expect(milkyWay.querySelectorAll(':scope > .credits-lines')).toHaveLength(1);
    const link = milkyWay.querySelector(':scope > a.credits-link')!;
    expect(link.getAttribute('aria-label')).toBe('ESO/S. Brunier: the source');
    expect((milkyWay.querySelector('.credits-lines') as HTMLElement).style.position).toBe('');
  });
});
