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
  { key: 'change-summary', href: './change-summary.html', label: 'Change summary', title: 'DPWH, FMR and NIA budget changes' },
  { key: 'fmr', href: './FMR.html', label: 'FMR', title: 'Farm-to-Market Roads' },
  { key: 'nia', href: './nia.html', label: 'NIA', title: 'National Irrigation Administration' },
  { key: 'dpwh', href: './dpwh.html', label: 'DPWH', title: 'Department of Public Works and Highways' },
  { key: 'bicam', href: './bicam.html', label: 'Bicam', title: 'Bicameral conference approved changes' },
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
  { key: 'districts', href: './FMR-districts.html', label: 'Districts',
    index: '03b', accent: 'var(--house)',
    description: 'Explore project locations by legislative district and linked DPWH district engineering offices.',
    features: ['Coordinate-based district matches', 'House and Senate amounts', 'Shared and unmatched locations'] },
  { key: 'map', href: './FMR_map.html', label: 'Project map',
    index: '04', accent: 'var(--senate)',
    description: 'Locate road projects using printed endpoint coordinates and inspect the associated project evidence.',
    features: ['Interactive geographic view', 'START/END endpoint pairs', 'Project evidence drawer'] },
  { key: 'summary', href: './FMR-summary.html', label: 'Budget change summary',
    index: '05', accent: 'var(--senate)',
    description: 'Summarize House-to-Senate second-reading changes by allocation status, with BetterGov and DA corroboration.',
    features: ['Record counts and peso totals', 'BetterGov category cross-check', 'DA worksheet verification'] },
  { key: 'senate-insertions', href: './FMR-senate-insertions.html', label: 'Senate insertions',
    index: '05b', accent: 'var(--inserted, var(--senate))',
    description: 'Compare new Senate insertions and NEP restorations by region.',
    features: ['Regional peso totals', 'Searchable projects', 'Source annex pages'] },
  { key: 'senate-second-reading', href: './FMR-senate-second-reading.html', label: 'Senate second reading',
    index: '06', accent: 'var(--senate)',
    description: 'Compare Senate Committee Report and second-reading totals, then browse the printed Annex A-1 project rows.',
    features: ['Regional budget totals', 'Printed descriptions and coordinates'] },
  { key: 'second-reading-validation', href: './FMR-second-reading-validation.html',
    label: 'Second reading · reports',
    index: '07', accent: 'var(--senate)',
    description: 'Annex A-1 second-reading rows with Drive links to the top-matching DA ANNEX C validation report.',
    features: ['Annex columns as printed', 'Top validation-report Drive file link', 'Report folder path on Drive'] },
  { key: 'bicam', href: './FMR-bicam.html', label: 'BICAM conference annex',
    index: '08', accent: 'var(--raised)',
    description: 'The bicameral conference committee annex: FROM the House bill TO the conference-approved amounts, mapped to our House, Senate second-reading and NEP records.',
    features: ['House → BICAM outcome per line', 'Regional and national rollups', 'Cuts, restorations, insertions and realignments'] },
  { key: 'docs', href: './FMR_docs.html', label: 'Validation reports',
    index: '09', accent: 'var(--reinstated)',
    description: 'Cross-check the FMR budget chains against the retained DA ANNEX C validation reports with match grades.',
    features: ['Report-to-chain title matching', 'Cost and length evidence comparison', 'Regional coverage and exceptions'] },
]

export const niaPages = [
  { key: 'home', href: './nia.html', label: 'NIA overview' },
  { key: 'provenance', href: './nia-provenance.html', label: 'Provenance explorer',
    index: '01', accent: 'var(--nep)',
    description: 'Trace projects through the NEP, House bill, NIA reconciliation workbooks, Senate committee report and second reading.',
    features: ['Budget changes and stage flows', 'Project chains and source evidence', 'Review findings and regional totals'] },
  { key: 'summary', href: './nia-summary.html', label: 'Budget change summary',
    index: '06', accent: 'var(--senate)',
    description: 'Summarize House-to-Senate second-reading changes by allocation status.',
    features: ['Record counts and peso totals', 'SCR and category totals as printed', 'Links to allocation records'] },
  { key: 'senate-insertions', href: './nia-senate-insertions.html', label: 'Senate insertions',
    index: '06b', accent: 'var(--inserted, var(--senate))',
    description: 'Compare new Senate insertions and NEP restorations by region.',
    features: ['Regional peso totals', 'Searchable projects', 'Source annex pages'] },
  { key: 'titles', href: './nia-titles.html', label: 'Title comparison',
    index: '02', accent: 'var(--house)',
    description: 'Compare project descriptions side by side across budget stages, agency submissions and Senate second reading.',
    features: ['Title changes and scope differences', 'Annex A-3 and A-4 source pages', 'Supporting document attribution'] },
  { key: 'documents', href: './nia-documents.html', label: 'Document coverage',
    index: '03', accent: 'var(--senate)',
    description: 'Assess Program of Works and picture-package coverage against the original Senate hearing workbook.',
    features: ['Regional and category coverage', 'Manual POW geotag photo review', 'Match review and filtered CSV exports'] },
  { key: 'second-reading-documents', href: './nia-second-reading-documents.html',
    label: 'Second reading · documents',
    index: '07', accent: 'var(--senate)',
    description: 'Transfer POW and picture coverage onto funded Senate second-reading Annex A-4 projects through hearing-workbook IDs.',
    features: ['Yellow / orange / red on uniquely mapped A-4 rows', 'Exact join-failure flags for unmapped rows', 'Regional rollups and filtered CSV export'] },
  { key: 'second-reading-attachments', href: './nia-second-reading-attachments.html',
    label: 'Second reading · attachments',
    index: '08', accent: 'var(--senate)',
    description: 'Browse Annex A-4 project rows with attributed POW/picture file names, package directories and Google Drive folder links.',
    features: ['Annex A-4 House and Senate columns', 'Has attachment / file / directory fields', 'Drive folder URLs and CSV export'] },
  { key: 'files', href: './nia-files.html', label: 'File explorer',
    index: '09', accent: 'var(--house)',
    description: 'Search NIA files by name and folder path across the POW review and PBC collections.',
    features: ['Browse nested folders', 'Filter matched / unmatched', 'Open linked Senate projects'] },
  { key: 'coordinates', href: './nia-coordinates.html', label: 'Coordinate coverage',
    index: '04', accent: 'var(--reinstated)',
    description: 'Compare geographic coordinate evidence with Senate committee allocations and identify funded records needing location review.',
    features: ['Funding and coordinate cross-tabulation', 'Budget-weighted coverage and exceptions', 'Regional breakdowns and record-level evidence'] },
  { key: 'districts', href: './nia-districts.html', label: 'Districts',
    index: '04b', accent: 'var(--house)',
    description: 'Explore project locations by legislative district and linked DPWH district engineering offices.',
    features: ['Coordinate-based district matches', 'House and Senate amounts', 'Shared and unmatched locations'] },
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
  { key: 'summary', href: './dpwh-summary.html', label: 'Budget change summary',
    index: '10', accent: 'var(--senate)',
    description: 'Summarize House-to-Senate second-reading changes by allocation status.',
    features: ['Record counts and peso totals', 'SCR, program and PAP totals', 'Links to allocation records'] },
  { key: 'senate-insertions', href: './dpwh-senate-insertions.html', label: 'Senate insertions',
    index: '10b', accent: 'var(--inserted, var(--senate))',
    description: 'Compare new Senate insertions and NEP restorations by PAP, region and locality.',
    features: ['PAP, region and locality peso rollups that tally', 'Filterable insertion records', 'Primary senator geography for context only'] },
  { key: 'foreign-assisted', href: './dpwh-foreign-assisted.html', label: 'Foreign assisted projects',
    index: '11', accent: 'var(--senate)',
    description: 'Track annual allocations for foreign assisted DPWH projects across House and Senate versions.',
    features: ['House, SCR and second-reading amounts', 'Funding changes and source pages'] },
  { key: 'titles', href: './dpwh-titles.html', label: 'Title comparison',
    index: '09', accent: 'var(--house)',
    description: 'Compare project descriptions and amounts across NEP, House, Senate committee report and Senate second reading.',
    features: ['Side-by-side titles and amounts', 'Annex A-4 and A-5 source pages'] },
  { key: 'findings', href: './dpwh-findings.html', label: 'Document & flag breakdown',
    index: '02', accent: 'var(--senate)',
    description: 'Compare documentary coverage and automated red flags by PAP or engineering office across the House and Senate stages.',
    features: ['PAP and office coverage matrices', 'House vs. Senate allocation breakdowns', 'Drill-down project records and CSV export'] },
  { key: 'senate-documents', href: './dpwh-senate-documents.html', label: 'Second reading · documents',
    index: '02b', accent: 'var(--senate)',
    description: 'Transfer HGAB key-document coverage and OO1/OO2 amendment folder evidence onto the Senate second-reading Annex A-5 Operations population.',
    features: ['Coverage buckets reconciled to the printed Operations control', 'PAP / office grouping with disposition filters', 'Per-document provenance (HGAB, amendment folder, both)'] },
  { key: 'clusters', href: './dpwh-clusters.html', label: 'Clustering & grouping',
    index: '03', accent: 'var(--nep)',
    description: 'Identify Senate-surviving DPWH projects with repeated normalized titles or co-located GPS coordinates, grouped by cluster or office.',
    features: ['Repeated-title clusters across barangays', 'Co-located GPS coordinate grids (~11m to ~1.1km)', 'Office rollups and CSV export'] },
  { key: 'districts', href: './dpwh-districts.html', label: 'Districts',
    index: '03b', accent: 'var(--house)',
    description: 'Explore DPWH projects by district engineering office and the legislative districts each office serves.',
    features: ['DEO and legislative district views', 'Single and shared coverage', 'House and Senate project amounts'] },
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
