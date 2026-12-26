const ns = 'http://www.w3.org/2000/svg'

const drawing = {
  check: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM8 12l2.6 2.6L16 9.2',
  alert: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM12 7v5.6M12 16h.01',
  clock: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM12 7v5l3 2',
  privacy:
    'M12 2.5 4.5 5v6c0 5 2.7 8.5 7.5 10.5 4.8-2 7.5-5.5 7.5-10.5V5ZM8.7 11.6l2.3 2.3 4.3-4.3',
  language:
    'M2.5 5.5h12M9 2v3.5M5.5 9c1.4 3.4 4 5.7 7.3 7M12.6 6c-1.4 5.3-5 9-10 11M12 21l5-12 5 12M14 17h6',
  search: 'M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0Zm-2 5 6 6',
  download: 'M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4',
  add: 'M4 12h16M12 4v16',
  replace: 'M4 9a8.4 8.4 0 0 1 14.4-2L21 10m0-5v5h-5m4 5a8.4 8.4 0 0 1-14.4 2L3 14m0 5v-5h5',
  remove: 'M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7',
  left: 'm15 6-6 6 6 6',
  right: 'm9 6 6 6-6 6',
  parcel: 'm12 2.5 9 5v10l-9 5-9-5v-10ZM3 7.5l9 5 9-5m-9 5v10M7.5 5l9 5v3.5',
}

export function icon(name: keyof typeof drawing) {
  const svg = document.createElementNS(ns, 'svg')
  svg.setAttribute('viewBox', '0 0 24 24')
  svg.setAttribute('aria-hidden', 'true')
  const path = document.createElementNS(ns, 'path')
  path.setAttribute('d', drawing[name])
  svg.append(path)
  return svg
}

export function mark() {
  const svg = document.createElementNS(ns, 'svg')
  svg.setAttribute('viewBox', '0 0 40 40')
  svg.setAttribute('aria-hidden', 'true')
  for (const [fill, shape] of [
    ['#d1f48f', 'M8 13 20 7l12 6-12 6z'],
    ['white', 'M8 16v11l10.5 6V21.5z'],
    ['#83cbb0', 'M32 16v11l-10.5 6V21.5z'],
    ['#11634f', 'm12.4 10.6 2.4-1.2 12 6.2-2.4 1.2z'],
  ]) {
    const path = document.createElementNS(ns, 'path')
    path.setAttribute('fill', fill)
    path.setAttribute('d', shape)
    svg.append(path)
  }
  return svg
}
