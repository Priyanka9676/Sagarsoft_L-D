import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { removeSelectTitlesOnHover } from '../utils/noSelectTitles'

describe('dropdowns show no browser tooltip', () => {
  let stop: () => void

  beforeEach(() => {
    stop = removeSelectTitlesOnHover()
    document.body.innerHTML = `
      <div class="ant-select"><span id="value" class="ant-select-content" title="All Locations">All Locations</span></div>
      <div class="ant-select-dropdown"><div id="row" class="ant-select-item-option" title="Pune"><div id="text">Pune</div></div></div>
      <div class="ant-segmented"><div id="pill" class="ant-segmented-item-label" title="Completed">Completed</div></div>
      <div id="page" title="Page"><button id="other" title="Other">Other</button></div>`
  })
  afterEach(() => { stop(); document.body.innerHTML = '' })

  const hover = (id: string) => document.getElementById(id)!.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))
  const title = (id: string) => document.getElementById(id)!.getAttribute('title')

  it('drops the title of the chosen value', () => {
    hover('value')
    expect(title('value')).toBeNull()
  })

  it('drops the title of a list row, also when the pointer is on the text inside it', () => {
    hover('text')
    expect(title('row')).toBeNull()
  })

  it('drops the title of a filter pill', () => {
    hover('pill')
    expect(title('pill')).toBeNull()
  })

  it('leaves every other title on the page alone', () => {
    hover('other')
    expect(title('other')).toBe('Other')
    expect(title('page')).toBe('Page')
  })
})
