import type { StructureType } from '../../../types.ts';
import type { Lot } from '../kit.ts';

/** A building look modelled on a real one. Render-only: the sim never sees it. */
export interface RealWorldDesign {
  /** Unique, snake_case. */
  id: string;
  structure: StructureType;
  /** Short player-facing name shown by the inspector, e.g. 'Twisted stone apartments'. */
  label: string;
  /** The real building and its city, e.g. 'Casa Mila, Barcelona'. */
  inspiredBy: string;
  /** Lowest style era (1..5) that gets this look. An Age III city draws style eras 4 and 5. */
  minEra: number;
  /** Highest style era, for looks that would be odd in a later age. */
  maxEra?: number;
  /** Footprint limits in tiles (w * h). */
  minArea?: number;
  maxArea?: number;
  build: (lot: Lot) => void;
}
