import { describe, expect, it } from 'vitest';

import { buildIdentityAlerts } from './identity-alerts';

const hr = (cpf: string, nome: string, email: string | null, situacao = 'ativo') => ({ cpf, nome, email, situacao });
const LARA = hr('11144477735', 'Lara Exemplo', 'um@revalle.com.br');
const VICTOR = hr('52871936455', 'Victor Modelo Ribeiro', 'dois@revalle.com.br');

describe('buildIdentityAlerts', () => {
  it('conta com o e-mail da ficha de outra pessoa, e a mesma pessoa com duas contas', () => {
    const alerts = buildIdentityAlerts(
      [
        { id: 1, name: 'Victor Modelo Ribeiro', email: 'um@revalle.com.br' },
        { id: 2, name: 'Victor Modelo Ribeiro', email: 'dois@revalle.com.br' },
        { id: 3, name: 'Lara Exemplo', email: 'tres@revalle.com.br' },
      ],
      [{ email: 'dois@revalle.com.br', cpf: VICTOR.cpf }],
      [LARA, VICTOR],
    );

    expect(alerts.get(1)).toEqual({ hrName: 'Lara Exemplo', otherEmails: ['dois@revalle.com.br'] });
    expect(alerts.get(2)).toEqual({ hrName: null, otherEmails: ['um@revalle.com.br'] });
    expect(alerts.has(3)).toBe(false);
  });

  it('o CPF ligado vale mais que o e-mail da ficha', () => {
    const alerts = buildIdentityAlerts(
      [{ id: 1, name: 'Victor Modelo', email: 'um@revalle.com.br' }],
      [{ email: 'um@revalle.com.br', cpf: VICTOR.cpf }],
      [LARA, VICTOR],
    );

    expect(alerts.size).toBe(0);
  });

  it('duas contas da mesma pessoa com nomes diferentes: pelo CPF', () => {
    const alerts = buildIdentityAlerts(
      [
        { id: 1, name: 'Victor Modelo Ribeiro', email: 'novo@revalle.com.br' },
        { id: 2, name: 'Victor', email: 'dois@revalle.com.br' },
      ],
      [{ email: 'novo@revalle.com.br', cpf: VICTOR.cpf }],
      [VICTOR],
    );

    expect(alerts.get(2)).toEqual({ hrName: null, otherEmails: ['novo@revalle.com.br'] });
  });

  it('ficha de quem já saiu não conta', () => {
    const alerts = buildIdentityAlerts(
      [{ id: 1, name: 'Victor Modelo', email: 'um@revalle.com.br' }],
      [],
      [{ ...LARA, situacao: 'desligado' }],
    );

    expect(alerts.size).toBe(0);
  });
});
