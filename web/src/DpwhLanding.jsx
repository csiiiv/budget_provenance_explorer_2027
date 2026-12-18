import React from 'react'
import { createRoot } from 'react-dom/client'
import './styles.css'
import './niaSection.css'
import { SiteNav, dpwhPages } from './SiteHeader.jsx'

// DPWH hub, mirroring the FMR and NIA landing layout (nia-hub classes) so all
// three program hubs share one visual language: intro, tool cards, methodology note.
const icons = {
  provenance: <><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/><path d="M10 6.5h4a3 3 0 0 1 3 3V14M6.5 10v7a1 1 0 0 0 1 1H14"/></>,
  'foreign-assisted': <><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a18 18 0 0 1 0 18 18 18 0 0 1 0-18"/></>,
  summary: <><path d="M4 4h16v16H4zM4 9h16M9 9v11M14 9v11"/></>,
  'senate-insertions': <><path d="M12 5v14M5 12h14"/><circle cx="12" cy="12" r="9"/></>,
  titles: <><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M12 4v16M6 8h3m-3 4h3m6-4h3m-3 4h3"/></>,
  findings: <><path d="M4 19h16M7 16V9m5 7V5m5 11v-5"/><path d="M6 4h4l1 2h7"/></>,
  'senate-documents': <><rect x="3" y="4" width="18" height="7" rx="2"/><rect x="3" y="13" width="10" height="7" rx="2"/><path d="M16 16.5h5M18.5 14v5"/></>,
  'lump-sum': <><rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 8h8m-8 4h8m-8 4h4"/></>,
  'oo1-documents': <><path d="M8 3H4v18h16V7l-4-4H8m8 0v4h4M8 11h8m-8 4h8"/></>,
  'oo2-documents': <><rect x="6" y="3" width="12" height="18" rx="2"/><path d="M9 8h6m-6 4h6m-6 4h4"/></>,
  clusters: <><circle cx="7" cy="8" r="3"/><circle cx="17" cy="8" r="3"/><circle cx="12" cy="17" r="3"/><path d="M9.6 9.5 11 14.2M14.4 9.5 13 14.2M10 8h4"/></>,
  districts: <path d="M3 5 9 3l6 2 6-2v16l-6 2-6-2-6 2zM9 3v16M15 5v16"/>,
  subdivisions: <><path d="M3 20V10l4-3 4 3v10M11 20V6l4-2 6 3v13"/><path d="M6 14h.01M6 17h.01M15 11h.01M15 14h.01M15 17h.01"/></>,
  'subdivisions-historical': <><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></>,
}

const tools = dpwhPages.filter(p => p.key !== 'home')

function Landing() {
  return <>
    <SiteNav current="dpwh" />
    <main className="nia-hub">
      <section className="nia-hub-intro">
        <p className="nia-hub-eyebrow">Department of Public Works and Highways · FY2027</p>
        <h1>DPWH Budget Explorer</h1>
        <p>Explore how DPWH infrastructure proposals, allocations, documentary evidence and automated review flags change across the budget process. Choose a tool to investigate the data from a different perspective.</p>
        <div className="nia-hub-stages" aria-label="Budget sources"><span>NEP Vol. II-B</span><span aria-hidden="true">→</span><span>House bill</span><span aria-hidden="true">→</span><span>HGAB review set</span><span aria-hidden="true">→</span><span>Senate Annex A-4</span></div>
      </section>
      <section aria-labelledby="tools-heading">
        <h2 id="tools-heading" className="nia-hub-section-title">Analysis tools</h2>
        <div className="nia-hub-grid">{tools.map(p => <a className="nia-hub-card" key={p.key} href={p.href} style={{ '--tool-accent': p.accent }}>
          <div className="nia-hub-card-top"><span className="nia-hub-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{icons[p.key]}</svg></span><span className="nia-hub-index">{p.index}</span></div>
          <h3>{p.label}</h3><p>{p.description}</p>
          <ul>{p.features.map(f => <li key={f}>{f}</li>)}</ul>
          <span className="nia-hub-open">Open {p.label.toLowerCase()} <span aria-hidden="true">↗</span></span>
        </a>)}</div>
      </section>
      <section className="panel nia-hub-note"><h2>Sources and methodology</h2><p>These views use retained NEP, House third-reading, HGAB review-set and Senate Annex A-4 records. Automated review flags and document-coverage checks reflect available files in the retained drop and have limitations; a missing document is not proof of non-existence.</p><a href="./about.html">Read the methodology and source guides ↗</a></section>
    </main>
  </>
}

// Preserve old DPWH explorer bookmarks (?q= deep links) while making the
// plain URL the DPWH hub, mirroring the FMR.html and nia.html redirect pattern.
const url = new URL(window.location.href)
if (url.searchParams.get('q')) {
  window.location.replace('./dpwh-provenance.html' + url.search + url.hash)
} else {
  createRoot(document.getElementById('app')).render(<Landing />)
}
