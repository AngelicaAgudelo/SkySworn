import { PNR_ALPHABET, PNR_LENGTH } from '@skysworn/shared';
import { generatePnr } from './pnr.generator';

describe('generatePnr', () => {
  it('returns 6 characters of the unambiguous alphabet', () => {
    for (let i = 0; i < 500; i += 1) {
      const pnr = generatePnr();
      expect(pnr).toHaveLength(PNR_LENGTH);
      for (const char of pnr) expect(PNR_ALPHABET).toContain(char);
      expect(pnr).not.toMatch(/[01OI]/);
    }
  });

  it('draws each character from the random source over the whole alphabet', () => {
    const draws: number[] = [];
    const random = (max: number) => {
      draws.push(max);
      return draws.length === 1 ? 0 : max - 1;
    };
    expect(generatePnr(random)).toBe(`A${'9'.repeat(PNR_LENGTH - 1)}`);
    expect(draws).toEqual(Array(PNR_LENGTH).fill(PNR_ALPHABET.length));
  });
});
