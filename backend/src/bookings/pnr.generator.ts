import { randomInt } from 'node:crypto';
import { PNR_ALPHABET, PNR_LENGTH } from '@skysworn/shared';

/** `random(max)` returns an integer in `[0, max)`; the default is a CSPRNG. */
export function generatePnr(random: (max: number) => number = randomInt): string {
  let pnr = '';
  for (let i = 0; i < PNR_LENGTH; i += 1) pnr += PNR_ALPHABET[random(PNR_ALPHABET.length)];
  return pnr;
}
