-- REVALLE (v.32): lista central dos times padrão e, na escolha de unidade, quando a pessoa escolheu o time padrão e quando
-- deixou de ser Gerente por trocar de time. Só acrescenta: nenhuma linha existente muda.

-- AlterTable
ALTER TABLE "RevalleUnitChoice" ADD COLUMN     "managerRoleLostAt" TIMESTAMP(3),
ADD COLUMN     "standardTeamChosenAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "RevalleStandardTeam" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "nameKey" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "createdById" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RevalleStandardTeam_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "RevalleStandardTeam_nameKey_key" ON "RevalleStandardTeam"("nameKey");
