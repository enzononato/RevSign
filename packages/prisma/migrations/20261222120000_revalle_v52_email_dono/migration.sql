-- REVALLE (v.52): "E-mail mudou de dono". Só acrescenta: valores novos no histórico de situação e a tabela da marca.

-- AlterEnum
ALTER TYPE "RevalleUserStatusAction" ADD VALUE 'OWNER_CHANGE_FLAGGED';
ALTER TYPE "RevalleUserStatusAction" ADD VALUE 'OWNER_CHANGE_CANCELLED';
ALTER TYPE "RevalleUserStatusAction" ADD VALUE 'OWNER_CONFIRMED';

-- AlterEnum
ALTER TYPE "RevalleUserStatusSource" ADD VALUE 'SELF';

-- CreateTable
CREATE TABLE "RevalleOwnerCheck" (
    "userId" INTEGER NOT NULL,
    "previousCpfKeys" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "flaggedById" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RevalleOwnerCheck_pkey" PRIMARY KEY ("userId")
);

-- AddForeignKey
ALTER TABLE "RevalleOwnerCheck" ADD CONSTRAINT "RevalleOwnerCheck_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
