/* Saathi Next icons: inline SVG by name. The one file in next/ that holds path data. Plain script, ES5.
 * Icon(name, size?) -> svg string; Icon.names() -> [name]. Test: test_next_kit.js.
 *
 * Stroke icons, round caps and joins, currentColor, aria-hidden (the control that holds one carries the label).
 * Tab and inbox-tile glyphs are Juice's own (docs/v2/plan/juice/owner.html and floor.html), because the Juice
 * files are the look; the rest are saathi-next-ui.md section 3 with the Juice stroke weight where Juice draws
 * the same thing. Emoji are never used: the floor check bans them, and a Windows 7 PC has no font for them.
 *
 *   box    viewBox, stroke width and the inner markup. fill: true draws the shapes filled and unstroked. */
var Icon = (function () {
  'use strict';
  var D = '0 0 24 24';
  var I = {
    today: [D, 1.8, '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32l1.41 1.41M2 12h2m16 0h2M4.93 19.07l1.41-1.41m11.32-11.32l1.41-1.41"/>'],
    inbox: [D, 1.8, '<polyline points="22 12 16 12 14 15 10 15 8 12 2 12"/><path d="M5.45 5.11L2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/>'],
    money: [D, 1.8, '<path d="M6 4h12M6 9h12M14 4c0 5-3 7-8 7l7 9"/>'],
    bus: [D, 1.8, '<rect x="3" y="5" width="18" height="12" rx="3"/><path d="M3 11h18M7 17v2m10-2v2"/>'],
    yard: [D, 1.6, '<rect x="3" y="4" width="18" height="14" rx="2"/><line x1="3" y1="10" x2="21" y2="10"/><circle cx="7.5" cy="18" r="1.5"/><circle cx="16.5" cy="18" r="1.5"/>'],
    moon: [D, 1.6, '<path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/>'],
    list: [D, 1.6, '<line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/><line x1="3" y1="6" x2="3.01" y2="6"/><line x1="3" y1="12" x2="3.01" y2="12"/><line x1="3" y1="18" x2="3.01" y2="18"/>'],
    wrench: [D, 1.8, '<path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.5 2.5-2.5-.5-.5-2.5z"/>'],
    people: [D, 1.8, '<circle cx="9" cy="8" r="4"/><path d="M2 21c1.2-3.6 3.9-5.5 7-5.5s5.8 1.9 7 5.5"/><path d="M16 3.5a4 4 0 0 1 0 8.5M22 21c-.7-2.4-2-4-3.6-4.9"/>'],
    person: [D, 2, '<circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/>'],
    search: ['0 0 24 24', 1.5, '<circle cx="11" cy="11" r="7"/><line x1="16.65" y1="16.65" x2="21" y2="21"/>'],
    chevron: ['0 0 16 16', 1.8, '<path d="M6 4l4 4-4 4"/>'],
    back: ['0 0 16 16', 1.8, '<path d="M10 4L6 8l4 4"/>'],
    close: [D, 2, '<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>'],
    plus: [D, 2, '<line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>'],
    check: [D, 2.4, '<path d="M20 6L9 17l-5-5"/>'],
    phone: [D, 1.8, '<path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"/>'],
    'check-circle': [D, 2, '<circle cx="12" cy="12" r="10"/><path d="M8 12.5l2.5 2.5L16 9.5"/>'],
    warning: [D, 2, '<path d="M12 3l9 16H3L12 3z"/><path d="M12 9v4"/><circle cx="12" cy="16.5" r="0.7" fill="currentColor"/>'],
    'alert-drop': [D, 2.2, '<path d="M12 3v10M12 17v.5M4 21h16L12 3z"/>'],
    doc: [D, 1.9, '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="8" y1="13" x2="16" y2="13"/><line x1="8" y1="17" x2="13" y2="17"/>'],
    clock: [D, 1.9, '<circle cx="12" cy="12" r="9"/><polyline points="12 7 12 12 15.5 14"/>'],
    receipt: [D, 2, '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6"/>'],
    camera: [D, 2, '<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>'],
    issue: [D, 1.8, '<line x1="7" y1="17" x2="17" y2="7"/><polyline points="7 7 17 7 17 17"/>'],
    receive: [D, 1.8, '<line x1="12" y1="5" x2="12" y2="19"/><polyline points="19 12 12 19 5 12"/>'],
    trend: ['0 0 16 16', 2, '<path d="M4 12L12 4"/><path d="M6 4H12V10"/>'],
    truck: [D, 2, '<path d="M3 7h13v9H3zM16 10h3l2 3v3h-5"/><circle cx="7" cy="18" r="1.5"/><circle cx="17" cy="18" r="1.5"/>'],
    fuel: [D, 2, '<path d="M4 21V5a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v16M3 21h12M14 9h2a2 2 0 0 1 2 2v5a1.5 1.5 0 0 0 3 0V8l-3-3M7 8h4"/>'],
    calendar: [D, 1.8, '<rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/>'],
    power: [D, 2, '<path d="M12 3v9M7.5 6.5a7 7 0 1 0 9 0"/>'],
    'delete-key': [D, 1.5, '<path d="M21 6H9l-7 6 7 6h12a1 1 0 0 0 1-1V7a1 1 0 0 0-1-1z"/><line x1="17" y1="9" x2="12" y2="15"/><line x1="12" y1="9" x2="17" y2="15"/>'],
    lock: [D, 2, '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>'],
    'cloud-off': [D, 2, '<path d="M3 3l18 18M8.5 8.6A5 5 0 0 0 6 18h11M19.4 16.2A4 4 0 0 0 17 9h-.6A6 6 0 0 0 10 5.3"/>'],
    chat: [D, 2, '<path d="M4 5h16v11H9l-5 4z"/>'],
    /* S0 for the gaps slices (saathi-next-gaps-ui.md 1.3) */
    key: [D, 1.8, '<path d="M15.5 7.5l2.3 2.3a1 1 0 0 0 1.4 0l2.1-2.1a1 1 0 0 0 0-1.4L19 4"/><path d="M21 2l-9.6 9.6"/><circle cx="7.5" cy="15.5" r="5.5"/>'],
    print: [D, 1.8, '<polyline points="6 9 6 2 18 2 18 9"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/>'],
    tyre: [D, 1.8, '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4"/><path d="M12 3v5m0 8v5M3 12h5m8 0h5"/>'],
    shield: [D, 1.8, '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>'],
    pin: [D, 1.8, '<path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/>'],
    folder: [D, 1.8, '<path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/>'],
    box: [D, 1.8, '<path d="M3 7l9-4 9 4-9 4z"/><path d="M3 7v10l9 4 9-4V7"/><path d="M12 11v10"/>'],
    star: [D, 0, '<path d="M12 2.5l2.9 6.2 6.6.7-5 4.5 1.4 6.6L12 17.2l-5.9 3.3 1.4-6.6-5-4.5 6.6-.7z" fill="currentColor" stroke="none"/>'],
    /* the filled bus of the sign-in screens; the windows are the surface colour (.k-logo-win in kit.css) */
    logo: ['0 0 62 26', 0, '<path d="M4 3C4 1.89543 4.89543 1 6 1H51.5C53.6 1 55.5 2.1 56.5 3.9L60.2 10.5C60.7 11.4 61 12.4 61 13.5V19C61 20.1046 60.1046 21 59 21H55.5C55.5 18.8 53.7 17 51.5 17C49.3 17 47.5 18.8 47.5 21H41.5C41.5 18.8 39.7 17 37.5 17C35.3 17 33.5 18.8 33.5 21H27.5C27.5 18.8 25.7 17 23.5 17C21.3 17 19.5 18.8 19.5 21H14.5C14.5 18.8 12.7 17 10.5 17C8.3 17 6.5 18.8 6.5 21H4C2.89543 21 2 20.1046 2 19V5C2 3.89543 2.89543 3 4 3Z" fill="currentColor" stroke="none"/><g class="k-logo-win" stroke="none"><rect x="6" y="4" width="8" height="6" rx="1"/><rect x="16" y="4" width="8" height="6" rx="1"/><rect x="26" y="4" width="8" height="6" rx="1"/><rect x="36" y="4" width="8" height="6" rx="1"/><path d="M46 4H51.2L54.8 10H46V4Z"/></g><g fill="currentColor" stroke="none"><circle cx="10.5" cy="21" r="2.8"/><circle cx="23.5" cy="21" r="2.8"/><circle cx="37.5" cy="21" r="2.8"/><circle cx="51.5" cy="21" r="2.8"/></g>']
  };

  function icon(name, size) {
    var d = I[name];
    if (!d) throw new Error('Icon: no icon named "' + name + '"');
    var vb = d[0].split(' ');
    var w = +vb[2], h = +vb[3];
    var s = size || 24;
    /* square icons take size as both sides; the logo and the 16-box ones keep their ratio */
    var sw = s, sh = Math.round(s * h / w);
    var stroke = d[1] ? ' stroke="currentColor" stroke-width="' + d[1] + '" stroke-linecap="round" stroke-linejoin="round"' : '';
    return '<svg class="k-icon" width="' + sw + '" height="' + sh + '" viewBox="' + d[0] + '" fill="none"' + stroke + ' aria-hidden="true" focusable="false">' + d[2] + '</svg>';
  }
  icon.names = function () { return Object.keys(I); };
  return icon;
}());

if (typeof module !== 'undefined' && module.exports) module.exports = Icon;
