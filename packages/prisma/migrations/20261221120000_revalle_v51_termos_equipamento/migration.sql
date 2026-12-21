-- REVALLE (v.51): times padrão que veem a página "Termos de equipamento". Só acréscimo.
CREATE TABLE "RevallePatrimonioViewerTeam" (
    "standardTeamId" TEXT NOT NULL,
    "grantedById" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RevallePatrimonioViewerTeam_pkey" PRIMARY KEY ("standardTeamId")
);

ALTER TABLE "RevallePatrimonioViewerTeam" ADD CONSTRAINT "RevallePatrimonioViewerTeam_standardTeamId_fkey" FOREIGN KEY ("standardTeamId") REFERENCES "RevalleStandardTeam"("id") ON DELETE CASCADE ON UPDATE CASCADE;
