import './page.css'
import { startField } from './field'

const VERSION = '1.0.0'
const file = (name: string): string => `https://github.com/asubjecthumanity/horns-up/releases/download/v${VERSION}/Horns-Up-${VERSION}-${name}`

type Computer = 'mac' | 'windows' | 'phone' | 'other'
function computer(): Computer {
  const ua = navigator.userAgent
  // An iPad says it is a Mac, but no Mac has a touch screen.
  if (/Android|iPhone|iPad|iPod|Mobile/.test(ua) || (/Mac/.test(ua) && navigator.maxTouchPoints > 1)) return 'phone'
  if (/Windows/.test(ua)) return 'windows'
  if (/Mac/.test(ua)) return 'mac'
  return 'other'
}

const get = document.querySelector<HTMLAnchorElement>('#get')!
const which = document.querySelector<HTMLElement>('#which')!
const here = computer()
if (here === 'mac') {
  get.href = file('mac-arm64.dmg')
  get.textContent = 'Download for Mac'
  which.textContent = 'For Macs with Apple silicon (M1 or later).'
} else if (here === 'windows') {
  get.href = file('windows-x64.exe')
  get.textContent = 'Download for Windows'
  which.textContent = 'For Windows 10 and 11.'
} else if (here === 'phone') {
  which.textContent = 'Horns Up runs on a Mac or a Windows computer.'
  if (navigator.share) {
    get.textContent = 'Send this page to my computer'
    get.addEventListener('click', (e) => {
      e.preventDefault()
      navigator.share({ title: 'Horns Up', url: location.origin }).catch(() => undefined)
    })
  }
}
document.querySelector(`[data-for="${here}"]`)?.classList.add('yours')

startField(document.querySelector('.field')!)

// The phone page puts focus on its own heading when it opens. Give it back to whatever the reader was on.
const phone = document.querySelector('iframe')!
let reading: HTMLElement | null = null
document.addEventListener('focusin', (e) => { if (e.target !== phone) reading = e.target as HTMLElement })
phone.addEventListener('load', () => {
  if (document.activeElement !== phone) return
  phone.blur()
  reading?.focus({ preventScroll: true })
})
