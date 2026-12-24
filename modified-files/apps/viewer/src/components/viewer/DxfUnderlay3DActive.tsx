/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

import { useMemo, type RefObject } from 'react';
import type { CoordinateInfo } from '@ifc-lite/geometry';
import type { Renderer } from '@ifc-lite/renderer/core';
import { useDxfUnderlays3DLines } from '@/hooks/useDxfUnderlay';
import { useDxfRendererOverlay } from './dxf-lines-3d-upload';
// Trassia overlay (not upstream) — Paket V-DRAPE, siehe hooks/useChDrapeLines.ts.
import { chDrapeMergeLines, useChDrapeLines } from '@/hooks/useChDrapeLines';
// Trassia overlay (not upstream) — Trassierungs-Spike S0, siehe
// hooks/useChEntwurfKorridor.ts. Der Haken liest nur einen Speicher und
// importiert KEINEN Rechenkern; ohne `?entwurf=1` ist der Speicher leer und
// er tut nichts.
import { useChEntwurfKorridor } from '@/hooks/useChEntwurfKorridor';

export interface DxfUnderlay3DActiveProps {
  rendererRef: RefObject<Renderer | null>;
  coordinateInfo: CoordinateInfo | undefined;
  isInitialized: boolean;
  recoveryEpoch: number;
}

export function DxfUnderlay3DActive({ rendererRef, coordinateInfo, isInitialized, recoveryEpoch }: DxfUnderlay3DActiveProps): null {
  const dxfLines3DUpstream = useDxfUnderlays3DLines(coordinateInfo);
  // Trassia (Paket V-DRAPE): 2D-Daten, die auf der Gelaendeoberflaeche liegen.
  // Sie teilen sich diesen GPU-Puffer mit den DXF-Unterlagen des Upstreams —
  // wer ihn allein beschriebe, loeschte die Linien des anderen. Den Szenenwechsel
  // meldet der stets eingehaengte `DxfUnderlay3DHost`.
  // `useMemo` ist nicht Kosmetik: liegen BEIDE Quellen an, legt das
  // Zusammenfuegen einen neuen Puffer an — ohne die Merkung waere das je
  // Renderdurchlauf eine neue Identitaet und der Effekt unten wuerde bei jedem
  // Durchlauf neu auf die GPU schreiben.
  const chDrape = useChDrapeLines();
  // Trassia (Trassierungs-Spike S0): das Korridor-Mesh haengt der Haken selbst
  // per `appendToBatches` in die Szene (Muster `setSpaceOverlayMeshes`, damit
  // der Streaming-Neuordner nicht bei jedem Zug die Kamera zuruecksetzt); die
  // KANTEN kommen als Linien hierher und teilen sich denselben Puffer wie
  // Drape und DXF-Unterlage. Deshalb wird `chDrapeMergeLines` zweimal
  // angewandt und kein zweites Zusammenfuegen erfunden.
  const chEntwurf = useChEntwurfKorridor(rendererRef, isInitialized);
  const dxfLines3D = useMemo(
    () => chDrapeMergeLines(
      chDrapeMergeLines(dxfLines3DUpstream, chDrape.positions),
      chEntwurf.positions,
    ),
    [dxfLines3DUpstream, chDrape.positions, chEntwurf.positions],
  );
  useDxfRendererOverlay(rendererRef, dxfLines3D, isInitialized, recoveryEpoch);
  return null;
}
