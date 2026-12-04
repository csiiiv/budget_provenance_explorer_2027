const BETTERGOV_ASSETS = 'https://budget-assets.bettergov.ph'
const HGAB_PDFS = `${BETTERGOV_ASSETS}/hgab/2027/pdf`
const SENATE_PDFS = `${BETTERGOV_ASSETS}/senate/2027/pdf`

const hostedSources = {
  'fmr-nep': `${HGAB_PDFS}/nep2027-fmr.pdf`,
  'nia-nep': `${HGAB_PDFS}/nep2027-nia.pdf`,
  'hfep-nep': `${HGAB_PDFS}/nep2027-hfep.pdf`,
  'dpwh-nep': `${HGAB_PDFS}/nep2027-vol-iib.pdf`,
  'hb-ib': `${HGAB_PDFS}/hb10858-2r-vol-ib.pdf`,
  'hb-ic': `${HGAB_PDFS}/hb10858-2r-vol-ic.pdf`,
  'hb3-ib': `${HGAB_PDFS}/hb10858-3r-vol-ib.pdf`,
  'hb3-ic': `${HGAB_PDFS}/hb10858-3r-vol-ic.pdf`,
  'senate-summary': `${SENATE_PDFS}/senate-cr-general-summary.pdf`,
  'senate-annex-a': `${SENATE_PDFS}/senate-cr-annex-a.pdf`,
  'senate-a1': `${SENATE_PDFS}/senate-cr-annex-a1.pdf`,
  'senate-a2': `${SENATE_PDFS}/senate-cr-annex-a2.pdf`,
  'senate-a3': `${SENATE_PDFS}/senate-cr-annex-a3.pdf`,
  'senate-a4': `${SENATE_PDFS}/senate-cr-annex-a4.pdf`,
  'senate-a5': `${SENATE_PDFS}/senate-cr-annex-a5.pdf`,
  'senate-annex-b': `${SENATE_PDFS}/senate-cr-annex-b.pdf`,
}

export function hostedPdfSourceUrl(docKey) {
  return Object.hasOwn(hostedSources, docKey) ? hostedSources[docKey] : null
}
