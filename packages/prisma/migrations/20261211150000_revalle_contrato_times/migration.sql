-- REVALLE (v.40): times padrão que acompanham um contrato para colaboradores. Só acrescenta uma tabela.
CREATE TABLE "RevalleCollaboratorContractTeam" (
    "contractId" TEXT NOT NULL,
    "standardTeamId" TEXT NOT NULL,
    "grantedById" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RevalleCollaboratorContractTeam_pkey" PRIMARY KEY ("contractId","standardTeamId")
);

CREATE INDEX "RevalleCollaboratorContractTeam_standardTeamId_idx" ON "RevalleCollaboratorContractTeam"("standardTeamId");

ALTER TABLE "RevalleCollaboratorContractTeam" ADD CONSTRAINT "RevalleCollaboratorContractTeam_contractId_fkey" FOREIGN KEY ("contractId") REFERENCES "RevalleCollaboratorContract"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "RevalleCollaboratorContractTeam" ADD CONSTRAINT "RevalleCollaboratorContractTeam_standardTeamId_fkey" FOREIGN KEY ("standardTeamId") REFERENCES "RevalleStandardTeam"("id") ON DELETE CASCADE ON UPDATE CASCADE;
