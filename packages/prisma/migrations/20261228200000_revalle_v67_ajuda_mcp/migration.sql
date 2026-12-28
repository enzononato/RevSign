-- REVALLE (v.67): Ajuda e servidor MCP. Perfil "Usar a IA de ajuda" e o OAuth próprio (ligações, códigos e tokens). Só acrescenta.
-- CreateTable
CREATE TABLE "RevalleHelpAiUser" (
    "userId" INTEGER NOT NULL,
    "addedById" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RevalleHelpAiUser_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "RevalleMcpConnection" (
    "id" TEXT NOT NULL,
    "userId" INTEGER NOT NULL,
    "clientId" TEXT NOT NULL,
    "clientName" TEXT NOT NULL,
    "redirectHost" TEXT NOT NULL,
    "scope" TEXT NOT NULL,
    "resource" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "lastUsedAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),
    "revokedReason" TEXT,

    CONSTRAINT "RevalleMcpConnection_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RevalleMcpAuthCode" (
    "codeHash" TEXT NOT NULL,
    "userId" INTEGER NOT NULL,
    "clientId" TEXT NOT NULL,
    "clientName" TEXT NOT NULL,
    "redirectUri" TEXT NOT NULL,
    "codeChallenge" TEXT NOT NULL,
    "scope" TEXT NOT NULL,
    "resource" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "connectionId" TEXT,

    CONSTRAINT "RevalleMcpAuthCode_pkey" PRIMARY KEY ("codeHash")
);

-- CreateTable
CREATE TABLE "RevalleMcpToken" (
    "tokenHash" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "connectionId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),

    CONSTRAINT "RevalleMcpToken_pkey" PRIMARY KEY ("tokenHash")
);

-- CreateIndex
CREATE INDEX "RevalleMcpConnection_userId_revokedAt_idx" ON "RevalleMcpConnection"("userId", "revokedAt");

-- CreateIndex
CREATE INDEX "RevalleMcpAuthCode_userId_idx" ON "RevalleMcpAuthCode"("userId");

-- CreateIndex
CREATE INDEX "RevalleMcpAuthCode_expiresAt_idx" ON "RevalleMcpAuthCode"("expiresAt");

-- CreateIndex
CREATE INDEX "RevalleMcpToken_connectionId_idx" ON "RevalleMcpToken"("connectionId");

-- CreateIndex
CREATE INDEX "RevalleMcpToken_expiresAt_idx" ON "RevalleMcpToken"("expiresAt");

-- AddForeignKey
ALTER TABLE "RevalleHelpAiUser" ADD CONSTRAINT "RevalleHelpAiUser_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RevalleMcpConnection" ADD CONSTRAINT "RevalleMcpConnection_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RevalleMcpAuthCode" ADD CONSTRAINT "RevalleMcpAuthCode_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RevalleMcpAuthCode" ADD CONSTRAINT "RevalleMcpAuthCode_connectionId_fkey" FOREIGN KEY ("connectionId") REFERENCES "RevalleMcpConnection"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RevalleMcpToken" ADD CONSTRAINT "RevalleMcpToken_connectionId_fkey" FOREIGN KEY ("connectionId") REFERENCES "RevalleMcpConnection"("id") ON DELETE CASCADE ON UPDATE CASCADE;

