import { describe, expect, it } from 'vitest';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { areas, counts, gaps } from '@/lib/partner-pack';

const app = fileURLToPath(new URL('../src/app/', import.meta.url));
const pageExists = (href: string) => existsSync(app + '(app)' + href + '/page.tsx') || existsSync(app + href.slice(1) + '/page.tsx');

describe('MGA partner pack', () => {
  it('links only to screens that exist', () => {
    for (const item of areas.flatMap(a => a.items)) if (item.href) expect(pageExists(item.href), item.href).toBe(true);
  });
  it('counts every capability once', () => {
    const c = counts();
    expect(c.built + c.partial + c.todo).toBe(c.total);
  });
  it('lists each roadmap item once', () => {
    const names = gaps.map(g => g.name);
    expect(new Set(names).size).toBe(names.length);
  });
});
