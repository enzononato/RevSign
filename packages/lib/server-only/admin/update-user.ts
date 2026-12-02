import { prisma } from '@documenso/prisma';
import type { Prisma, Role } from '@prisma/client'; // REVALLE: Prisma (v.33)

export type UpdateUserOptions = {
  id: number;
  name: string | null | undefined;
  email: string | undefined;
  roles: Role[] | undefined;
  revalleTx?: Prisma.TransactionClient; // REVALLE: v.33
};

export const updateUser = async ({ id, name, email, roles, revalleTx = prisma }: UpdateUserOptions) => {
  // REVALLE: (v.33) na transação de quem chama, junto com o registro do acesso ao conteúdo
  await revalleTx.user.update({
    where: {
      id,
    },
    data: {
      name,
      email,
      roles,
    },
  });
};
