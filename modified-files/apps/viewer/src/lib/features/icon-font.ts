/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

/**
 * The hosted icon font behind the model tree's IFC class glyphs. It used to
 * be linked from `index.html`, which made every page load ask the font host;
 * now `mountViewer` links it once the host's configuration is known, and not
 * at all when the host switched third-party requests off. The tree then
 * shows one generic icon per class (`HierarchyNode`).
 */

import { isFeatureEnabled } from './index';

// Trassia (Patch 0110, Marco E217): die Schrift kommt vom eigenen Ursprung (/schriften/, Material Symbols
// Outlined aus dem npm-Paket material-symbols, Apache-2.0, im Bau auf die Codepunkte aus ifc-icons.ts
// zugeschnitten). Das CSS bildet die fruehere Google-URL nach (opsz 20..48, wght 100..700, FILL 0..1,
// GRAD -50..200, display=swap). Kein Abruf bei fonts.googleapis.com/fonts.gstatic.com, kein preconnect.
const FONT_CSS = '/schriften/material-symbols-outlined.css';

/** Whether this page links the font; without it the IFC class glyphs cannot render. */
export function isIconFontOffered(): boolean {
  return isFeatureEnabled('privacy.third-party');
}

export function linkIconFont(doc: Document = document): void {
  if (!isIconFontOffered()) return;
  if (doc.head.querySelector(`link[href="${FONT_CSS}"]`)) return;
  const stylesheet = doc.createElement('link');
  stylesheet.rel = 'stylesheet';
  stylesheet.href = FONT_CSS;
  doc.head.append(stylesheet);
}
