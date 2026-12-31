-- REVALLE (v.73): em "E-mail mudou de dono", o admin pode dizer de quem a conta passa a ser. Só o HMAC do CPF e o nome.
-- Só acrescenta: a v.72 roda com estas colunas (ignora).
ALTER TABLE "RevalleOwnerCheck" ADD COLUMN "expectedCpfKey" TEXT;
ALTER TABLE "RevalleOwnerCheck" ADD COLUMN "expectedName" TEXT;

-- Documento ainda não assinado que já tinha sido reconhecido só pelo e-mail do RH (sem vínculo e-mail e CPF): volta a
-- pedir CPF e data. Assinados não mudam.
UPDATE "RevalleRecipientGate" g
SET "identityStatus" = 'PENDING', "cpf" = NULL, "pendingCpf" = NULL, "identityConfirmedAt" = NULL, "updatedAt" = now()
FROM "Recipient" r
JOIN "Envelope" e ON e.id = r."envelopeId"
WHERE r.id = g."recipientId"
  AND g."identityStatus" = 'LINKED'
  AND r."signingStatus" = 'NOT_SIGNED'
  AND e.status = 'PENDING'
  AND NOT EXISTS (
    SELECT 1 FROM "RevalleEmailLink" l
    WHERE l.email = lower(trim(coalesce(g.email, r.email))) AND l.cpf = g.cpf
  );
