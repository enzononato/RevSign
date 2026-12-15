-- REVALLE (v.47): novas tentativas automáticas do convite cujo e-mail não saiu. Só acréscimos.
ALTER TABLE "RevalleBulkSendQueue" ADD COLUMN "emailRetries" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "RevalleBulkSendQueue" ADD COLUMN "emailRetriedAt" TIMESTAMP(3);
