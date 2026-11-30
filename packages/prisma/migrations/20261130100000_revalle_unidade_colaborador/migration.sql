-- REVALLE: escolha de unidade do colaborador (unidade principal, setor e tentativas de "setor sem time"). Só acrescenta.

-- CreateEnum
CREATE TYPE "RevalleUnitChoiceSource" AS ENUM ('SELF', 'ADMIN', 'HR_SYNC');

-- CreateTable
CREATE TABLE "RevalleUnitChoice" (
    "userId" INTEGER NOT NULL,
    "primaryOrganisationId" TEXT,
    "setor" TEXT,
    "noTeam" BOOLEAN NOT NULL DEFAULT false,
    "source" "RevalleUnitChoiceSource" NOT NULL,
    "confirmedAt" TIMESTAMP(3),
    "updatedById" INTEGER,
    "adminSavedAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RevalleUnitChoice_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "RevalleUnitTeamAttempt" (
    "id" TEXT NOT NULL,
    "userId" INTEGER NOT NULL,
    "organisationId" TEXT NOT NULL,
    "setor" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RevalleUnitTeamAttempt_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "RevalleUnitChoice_primaryOrganisationId_idx" ON "RevalleUnitChoice"("primaryOrganisationId");

-- CreateIndex
CREATE INDEX "RevalleUnitTeamAttempt_userId_idx" ON "RevalleUnitTeamAttempt"("userId");

-- AddForeignKey
ALTER TABLE "RevalleUnitChoice" ADD CONSTRAINT "RevalleUnitChoice_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RevalleUnitChoice" ADD CONSTRAINT "RevalleUnitChoice_primaryOrganisationId_fkey" FOREIGN KEY ("primaryOrganisationId") REFERENCES "Organisation"("id") ON DELETE SET NULL ON UPDATE CASCADE;
