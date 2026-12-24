-- REVALLE (v.62): o boleto escolhido por quem enviou para uma nota (quando o valor não casa). Só acréscimo: uma coluna nula.

-- AlterTable
ALTER TABLE "RevalleInvoiceFile" ADD COLUMN     "paysInvoiceItemId" TEXT;
