-- REVALLE (v.30): retratos do farol mensal (um por mês e unidade, "all" = todas). Só acrescenta.

-- CreateEnum
CREATE TYPE "RevalleFarolSource" AS ENUM ('JOB', 'ADMIN');

-- CreateTable
CREATE TABLE "RevalleFarolSnapshot" (
    "id" TEXT NOT NULL,
    "month" TEXT NOT NULL,
    "unitKey" TEXT NOT NULL,
    "data" JSONB NOT NULL,
    "source" "RevalleFarolSource" NOT NULL,
    "generatedById" INTEGER,
    "generatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RevalleFarolSnapshot_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "RevalleFarolSnapshot_month_unitKey_key" ON "RevalleFarolSnapshot"("month", "unitKey");
