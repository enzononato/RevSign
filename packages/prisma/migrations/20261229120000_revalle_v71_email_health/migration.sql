-- REVALLE (v.71): o envio de e-mails está fora do ar? (estado, quedas passadas e a fila dos e-mails que não saíram).
-- Só acrescenta: a v.70 roda com estas tabelas e colunas (ignora).

ALTER TABLE "RevalleSmtpStatus"
  ADD COLUMN "connectionFailures" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "failedSends" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "firstFailureAt" TIMESTAMP(3),
  ADD COLUMN "downSince" TIMESTAMP(3),
  ADD COLUMN "downKind" TEXT,
  ADD COLUMN "nextProbeAt" TIMESTAMP(3),
  ADD COLUMN "lastProbeAt" TIMESTAMP(3),
  ADD COLUMN "probes" INTEGER NOT NULL DEFAULT 0;

CREATE TABLE "RevalleSmtpOutage" (
    "id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL,
    "endedAt" TIMESTAMP(3) NOT NULL,
    "failedSends" INTEGER NOT NULL DEFAULT 0,
    "summaryClaimedAt" TIMESTAMP(3),
    "summarySentAt" TIMESTAMP(3),

    CONSTRAINT "RevalleSmtpOutage_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "RevalleSmtpOutage_summarySentAt_idx" ON "RevalleSmtpOutage"("summarySentAt");

CREATE TABLE "RevalleHeldEmail" (
    "id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'WAITING',
    "reason" TEXT,
    "envelopeId" TEXT NOT NULL,
    "recipientId" INTEGER,
    "email" TEXT NOT NULL,
    "userId" INTEGER NOT NULL,
    "requestMetadata" JSONB,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "claimedAt" TIMESTAMP(3),
    "finishedAt" TIMESTAMP(3),

    CONSTRAINT "RevalleHeldEmail_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "RevalleHeldEmail_status_createdAt_idx" ON "RevalleHeldEmail"("status", "createdAt");
CREATE INDEX "RevalleHeldEmail_envelopeId_idx" ON "RevalleHeldEmail"("envelopeId");
CREATE INDEX "RevalleHeldEmail_recipientId_idx" ON "RevalleHeldEmail"("recipientId");

-- Nunca duas linhas abertas para o mesmo e-mail (dois processos, ou o job repetido).
CREATE UNIQUE INDEX "RevalleHeldEmail_open_key" ON "RevalleHeldEmail"("kind", "envelopeId", COALESCE("recipientId", 0))
WHERE "status" IN ('WAITING', 'SENDING');

ALTER TABLE "RevalleHeldEmail" ADD CONSTRAINT "RevalleHeldEmail_envelopeId_fkey" FOREIGN KEY ("envelopeId") REFERENCES "Envelope"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "RevalleHeldEmail" ADD CONSTRAINT "RevalleHeldEmail_recipientId_fkey" FOREIGN KEY ("recipientId") REFERENCES "Recipient"("id") ON DELETE CASCADE ON UPDATE CASCADE;
