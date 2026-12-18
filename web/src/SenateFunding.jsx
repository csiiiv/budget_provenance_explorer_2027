import { useState } from 'react'
import './senateFunding.css'

const pesos = new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP', maximumFractionDigits: 0 })
export const fundingLabels = {
  added: 'New Senate insertions',
  restored: 'NEP restorations',
  possible_nep: 'Possible NEP matches',
}

export function SenateFunding({ groups, children }) {
  const [status, setStatus] = useState(() => {
    const key = new URLSearchParams(location.search).get('funding')
    return Object.hasOwn(groups, key) ? key : 'added'
  })
  const choose = key => {
    setStatus(key)
    const url = new URL(location.href)
    url.searchParams.set('funding', key)
    history.replaceState(history.state, '', url)
  }
  return <>
    <section className="panel">
      <h2>Funding history</h2>
      <div className="funding-choices" role="group" aria-label="Funding history">
        {Object.entries(groups).map(([key, rows]) => <button key={key} aria-pressed={key === status}
          onClick={() => choose(key)}>
          <strong>{fundingLabels[key]}</strong>
          <span>{rows.length.toLocaleString()} projects · {pesos.format(rows.reduce((sum, row) => sum + row.chain.secondReading.sv_php, 0))}</span>
        </button>)}
      </div>
      <p className="summary-footnote">
        {status === 'added' && 'The Senate funded these projects without a House allocation or an identified National Expenditure Program (NEP) link. Unmatched records may still have earlier proposals.'}
        {status === 'restored' && 'These projects appeared in the National Expenditure Program (NEP), received no House funding and regained funding in the Senate. Amounts shown are Senate allocations.'}
        {status === 'possible_nep' && 'These roads have similar NEP titles and nearby starting points. The endpoints differ, so they are excluded from both confirmed restorations and new insertions pending review.'}
      </p>
    </section>
    {children(status, groups[status])}
  </>
}
