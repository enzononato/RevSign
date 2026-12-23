-- REVALLE (v.56): contagem dos e-mails enviados por minuto, a fila do e-mail de confirmação ("Reenviar para todos" e
-- nova tentativa depois de falha do servidor de e-mail), o andamento do "Reenviar para todos" e a saúde do servidor de
-- e-mail. Só acrescenta tabelas novas.

-- CreateTable
CREATE TABLE "RevalleEmailSendBucket" (
    "bucket" TIMESTAMP(3) NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "RevalleEmailSendBucket_pkey" PRIMARY KEY ("bucket")
);

-- CreateTable
CREATE TABLE "RevalleConfirmationResend" (
    "userId" INTEGER NOT NULL,
    "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "retry" BOOLEAN NOT NULL DEFAULT false,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "notBefore" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RevalleConfirmationResend_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "RevalleSmtpStatus" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "lastSuccessAt" TIMESTAMP(3),
    "lastErrorAt" TIMESTAMP(3),
    "lastErrorCode" TEXT,
    "failuresSinceSuccess" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "RevalleSmtpStatus_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RevalleConfirmationCampaign" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "total" INTEGER NOT NULL DEFAULT 0,
    "sent" INTEGER NOT NULL DEFAULT 0,
    "failed" INTEGER NOT NULL DEFAULT 0,
    "skipped" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "RevalleConfirmationCampaign_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "RevalleConfirmationResend_requestedAt_idx" ON "RevalleConfirmationResend"("requestedAt");

-- CreateIndex
CREATE INDEX "RevalleConfirmationResend_notBefore_idx" ON "RevalleConfirmationResend"("notBefore");

-- AddForeignKey
ALTER TABLE "RevalleConfirmationResend" ADD CONSTRAINT "RevalleConfirmationResend_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
