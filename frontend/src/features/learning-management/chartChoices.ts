import type { JobTitle } from '../../api/admin'

/** What the Organisation, Band and Grade drop-downs offer: only what has a job title on the bands and grades chart.
 *  `org`: the chosen organisation, null = any; `picked`: the chosen bands, none = any. `bands` / `grades` give the
 *  chart order. */
export function chartChoices(titles: JobTitle[], bands: string[], grades: string[], org: string | null, picked: string[]) {
  const inOrg = titles.filter((t) => !org || t.org === org)
  const inBand = inOrg.filter((t) => !picked.length || picked.includes(t.band))
  return {
    orgs: [...new Set(titles.map((t) => t.org))].sort().reverse(), // Tech, then Support, as the chart shows them
    bands: bands.filter((b) => inOrg.some((t) => t.band === b)),
    grades: grades.filter((g) => inBand.some((t) => t.grade === g)).map((g) => ({
      name: g,
      // the job titles are shown for one chosen band; several bands at once would be too long to read
      titles: picked.length === 1 ? inBand.filter((t) => t.grade === g).map((t) => t.name) : [],
      // the chosen bands that really have this grade (the chart is not a full grid), in chart order
      inBands: bands.filter((b) => inBand.some((t) => t.grade === g && t.band === b)),
    })),
  }
}
