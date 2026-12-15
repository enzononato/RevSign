-- REVALLE (v.46): "Encerrar contrato" (contrato para colaboradores). Só acrescenta valores aos enums. Fica sozinho nesta
-- migração porque o Postgres não deixa usar um valor novo de enum na mesma transação em que ele foi criado (como na v.41).
ALTER TYPE "RevalleCollaboratorContractStatus" ADD VALUE 'ENDED';
ALTER TYPE "RevalleBulkSendStatus" ADD VALUE 'ENDED';
