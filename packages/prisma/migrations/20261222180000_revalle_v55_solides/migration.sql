-- REVALLE (v.55): cópia local do cadastro do Sólides e o estado da sincronização. Só acrescenta tabelas novas.

-- CreateTable
CREATE TABLE "RevalleHrPerson" (
    "cpf" TEXT NOT NULL,
    "solidesId" INTEGER,
    "name" TEXT NOT NULL,
    "nameKey" TEXT NOT NULL,
    "birthDateKey" TEXT,
    "position" TEXT,
    "sector" TEXT,
    "unit" TEXT,
    "registration" TEXT,
    "email" TEXT,
    "status" TEXT NOT NULL,
    "syncedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RevalleHrPerson_pkey" PRIMARY KEY ("cpf")
);

-- CreateTable
CREATE TABLE "RevalleHrSyncState" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "lastSuccessAt" TIMESTAMP(3),
    "lastAttemptAt" TIMESTAMP(3),
    "runningSince" TIMESTAMP(3),
    "lastErrorCode" TEXT,
    "lastErrorAt" TIMESTAMP(3),
    "peopleCount" INTEGER NOT NULL DEFAULT 0,
    "activeCount" INTEGER NOT NULL DEFAULT 0,
    "skippedCount" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "RevalleHrSyncState_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "RevalleHrPerson_email_idx" ON "RevalleHrPerson"("email");

-- CreateIndex
CREATE INDEX "RevalleHrPerson_nameKey_idx" ON "RevalleHrPerson"("nameKey");
