import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { escapeLike, insensitiveContains, insensitiveEquals } from './insensitive-equals';

/** O LIKE do Postgres sem `ESCAPE`: `\` escapa, `%` é qualquer texto e `_` um caractere; ILIKE ignora maiúsculas. */
const ilike = (text: string, pattern: string) => {
  let source = '';

  for (let index = 0; index < pattern.length; index++) {
    const character = pattern[index];

    if (character === '\\') {
      index += 1;
      source += pattern[index].replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    } else {
      source +=
        character === '%'
          ? '[\\s\\S]*'
          : character === '_'
            ? '[\\s\\S]'
            : character.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    }
  }

  return new RegExp(`^${source}$`, 'i').test(text);
};

describe('insensitiveEquals', () => {
  it('a_b@ acha A_B@ e não axb@', () => {
    const { equals, mode } = insensitiveEquals('a_b@empresa.test');

    expect(mode).toBe('insensitive');
    expect(ilike('A_B@empresa.test', equals)).toBe(true);
    expect(ilike('axb@empresa.test', equals)).toBe(false);
    // O que acontecia sem o escape.
    expect(ilike('axb@empresa.test', 'a_b@empresa.test')).toBe(true);
  });

  it('% e \\ também são literais', () => {
    expect(ilike('maria@empresa.test', insensitiveEquals('%@empresa.test').equals)).toBe(false);
    expect(ilike('%@empresa.test', insensitiveEquals('%@empresa.test').equals)).toBe(true);
    expect(ilike('a\\b@empresa.test', insensitiveEquals('a\\b@empresa.test').equals)).toBe(true);
    expect(escapeLike('a\\_%')).toBe('a\\\\\\_\\%');
    expect(escapeLike('maria.silva+1@empresa.test')).toBe('maria.silva+1@empresa.test');
    expect(insensitiveContains('a_b')).toEqual({ contains: 'a\\_b', mode: 'insensitive' });
  });
});

describe('nenhum `equals` com `insensitive` solto', () => {
  it('todo caminho do servidor usa insensitiveEquals', () => {
    const root = path.join(__dirname, '../../..');
    const loose = ['packages/lib', 'packages/trpc/server', 'apps/remix/app', 'apps/remix/server'].flatMap((folder) =>
      readdirSync(path.join(root, folder), { recursive: true, encoding: 'utf8' })
        .filter((file) => /\.tsx?$/.test(file) && !/\.test\.ts$|node_modules|insensitive-equals/.test(file))
        .filter((file) =>
          /equals:[^{}]*?,\s*mode:\s*(['"]|Prisma\.QueryMode\.)insensitive/.test(
            readFileSync(path.join(root, folder, file), 'utf8'),
          ),
        )
        .map((file) => `${folder}/${file}`),
    );

    expect(loose).toEqual([]);
  });
});
