/**
 * REVALLE (v.33): comparação exata sem diferença de maiúsculas no Prisma. O `equals` com `mode: 'insensitive'` vira
 * `coluna ILIKE $1` com o valor como veio (Prisma 6.19): `_` e `%` valem como coringa, e `a_b@` acharia `axb@`. Aqui os
 * três caracteres especiais vão com `\`, que é o escape padrão do LIKE no Postgres (o SQL do Prisma não põe `ESCAPE`).
 * Use sempre esta função para e-mail ou nome; nunca `{ equals, mode: 'insensitive' }` solto. O `in` com `mode:
 * 'insensitive'` não precisa: ele vira `LOWER(coluna) IN (LOWER($1), …)`.
 */
export const escapeLike = (value: string): string => value.replace(/[\\%_]/g, (character) => `\\${character}`);

export const insensitiveEquals = (value: string) => ({ equals: escapeLike(value), mode: 'insensitive' as const });

/** O mesmo para "contém" (busca digitada): `joao_silva` não acha `joaoxsilva`. */
export const insensitiveContains = (value: string) => ({ contains: escapeLike(value), mode: 'insensitive' as const });
