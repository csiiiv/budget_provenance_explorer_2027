import React from 'react'
import { createRoot } from 'react-dom/client'
import './styles.css'
import './niaSection.css'
import { SiteNav } from './SiteHeader.jsx'

// Root hub for the budget overview and program explorers. It reuses the NIA landing
// layout (nia-hub classes in niaSection.css) so both hubs share one visual
// language: intro, card grid, and a methodology note.
const icons = {
  overview: <><path d="M4 4v16h16M8 16v-4M13 16V8M18 16V5"/></>,
  fmr: <><path d="M6 21 12 3M18 21 12 3"/><path d="M12 8v3M12 13v3M12 18v2"/></>,
  nia: <><path d="M12 3s6 6.5 6 11a6 6 0 1 1-12 0c0-4.5 6-11 6-11z"/></>,
  dpwh: <><path d="M2 21h20M2 12h20"/><path d="M5 21v-9M19 21v-9"/><path d="M5 12C7 5 17 5 19 12"/><path d="M9 8v4M12 7v5M15 8v4"/></>,
}

const destinations = [
  { key: 'overview', href: './Overview.html', label: 'Infrastructure Budget Overview', action: 'Open overview', accent: 'var(--senate)',
    description: 'Compare proposed infrastructure funding across the NEP, House bill and Senate committee report.',
    features: ['Funding totals and funded line counts', 'Increases, reductions and funding changes by stage', 'Senate annex sources for four programs'] },
  { key: 'fmr', href: './FMR.html', label: 'Farm-to-Market Roads', short: 'FMR', index: '01', accent: 'var(--da)',
    description: 'Department of Agriculture road items traced from the NEP proposal through the House bill, DA working drafts and Senate committee report, through five analysis tools.',
    features: ['Provenance, title, map and coverage tools', 'Project chains with source evidence', 'Validation-report cross-check'] },
  { key: 'nia', href: './nia.html', label: 'National Irrigation Administration', short: 'NIA', index: '02', accent: 'var(--nep)',
    description: 'Irrigation project proposals, allocations and supporting evidence across the budget process, through five analysis tools.',
    features: ['Provenance, title and coverage tools', 'Workbook-to-Senate crosswalks', 'Document and coordinate evidence audits'] },
  { key: 'dpwh', href: './dpwh.html', label: 'Public Works and Highways', short: 'DPWH', index: '03', accent: 'var(--house)',
    description: 'DPWH budget items across NEP Vol 2B, the third-reading House volume, the HGAB review set and Senate Annex A-4.',
    features: ['Budget chain with review findings', 'Red-flag and reviewer evidence', 'OO1 and OO2 amendment documents, lump sum requests'] },
]

function Landing() {
  return <>
    <SiteNav current="home" />
    <main className="nia-hub">
      <section className="nia-hub-intro">
        <p className="nia-hub-eyebrow">Philippine budget · FY2027</p>
        <h1>Budget Provenance Explorers</h1>
        <p>Compare infrastructure funding across budget stages or follow individual projects from the National Expenditure Program through House and Senate amendments.</p>
        <div className="nia-hub-stages" aria-label="Budget sources"><span>NEP</span><span aria-hidden="true">→</span><span>House bill</span><span aria-hidden="true">→</span><span>agency records</span><span aria-hidden="true">→</span><span>Senate committee</span></div>
      </section>
      <section aria-labelledby="explorers-heading">
        <h2 id="explorers-heading" className="nia-hub-section-title">Explorers</h2>
        <div className="nia-hub-grid">{destinations.map(p => <a className="nia-hub-card" key={p.key} href={p.href} style={{'--tool-accent':p.accent}}>
          <div className="nia-hub-card-top"><span className="nia-hub-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{icons[p.key]}</svg></span>{p.index && <span className="nia-hub-index">{p.index}</span>}</div>
          <h3>{p.label}</h3><p>{p.description}</p>
          <ul>{p.features.map(f => <li key={f}>{f}</li>)}</ul>
          <span className="nia-hub-open">{p.action ?? `Open ${p.short} explorer`} <span aria-hidden="true">↗</span></span>
        </a>)}</div>
      </section>
      <section className="panel nia-hub-note"><h2>Sources and methodology</h2><p>These explorers link project records across retained budget documents. Matching relies on cited control numbers, titles, amounts and geography; a missing match is not proof of a missing project or document.</p><a href="./about.html">Read the methodology and source guides ↗</a></section>
    </main>
  </>
}

// Preserve old FMR explorer bookmarks (?q= deep links) while making the
// plain URL the landing hub, mirroring the nia.html redirect pattern.
const url = new URL(window.location.href)
if (url.searchParams.get('q')) {
  window.location.replace('./FMR-provenance.html' + url.search + url.hash)
} else {
  createRoot(document.getElementById('app')).render(<Landing/>)
}
