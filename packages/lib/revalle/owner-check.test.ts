import { describe, expect, it } from 'vitest';

import { isOwnerCheckExemptPath, OWNER_CHECK_PATH } from './owner-check';

describe('isOwnerCheckExemptPath (v.52)', () => {
  it('só a própria tela abre, também no pedido de dados', () => {
    for (const path of [OWNER_CHECK_PATH, `${OWNER_CHECK_PATH}.data`, `${OWNER_CHECK_PATH}/`]) {
      expect(isOwnerCheckExemptPath(path), path).toBe(true);
    }
  });

  it('bloqueia o resto: Caixa de entrada, Suas unidades, configurações e o /admin', () => {
    for (const path of ['/', '/_root.data', '/inbox', '/suas-unidades', '/settings/profile', '/admin', '/confirme']) {
      expect(isOwnerCheckExemptPath(path), path).toBe(false);
    }
  });
});
