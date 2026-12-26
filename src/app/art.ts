// Original, self-contained catalog illustrations. Only trusted constants reach the SVG.
const palette = [
  ['#eddccd', '#f9f1e6', '#fa9358', '#a42d15'],
  ['#d9dfd4', '#f5f4e8', '#95a972', '#364a2e'],
  ['#d5dedf', '#ebefec', '#577583', '#1c3038'],
  ['#ece1cf', '#f6eee2', '#daa56c', '#915532'],
  ['#d8ddd6', '#edf2ee', '#6b9384', '#345c55'],
  ['#e1d9ce', '#f7f1e7', '#ece6da', '#ad9178'],
  ['#ead9c2', '#f8efdf', '#cf7f45', '#70381e'],
  ['#d7dce0', '#eff1f4', '#647796', '#26385e'],
  ['#dbd8cf', '#f6f1e6', '#b9b8ad', '#555a50'],
  ['#e4dece', '#faf5e4', '#e4bc54', '#9e6522'],
  ['#d9dbd0', '#f7f1df', '#ce9167', '#814226'],
  ['#ecdccd', '#f9ece2', '#d8895f', '#984a39'],
]
const shapes = [
  // Halo lamp
  `<ellipse cx="50" cy="81" rx="19" ry="4.6" fill="url(#shade)"/>
  <path d="M33 80Q45 76 46 69V41H54V69Q55 76 67 80Q52 85 33 80" fill="url(#side)"/>
  <ellipse cx="50" cy="45" rx="32" ry="6" fill="#743820"/><ellipse cx="50" cy="45" rx="28" ry="4.5" fill="#ffe7b3"/>
  <path d="M18 45A32 29 0 0 1 82 45Q50 52 18 45" fill="url(#round)"/>
  <path d="M26 34Q30 24 43 21" fill="none" stroke="#fff" opacity=".32" stroke-linecap="round" stroke-width="2.2"/>`,
  // Loop chair
  `<g stroke="url(#wood)" stroke-width="4" fill="none" stroke-linecap="round">
  <path d="M31 80 34 46M63 81 65 48M77 75 73 44M43 75 45 45"/>
  <path d="M31 50 27 27Q25 15 39 15L60 18Q67 19 67 28L66 53"/></g>
  <path d="M25 22Q24 14 33 13L58 16Q66 17 67 23L67 37Q52 42 29 35Z" fill="url(#side)"/>
  <path d="M32 45 66 46 78 52Q82 59 65 62L32 59Q25 58 27 50Z" fill="url(#shade)"/>
  <path d="M27 52Q24 47 41 42L68 44Q87 49 74 55L64 58 31 56Z" fill="url(#round)"/>`,
  // Arc kettle
  `<path d="M32 58 25 38 12 34 30 67Z" fill="url(#side)"/>
  <path d="M69 39C91 31 91 57 69 63" stroke="#342d2a" stroke-width="6" fill="none"/>
  <path d="M28 69 32 37Q48 31 68 37L75 68Q76 76 51 77T28 69Z" fill="url(#side)"/>
  <ellipse cx="50" cy="37" rx="18" ry="5" fill="url(#shade)"/>
  <ellipse cx="50" cy="35" rx="17" ry="4.2" fill="url(#paint)"/>
  <rect x="46" y="28" width="8" height="7" rx="2" fill="url(#wood)"/>
  <path d="M35 41 32 66" stroke="#fff" opacity=".2" stroke-width="2" stroke-linecap="round"/>`,
  // Step stool
  `<g fill="none" stroke="url(#wood)" stroke-linecap="round">
  <path d="M33 41 25 81M65 42 73 82M52 40 51 74" stroke-width="6"/>
  <path d="M29 63 52 57 70 65" stroke-width="3"/></g>
  <path d="M21 31V39C22 51 80 51 80 38V31Z" fill="url(#side)"/>
  <ellipse cx="50.5" cy="31" rx="29.5" ry="12" fill="url(#paint)"/>
  <ellipse cx="50" cy="30" rx="23" ry="8.4" fill="none" stroke="#9c633a" opacity=".3"/>`,
  // Clock
  `<path d="M32 72 28 81M65 72 71 81" stroke="#5a442e" stroke-width="4"/>
  <circle cx="53" cy="48" r="31" fill="url(#shade)"/><circle cx="48" cy="48" r="31" fill="url(#round)"/>
  <circle cx="48" cy="48" r="26" fill="#f6eed7" stroke="#3d504a"/>
  ${Array.from({ length: 12 }, (_, i) => '<path transform="rotate(' + i * 30 + ' 48 48)" d="M48 24V28" stroke="#4d453d" stroke-width="1.5"/>').join('')}
  <path d="M37 40 48 48 61 36" stroke="#382d2b" stroke-width="2.2" fill="none" stroke-linecap="round"/>
  <path d="M48 48 51 65" stroke="#ee5924"/><circle cx="48" cy="48" r="2" fill="#ee5924"/>`,
  // Fold vase
  `<path d="M41 17Q35 40 27 47Q15 61 36 81Q48 84 64 81Q84 61 73 47Q64 38 59 17Z" fill="url(#side)"/>
  <path d="M43 19Q39 39 32 49Q26 62 41 80M49 19Q45 53 48 81M55 20Q69 64 56 81" fill="none" stroke="#fff" stroke-width="3" opacity=".35"/>
  <ellipse cx="50" cy="17" rx="9" ry="2.7" fill="#8f806e"/>`,
  // Wave radio
  `<path d="M63 35 81 9" stroke="#7a807b" stroke-width="1.2"/>
  <path d="M32 36V27Q32 21 38 21H63Q69 21 69 27V34" fill="none" stroke="#604e3e" stroke-width="3"/>
  <rect x="15" y="34" width="70" height="43" rx="7" fill="url(#shade)"/>
  <rect x="13" y="31" width="70" height="43" rx="7" fill="url(#paint)"/>
  <rect x="18" y="36" width="42" height="33" rx="4" fill="#e6c797"/>
  <rect x="19" y="37" width="40" height="31" rx="4" fill="url(#dots)"/>
  <circle cx="70" cy="45" r="7" fill="#382d27" stroke="#f3ddb8"/>
  <circle cx="70" cy="62" r="5" fill="#382d27"/><path d="M70 45 74 41" stroke="white"/>`,
  // Dune mug
  `<path d="M64 39C91 30 93 64 63 64" fill="none" stroke="url(#side)" stroke-width="7"/>
  <path d="M18 31L21 69Q43 81 66 69L69 31Z" fill="url(#side)"/>
  <ellipse cx="43.5" cy="31" rx="25.5" ry="8" stroke="#fff6e5" stroke-width="2" fill="url(#shade)"/>
  <path d="M25 42 27 65" stroke="#fff" stroke-width="2" opacity=".36" stroke-linecap="round"/>`,
  // Drift bottle
  `<path d="M40 24V32Q32 35 32 42V79Q50 85 68 79V42Q68 36 60 32V24Z" fill="url(#side)"/>
  <rect x="39" y="14" width="22" height="13" rx="3" fill="url(#wood)"/>
  <path d="M32 45Q50 49 68 45V68Q50 72 32 68Z" fill="#f7f2df"/><circle cx="50" cy="58" r="5" fill="#48654f"/>`,
  // Luma pendant
  `<path d="M50 -3V39" stroke="#4a4038" stroke-width="1.2"/>
  <rect x="45" y="23" width="10" height="15" rx="3" fill="#594437"/>
  <circle cx="50" cy="61" r="10" fill="#fff5cd"/>
  <path d="M16 61Q24 54 38 33H62Q75 53 84 61Q53 68 16 61" fill="url(#round)"/>`,
  // Rail bench
  `<path d="M22 54 19 78M74 54 77 79M34 52 36 70M84 48 87 70" fill="none" stroke="#4a3b34" stroke-width="4"/>
  <path d="M12 45 26 33 88 37 88 46 74 57 12 54Z" fill="url(#shade)"/>
  <path d="M12 45 28 32 89 36 74 49Z" fill="url(#paint)"/>
  <path d="M19 40 81 43M24 36 85 39" stroke="#84522b" opacity=".65"/>`,
  // Sage
  `<g fill="#485d38"><ellipse cx="37" cy="40" rx="8" ry="23" transform="rotate(-46 37 40)"/>
  <ellipse cx="50" cy="33" rx="10" ry="24" fill="#678b46"/><ellipse cx="65" cy="38" rx="9" ry="23" transform="rotate(45 65 38)" fill="#93a763"/></g>
  <path d="M24 47H76L68 79Q51 85 32 79Z" fill="url(#side)"/>
  <rect x="22" y="45" width="56" height="10" rx="3" fill="url(#paint)"/>`,
]

export function illustration(index: number, variant: 'cover' | 'detail' | 'alternate') {
  const detail = variant === 'detail'
  const [base, bg, bright, dark] =
    variant === 'alternate' ? ['#dbded0', '#f8f5e6', '#94b090', '#315b4c'] : palette[index]
  const gradient = (name: string, stops: string, vertical = false) =>
    `<linearGradient id="${name}" ${vertical ? 'x2="0.4" y2="1"' : ''}>${stops
      .split(' ')
      .map(
        (stop, i, array) =>
          '<stop offset="' + i / (array.length - 1) + '" stop-color="' + stop + '"/>',
      )
      .join('')}</linearGradient>`
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="1000" height="1000">
  <defs>
  ${gradient('bg', bg + ' ' + base, true)}
  ${gradient('side', dark + ' ' + bright + ' ' + bright + ' ' + dark + ' ' + dark)}
  ${gradient('paint', bright + ' ' + dark, true)}
  ${gradient('shade', dark + ' ' + bright + ' ' + dark)}
  ${gradient('wood', '#794125 #edbc83 #91522e')}
  <pattern id="dots" width="3" height="3" patternUnits="userSpaceOnUse"><circle cx="1.5" cy="1.5" r=".82" fill="#54361e"/></pattern>
  <radialGradient id="round" cx=".28" cy=".23" r=".8"><stop stop-color="${bright}"/><stop offset=".45" stop-color="${bright}"/><stop offset="1" stop-color="${dark}"/></radialGradient>
  <radialGradient id="shadow"><stop stop-color="#422716" stop-opacity=".36"/><stop offset="1" stop-color="#422716" stop-opacity="0"/></radialGradient>
  </defs><rect width="100" height="100" fill="url(#bg)"/>
  <g transform="${detail ? 'translate(-36,-22) scale(1.78)' : 'translate(0 0)'}">
  <ellipse cx="55" cy="${[82, 81, 76, 80, 81, 81, 76, 73, 81, 90, 77, 81][index]}" rx="36" ry="6" fill="url(#shadow)" opacity="${index === 9 ? 0.3 : 1}"/>
  ${shapes[index]}</g></svg>`
}
