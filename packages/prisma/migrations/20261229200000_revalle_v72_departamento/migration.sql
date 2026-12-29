-- REVALLE (v.72): o departamento do Sólides por inteiro ("[JUAZEIRO] - Entrega"), mostrado como "Centro de custo".
-- Só acrescenta: a v.71 roda com esta coluna (ignora). Preenchida na primeira sincronização depois da subida.

ALTER TABLE "RevalleHrPerson" ADD COLUMN "department" TEXT;
