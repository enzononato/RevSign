-- REVALLE (v.33): a permissão "Ver o conteúdo de todos os documentos" e o registro dos acessos ao conteúdo. Só acrescenta:
-- nenhuma tabela nem linha existente muda.

-- CreateEnum
CREATE TYPE "RevalleContentAccessKind" AS ENUM ('VIEW', 'DOWNLOAD', 'COPY', 'PERMISSION_GRANTED', 'PERMISSION_REVOKED', 'TEAM_ROLE_GAINED', 'RECIPIENT_EMAIL_CHANGED', 'ACCOUNT_EMAIL_CHANGED');

-- CreateTable
CREATE TABLE "RevalleContentGrant" (
    "userId" INTEGER NOT NULL,
    "grantedById" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RevalleContentGrant_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "RevalleContentAccessLog" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "kind" "RevalleContentAccessKind" NOT NULL,
    "actorId" INTEGER NOT NULL,
    "actorName" TEXT,
    "actorEmail" TEXT NOT NULL,
    "ipAddress" TEXT,
    "envelopeId" TEXT,
    "envelopeTitle" TEXT,
    "envelopeItemId" TEXT,
    "itemTitle" TEXT,
    "targetUserId" INTEGER,
    "targetName" TEXT,
    "targetEmail" TEXT,
    "detail" TEXT,

    CONSTRAINT "RevalleContentAccessLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "RevalleContentAccessLog_createdAt_idx" ON "RevalleContentAccessLog"("createdAt");

-- CreateIndex
CREATE INDEX "RevalleContentAccessLog_actorId_createdAt_idx" ON "RevalleContentAccessLog"("actorId", "createdAt");

-- AddForeignKey
ALTER TABLE "RevalleContentGrant" ADD CONSTRAINT "RevalleContentGrant_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
