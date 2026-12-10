import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { PageHeader } from './SiteHeader.jsx'
import sourcePdf from '../../senate_2nd_reading/Annex A-1. DA- Details of Farm-to-Market Roads.pdf?url'
import './styles.css'

const dataUrl = './data/fmr/senate-second-reading.json'
const pesos = new Intl.NumberFormat('en-PH', {
  style: 'currency', currency: 'PHP', maximumFractionDigits: 0,
})
const signedPesos = new Intl.NumberFormat('en-PH', {
  style: 'currency', currency: 'PHP', maximumFractionDigits: 0, signDisplay: 'exceptZero',
})
const columns = [
  ['gab', 'House bill'], ['inc', 'Increase'], ['dec', 'Decrease'], ['sv', 'Senate version'],
]

function Description({ title, coordinates }) {
  return <>{title || '—'}{coordinates.map((line, i) => <div key={i}><small>{line}</small></div>)}</>
}

function Annex({ data }) {
  const [region, setRegion] = useState('')
  const [query, setQuery] = useState('')
  const regions = data.rows.filter(row => row.kind === 'heading' && row.level === 1)
  const national = data.rows.find(row => row.kind === 'heading' && row.level === 0 && row.sv != null)
  const comparisons = [
    { label: 'National total', before: data.committee_report.national.amount_php, after: national.sv },
    ...regions.map(row => ({
      label: row.hb_title,
      before: data.committee_report.regions[row.hb_title].amount_php,
      after: row.sv,
    })),
  ]
  const search = query.trim().toLocaleLowerCase()
  const rows = data.rows.filter(row => row.kind === 'project' &&
    (!region || row.path.includes(region)) &&
    [row.hb_title, row.senate_title].some(title => title.toLocaleLowerCase().includes(search)))

  return <>
    <section className="panel">
      <h2>SCR to Senate second reading</h2>
      <div className="tablewrap" tabIndex={0} role="region" aria-label="Senate stage comparison">
        <table>
          <thead><tr>
            <th scope="col">Region</th>
            <th scope="col" className="num">Senate Committee Report (SCR)</th>
            <th scope="col" className="num">Senate second reading</th>
            <th scope="col" className="num">Change from SCR</th>
          </tr></thead>
          <tbody>{comparisons.map(({ label, before, after }) => <tr key={label}>
            <th scope="row" style={{ position: 'static' }}>{label}</th>
            <td className="num">{pesos.format(before)}</td>
            <td className="num">{pesos.format(after)}</td>
            <td className="num">{signedPesos.format(after - before)}</td>
          </tr>)}</tbody>
        </table>
      </div>
    </section>
    <section className="panel">
      <h2>House bill and Senate version as printed in Annex A-1</h2>
      <p>The annex uses the House bill as its baseline and labels the Senate version “For Third Reading.”</p>
      <div className="filters">
        <label> Region <select value={region} onChange={event => setRegion(event.target.value)}>
          <option value="">All regions</option>
          {regions.map(row => <option key={row.id}>{row.hb_title}</option>)}
        </select></label>{' '}
        <label> Project title <input type="search" value={query} onChange={event => setQuery(event.target.value)} /></label>
      </div>
      <p role="status">{rows.length.toLocaleString()} annex project rows</p>
      {rows.length > 0 && <div className="tablewrap title-compare" tabIndex={0} role="region" aria-label="Annex project rows">
        <table>
          <thead><tr><th scope="col">Region</th><th scope="col">House description</th><th scope="col">Senate description</th>
            {columns.map(([key, label]) => <th scope="col" key={key}>{label}</th>)}
            <th scope="col">PDF page</th>
          </tr></thead>
          <tbody>{rows.map(row => <tr key={row.id}>
            <td>{row.path.at(-1)}</td>
            <td className="title-col"><Description title={row.hb_title} coordinates={row.hb_coords} /></td>
            <td className="title-col"><Description title={row.senate_title} coordinates={row.senate_coords} /></td>
            {columns.map(([key]) => <td key={key}>{row[key] == null ? '—' : pesos.format(row[key])}</td>)}
            <td><a href={`${sourcePdf}#page=${row.pdf_page}`} target="_blank" rel="noreferrer"
              aria-label={`Open Annex A-1 page ${row.pdf_page}`}>{row.pdf_page}</a></td>
          </tr>)}</tbody>
        </table>
      </div>}
    </section>
  </>
}

function App() {
  const [data, setData] = useState(null)
  const [error, setError] = useState(false)
  useEffect(() => {
    fetch(dataUrl)
      .then(response => {
        if (!response.ok) throw new Error('Annex data unavailable')
        return response.json()
      })
      .then(setData)
      .catch(() => setError(true))
  }, [])

  return <>
    <PageHeader program="fmr" section="senate-second-reading" title="FMR Senate Second Reading"
      sub="FY 2027 Annex A-1 · Department of Agriculture" />
    <main style={{ gridTemplateColumns: 'minmax(0, 1fr)' }}>
      <section className="panel">
        <a href={sourcePdf} target="_blank" rel="noreferrer">Open Annex A-1 PDF</a>
        {' · '}<a href={dataUrl} download>Download extracted JSON</a>
      </section>
      {error ? <p role="alert">The annex data could not be loaded.</p>
        : data ? <Annex data={data} /> : <p role="status">Loading annex…</p>}
    </main>
  </>
}

createRoot(document.getElementById('app')).render(<App />)
