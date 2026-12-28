import { needlemanWunsch } from './ch2-alignment/needlemanWunsch.js';
import { smithWaterman } from './ch2-alignment/smithWaterman.js';
import { msaCenterStar } from './ch2-alignment/msaCenterStar.js';
import { neighborJoining } from './ch3-phylogeny/neighborJoining.js';
import { upgma } from './ch3-phylogeny/upgma.js';
import { additivePhylogeny } from './ch3-phylogeny/additivePhylogeny.js';
import { sankoff } from './ch3-phylogeny/sankoff.js';
import { branchAndBoundMotif } from './ch4-motif/branchAndBoundMotif.js';
import { medianString } from './ch4-motif/medianString.js';

// برای اضافه کردن الگوریتم جدید از فصل‌های دیگر:
// import { blastDemo } from './ch5-search/blastDemo.js';

/**
 * فهرست مرکزی تمام الگوریتم‌های ثبت‌شده در آزمایشگاه
 */
export const algorithms = [
  needlemanWunsch,
  smithWaterman,
  msaCenterStar,
  neighborJoining,
  upgma,
  additivePhylogeny,
  sankoff,
  branchAndBoundMotif,
  medianString,
];

export function getAlgorithmById(id) {
  return algorithms.find((algo) => algo.meta.id === id) ?? algorithms[0];
}