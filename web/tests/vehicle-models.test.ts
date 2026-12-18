import { describe, expect, it } from 'vitest';
import { modelsForMake } from '@/lib/vehicle-models';
import { tidyMake } from '@/lib/vehicle-lookup';

describe('vehicle models', () => {
  it('finds models however the make is written', () => {
    expect(modelsForMake('Ford')).toContain('Transit Custom');
    expect(modelsForMake('FORD ')).toContain('Transit');
    expect(modelsForMake(tidyMake('MERCEDES-BENZ'))).toContain('Sprinter');
    expect(modelsForMake(tidyMake('LAND ROVER'))).toContain('Defender');
    expect(modelsForMake('Peugeot')).toContain('Boxer');
  });
  it('gives an empty list for unknown or missing makes', () => {
    expect(modelsForMake('Reliant')).toEqual([]);
    expect(modelsForMake('')).toEqual([]);
    expect(modelsForMake(undefined)).toEqual([]);
  });
});
