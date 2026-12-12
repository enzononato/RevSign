-- REVALLE (v.41): o Financeiro cancela a nota (com motivo, sem apagar). Só acrescenta um valor ao enum. Fica sozinho
-- nesta migração porque o Postgres não deixa usar um valor novo de enum na mesma transação em que ele foi criado.
ALTER TYPE "RevalleFinanceStatus" ADD VALUE 'CANCELLED';
