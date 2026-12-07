-- REVALLE (v.36): quadro "Nome do colaborador" do contrato para colaboradores. Só acrescenta uma coluna que pode ficar
-- vazia: nenhum contrato existente muda (vazio = sem o quadro, como na v.35).

-- AlterTable
ALTER TABLE "RevalleCollaboratorContract" ADD COLUMN "nameRect" JSONB;
