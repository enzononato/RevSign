-- REVALLE (v.63): times padrão que acompanham um formulário (aba Formulários) e o link mandado a quem falta. Só acrescenta tabelas.
CREATE TABLE "RevalleFormTeam" (
    "formId" TEXT NOT NULL,
    "standardTeamId" TEXT NOT NULL,
    "grantedById" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RevalleFormTeam_pkey" PRIMARY KEY ("formId","standardTeamId")
);

CREATE INDEX "RevalleFormTeam_standardTeamId_idx" ON "RevalleFormTeam"("standardTeamId");

ALTER TABLE "RevalleFormTeam" ADD CONSTRAINT "RevalleFormTeam_formId_fkey" FOREIGN KEY ("formId") REFERENCES "RevalleForm"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "RevalleFormTeam" ADD CONSTRAINT "RevalleFormTeam_standardTeamId_fkey" FOREIGN KEY ("standardTeamId") REFERENCES "RevalleStandardTeam"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- REVALLE (v.63): o link do formulário mandado a quem falta ("Reenviar o link" e "Avisar quem falta"). Só acrescenta.
CREATE TABLE "RevalleFormLinkRun" (
    "id" TEXT NOT NULL,
    "formId" TEXT NOT NULL,
    "activeFormId" TEXT,
    "startedById" INTEGER NOT NULL,
    "total" INTEGER NOT NULL,
    "skippedNoEmail" INTEGER NOT NULL DEFAULT 0,
    "skippedRecent" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),

    CONSTRAINT "RevalleFormLinkRun_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "RevalleFormLinkRun_activeFormId_key" ON "RevalleFormLinkRun"("activeFormId");

CREATE INDEX "RevalleFormLinkRun_formId_createdAt_idx" ON "RevalleFormLinkRun"("formId", "createdAt");

ALTER TABLE "RevalleFormLinkRun" ADD CONSTRAINT "RevalleFormLinkRun_formId_fkey" FOREIGN KEY ("formId") REFERENCES "RevalleForm"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "RevalleFormLinkNotice" (
    "id" TEXT NOT NULL,
    "formId" TEXT NOT NULL,
    "cpf" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "reason" TEXT,
    "runId" TEXT,
    "sentById" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sentAt" TIMESTAMP(3),

    CONSTRAINT "RevalleFormLinkNotice_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "RevalleFormLinkNotice_formId_cpf_idx" ON "RevalleFormLinkNotice"("formId", "cpf");

CREATE INDEX "RevalleFormLinkNotice_status_createdAt_idx" ON "RevalleFormLinkNotice"("status", "createdAt");

CREATE INDEX "RevalleFormLinkNotice_runId_idx" ON "RevalleFormLinkNotice"("runId");

ALTER TABLE "RevalleFormLinkNotice" ADD CONSTRAINT "RevalleFormLinkNotice_formId_fkey" FOREIGN KEY ("formId") REFERENCES "RevalleForm"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "RevalleFormLinkNotice" ADD CONSTRAINT "RevalleFormLinkNotice_runId_fkey" FOREIGN KEY ("runId") REFERENCES "RevalleFormLinkRun"("id") ON DELETE CASCADE ON UPDATE CASCADE;
