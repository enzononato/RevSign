-- REVALLE (v.69): documento assinado nunca é excluído. Só acrescenta: a tabela "Arquivados" (por pessoa), as funções e os
-- gatilhos que recusam apagar a prova de um documento assinado.
--
-- Assinado: DOCUMENT concluído, ou com alguém (fora quem só recebe cópia) que já concluiu a parte dele. A mesma regra de
-- packages/lib/revalle/document-deletion.ts.

-- CreateTable
CREATE TABLE "RevalleArchivedDocument" (
    "userId" INTEGER NOT NULL,
    "envelopeId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RevalleArchivedDocument_pkey" PRIMARY KEY ("userId","envelopeId")
);

-- CreateIndex
CREATE INDEX "RevalleArchivedDocument_envelopeId_idx" ON "RevalleArchivedDocument"("envelopeId");

-- AddForeignKey
ALTER TABLE "RevalleArchivedDocument" ADD CONSTRAINT "RevalleArchivedDocument_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RevalleArchivedDocument" ADD CONSTRAINT "RevalleArchivedDocument_envelopeId_fkey" FOREIGN KEY ("envelopeId") REFERENCES "Envelope"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- O "Esconder" antigo de quem recebeu (Recipient."documentDeletedAt") vira arquivado: a pessoa acha em "Arquivados" e
-- desarquiva. Fica de fora o documento excluído (inclusive a versão de nota substituída) e o que ainda espera a pessoa.
INSERT INTO "RevalleArchivedDocument" ("userId", "envelopeId", "createdAt")
SELECT u."id", r."envelopeId", MIN(r."documentDeletedAt")
FROM "Recipient" r
JOIN "Envelope" e ON e."id" = r."envelopeId"
JOIN "User" u ON LOWER(u."email") = LOWER(r."email")
WHERE r."documentDeletedAt" IS NOT NULL
  AND e."type" = 'DOCUMENT'
  AND e."deletedAt" IS NULL
  AND e."status" <> 'DRAFT'
  AND NOT (e."status" = 'PENDING' AND r."role" <> 'CC' AND r."signingStatus" = 'NOT_SIGNED')
GROUP BY u."id", r."envelopeId"
ON CONFLICT DO NOTHING;

-- O documento tem assinatura? Falso se o envelope já saiu (a linha dele passou pelo gatilho próprio).
CREATE FUNCTION revalle_document_is_signed(envelope_id TEXT) RETURNS BOOLEAN
LANGUAGE sql VOLATILE AS $$
  SELECT EXISTS (
    SELECT 1 FROM "Envelope" e
    WHERE e."id" = envelope_id
      AND e."type" = 'DOCUMENT'
      AND (
        e."status" = 'COMPLETED'
        OR EXISTS (
          SELECT 1 FROM "Recipient" r
          WHERE r."envelopeId" = e."id" AND r."role" <> 'CC' AND r."signingStatus" = 'SIGNED'
        )
      )
  )
$$;

CREATE FUNCTION revalle_refuse_signed_delete(envelope_id TEXT, table_name TEXT) RETURNS VOID
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'REVALLE_SIGNED_DOCUMENT: documento assinado não pode ser excluído (% de %)', table_name, envelope_id
    USING ERRCODE = 'restrict_violation';
END
$$;

-- Envelope: também quando a exclusão vem em cascata (conta, time, organização). Trava os destinatários antes de olhar, para
-- esperar uma assinatura que esteja sendo gravada.
CREATE FUNCTION revalle_protect_signed_envelope() RETURNS TRIGGER
LANGUAGE plpgsql AS $$
BEGIN
  IF OLD."type" = 'DOCUMENT' THEN
    PERFORM 1 FROM "Recipient" WHERE "envelopeId" = OLD."id" ORDER BY "id" FOR UPDATE;

    IF revalle_document_is_signed(OLD."id") THEN
      PERFORM revalle_refuse_signed_delete(OLD."id", TG_TABLE_NAME);
    END IF;
  END IF;

  RETURN OLD;
END
$$;

CREATE TRIGGER "revalle_protect_signed" BEFORE DELETE ON "Envelope"
FOR EACH ROW EXECUTE FUNCTION revalle_protect_signed_envelope();

-- Quem já assinou não sai do documento.
CREATE FUNCTION revalle_protect_signed_recipient() RETURNS TRIGGER
LANGUAGE plpgsql AS $$
BEGIN
  IF OLD."role" <> 'CC' AND OLD."signingStatus" = 'SIGNED'
    AND EXISTS (SELECT 1 FROM "Envelope" e WHERE e."id" = OLD."envelopeId" AND e."type" = 'DOCUMENT') THEN
    PERFORM revalle_refuse_signed_delete(OLD."envelopeId", TG_TABLE_NAME);
  END IF;

  RETURN OLD;
END
$$;

CREATE TRIGGER "revalle_protect_signed" BEFORE DELETE ON "Recipient"
FOR EACH ROW EXECUTE FUNCTION revalle_protect_signed_recipient();

-- O arquivo (e, por ele, o PDF em "DocumentData") e o histórico do documento assinado.
CREATE FUNCTION revalle_protect_signed_child() RETURNS TRIGGER
LANGUAGE plpgsql AS $$
BEGIN
  IF OLD."envelopeId" IS NOT NULL AND revalle_document_is_signed(OLD."envelopeId") THEN
    PERFORM revalle_refuse_signed_delete(OLD."envelopeId", TG_TABLE_NAME);
  END IF;

  RETURN OLD;
END
$$;

CREATE TRIGGER "revalle_protect_signed" BEFORE DELETE ON "EnvelopeItem"
FOR EACH ROW EXECUTE FUNCTION revalle_protect_signed_child();

CREATE TRIGGER "revalle_protect_signed" BEFORE DELETE ON "DocumentAuditLog"
FOR EACH ROW EXECUTE FUNCTION revalle_protect_signed_child();

-- A assinatura e a prova de quem já concluiu (antes de concluir, a pessoa ainda pode refazer a assinatura).
CREATE FUNCTION revalle_protect_signed_proof() RETURNS TRIGGER
LANGUAGE plpgsql AS $$
DECLARE
  signed_envelope_id TEXT;
BEGIN
  SELECT r."envelopeId" INTO signed_envelope_id
  FROM "Recipient" r
  JOIN "Envelope" e ON e."id" = r."envelopeId"
  WHERE r."id" = OLD."recipientId" AND r."role" <> 'CC' AND r."signingStatus" = 'SIGNED' AND e."type" = 'DOCUMENT';

  IF signed_envelope_id IS NOT NULL THEN
    PERFORM revalle_refuse_signed_delete(signed_envelope_id, TG_TABLE_NAME);
  END IF;

  RETURN OLD;
END
$$;

CREATE TRIGGER "revalle_protect_signed" BEFORE DELETE ON "Signature"
FOR EACH ROW EXECUTE FUNCTION revalle_protect_signed_proof();

CREATE TRIGGER "revalle_protect_signed" BEFORE DELETE ON "RevalleSignatureProof"
FOR EACH ROW EXECUTE FUNCTION revalle_protect_signed_proof();
