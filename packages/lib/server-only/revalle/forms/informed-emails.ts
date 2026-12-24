import { prisma } from '@documenso/prisma';
import type { Prisma } from '@prisma/client';

import { maskCpf, normalizeCpf } from '../../../revalle/cpf';

// REVALLE (v.60): Admin → Pessoas → "E-mails pessoais informados". Quem disse "não é meu e-mail" na página de um
// formulário e digitou outro: para o Enzo acompanhar quem trocou (opção A, sem aprovação) e o RH atualizar o Sólides
// depois. Só o admin do sistema (a rota confere). O e-mail novo vai inteiro: é o que o RH precisa para atualizar.

export type InformedFormEmailRow = {
  id: string;
  cpfMasked: string;
  name: string;
  solidesEmail: string | null;
  email: string;
  confirmed: boolean;
  createdAt: Date;
  formId: string;
  formTitle: string;
};

export type InformedFormEmailFilter = { search?: string | null; confirmed?: 'ALL' | 'YES' | 'NO' | null };

const LIMIT = 2000;

export const listInformedFormEmails = async ({
  search,
  confirmed,
}: InformedFormEmailFilter = {}): Promise<{ rows: InformedFormEmailRow[]; total: number }> => {
  const query = search?.trim() ?? '';
  const cpf = normalizeCpf(query);

  const where: Prisma.RevalleFormEmailCheckWhereInput = {
    source: 'INFORMED',
    ...(confirmed === 'YES' ? { confirmedAt: { not: null } } : {}),
    ...(confirmed === 'NO' ? { confirmedAt: null } : {}),
    ...(query
      ? {
          OR: [
            { name: { contains: query, mode: 'insensitive' } },
            { email: { contains: query, mode: 'insensitive' } },
            { solidesEmail: { contains: query, mode: 'insensitive' } },
            { formTitle: { contains: query, mode: 'insensitive' } },
            ...(cpf.length === 11 ? [{ cpf }] : []),
          ],
        }
      : {}),
  };

  const [rows, total] = await Promise.all([
    prisma.revalleFormEmailCheck.findMany({ where, orderBy: { createdAt: 'desc' }, take: LIMIT }),
    prisma.revalleFormEmailCheck.count({ where: { source: 'INFORMED' } }),
  ]);

  return {
    total,
    rows: rows.map((row) => ({
      id: row.id,
      cpfMasked: maskCpf(row.cpf),
      name: row.name,
      solidesEmail: row.solidesEmail,
      email: row.email,
      confirmed: row.confirmedAt !== null,
      createdAt: row.createdAt,
      formId: row.formId,
      formTitle: row.formTitle,
    })),
  };
};
