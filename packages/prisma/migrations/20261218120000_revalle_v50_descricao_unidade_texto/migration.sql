-- REVALLE (v.50): descrição da nota, unidade de cada nota e caixas de texto de quem envia. Só acréscimos.
ALTER TABLE "RevalleInvoiceFile" ADD COLUMN "description" TEXT;
ALTER TABLE "RevalleInvoiceFile" ADD COLUMN "unitOrganisationId" TEXT;
CREATE INDEX "RevalleInvoiceFile_unitOrganisationId_idx" ON "RevalleInvoiceFile"("unitOrganisationId");
ALTER TABLE "RevalleInvoiceFile" ADD CONSTRAINT "RevalleInvoiceFile_unitOrganisationId_fkey" FOREIGN KEY ("unitOrganisationId") REFERENCES "Organisation"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "RevalleTextBox" (
    "id" TEXT NOT NULL,
    "envelopeId" TEXT NOT NULL,
    "envelopeItemId" TEXT NOT NULL,
    "page" INTEGER NOT NULL,
    "positionX" DOUBLE PRECISION NOT NULL,
    "positionY" DOUBLE PRECISION NOT NULL,
    "width" DOUBLE PRECISION NOT NULL,
    "height" DOUBLE PRECISION NOT NULL,
    "text" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RevalleTextBox_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "RevalleTextBox_envelopeId_idx" ON "RevalleTextBox"("envelopeId");
CREATE INDEX "RevalleTextBox_envelopeItemId_idx" ON "RevalleTextBox"("envelopeItemId");
ALTER TABLE "RevalleTextBox" ADD CONSTRAINT "RevalleTextBox_envelopeId_fkey" FOREIGN KEY ("envelopeId") REFERENCES "Envelope"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "RevalleTextBox" ADD CONSTRAINT "RevalleTextBox_envelopeItemId_fkey" FOREIGN KEY ("envelopeItemId") REFERENCES "EnvelopeItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;
