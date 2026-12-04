import './siteHeader.css'

// Canonical navigation for every page in the explorer suite. One module owns:
//   SiteNav    — the global site bar
//   SectionNav — the program tool-tab row (overview · provenance · titles · …)
//   PageHeader — the composite page header (site bar + title/sub + badges +
//                actions + program tabs) used by every tool page
// The per-program page lists also feed the landing hub cards (index/accent/
// description/features), so navigation and hub cards can never drift apart.

export const sitePages = [
  { key: 'home', href: './index.html', label: 'Home', title: 'FY2027 Budget Provenance Explorers' },
  { key: 'overview', href: './Overview.html', label: 'Overview', title: 'Infrastructure budget changes by stage' },
  { key: 'fmr', href: './FMR.html', label: 'FMR', title: 'Farm-to-Market Roads' },
  { key: 'nia', href: './nia.html', label: 'NIA', title: 'National Irrigation Administration' },
  { key: 'dpwh', href: './dpwh.html', label: 'DPWH', title: 'Department of Public Works and Highways' },
  { key: 'da_appro', href: './da_appro.html', label: 'DA Appropriations', title: 'Department of Agriculture appropriation comparison' },
  { key: 'about', href: './about.html', label: 'About', title: 'Methodology and source guides' },
]

export const fmrPages = [
  { key: 'home', href: './FMR.html', label: 'FMR overview' },
  { key: 'provenance', href: './FMR-provenance.html', label: 'Provenance explorer',
    index: '01', accent: 'var(--da)',
    description: 'Trace farm-to-market road items through the NEP proposal, House bill, DA working drafts and Senate committee report.',
    features: ['Budget changes and stage flows', 'Project chains and source evidence', 'DA draft corrections and replacements'] },
  { key: 'titles', href: './FMR-titles.html', label: 'Title comparison',
    index: '02', accent: 'var(--house)',
    description: 'Compare road descriptions side by side across budget stages to see where titles were revised, corrected or restated.',
    features: ['Stage-by-stage title diffs', 'Amounts and source references per stage', 'Heading variation and rename trails'] },
  { key: 'coordinates', href: './FMR-coordinates.html', label: 'Coordinate coverage',
    index: '03', accent: 'var(--nep)',
    description: 'Compare GPS coordinate evidence with House and Senate allocations and identify funded records without usable location data.',
    features: ['Funding and coordinate cross-tabulation', 'Coverage exceptions and regional breakdown', 'Record-level coordinate evidence'] },
  { key: 'map', href: './FMR_map.html', label: 'Project map',
    index: '04', accent: 'var(--senate)',
    description: 'Locate road projects using printed endpoint coordinates and inspect the associated project evidence.',
    features: ['Interactive geographic view', 'START/END endpoint pairs', 'Project evidence drawer'] },
  { key: 'docs', href: './FMR_docs.html', label: 'Validation reports',
    index: '05', accent: 'var(--reinstated)',
    description: 'Cross-check the FMR budget chains against the retained DA ANNEX C validation reports with match grades.',
    features: ['Report-to-chain title matching', 'Cost and length evidence comparison', 'Regional coverage and exceptions'] },
]

export const niaPages = [
  { key: 'home', href: './nia.html', label: 'NIA overview' },
  { key: 'provenance', href: './nia-provenance.html', label: 'Provenance explorer',
    index: '01', accent: 'var(--nep)',
    description: 'Trace projects through the NEP, House bill, NIA reconciliation workbooks and Senate committee report.',
    features: ['Budget changes and stage flows', 'Project chains and source evidence', 'Review findings and regional totals'] },
  { key: 'titles', href: './nia-titles.html', label: 'Title comparison',
    index: '02', accent: 'var(--house)',
    description: 'Compare project descriptions side by side across budget stages and agency submissions.',
    features: ['Title changes and scope differences', 'Workbook and annex references', 'Supporting document attribution'] },
  { key: 'documents', href: './nia-documents.html', label: 'Document coverage',
    index: '03', accent: 'var(--senate)',
    description: 'Assess Program of Works and picture-package coverage against the original Senate hearing workbook.',
    features: ['Regional and category coverage', 'Budget amounts without attributed packages', 'Match review and filtered CSV exports'] },
  { key: 'coordinates', href: './nia-coordinates.html', label: 'Coordinate coverage',
    index: '04', accent: 'var(--reinstated)',
    description: 'Compare geographic coordinate evidence with Senate committee allocations and identify funded records needing location review.',
    features: ['Funding and coordinate cross-tabulation', 'Budget-weighted coverage and exceptions', 'Regional breakdowns and record-level evidence'] },
  { key: 'map', href: './nia_map.html', label: 'Project map',
    index: '05', accent: 'var(--da)',
    description: 'Locate projects using coordinates from the NIA workbook and inspect the associated project evidence.',
    features: ['Interactive geographic view', 'Workbook site coordinates', 'Project evidence drawer'] },
]

export const dpwhPages = [
  { key: 'home', href: './dpwh.html', label: 'DPWH overview' },
  { key: 'provenance', href: './dpwh-provenance.html', label: 'Provenance explorer',
    index: '01', accent: 'var(--house)',
    description: 'Trace DPWH infrastructure items through NEP Vol. II-B, House HB 10858 third reading, the HGAB review set and Senate Annex A-4.',
    features: ['Budget controls and stage flows', 'Project chains and Annex A-4 changes', 'Review flags and document evidence'] },
  { key: 'findings', href: './dpwh-findings.html', label: 'Document & flag breakdown',
    index: '02', accent: 'var(--senate)',
    description: 'Compare documentary coverage and automated red flags by PAP or engineering office across the House and Senate stages.',
    features: ['PAP and office coverage matrices', 'House vs. Senate allocation breakdowns', 'Drill-down project records and CSV export'] },
  { key: 'clusters', href: './dpwh-clusters.html', label: 'Clustering & grouping',
    index: '03', accent: 'var(--nep)',
    description: 'Identify Senate-surviving DPWH projects with repeated normalized titles or co-located GPS coordinates, grouped by cluster or office.',
    features: ['Repeated-title clusters across barangays', 'Co-located GPS coordinate grids (~11m to ~1.1km)', 'Office rollups and CSV export'] },
  { key: 'subdivisions', href: './dpwh-mpb-subdivisions.html', label: 'MPBs in subdivisions',
    index: '04', accent: 'var(--reinstated)',
    description: 'Place Senate-kept multi-purpose buildings with printed coordinates against OpenStreetMap residential outlines to find buildings inside subdivisions.',
    features: ['Printed coordinates tested against OSM outlines', 'Outline-level and per-MPB views with distances', 'Caveated placement, not an ownership finding'] },
  { key: 'subdivisions-historical', href: './dpwh-mpb-subdivisions-historical.html', label: 'Historical MPBs (2015–2027)',
    index: '05', accent: 'var(--da)',
    description: 'Explore GPS-placed DPWH multi-purpose buildings across FY 2015–2027 against OpenStreetMap residential outlines to spot repeat subdivisions.',
    features: ['FY 2015–2027 BetterGov MPB dataset (7,005 GPS-placed)', 'Filter by fiscal year, region, and OSM outline tier', 'Multi-year subdivision rollups and CSV export'] },
  { key: 'oo2-documents', href: './dpwh-oo2-documents.html', label: 'OO2 amendment documents',
    index: '06', accent: 'var(--reinstated)',
    description: 'Browse the supporting documents in the Drive folders referenced by the OO2 amendments workbook.',
    features: ['Per-project coverage of the five key document types', 'Searchable filenames and source folders'] },
  { key: 'oo1-documents', href: './dpwh-oo1-documents.html', label: 'OO1 amendment documents',
    index: '07', accent: 'var(--nep)',
    description: 'Review workbook justifications, supporting documents, and budget references for OO1 road and bridge amendments.',
    features: ['Document coverage by Drive folder', 'House, HGAB, NEP, and Senate references'] },
  { key: 'lump-sum', href: './dpwh-lump-sum.html', label: 'Lump sum requests',
    index: '08', accent: 'var(--house)',
    description: 'The 2027 DPWH priority lump-sum items with annex line items, cross-checked against the budget provenance tracker.',
    features: ['11 lump-sum requests with PDF pages and justifications', 'House/NEP/Senate cross-check per item', 'Annex A LPC projects, Annex B safety sites, Annex C EV stations'] },
]

const programMeta = {
  fmr: { sections: fmrPages, navLabel: 'FMR tools' },
  nia: { sections: niaPages, navLabel: 'NIA tools' },
  dpwh: { sections: dpwhPages, navLabel: 'DPWH tools' },
}

export function SiteNav({ current }) {
  return (
    <div className="site-bar">
      <nav className="site-nav" aria-label="Main">
        <a className="site-name" href="./index.html">FY2027 Budget Explorers</a>
        <ul className="site-links">
          {sitePages.map((p) => (
            <li key={p.key}>
              <a href={p.href} title={p.title} aria-current={current === p.key ? 'page' : undefined}>
                {p.label}
              </a>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  )
}
export default SiteNav

export function SectionNav({ pages, current, label = 'Sections' }) {
  return (
    <nav className="section-nav" aria-label={label}>
      {pages.map((p) => (
        <a key={p.key} href={p.href} aria-current={p.key === current ? 'page' : undefined}>{p.label}</a>
      ))}
    </nav>
  )
}

// Standard page header: sticky site bar, then the page header with title and
// sub on the left, badges/actions right-aligned, and the program tool tabs on
// their own row. `program` picks the section set ('fmr' | 'nia' | 'dpwh');
// `section` marks the active tab. Pass `sections`/`navLabel`/`current` to
// override, `children` for extra header content.
export function PageHeader({ program, current, section, sections, navLabel,
                             title, sub, badges, actions, children }) {
  const meta = programMeta[program] ?? {}
  const sectionPages = sections ?? meta.sections
  const label = navLabel ?? meta.navLabel
  return <>
    <SiteNav current={current ?? program ?? 'home'} />
    <header className="page-header">
      <h1>{title}</h1>
      {sub && <span className="sub">{sub}</span>}
      {children}
      {(badges?.length > 0 || actions) && <div className="page-actions">
        {badges?.length > 0 && <div className="badges">
          {badges.map((b, i) => {
            const { label: text, ok } = typeof b === 'string' ? { label: b } : b
            return <span key={i} className={`badge${ok ? ' ok' : ''}`}>{text}</span>
          })}
        </div>}
        {actions}
      </div>}
      {sectionPages && <SectionNav pages={sectionPages} current={section} label={label} />}
    </header>
  </>
}
