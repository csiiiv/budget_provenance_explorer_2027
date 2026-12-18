/** Title locality matching for DPWH Senate insertions (exclusive longest-needle). */

export const REGION_NORM = {
  'National Capital Region': { code: 'NCR', name: 'National Capital Region', island: 'Luzon' },
  'Cordillera Administrative Region': { code: 'CAR', name: 'Cordillera Administrative Region', island: 'Luzon' },
  'Region I': { code: 'I', name: 'Ilocos Region', island: 'Luzon' },
  'Region II': { code: 'II', name: 'Cagayan Valley', island: 'Luzon' },
  'Region III': { code: 'III', name: 'Central Luzon', island: 'Luzon' },
  'Region IV-A': { code: 'IV-A', name: 'CALABARZON', island: 'Luzon' },
  'MIMAROPA Region': { code: 'MIMAROPA', name: 'MIMAROPA', island: 'Luzon' },
  'Region V': { code: 'V', name: 'Bicol Region', island: 'Luzon' },
  'Region VI': { code: 'VI', name: 'Western Visayas', island: 'Visayas' },
  'Negros Island Region': { code: 'NIR', name: 'Negros Island Region', island: 'Visayas' },
  'Region VII': { code: 'VII', name: 'Central Visayas', island: 'Visayas' },
  'Region VIII': { code: 'VIII', name: 'Eastern Visayas', island: 'Visayas' },
  'Region IX': { code: 'IX', name: 'Zamboanga Peninsula', island: 'Mindanao' },
  'Region X': { code: 'X', name: 'Northern Mindanao', island: 'Mindanao' },
  'Region XI': { code: 'XI', name: 'Davao Region', island: 'Mindanao' },
  'Region XII': { code: 'XII', name: 'SOCCSKSARGEN', island: 'Mindanao' },
  'Region XIII': { code: 'XIII', name: 'Caraga', island: 'Mindanao' },
  'Bangsamoro Autonomous Region in Muslim Mindanao': { code: 'BARMM', name: 'BARMM', island: 'Mindanao' },
}

/** [needle, label, regionCode, provinceOrNull] — sorted longest-first at load. */
const LOCALITY_ROWS = [
  ['TAGUIG', 'Taguig', 'NCR', null], ['QUEZON CITY', 'Quezon City', 'NCR', null], ['MANILA', 'Manila', 'NCR', null],
  ['PASAY', 'Pasay', 'NCR', null], ['MAKATI', 'Makati', 'NCR', null], ['PASIG', 'Pasig', 'NCR', null],
  ['MANDALUYONG', 'Mandaluyong', 'NCR', null], ['MARIKINA', 'Marikina', 'NCR', null], ['SAN JUAN', 'San Juan', 'NCR', null],
  ['CALOOCAN', 'Caloocan', 'NCR', null], ['MALABON', 'Malabon', 'NCR', null], ['NAVOTAS', 'Navotas', 'NCR', null],
  ['VALENZUELA', 'Valenzuela', 'NCR', null], ['PARAÑAQUE', 'Parañaque', 'NCR', null], ['PARANAQUE', 'Parañaque', 'NCR', null],
  ['LAS PIÑAS', 'Las Piñas', 'NCR', null], ['LAS PINAS', 'Las Piñas', 'NCR', null], ['MUNTINLUPA', 'Muntinlupa', 'NCR', null],
  ['PATEROS', 'Pateros', 'NCR', null],
  ['ILOCOS NORTE', 'Ilocos Norte', 'I', 'Ilocos Norte'], ['ILOCOS SUR', 'Ilocos Sur', 'I', 'Ilocos Sur'],
  ['LA UNION', 'La Union', 'I', 'La Union'], ['PANGASINAN', 'Pangasinan', 'I', 'Pangasinan'],
  ['BATANES', 'Batanes', 'II', 'Batanes'], ['CAGAYAN', 'Cagayan', 'II', 'Cagayan'], ['ISABELA', 'Isabela', 'II', 'Isabela'],
  ['NUEVA VIZCAYA', 'Nueva Vizcaya', 'II', 'Nueva Vizcaya'], ['QUIRINO', 'Quirino', 'II', 'Quirino'],
  ['AURORA', 'Aurora', 'III', 'Aurora'], ['BATAAN', 'Bataan', 'III', 'Bataan'], ['BULACAN', 'Bulacan', 'III', 'Bulacan'],
  ['NUEVA ECIJA', 'Nueva Ecija', 'III', 'Nueva Ecija'], ['PAMPANGA', 'Pampanga', 'III', 'Pampanga'],
  ['TARLAC', 'Tarlac', 'III', 'Tarlac'], ['ZAMBALES', 'Zambales', 'III', 'Zambales'],
  ['CAVITE', 'Cavite', 'IV-A', 'Cavite'], ['LAGUNA', 'Laguna', 'IV-A', 'Laguna'], ['BATANGAS', 'Batangas', 'IV-A', 'Batangas'],
  ['RIZAL', 'Rizal', 'IV-A', 'Rizal'], ['QUEZON', 'Quezon', 'IV-A', 'Quezon'],
  ['OCCIDENTAL MINDORO', 'Occidental Mindoro', 'MIMAROPA', 'Occidental Mindoro'],
  ['ORIENTAL MINDORO', 'Oriental Mindoro', 'MIMAROPA', 'Oriental Mindoro'],
  ['MARINDUQUE', 'Marinduque', 'MIMAROPA', 'Marinduque'], ['ROMBLON', 'Romblon', 'MIMAROPA', 'Romblon'],
  ['PALAWAN', 'Palawan', 'MIMAROPA', 'Palawan'],
  ['ALBAY', 'Albay', 'V', 'Albay'], ['CAMARINES NORTE', 'Camarines Norte', 'V', 'Camarines Norte'],
  ['CAMARINES SUR', 'Camarines Sur', 'V', 'Camarines Sur'], ['CATANDUANES', 'Catanduanes', 'V', 'Catanduanes'],
  ['MASBATE', 'Masbate', 'V', 'Masbate'], ['SORSOGON', 'Sorsogon', 'V', 'Sorsogon'],
  ['AKLAN', 'Aklan', 'VI', 'Aklan'], ['ANTIQUE', 'Antique', 'VI', 'Antique'], ['CAPIZ', 'Capiz', 'VI', 'Capiz'],
  ['GUIMARAS', 'Guimaras', 'VI', 'Guimaras'], ['ILOILO', 'Iloilo', 'VI', 'Iloilo'],
  ['NEGROS OCCIDENTAL', 'Negros Occidental', 'NIR', 'Negros Occidental'],
  ['NEGROS ORIENTAL', 'Negros Oriental', 'NIR', 'Negros Oriental'], ['SIQUIJOR', 'Siquijor', 'NIR', 'Siquijor'],
  ['BOHOL', 'Bohol', 'VII', 'Bohol'], ['CEBU', 'Cebu', 'VII', 'Cebu'],
  ['EASTERN SAMAR', 'Eastern Samar', 'VIII', 'Eastern Samar'], ['LEYTE', 'Leyte', 'VIII', 'Leyte'],
  ['NORTHERN SAMAR', 'Northern Samar', 'VIII', 'Northern Samar'], ['SAMAR', 'Samar', 'VIII', 'Samar'],
  ['SOUTHERN LEYTE', 'Southern Leyte', 'VIII', 'Southern Leyte'], ['BILIRAN', 'Biliran', 'VIII', 'Biliran'],
  ['ZAMBOANGA DEL NORTE', 'Zamboanga del Norte', 'IX', 'Zamboanga del Norte'],
  ['ZAMBOANGA DEL SUR', 'Zamboanga del Sur', 'IX', 'Zamboanga del Sur'],
  ['ZAMBOANGA SIBUGAY', 'Zamboanga Sibugay', 'IX', 'Zamboanga Sibugay'],
  ['BUKIDNON', 'Bukidnon', 'X', 'Bukidnon'], ['CAMIGUIN', 'Camiguin', 'X', 'Camiguin'],
  ['LANAO DEL NORTE', 'Lanao del Norte', 'X', 'Lanao del Norte'],
  ['MISAMIS OCCIDENTAL', 'Misamis Occidental', 'X', 'Misamis Occidental'],
  ['MISAMIS ORIENTAL', 'Misamis Oriental', 'X', 'Misamis Oriental'],
  ['DAVAO DE ORO', 'Davao de Oro', 'XI', 'Davao de Oro'], ['COMPOSTELA VALLEY', 'Davao de Oro', 'XI', 'Davao de Oro'],
  ['DAVAO DEL NORTE', 'Davao del Norte', 'XI', 'Davao del Norte'], ['DAVAO DEL SUR', 'Davao del Sur', 'XI', 'Davao del Sur'],
  ['DAVAO OCCIDENTAL', 'Davao Occidental', 'XI', 'Davao Occidental'], ['DAVAO ORIENTAL', 'Davao Oriental', 'XI', 'Davao Oriental'],
  ['SOUTH COTABATO', 'South Cotabato', 'XII', 'South Cotabato'], ['COTABATO', 'Cotabato', 'XII', 'Cotabato'],
  ['SARANGANI', 'Sarangani', 'XII', 'Sarangani'], ['SULTAN KUDARAT', 'Sultan Kudarat', 'XII', 'Sultan Kudarat'],
  ['AGUSAN DEL NORTE', 'Agusan del Norte', 'XIII', 'Agusan del Norte'], ['AGUSAN DEL SUR', 'Agusan del Sur', 'XIII', 'Agusan del Sur'],
  ['SURIGAO DEL NORTE', 'Surigao del Norte', 'XIII', 'Surigao del Norte'], ['SURIGAO DEL SUR', 'Surigao del Sur', 'XIII', 'Surigao del Sur'],
  ['DINAGAT ISLANDS', 'Dinagat Islands', 'XIII', 'Dinagat Islands'],
  ['MAGUINDANAO DEL NORTE', 'Maguindanao del Norte', 'BARMM', 'Maguindanao del Norte'],
  ['MAGUINDANAO DEL SUR', 'Maguindanao del Sur', 'BARMM', 'Maguindanao del Sur'],
  ['LANAO DEL SUR', 'Lanao del Sur', 'BARMM', 'Lanao del Sur'], ['BASILAN', 'Basilan', 'BARMM', 'Basilan'],
  ['SULU', 'Sulu', 'BARMM', 'Sulu'], ['TAWI-TAWI', 'Tawi-Tawi', 'BARMM', 'Tawi-Tawi'],
  ['ABRA', 'Abra', 'CAR', 'Abra'], ['APAYAO', 'Apayao', 'CAR', 'Apayao'], ['BENGUET', 'Benguet', 'CAR', 'Benguet'],
  ['IFUGAO', 'Ifugao', 'CAR', 'Ifugao'], ['KALINGA', 'Kalinga', 'CAR', 'Kalinga'],
  ['MOUNTAIN PROVINCE', 'Mountain Province', 'CAR', 'Mountain Province'],
  ['DAVAO CITY', 'Davao City', 'XI', null], ['CAGAYAN DE ORO', 'Cagayan de Oro', 'X', null],
  ['ILOILO CITY', 'Iloilo City', 'VI', null], ['BACOLOD', 'Bacolod', 'NIR', null],
  ['CEBU CITY', 'Cebu City', 'VII', null], ['ZAMBOANGA CITY', 'Zamboanga City', 'IX', null],
  ['GENERAL SANTOS', 'General Santos', 'XII', null], ['BAGUIO', 'Baguio', 'CAR', null],
  ['NAGA CITY', 'Naga City', 'V', null], ['LUCENA', 'Lucena', 'IV-A', null],
  ['ANGELES', 'Angeles', 'III', null], ['OLONGAPO', 'Olongapo', 'III', null],
  ['MARAWI', 'Marawi', 'BARMM', 'Lanao del Sur'],
].sort((a, b) => b[0].length - a[0].length)

export function matchTitleLocality(title) {
  const text = (title || '').normalize('NFKC').toUpperCase()
  for (const [needle, label, regionCode, province] of LOCALITY_ROWS) {
    if (!text.includes(needle)) continue
    return {
      locality: label,
      regionCode,
      province: province || (regionCode === 'NCR' ? null : label),
    }
  }
  return null
}

export function regionMeta(regionRaw) {
  return REGION_NORM[regionRaw] || { code: regionRaw || 'Unknown', name: regionRaw || 'Unknown', island: 'Unknown' }
}
