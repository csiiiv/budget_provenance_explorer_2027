import React from 'react'
import { GEOAGRI_COLOR, GEOAGRI_COLOR_WEAK } from './fmrGeoagriTiles.mjs'
import { coordsPoints } from './fmrCoordinateCoverage.mjs'
import { SELECTED_ROAD, metersBetween, STAGE_COLORS, STAGE_LABELS, STAGE_ORDER } from './FmrMapCanvas.jsx'

export function proposalStage(p) {
  return {
    BICAM: 'bicam', Senate: 'secondReading', SCR: 'senate', 'SCR copy': 'senate',
    NEP: 'nep', House: 'house', da5: 'da5', da12: 'da12', 'DA original': 'da5',
    nep: 'nep', house: 'house',
  }[p.via]
}

function Coordinate({ label, lat, lng, digits = 6 }) {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null
  const text = `${lat.toFixed(digits)}, ${lng.toFixed(digits)}`
  return <>
    <dt>{label}</dt>
    <dd><a href={`https://www.google.com/maps/search/?api=1&query=${lat},${lng}`}
      target="_blank" rel="noopener noreferrer" title="Open in Google Maps">{text}</a></dd>
  </>
}

function ProposalMeasurements({ road }) {
  return <>
    <dl className="fmr-measurements">
      <Coordinate label="Start" lat={road.start_lat} lng={road.start_lng} digits={5} />
      <Coordinate label="End" lat={road.end_lat} lng={road.end_lng} digits={5} />
      <dt>Est. length</dt>
      <dd>{road.length_km > 0 ? `${Number(road.length_km).toFixed(2)} km` : 'Unavailable'}</dd>
    </dl>
    {road.parts > 1 && <small>First and last vertices across {road.parts} alignment parts.</small>}
  </>
}

function BudgetMeasurements({ points, stage }) {
  const starts = points.filter(p => p.role === 'start')
  const ends = points.filter(p => p.role === 'end')
  const paired = starts.length === 1 && ends.length === 1
  return <div className="fmr-budget-path">
    <b>{stage === 'secondReading' ? 'Senate second reading' : STAGE_LABELS[stage]} · Budget endpoints</b>
    <dl className="fmr-measurements">
      {points.map((p, i) => <Coordinate key={i} label={p.role} lat={p.latitude} lng={p.longitude} />)}
      {!starts.length && <><dt>Start</dt><dd>Unavailable</dd></>}
      {!ends.length && <><dt>End</dt><dd>Unavailable</dd></>}
      <dt>Straight line</dt>
      <dd>{paired ? `${(metersBetween(starts[0], ends[0]) / 1000).toFixed(2)} km`
        : starts.length > 1 || ends.length > 1 ? 'Multiple endpoints' : 'Unavailable'}</dd>
    </dl>
  </div>
}

export function ProposalDrawer({ proposal, onClose, lookup }) {
  return <aside className="detail open" aria-label="LGU proposal details"
    onKeyDown={e => { if (e.key === 'Escape') onClose() }}>
    <div className="drawer-header">
      <button className="close" autoFocus aria-label="Close proposal details" onClick={onClose}>✕</button>
      <h3>{proposal.road || 'LGU proposal'}</h3>
      <div className="drawer-current-point">LGU proposal #{proposal.id}</div>
    </div>
    <div className="drawer-body">
      <p>{[proposal.brgy, proposal.muni, proposal.prov].filter(Boolean).join(', ')}</p>
      <ProposalMeasurements road={proposal} />
      {proposal.cost != null && <p>Estimated cost · ₱{Number(proposal.cost).toLocaleString()}</p>}
      <p>{proposal.status}</p>
      <p>{lookup === null ? 'Looking up budget chains…' : lookup === false
        ? 'Budget links could not be loaded.' : 'No linked budget chain found.'}</p>
    </div>
  </aside>
}

export function RelatedPaths({ onFocusPath, links, lookup, points, arrows, selected, onSelect, activeStage, selectStage, secondRow }) {
  const endpoints = activeStage === 'secondReading'
    ? coordsPoints(secondRow?.senate_coords ?? (!secondRow?.senate_title ? secondRow?.hb_coords : null))
    : points.filter(p => p.stage === activeStage)
  const stages = STAGE_ORDER.filter(stage => points.some(p => p.stage === stage))
  const focus = selected.focus
  return <section className="fmr-related" aria-label="Related paths" style={{ '--focus-color': SELECTED_ROAD }}>
    <strong>Related paths</strong>
    {stages.length > 0 && <div className="fmr-path-stages">
      {stages.map(stage => {
        const markers = points.filter(p => p.stage === stage)
        return <button key={stage} type="button" className="chip"
          title={markers.map(p => `${p.role} · ${p.latitude}, ${p.longitude}`).join('\n')}
          aria-pressed={focus ? focus.stage === stage : !selected.pid && activeStage === stage}
          onClick={() => {
            selectStage(stage)
            onFocusPath({ stage, coordinates: markers.map(p => [p.longitude, p.latitude]) })
          }}>
          <span style={{ background: STAGE_COLORS[stage] }} />
          {STAGE_LABELS[stage]} · {markers.length} {markers.length === 1 ? 'point' : 'points'}
        </button>
      })}
    </div>}
    <BudgetMeasurements stage={activeStage} points={endpoints} />
    {arrows.map((a, i) => <button key={i} type="button" className="fmr-path-revision"
      aria-pressed={focus?.arrow === a} onClick={() => {
        selectStage(a.toStage)
        onFocusPath({ arrow: a, coordinates: [a.from, a.to] })
      }}>
      {a.role} · {STAGE_LABELS[a.fromStage]} → {STAGE_LABELS[a.toStage]} · {Math.round(a.meters).toLocaleString()} m
    </button>)}
    {links.map(p => <div key={p.pid} className="fmr-path-road"
      style={{ '--tier-color': p.tier === 'strong' ? GEOAGRI_COLOR : GEOAGRI_COLOR_WEAK }}>
      <button type="button" className="fmr-road-select" aria-pressed={selected.pid === p.pid}
        onClick={() => onFocusPath({
          pid: p.pid, coordinates: p.bounds ?? [[p.start_lng, p.start_lat], [p.end_lng, p.end_lat]],
        })}>
        #{p.pid} · {p.road}
      </button>
      <div>{p.tier} match · {p.historical ? 'Earlier match only' : p.stages}</div>
      <ProposalMeasurements road={p} />
      {lookup && lookup.filter(other => other.pid === p.pid && other.chain !== selected.id).map(other =>
        <button type="button" className="linkish" key={other.chain}
          onClick={() => onSelect({ id: other.chain, pid: other.pid, stage: proposalStage(other) })}>
          Open linked chain {other.chain}
        </button>)}
    </div>)}
    {!links.length && <div>{lookup === null ? 'Loading linked proposals…' : lookup === false
      ? 'Proposal links unavailable.' : 'No linked GEOAGRI proposal.'}</div>}
  </section>
}
