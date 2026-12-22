-- Base FICTÍCIA de desenvolvimento do RevSign (nunca usar em produção).
-- Mesmo contrato da view real (spec §6.1). CPFs válidos gerados só para teste.
--
-- | # | Nome                        | CPF          | Nascimento | E-mail                   | Situação  | Unidade           |
-- |---|-----------------------------|--------------|------------|--------------------------|-----------|-------------------|
-- | 1 | Maria Teste da Silva        | 39053344705  | 1990-03-07 | (sem e-mail)             | ativo     | Juazeiro          |
-- | 2 | João Exemplo Pereira        | 52871936455  | 1985-11-20 | com.email@revalle.com.br | ativo     | Petrolina         |
-- | 3 | Ana Fictícia Souza          | 74612058380  | 1978-01-15 | (sem e-mail)             | desligado | Senhor do Bonfim  |
-- | 4 | Carlos Simulado Lima        | 21598467085  | 1995-06-30 | (sem e-mail)             | afastado  | Paulo Afonso      |
-- | 5 | Beatriz Modelo Andrade      | 68340192787  | 1988-09-09 | (sem e-mail)             | ativo     | Ribeira do Pombal |
-- | 6 | Fernando Ensaio Barbosa     | 93457210888  | 1999-12-31 | (sem e-mail)             | ativo     | Serrinha          |
-- | 7 | Teste Aceite F4 1           | 41000000141  | 1987-05-12 | (sem e-mail)             | ativo     | Alagoinhas        |
-- | 8 | Teste Aceite F4 2           | 41000000222  | 1993-08-21 | (sem e-mail)             | ativo     | Juazeiro          |
-- | 9 | Teste Aceite F4 3           | 41000000303  | 2001-11-30 | (sem e-mail)             | afastado  | Petrolina         |
-- | 10| Teste Cadastro              | 11144477735  | 1991-02-03 | (sem e-mail)             | ativo     | Juazeiro          |
-- | 11| Teste Folha Desligado 1     | 42000000169  | 1980-04-10 | (sem e-mail)             | desligado | Juazeiro          |
-- | 12| Teste Folha Desligado 2     | 42000000240  | 1982-07-22 | (sem e-mail)             | demitido  | Petrolina         |
-- | 13| Teste Folha Ativo           | 42000000320  | 1990-10-05 | (sem e-mail)             | ativo     | Serrinha          |
-- | 14| Teste Folha Desligado Admin | 42000000401  | 1979-01-18 | (sem e-mail)             | desligado | Alagoinhas        |
-- | 15| Teste Codigo RH 1           | 43000000186  | 1994-03-14 | (sem e-mail)             | ativo     | RV-TS             |
-- | 16| Teste Codigo RH 2           | 43000000267  | 1989-07-02 | (sem e-mail)             | ativo     | RV-TS             |
-- | 17| Teste Codigo RH 3           | 43000000348  | 1996-12-19 | (sem e-mail)             | afastado  | RV-TS             |
-- | 18| Teste Codigo RH 4           | 43000000429  | 1984-05-27 | (sem e-mail)             | desligado | RV-TS             |
-- | 19| Teste Empresa Unidade       | 44000000101  | 1992-04-16 | (sem e-mail)             | ativo     | RV-TE             |
-- | 20| Teste Empresa Codigo        | 44000000284  | 1986-09-23 | (sem e-mail)             | ativo     | RV-AL             |
-- | 21| Teste Dono Anterior         | 45000000110  | 1983-02-11 | (sem e-mail)             | ativo     | Juazeiro          |
-- | 22| Teste Dono Novo             | 45000000200  | 1997-08-25 | (sem e-mail)             | ativo     | Petrolina         |
-- | 23| Teste Dono Desligado        | 45000000382  | 1975-05-04 | dono-desligado@revalle.com.br | desligado | Juazeiro     |
-- | 24| Teste Dono Duplo 1          | 45000000463  | 1991-10-12 | dono-duplo@revalle.com.br | ativo    | Serrinha          |
-- | 25| Teste Dono Duplo 2          | 45000000544  | 1993-12-01 | dono-duplo@revalle.com.br | ativo    | Serrinha          |
-- | 26| Teste Dono Unico            | 45000000625  | 1988-06-19 | dono-unico@revalle.com.br | ativo    | Petrolina         |
--
-- 7 a 9 são exclusivos do aceite da Fase 4 (scripts/revalle/tests/acceptance-f4.test.mjs); nenhum outro teste os usa.
-- 10 é a pessoa dos cadastros de teste da Fase 7 (signupColaborador em scripts/revalle/tests/helpers.mjs): todo teste que
-- cria conta se cadastra com o CPF e a data dela.
-- 11 a 14 são exclusivos da inativação pela folha (scripts/revalle/tests/hr-inactivation.test.mjs); nenhum outro teste
-- os usa (o vínculo e-mail ↔ CPF é único por CPF).
-- 15 a 18 são exclusivos da unidade pelo código do RH (v.28, scripts/revalle/tests/units-hr-code.test.mjs): unidade em
-- código ("RV-TS") e setor com o sufixo do código ("ESTAGIO - TS"), como na base real. Nenhum outro teste os grava; o
-- 15 só aparece na conferência do contrato em Word (v.42, collaborator-contract-page.test.mjs: unidade sem revenda).
-- 19 e 20 são exclusivos dos dados da empresa no contrato em Word (v.42, collaborator-contract-page.test.mjs): o 19 tem
-- um código que só a unidade de teste ligada a ele leva a uma revenda; o 20, o código de uma revenda ("RV-AL").
--
-- 21 a 26 são exclusivos do "E-mail mudou de dono" (v.52, scripts/revalle/tests/email-owner-change.test.mjs): o 23
-- (desligado) e o par 24/25 (dois ativos com o mesmo e-mail) nunca são reconhecidos pelo e-mail; o 26 é.
--
-- Role de leitura: revsign_leitura / revsign_leitura_dev (só desenvolvimento).
-- Só enxerga a view; a tabela rh_colaboradores é negada.

CREATE TABLE rh_colaboradores (
  id              serial PRIMARY KEY,
  cpf_completo    text NOT NULL,
  nome_completo   text NOT NULL,
  nascimento      date NOT NULL,
  cargo_nome      text,
  setor_nome      text,
  unidade_nome    text,
  matricula_rh    text,
  email_corp      text,
  celular         text,
  status_rh       text NOT NULL
);

INSERT INTO rh_colaboradores
  (cpf_completo, nome_completo, nascimento, cargo_nome, setor_nome, unidade_nome, matricula_rh, email_corp, celular, status_rh)
VALUES
  ('39053344705', 'Maria Teste da Silva',    '1990-03-07', 'Analista Administrativo', 'Administrativo', 'Juazeiro',          '90001', NULL,                       NULL, 'ativo'),
  ('52871936455', 'João Exemplo Pereira',    '1985-11-20', 'Supervisor de Vendas',    'Comercial',      'Petrolina',         '90002', 'com.email@revalle.com.br', NULL, 'ativo'),
  ('74612058380', 'Ana Fictícia Souza',      '1978-01-15', 'Auxiliar de Logística',   'Logística',      'Senhor do Bonfim',  '90003', NULL,                       NULL, 'desligado'),
  ('21598467085', 'Carlos Simulado Lima',    '1995-06-30', 'Motorista',               'Entrega',        'Paulo Afonso',      '90004', NULL,                       NULL, 'afastado'),
  ('68340192787', 'Beatriz Modelo Andrade',  '1988-09-09', 'Assistente Financeiro',   'Financeiro',     'Ribeira do Pombal', '90005', NULL,                       NULL, 'ativo'),
  ('93457210888', 'Fernando Ensaio Barbosa', '1999-12-31', 'Vendedor',                'Comercial',      'Serrinha',          '90006', NULL,                       NULL, 'ativo');

-- aceite-f4:inicio
-- Colaboradores FICTÍCIOS do aceite da Fase 4. Bloco idempotente: numa base já criada, rode só este trecho
-- (comando em revalle/docs/testes.md, seção "Aceite da Fase 4").
INSERT INTO rh_colaboradores
  (cpf_completo, nome_completo, nascimento, cargo_nome, setor_nome, unidade_nome, matricula_rh, email_corp, celular, status_rh)
SELECT v.*
FROM (VALUES
  ('41000000141', 'Teste Aceite F4 1', DATE '1987-05-12', 'Gerente Administrativo', 'Diretoria',        'Alagoinhas', '90101', NULL::text, NULL::text, 'ativo'),
  ('41000000222', 'Teste Aceite F4 2', DATE '1993-08-21', 'Analista de RH',         'Recursos Humanos', 'Juazeiro',   '90102', NULL,       NULL,       'ativo'),
  ('41000000303', 'Teste Aceite F4 3', DATE '2001-11-30', 'Conferente',             'Logística',        'Petrolina',  '90103', NULL,       NULL,       'afastado')
) AS v (cpf_completo, nome_completo, nascimento, cargo_nome, setor_nome, unidade_nome, matricula_rh, email_corp, celular, status_rh)
WHERE NOT EXISTS (SELECT 1 FROM rh_colaboradores r WHERE r.cpf_completo = v.cpf_completo);
-- aceite-f4:fim

-- cadastro-f7:inicio
-- Colaboradora FICTÍCIA dos cadastros de teste da Fase 7. A tabela não tem índice único no CPF (só a chave serial),
-- então `ON CONFLICT DO NOTHING` nunca barraria a repetição: o bloco usa WHERE NOT EXISTS, como o do aceite da Fase 4.
-- Numa base já criada, rode só este trecho (comando em revalle/docs/testes.md, seção "Cadastro com CPF").
INSERT INTO rh_colaboradores
  (cpf_completo, nome_completo, nascimento, cargo_nome, setor_nome, unidade_nome, matricula_rh, email_corp, celular, status_rh)
SELECT v.*
FROM (VALUES
  ('11144477735', 'Teste Cadastro', DATE '1991-02-03', 'Analista de Cadastro', 'Recursos Humanos', 'Juazeiro', '90201', NULL::text, NULL::text, 'ativo')
) AS v (cpf_completo, nome_completo, nascimento, cargo_nome, setor_nome, unidade_nome, matricula_rh, email_corp, celular, status_rh)
WHERE NOT EXISTS (SELECT 1 FROM rh_colaboradores r WHERE r.cpf_completo = v.cpf_completo);
-- cadastro-f7:fim

-- inativacao-folha:inicio
-- Colaboradores FICTÍCIOS da inativação pela folha (v.26): três desligados (um vira admin no teste) e um ativo. Bloco idempotente: numa base já
-- criada, rode só este trecho (como os blocos acima).
INSERT INTO rh_colaboradores
  (cpf_completo, nome_completo, nascimento, cargo_nome, setor_nome, unidade_nome, matricula_rh, email_corp, celular, status_rh)
SELECT v.*
FROM (VALUES
  ('42000000169', 'Teste Folha Desligado 1', DATE '1980-04-10', 'Auxiliar Administrativo', 'Administrativo', 'Juazeiro',  '90301', NULL::text, NULL::text, 'desligado'),
  ('42000000240', 'Teste Folha Desligado 2', DATE '1982-07-22', 'Vendedor',                'Comercial',      'Petrolina', '90302', NULL,       NULL,       'demitido'),
  ('42000000320', 'Teste Folha Ativo',       DATE '1990-10-05', 'Conferente',              'Logística',      'Serrinha',  '90303', NULL,       NULL,       'ativo'),
  ('42000000401', 'Teste Folha Desligado Admin', DATE '1979-01-18', 'Analista de TI',      'TI',             'Alagoinhas', '90304', NULL,      NULL,       'desligado')
) AS v (cpf_completo, nome_completo, nascimento, cargo_nome, setor_nome, unidade_nome, matricula_rh, email_corp, celular, status_rh)
WHERE NOT EXISTS (SELECT 1 FROM rh_colaboradores r WHERE r.cpf_completo = v.cpf_completo);
-- inativacao-folha:fim

-- unidade-codigo-rh:inicio
-- Colaboradores FICTÍCIOS da unidade pelo código do RH (v.28): unidade em código e setor com o sufixo do código, como
-- na base real. Bloco idempotente: numa base já criada, rode só este trecho (o teste units-hr-code.test.mjs roda sozinho).
INSERT INTO rh_colaboradores
  (cpf_completo, nome_completo, nascimento, cargo_nome, setor_nome, unidade_nome, matricula_rh, email_corp, celular, status_rh)
SELECT v.*
FROM (VALUES
  ('43000000186', 'Teste Codigo RH 1', DATE '1994-03-14', 'Estagiário',  'ESTAGIO - TS',   'RV-TS', '90401', NULL::text, NULL::text, 'ativo'),
  ('43000000267', 'Teste Codigo RH 2', DATE '1989-07-02', 'Conferente',  'ARMAZEM - TS',   'RV-TS', '90402', NULL,       NULL,       'ativo'),
  ('43000000348', 'Teste Codigo RH 3', DATE '1996-12-19', 'Conferente',  'ARMAZEM - TS',   'RV-TS', '90403', NULL,       NULL,       'afastado'),
  ('43000000429', 'Teste Codigo RH 4', DATE '1984-05-27', 'Vendedor',    'COMERCIAL - TS', 'RV-TS', '90404', NULL,       NULL,       'desligado')
) AS v (cpf_completo, nome_completo, nascimento, cargo_nome, setor_nome, unidade_nome, matricula_rh, email_corp, celular, status_rh)
WHERE NOT EXISTS (SELECT 1 FROM rh_colaboradores r WHERE r.cpf_completo = v.cpf_completo);
-- unidade-codigo-rh:fim

-- contrato-empresa:inicio
-- Colaboradores FICTÍCIOS dos dados da empresa no contrato em Word (v.42): unidade em código, como na base real. Bloco
-- idempotente: numa base já criada, rode só este trecho (o teste collaborator-contract-page.test.mjs roda sozinho).
INSERT INTO rh_colaboradores
  (cpf_completo, nome_completo, nascimento, cargo_nome, setor_nome, unidade_nome, matricula_rh, email_corp, celular, status_rh)
SELECT v.*
FROM (VALUES
  ('44000000101', 'Teste Empresa Unidade', DATE '1992-04-16', 'Vendedor',   'COMERCIAL - TE', 'RV-TE', '90501', NULL::text, NULL::text, 'ativo'),
  ('44000000284', 'Teste Empresa Codigo',  DATE '1986-09-23', 'Conferente', 'ARMAZEM - AL',   'RV-AL', '90502', NULL,       NULL,       'ativo')
) AS v (cpf_completo, nome_completo, nascimento, cargo_nome, setor_nome, unidade_nome, matricula_rh, email_corp, celular, status_rh)
WHERE NOT EXISTS (SELECT 1 FROM rh_colaboradores r WHERE r.cpf_completo = v.cpf_completo);
-- contrato-empresa:fim

-- email-dono:inicio
-- Colaboradores FICTÍCIOS do "E-mail mudou de dono" (v.52). Bloco idempotente: numa base já criada, rode só este trecho
-- (o teste email-owner-change.test.mjs aplica sozinho).
INSERT INTO rh_colaboradores
  (cpf_completo, nome_completo, nascimento, cargo_nome, setor_nome, unidade_nome, matricula_rh, email_corp, celular, status_rh)
SELECT v.*
FROM (VALUES
  ('45000000110', 'Teste Dono Anterior',  DATE '1983-02-11', 'Vendedor',   'Comercial',      'Juazeiro',  '90601', NULL::text,                      NULL::text, 'ativo'),
  ('45000000200', 'Teste Dono Novo',      DATE '1997-08-25', 'Conferente', 'Logística',      'Petrolina', '90602', NULL,                            NULL,       'ativo'),
  ('45000000382', 'Teste Dono Desligado', DATE '1975-05-04', 'Vendedor',   'Comercial',      'Juazeiro',  '90603', 'dono-desligado@revalle.com.br', NULL,       'desligado'),
  ('45000000463', 'Teste Dono Duplo 1',   DATE '1991-10-12', 'Auxiliar',   'Administrativo', 'Serrinha',  '90604', 'dono-duplo@revalle.com.br',     NULL,       'ativo'),
  ('45000000544', 'Teste Dono Duplo 2',   DATE '1993-12-01', 'Auxiliar',   'Administrativo', 'Serrinha',  '90605', 'dono-duplo@revalle.com.br',     NULL,       'ativo'),
  ('45000000625', 'Teste Dono Unico',     DATE '1988-06-19', 'Vendedor',   'Comercial',      'Petrolina', '90606', 'dono-unico@revalle.com.br',     NULL,       'ativo')
) AS v (cpf_completo, nome_completo, nascimento, cargo_nome, setor_nome, unidade_nome, matricula_rh, email_corp, celular, status_rh)
WHERE NOT EXISTS (SELECT 1 FROM rh_colaboradores r WHERE r.cpf_completo = v.cpf_completo);
-- email-dono:fim

CREATE VIEW vw_colaboradores_assinatura AS
SELECT
  cpf_completo  AS cpf,
  nome_completo AS nome,
  nascimento    AS data_nascimento,
  cargo_nome    AS cargo,
  setor_nome    AS setor,
  unidade_nome  AS unidade,
  matricula_rh  AS matricula,
  email_corp    AS email,
  celular       AS telefone,
  status_rh     AS situacao
FROM rh_colaboradores;

REVOKE ALL ON SCHEMA public FROM PUBLIC;
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC;

CREATE ROLE revsign_leitura LOGIN PASSWORD 'revsign_leitura_dev';
REVOKE ALL ON DATABASE colaboradores FROM PUBLIC;
GRANT CONNECT ON DATABASE colaboradores TO revsign_leitura;
GRANT USAGE ON SCHEMA public TO revsign_leitura;
-- A view pertence ao superusuário e lê a tabela com os direitos dele.
GRANT SELECT ON vw_colaboradores_assinatura TO revsign_leitura;
