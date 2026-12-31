# RevSign — passo a passo do deploy no EasyPanel (homologação)

Para quem: Enzo (TI). Tudo é feito no painel do EasyPanel e no cPanel. Não precisa de SSH.

Endereço de homologação: `assinatura-hml.revalle.com.br`. A produção (`assinatura.revalle.com.br`) repete os mesmos passos depois.

Versões da imagem usadas neste guia:

- App: `ghcr.io/enzononato/revsign:v2.21.1-revalle.54`
- Backup: `ghcr.io/enzononato/revsign-backup:v2.21.1-revalle.54`

## O que você precisa ter antes

- Acesso ao EasyPanel da VPS.
- Acesso ao cPanel (Zone Editor, E-mail Accounts, FTP Accounts).
- O WSL com a pasta de segredos gerada (passo 0).
- Uma conta no GitHub com acesso ao repositório `enzononato/RevSign`.

## Passo 0 — Gerar os segredos (no WSL, uma vez)

Isto cria as senhas, o certificado de homologação e a chave do backup, tudo fora do repositório.

1. Abra o terminal do WSL.
2. Entre na pasta do repositório: `cd ~/projetos/assinaturas-revalle/documenso`
3. Rode (a pasta de saída precisa estar fora de qualquer repositório Git e vazia):
   `bash scripts/revalle/generate-hml-secrets.sh ~/projetos/assinaturas-revalle/local-hml/hml-easypanel`
4. Abra a pasta criada. Ela tem:
   - `app.env`: variáveis do site (serviço `revsign`), com alguns `<preencher>`.
   - `backup.env`: variáveis do serviço de backup (`revsign-backup`), com `<preencher>` e linhas de cópia remota comentadas (`#`).
   - `backup-age-identity.txt`: a chave PRIVADA dos backups.
   - `cert/`: o certificado `cert.p12` e a senha dele (`passphrase.txt`).
   - `LEIA-ME.txt`: resumo do que cada arquivo é.
5. Guarde `backup-age-identity.txt` e `cert/` no cofre de senhas. Eles não vão para a VPS.

## Passo 1 — Tornar os pacotes do GHCR públicos (uma vez)

Por quê: o EasyPanel baixa a imagem sem senha. Se o pacote for privado, o download falha.

Faça para cada um dos dois pacotes (`revsign` e `revsign-backup`):

1. Entre no GitHub e abra o perfil `enzononato`.
2. Clique em **Packages**.
3. Clique no pacote (`revsign`).
4. Clique em **Package settings** (barra lateral).
5. Role até **Danger Zone** e clique em **Change visibility**.
6. Escolha **Public**, digite o nome do pacote para confirmar e clique em confirmar.
7. Repita para `revsign-backup`.

## Passo 2 — Criar o banco de dados

Escolha UMA das opções. A recomendada é a A.

### Opção A (recomendada): novo serviço Postgres 17 só para o RevSign

Por quê: é o mais simples e deixa o RevSign totalmente isolado da base de colaboradores.

1. No EasyPanel, abra (ou crie) o projeto do RevSign, por exemplo `revsign`.
2. Clique em **+ Service**.
3. Clique em **Postgres**.
4. No campo **Service Name**, escreva `revsign-db`.
5. No campo **Image**, escreva `postgres:17`.
6. No campo **Password**, cole uma senha forte (gere com `openssl rand -hex 32` no WSL). Guarde no cofre.
7. Confira os campos de usuário e banco: use usuário `revsign` e banco `revsign` (se o painel não deixar mudar, use os que ele mostrar e ajuste a URL do passo 4).
8. Clique em **Create** e espere o serviço ficar verde.
9. Abra o serviço `revsign-db`. Na aba **Overview** (ou **Credentials**), procure **Internal Connection URL**. Copie. Ela tem este formato:
   `postgres://revsign:SENHA@revsign_revsign-db:5432/revsign`
   O pedaço `revsign_revsign-db` é `<projeto>_<serviço>`: é o nome interno, que só funciona de dentro da VPS.

### Opção B: usar o Postgres que já existe

Só use se não puder criar outro serviço. O RevSign deve ter banco e usuário PRÓPRIOS. Nunca use o banco da base de colaboradores.

1. Abra um terminal SQL no Postgres existente (pelo próprio EasyPanel, se ele oferecer; ou outro cliente SQL ligado ao servidor), logado como administrador.
2. Rode (troque `SENHA-FORTE` por uma senha gerada):

```sql
CREATE USER revsign WITH PASSWORD 'SENHA-FORTE';
CREATE DATABASE revsign OWNER revsign;
REVOKE ALL ON DATABASE revsign FROM PUBLIC;
```

3. A URL fica: `postgres://revsign:SENHA-FORTE@<projeto>_<servico-postgres>:5432/revsign`

## Passo 3 — DNS no cPanel

Por quê: o navegador precisa achar o endereço `assinatura-hml.revalle.com.br`.

1. Descubra o IP da VPS no painel da Hostinger (ou no EasyPanel).
2. No cPanel, abra **Zone Editor**.
3. Na linha do domínio `revalle.com.br`, clique em **Manage**.
4. Clique em **Add Record**.
5. **Type**: `A`.
6. **Name**: `assinatura-hml` (o cPanel completa com o domínio).
7. **Address/Record**: o IP da VPS.
8. Clique em **Add Record**.
9. Espere a propagação (de minutos a algumas horas). Teste em https://dnschecker.org digitando `assinatura-hml.revalle.com.br`.

## Passo 4 — Criar o serviço App (RevSign)

1. No projeto, clique em **+ Service** e depois **App**.
2. Em **Service Name**, escreva `revsign`.
3. Clique em **Create**.
4. Na aba **Source**, escolha **Docker Image**.
5. No campo **Image**, escreva `ghcr.io/enzononato/revsign:v2.21.1-revalle.46`.
6. Clique em **Save**.
7. Abra a aba **Environment** (veja o passo 5 antes de salvar).

## Passo 5 — Colocar as variáveis de ambiente (App)

1. Abra `app.env` (do passo 0) no bloco de notas. As variáveis do backup estão em outro arquivo (`backup.env`, passo 7).
2. Troque cada `<preencher>` restante pelo valor real (tabela abaixo, "valor na homologação").
   - `NEXT_PRIVATE_DATABASE_URL` e `NEXT_PRIVATE_DIRECT_DATABASE_URL`: cole a **Internal Connection URL** do passo 2, as duas iguais.
   - `NEXT_PRIVATE_SMTP_*`: veja a seção "SMTP do cPanel" abaixo.
   - `COLABORADORES_DATABASE_URL`: a URL da base de colaboradores (ver `verificacao.md`). Enquanto a base real não existe, troque a linha `NEXT_PRIVATE_REVALLE_IDENTITY_CHECK=required` por `disabled` (só homologação) e apague a linha da URL.
3. No EasyPanel, abra o serviço `revsign` e clique na aba **Environment**.
4. Cole TODO o conteúdo do arquivo na caixa de texto (uma variável por linha, no formato `NOME=valor`, sem aspas).
5. Clique em **Save**.
6. Conferência rápida: o `app.env` não pode ter nenhuma linha com `<preencher>`. Se ainda tiver, o App não sobe direito.
7. Guarde uma cópia do arquivo preenchido no cofre de senhas e apague a cópia solta do computador.

### SMTP do cPanel

Por quê: é o e-mail que envia os convites de assinatura.

1. No cPanel, abra **E-mail Accounts**. Confirme que existe `assinaturas@revalle.com.br` (crie se não existir) e anote a senha.
2. Preencha as variáveis:
   - `NEXT_PRIVATE_SMTP_HOST`: normalmente `mail.revalle.com.br`. Se não conectar, abra **E-mail Accounts → Connect Devices** na conta e use o servidor que o cPanel mostrar.
   - `NEXT_PRIVATE_SMTP_PORT` e `NEXT_PRIVATE_SMTP_SECURE`: use um destes pares:
     - `465` com `true` (recomendado);
     - `587` com `false`.
   - `NEXT_PRIVATE_SMTP_USERNAME`: o e-mail completo, `assinaturas@revalle.com.br`.
   - `NEXT_PRIVATE_SMTP_PASSWORD`: a senha dessa conta de e-mail.
   - `NEXT_PRIVATE_SMTP_FROM_ADDRESS`: `assinaturas@revalle.com.br`.
3. Para os e-mails não caírem no spam: no cPanel, abra **Email Deliverability**, localize `revalle.com.br` e, se aparecer problema em SPF ou DKIM, clique em **Repair** / **Install the suggested record**.

## Passo 6 — Domínio e HTTPS (App)

1. No serviço `revsign`, abra a aba **Domains**.
2. Clique em **Add Domain** (ou **+ Domain**).
3. No campo **Host**, escreva `assinatura-hml.revalle.com.br`.
4. No campo **Port** (porta do app), escreva `3000`.
5. Deixe **HTTPS** ligado (certificado Let's Encrypt automático).
6. Clique em **Save**. Só funciona depois que o DNS do passo 3 propagou.
7. Clique em **Deploy** (botão verde no topo do serviço) e espere o status ficar verde. Na primeira subida o app cria as tabelas sozinho (pode levar 1 a 2 minutos).

## Passo 7 — Serviço de backup

Por quê: copia o banco todo dia, cifrado, para fora da VPS. Detalhes em `backup.md`; crie antes a conta FTP lá descrita (ou deixe `BACKUP_REMOTE_TYPE=none` por enquanto e volte depois). Com `none`, cada backup mostra no log `AVISO: cópia remota desativada` e grava `"remote":"disabled"` e `"warning"` no `last-run.json`, porque os backups ficam só na VPS e não protegem contra a perda do servidor.

1. No projeto, clique em **+ Service** e depois **App**. Nome: `revsign-backup`.
2. Aba **Source** → **Docker Image** → `ghcr.io/enzononato/revsign-backup:v2.21.1-revalle.46` → **Save**.
3. Abra `backup.env` (do passo 0) no bloco de notas e:
   - Troque `BACKUP_DATABASE_URL=<preencher>` pela mesma Internal Connection URL do passo 2.
   - Para a cópia fora da VPS (recomendada), tire o `#` do começo das linhas `BACKUP_REMOTE_*` do exemplo FTPS e preencha host, usuário e senha da conta FTP (veja `backup.md`). Atenção à pasta: se a conta FTP está presa na pasta `revsign-backups`, use `BACKUP_REMOTE_PATH=/`; se vê a pasta pessoal inteira, mantenha `revsign-backups` (senão cria `revsign-backups/revsign-backups`). Deixe `BACKUP_REMOTE_KNOWN_HOSTS_FILE` comentada (só se usa em SFTP).
   - Nenhuma linha SEM `#` pode ficar com `<preencher>`.
4. Aba **Environment** do serviço `revsign-backup`: cole o conteúdo de `backup.env`.
   Clique em **Save**. (`BACKUP_RUN_ON_START` é opcional; veja a tabela.)
5. Aba **Mounts** → **Add Mount** → tipo **Volume**:
   - **Name**: `revsign-backups`
   - **Mount Path**: `/backups`
   - Clique em **Save**. Por quê: a cópia local e o arquivo `last-run.json` ficam guardados mesmo se o serviço reiniciar.
6. Não crie domínio para este serviço (ele não tem site).
7. Clique em **Deploy**.
   Se o log do `revsign-backup` mostrar `ERRO: a pasta /backups não permite gravação`, o mount não é um Volume (ou a permissão está errada): refaça o item 5 com tipo **Volume**.
8. Para testar já, coloque `BACKUP_RUN_ON_START=true`, salve e reinicie. Abra a aba **Logs** e procure `backup concluido`. Depois volte para `false` (ou apague a linha).

## Passo 8 — Criar a conta do administrador

1. Abra `https://assinatura-hml.revalle.com.br` no navegador.
2. Clique em **Criar conta** (Sign up).
3. Preencha com o e-mail `projetos.ti@revalle.com.br`, um nome e uma senha forte. Os campos de CPF e data de nascimento continuam na tela: com o e-mail de `NEXT_PRIVATE_REVALLE_ADMIN_EMAIL`, deixe os dois em branco (essa conta pode não estar na base de colaboradores e o servidor não os exige). Qualquer outro e-mail precisa de CPF e data de nascimento que conferem com a base (ver `verificacao.md`, "Cadastro: só colaborador cria conta").
4. Abra sua caixa de e-mail e clique no link de confirmação.
5. No EasyPanel, abra o serviço `revsign` e clique em **Restart**.
6. Por quê: ao subir, o RevSign promove a ADMIN a conta cujo e-mail é o de `NEXT_PRIVATE_REVALLE_ADMIN_EMAIL`. Isso só acontece na subida. Só contas com o e-mail já confirmado são promovidas; se o log mostrar `conta admin ainda não confirmada`, confirme o e-mail e reinicie. Na mesma subida, ele também ajusta o plano gratuito (usuários, times e documentos ilimitados, sem marca "Powered by"). Isso se repete a CADA reinício: edições manuais nesse plano em Admin → Claims são desfeitas na próxima subida.
   Se um dia trocar `NEXT_PRIVATE_REVALLE_ADMIN_EMAIL`, a conta antiga continua ADMIN; remova o papel dela em Admin → Users.
7. Entre de novo no site e abra `/admin` (`https://assinatura-hml.revalle.com.br/admin`). Se o painel abrir, deu certo.

## Passo 9 — Checagens

1. Abra `https://assinatura-hml.revalle.com.br/api/health`.
   - Esperado: um texto com `"status":"ok"`, `"database":{"status":"ok"}` e `"certificate":{"status":"ok"}`.
   - `warning` no certificado: o certificado não foi lido. Confira as duas variáveis do certificado.
   - `error`: o banco não responde. Confira a `NEXT_PRIVATE_DATABASE_URL`.
2. Abra `https://assinatura-hml.revalle.com.br/api/certificate-status`.
   - Esperado: `"isAvailable":true`.
3. Com o celular no 4G (Wi-Fi desligado), abra o link de um documento de teste e assine. Depois, no site, abra o documento → **Logs** (log de auditoria) e olhe o IP da assinatura.
   - Esperado: o IP público do celular (confira em https://meuip.com.br no mesmo celular).
   - Se aparecer um IP interno (começa com `10.`, `172.` ou `192.168.`), o proxy do EasyPanel não está repassando o IP real. Avise o desenvolvedor.

## Backup antes de atualizar

Faça sempre antes de trocar a versão (as migrações rodam sozinhas na subida e não há volta automática):

1. No EasyPanel, abra o serviço `revsign-backup` → aba **Console** (terminal do container).
2. Rode: `/usr/local/bin/backup.sh`
3. Espere a última linha `backup concluido` (leva de segundos a poucos minutos). Se aparecer `ERRO: ...`, PARE e não atualize: veja "Se der erro" em `backup.md`.
4. Confira: `cat /backups/last-run.json` deve mostrar `"status":"ok"` e o nome do arquivo novo (`revsign-AAAAMMDD-HHMMSS.dump.age`). Com cópia remota ligada, o mesmo arquivo aparece na pasta `revsign-backups` do cPanel (**File Manager**).
5. Só então siga para a atualização.

## Antes de atualizar para esta versão (Fase 3)

Faça estas duas conferências antes de trocar a imagem de uma instalação que já está em uso. Numa instalação nova (sem dados) não há nada a conferir na primeira.

1. **CPF repetido nos vínculos.** A migração `20261029130000_revalle_link_cpf_unique` torna o CPF único na tabela `RevalleEmailLink`. Se houver CPF repetido, ela falha e o app não sobe. Antes de atualizar:
   1. No EasyPanel, abra o serviço do Postgres do RevSign (`revsign-db`) → **Console** e rode `psql -U <usuario> -d <banco>` (usuário e banco da Internal Connection URL; no passo 2 sugerimos `revsign` e `revsign`).
   2. Rode: `SELECT cpf, count(*) FROM "RevalleEmailLink" GROUP BY cpf HAVING count(*) > 1;`
   3. O resultado precisa ser VAZIO. Se aparecer alguma linha, avise o desenvolvedor antes de atualizar. Numa instalação nova a tabela ainda não existe (ou está vazia); não há o que conferir.
2. **IP real no proxy.** O IP que vai para o log de auditoria e para os limites de tentativas vem do cabeçalho `X-Forwarded-For`, preenchido pelo proxy do EasyPanel (Traefik). O proxy precisa SOBRESCREVER o valor que o cliente manda (é o comportamento padrão). Para conferir:
   1. Com o celular no 4G (Wi-Fi desligado), abra o link de um documento de teste e assine (aceite o termo e conclua com o código por e-mail).
   2. No site, abra o documento → **Logs** e olhe o IP dos eventos do termo e do código.
   3. Esperado: o IP público do celular (confira em https://meuip.com.br no mesmo celular).
   4. Se aparecer um IP interno (`10.`, `172.` ou `192.168.`) ou um IP que não é do celular, avise o desenvolvedor: o proxy não está repassando o IP real, e os limites e a auditoria perdem o valor.
   5. **Teste do cabeçalho falso.** Confirme que o proxy não aceita um `X-Forwarded-For` mandado pelo cliente. Num terminal (de qualquer computador), com o link de um documento de teste ainda NÃO assinado (o `<token>` é a parte final do link `/sign/<token>`):
      ```
      curl -s -X POST 'https://assinatura-hml.revalle.com.br/api/trpc/document.accessAuth.request2FAEmail' \
        -H 'Origin: https://assinatura-hml.revalle.com.br' -H 'Content-Type: application/json' \
        -H 'X-Forwarded-For: 1.2.3.4' -d '{"json":{"token":"<token>"}}'
      ```
      Depois, no site, abra o documento → **Logs** e olhe o evento mais recente de pedido de código.
      - Esperado: o IP público do computador que rodou o `curl` (confira em https://meuip.com.br), **nunca** `1.2.3.4`.
      - Se aparecer `1.2.3.4`, PARE e avise o desenvolvedor: qualquer pessoa escolheria o IP gravado na auditoria e fugiria dos limites por IP. O proxy precisa sobrescrever o `X-Forwarded-For`.

Depois de atualizar, preencha as variáveis novas (`COLABORADORES_DATABASE_URL` e, se for o caso, `NEXT_PRIVATE_REVALLE_IDENTITY_CHECK`) conforme `verificacao.md`. O `app.env` gerado pelo script do passo 0 já traz as duas linhas: `NEXT_PRIVATE_REVALLE_IDENTITY_CHECK=required` e `COLABORADORES_DATABASE_URL=<preencher>`. Em instalações já existentes, acrescente-as na aba **Environment**.

## Antes de atualizar para esta versão (Fase 4)

Vale para quem atualiza uma instalação que já está em uso, vinda da Fase 3. Numa instalação nova não há nada a conferir no item 1.

1. **Termine os documentos em andamento.** Antes de trocar a imagem, conclua (ou cancele) os documentos que ainda esperam assinatura. Quem assinou na versão anterior não tem prova congelada, e isso não se corrige depois:
   - no PDF final, essas pessoas não ganham carimbo, e o bloco delas no certificado fica igual ao do Documenso original;
   - o `/verificar`, aberto pelo código de quem assinou depois, lista só quem tem prova; quem assinou antes não aparece;
   - o certificado da primeira selagem sai sem a linha `SHA-256 do original` (ela só aparece numa reselagem).
   Se não der para terminar algum, ele continua válido; só a prova fica parcial.
2. **Backup antes** (seção "Backup antes de atualizar"). As migrações abaixo rodam sozinhas na subida e só ACRESCENTAM tabelas e colunas; nenhuma apaga dados:
   - `20261030100000_revalle_document_hashes` (SHA-256 do original e do PDF selado);
   - `20261030120000_revalle_signature_proof` (prova congelada de cada pessoa);
   - `20261030130000_revalle_signature_kind` (tipo da assinatura visual, preenchido a partir da prova);
   - `20261030140000_revalle_sealed_hashes` (histórico das versões seladas: a reselagem acrescenta uma versão e as cópias antigas continuam conferindo no `/verificar`).
3. **Variáveis novas.** Nenhuma precisa ser definida; os padrões valem. Ver a tabela abaixo:
   - `NEXT_PRIVATE_REVALLE_ICP_SEAL`: a selagem ICP-Brasil (política AD-RB e DocMDP) fica **ligada por padrão** a partir desta versão (`certificado.md`);
   - `NEXT_PRIVATE_REVALLE_ICP_PDF_DICT` e `NEXT_PRIVATE_REVALLE_ICP_POLICY_HASH`: só se o validar.iti.gov.br reclamar;
   - `NEXT_PRIVATE_REVALLE_GEOIP_DB_PATH`: caminho da base de geolocalização por IP; só para usar outro arquivo.
4. **Base de geolocalização por IP (DB-IP).** A base vem DENTRO da imagem, baixada do db-ip.com no build. O workflow de publicação falha se o download não deu certo (rode-o de novo mais tarde), então uma imagem publicada sempre tem a base. A base fica congelada até a próxima imagem. Depois de atualizar:
   1. No EasyPanel, abra o serviço `revsign` → **Logs** e procure, logo depois da subida, a linha `base de geolocalização por IP carregada` com a data da base (`buildDate`).
   2. Se aparecer `geolocalização por IP indisponível`, a base está ausente ou vazia: as assinaturas funcionam, mas o certificado mostra `não identificada` em "Localização aproximada (IP)". Avise o desenvolvedor.
   3. (Opcional) Teste direto, no **Console** do serviço `revsign`: `cd /app && node -e "require('maxmind').open('/app/geoip/dbip-city-lite.mmdb').then((r) => console.log(r.get('8.8.8.8')?.country?.iso_code, r.metadata.buildEpoch))"`. Esperado: `US` e a data da base.
5. **Selagem.** Assine um documento de teste e confira o PDF final como em `certificado.md` (painel de assinaturas do leitor de PDF ou `scripts/revalle/inspect-pdf-signature.sh`).

## Antes de atualizar (Fase 2)

Vale para quem atualiza uma instalação que já está em uso, vinda da Fase 4 (marca RevSign e interface em pt-BR). Numa instalação nova o `app.env` do passo 0 já sai certo e não há contas antigas: nada a fazer.

1. **Variáveis no EasyPanel.** Os padrões novos só valem quando a variável NÃO está definida. Numa instalação antiga, abra o serviço `revsign` → **Environment** e confira (ver a tabela abaixo):
   - `NEXT_PRIVATE_SMTP_FROM_NAME=RevSign`: o valor antigo (`Revalle Assinaturas`) continua mandando e os e-mails saem com o nome antigo. Troque para `RevSign`;
   - `NEXT_PRIVATE_SIGNING_REASON=Selado pelo RevSign da Revalle`: troque se estiver com o valor antigo `Selado pelo RevSign (Revalle)` (os parênteses saíam com barras no PDF), ou apague a linha para usar o padrão;
   - `NEXT_PUBLIC_SUPPORT_EMAIL=projetos.ti@revalle.com.br`: e-mail de suporte das telas e dos e-mails (redefinir senha, conta criada pelo admin). Acrescente, ou ponha o e-mail que a TI quer receber.
   Salve e faça o **Deploy** com a imagem nova.
2. **(Opcional) Nome da organização e da equipe pessoais em pt-BR.** Contas novas já nascem com "Organização pessoal" e "Equipe pessoal". As contas antigas continuam com "Personal Organisation" / "Personal Team" no menu até alguém renomear. Para renomear todas de uma vez, faça o backup antes (seção "Backup antes de atualizar") e, no EasyPanel, abra o serviço do Postgres do RevSign (`revsign-db`) → **Console**, rode `psql -U <usuario> -d <banco>` (como na Fase 3) e cole:
   ```sql
   SET client_encoding = 'UTF8';
   BEGIN;
   UPDATE "Organisation" SET name = 'Organização pessoal' WHERE name = 'Personal Organisation';
   UPDATE "Team" SET name = 'Equipe pessoal' WHERE name = 'Personal Team';
   SELECT name, count(*) FROM "Organisation" WHERE name IN ('Personal Organisation', 'Organização pessoal') GROUP BY name;
   SELECT name, count(*) FROM "Team" WHERE name IN ('Personal Team', 'Equipe pessoal') GROUP BY name;
   ```
   - Só muda as linhas com exatamente o nome antigo; organização ou equipe que alguém renomeou fica como está. Pode rodar de novo: a segunda vez muda 0 linhas.
   - Confira os dois `UPDATE n` e as duas contagens: nenhuma linha com o nome antigo e os acentos certos (`Organização`, sem `?` ou `Ã§`).
   - Tudo certo: digite `COMMIT;`. Algo estranho: digite `ROLLBACK;` (nada muda) e avise o desenvolvedor.
3. **Verificação em duas etapas (2FA) e chave de acesso (passkey).** O nome no aplicativo autenticador e no gerenciador de senhas passou de "Documenso" para "RevSign" só para o que for cadastrado a partir desta versão. Quem já tinha 2FA ou passkey continua vendo "Documenso" no celular, e os códigos continuam valendo normalmente. Para ver "RevSign", basta desativar e cadastrar de novo (ou renomear a entrada no próprio aplicativo).
4. **Links públicos de compartilhamento.** O RevSign não cria mais link público de compartilhamento (`/share/<código>`, o "Compartilhar" do Documenso), e os links criados antes desta versão param de funcionar. O link do QR do certificado (`/share/qr_…`) continua valendo.

## Antes de atualizar (Fase 5)

Vale para quem atualiza uma instalação que já está em uso. A Fase 5 traz a nota fiscal com conta contábil sugerida; o guia completo (lista de contas, prompt, o que o remetente vê, planilha) está em `notas-fiscais.md`.

1. **Backup antes.** No EasyPanel, serviço `revsign-backup` → **Console**, rode `/usr/local/bin/backup.sh` e espere `backup concluido`; depois `cat /backups/last-run.json` tem de mostrar `"status":"ok"` (passo a passo: seção "Backup antes de atualizar"). As migrações abaixo rodam sozinhas na subida e só ACRESCENTAM tabelas e colunas; nenhuma apaga dados:
   - `20261031100000_revalle_invoice` (plano de contas, configurações, classificação de cada documento e cache da sugestão);
   - `20261031110000_revalle_invoice_flag_audit` (quem marcou "é / não é nota fiscal" e quando).
2. **Variáveis novas** (serviço `revsign` → **Environment**; ver a tabela abaixo). Nenhuma é obrigatória:
   - `GEMINI_API_KEY`: a chave do Google AI Studio. Sem ela, a nota fiscal é detectada e a conta é escolhida à mão, sem sugestão;
   - `NEXT_PRIVATE_REVALLE_GEMINI_MODEL`: só para trocar o modelo (padrão `gemini-3.6-flash`);
   - `NEXT_PRIVATE_REVALLE_INVOICE_AI=disabled`: só para desligar a sugestão sem apagar a chave.
   **Nunca** defina `NEXT_PRIVATE_REVALLE_GEMINI_BASE_URL` (é só dos testes).
3. **Logo depois de atualizar, importe a lista de contas.** Enquanto a lista estiver vazia, nenhuma nota fiscal pode ser enviada (o bloco diz "Nenhuma conta contábil cadastrada. Fale com o administrador."). No site, com a conta de administrador: **Admin → Contas contábeis** → envie o CSV (`notas-fiscais.md`, seção 1) → **Aplicar**.
4. **Prompt.** Na mesma tela, escreva o prompt (as regras da empresa para escolher a conta) e clique em **Salvar**.
5. **Conferência.** Na tela de admin, a linha de estado deve dizer "Gemini configurado (modelo …)". Envie uma nota fiscal de teste: o diálogo de envio mostra o bloco "Nota fiscal · Conta contábil" com a sugestão; depois de enviada, ela aparece no menu **Notas fiscais**.
6. **Avise os remetentes** de que notas fiscais enviadas pela API ou por modelo precisam ser terminadas na tela (seção abaixo).
7. **NFs enviadas antes desta atualização não têm classificação.** Elas não aparecem no menu **Notas fiscais** nem na planilha. Se precisar de uma delas no fluxo, o dono (ou o admin) abre a página do documento e clica em "É uma nota fiscal? **Marcar como nota fiscal**" e escolhe a conta.

## Antes de atualizar (Fase 6)

Vale para quem atualiza uma instalação que já está em uso. A Fase 6 faz toda nota fiscal passar pelo **Financeiro**: alguém do Financeiro aprova a conta (só então a NF é concluída) ou troca a conta com o motivo, o que cria uma nova versão que todos assinam de novo. O guia completo está em `notas-fiscais.md`, seção 9.

1. **Backup antes** (seção "Backup antes de atualizar"). As migrações abaixo rodam sozinhas na subida e só ACRESCENTAM tabelas, colunas e um tipo; nenhuma apaga dados:
   - `20261101100000_revalle_finance` (quem é do Financeiro, a situação de cada NF no Financeiro e as versões). Ela marca como **antiga** (`LEGACY`) toda NF que já existe;
   - `20261101103000_revalle_finance_account_request` (quando saiu o aviso "aguardando o Financeiro");
   - `20261101110000_revalle_finance_approval_request` (quando saiu o pedido de aprovação; a coluna foi apagada na Fase 7);
   - `20261101120000_revalle_proof_invoice_account` (a conta vista por quem assinou, na prova de cada assinatura);
   - `20261101130000_revalle_finance_approved_name` (o nome da conta no momento da aprovação, para o certificado).
   - `20261101140000_revalle_finance_approved_by_name` (o nome de quem aprovou, no momento da aprovação, para o certificado);
   - `20261101141000_revalle_gate_invoice_account_shown` (a conta que a página de assinatura mostrou a cada pessoa: a prova só registra a conta que ela viu).
2. **Logo depois de atualizar, marque quem é do Financeiro.** Com a versão nova no ar, toda NF enviada espera a aprovação de quem é do Financeiro: sem ninguém marcado, as NFs ficam esperando. A tela **Admin → Perfis** (na Fase 6 ela se chamava **Admin → Financeiro**) mostra um alerta com quantas NFs já foram assinadas por todos e esperam a aprovação. Como a tela só existe na versão nova, o caminho é: atualizar, entrar com a conta de administrador, abrir **Admin → Perfis**, buscar cada pessoa e ligar **Financeiro**. Faça isso logo depois da subida, antes de os remetentes voltarem a enviar notas. Uma NF assinada por todos enquanto ninguém estava marcado não se perde: ela espera em **Notas fiscais** até alguém do Financeiro aprovar.
3. **NFs já enviadas continuam como antes.** Toda NF que existia na atualização fica como **antiga** (`LEGACY`): as pendentes concluem sem aprovação, e as concluídas não mudam. Só as NFs **enviadas depois** da atualização passam pelo Financeiro. Um **rascunho** de NF que já existia passa pelo Financeiro quando for enviado.
4. **Avise os remetentes**: depois do envio, quem troca a conta é o Financeiro.
5. **Pela API**: as ações do Financeiro (`revalle.finance.approve`, `changeAccount`, `resendVersion`) são só da sessão de quem é do Financeiro; quem não é recebe **403**.
6. **Conferência.** Envie uma NF de teste com uma conta e assine: ela fica pendente e aparece em **Notas fiscais**, no filtro **Aguardando o Financeiro**. Abra a página da NF e clique em **Aprovar conta**: o documento é concluído. O certificado traz "Conta contábil: … · aprovada pelo Financeiro (…) em …".

## Antes de atualizar (Fase 7)

Vale para quem atualiza uma instalação que já está em uso. A Fase 7 tira a opção **Deixar para o Financeiro**: o remetente usa a sugestão da IA ou escolhe na lista, e nenhuma nota fiscal sai sem conta. Ela também tira os e-mails de fluxo da nota fiscal: o PDF para a contabilidade e o pedido de aprovação ao Financeiro.

**Em resumo, nesta ordem:** faça o backup; confira a base de colaboradores (item 8); atualize; marque quem é do Financeiro e da Contabilidade em **Admin → Perfis** (item 6); importe a lista de contas **antes de liberar para os remetentes** (item 3); avise que o **E-mail da contabilidade** deixou de existir (item 4). Os detalhes vêm abaixo.

1. **Backup antes** (seção "Backup antes de atualizar"). Duas migrações rodam sozinhas na subida e **apagam dados**:
   - `20261104100000_revalle_remove_defer`: a escolha "deixar" (quem fez e quando), o estado `AWAITING_ACCOUNT` do tipo `RevalleFinanceStatus` e as colunas `choiceDefer` e `accountRequestedAt`. Também apaga **os dados de aprovação** (quem aprovou, quando, o nome da conta e o nome de quem aprovou) dos rascunhos aprovados que voltam ao remetente (item 2): quando ele enviar de novo, a NF passa pelo Financeiro como uma nova. Linhas `LEGACY` ficam como estão;
   - `20261104110000_revalle_remove_workflow_emails`: o **E-mail da contabilidade** configurado (`accountingEmail`) e as marcas de envio de cada NF (`accountingEmailSentAt`, `approvalRequestedAt`).

   As migrações `20261104120000_revalle_cost_center` (o centro de custo de cada NF: código, quem escolheu e quando) e `20261104130000_revalle_cost_center_proof` (o centro que a página de assinatura mostrou e o centro congelado na prova de cada assinatura) só acrescentam colunas: nada se perde, e toda NF que já existe fica sem centro.
2. **Rascunhos retidos voltam para o remetente.** Uma NF que estava retida esperando o Financeiro vira um rascunho comum, sem conta: o remetente escolhe a conta e envia. Um rascunho aprovado que não é nova versão de uma troca (envio do Financeiro que ficou no meio) também volta ao remetente, com a conta que tem.
3. **Avise os remetentes** e importe a lista de contas **antes de liberar**: com a lista vazia, nenhuma NF pode ser enviada. Cada NF agora também precisa de um centro de custo (101 Puxada, 201 Armazém, 301 Administrativo, 401 Vendas ou 501 Entrega), escolhido no envio.
4. **Avise a contabilidade e o Financeiro de que não chega mais e-mail da nota.** O campo **E-mail da contabilidade** deixou de existir. A contabilidade deixa de receber o PDF assinado e o Financeiro deixa de receber "Nota fiscal aguardando aprovação do Financeiro". As notas ficam em **Notas fiscais**: o menu mostra um contador de notas esperando (no computador e no celular), e a página abre na fila de cada perfil (o Financeiro, em **Aguardando o Financeiro**; só a Contabilidade, em **Aguardando a Contabilidade**). Continuam os e-mails de convite, código, lembretes, senha, confirmação de conta, documento concluído para quem assina e o aviso da troca de conta. Três tarefas internas deixaram de existir (`send.revalle.invoice.accounting.email`, `send.revalle.finance.awaiting.email` e `send.revalle.finance.approval.email`): se alguma estava na fila na hora da subida, ela falha no log com **404** (`Job not found`) e não envia nada. É esperado, não precisa de ação.
5. **Pela API**: `revalle.invoice.adminUpdateSettings` recebe só `{ prompt }` (a chave `accountingEmail` é ignorada) e `adminGetSettings` não devolve mais o e-mail da contabilidade. `revalle.invoice.setChoice` recusa `{ defer: true }` com **400**; o **409** `INVOICE_HELD_FOR_FINANCE` deixou de existir; `revalle.finance.defineAccount` deu lugar a `revalle.finance.resendVersion`, que só reenvia uma nova versão cujo envio falhou (de uma troca de conta ou de uma correção do centro; ver o item 7).
6. **Perfil Contabilidade.** A migração `20261104140000_revalle_accounting_member` só cria a tabela `RevalleAccountingMember` (quem é da Contabilidade): nada se perde. Logo depois de atualizar, abra **Admin → Perfis** e ligue **Contabilidade** em cada pessoa da contabilidade; a tela substitui **Admin → Financeiro**, e o endereço antigo `/admin/revalle-financeiro` continua valendo e leva para `/admin/revalle-perfis`. Sem ninguém marcado e com nota esperando a validação, a tela mostra um aviso. **Toda NF que já existe, inclusive a `LEGACY` já concluída, ainda não foi validada:** ela entra na fila **Aguardando a Contabilidade** e no contador, mesmo as sem centro de custo. O contador da Contabilidade começa com todas as notas antigas; avise a equipe, que valida (ou define o centro) de cada uma. A mesma pessoa pode ter os dois perfis, e a marca vale na hora (desligar tira o acesso na hora). A Contabilidade vê todas as notas fiscais (lista, página da NF, PDF e planilha) como o Financeiro, mas não aprova nem troca a conta. Pela API: `revalle.accounting.me` (sessão) e `revalle.accounting.adminSetMember({ userId, isMember })` (só administrador: sem sessão **401**, usuário comum **403**); `revalle.finance.adminListUsers` devolve `isFinanceMember` e `isAccountingMember` por pessoa (antes só `isFinance`), `accountingMemberCount` e `accountingPendingCount` (notas esperando a Contabilidade). `revalle.invoice.pendingCounts` (sessão) devolve `{ finance, accounting }` para o contador do menu.
7. **Validação e correção do centro de custo.** A migração `20261104150000_revalle_cost_center_validation` só acrescenta colunas (`costCenterValidatedAt`, `costCenterValidatedById`, `costCenterValidatedByName`, `supersedeKind`) e o tipo `RevalleSupersedeKind`: nada se perde, e as versões já substituídas ficam marcadas como troca de conta. Quem é da Contabilidade passa a ver o cartão **Contabilidade** na página da NF. Pela API: `revalle.accounting.validate`, `changeCostCenter`, `defineCostCenter` e `get` são só da sessão de quem é do perfil (o admin não marcado recebe **403**); `revalle.finance.resendVersion` passa a aceitar também a Contabilidade; a mensagem do link antigo vira "Este documento foi substituído por uma nova versão.", e o erro de motivo, "Escreva o motivo (de 10 a 500 caracteres).".
8. **Cadastro só para colaborador.** A migração `20261104160000_revalle_signup_identity` só cria a tabela `RevalleSignupIdentity` (o CPF do cadastro, de lado, até a pessoa confirmar o e-mail): nada se perde. Depois de atualizar, **Criar conta** passa a pedir CPF e data de nascimento, conferidos na base de colaboradores; sem a base no ar, o cadastro não passa (`Não foi possível conferir seus dados agora...`). **`COLABORADORES_DATABASE_URL`, que antes só valia para a assinatura, agora também vale para o cadastro:** confira antes que está certa. Sem a base (homologação), defina `NEXT_PRIVATE_REVALLE_IDENTITY_CHECK=disabled`, que esconde os campos; senão, ninguém consegue criar conta. A conta de `NEXT_PRIVATE_REVALLE_ADMIN_EMAIL` e os e-mails que já têm vínculo ou estão na base se cadastram sem CPF. Contas que já existem não mudam. Pela API, o cadastro (`POST /api/auth/email-password/signup`) aceita `revalleCpf` e `revalleBirthDate` (dd/mm/aaaa) e devolve **400** com `SIGNUP_IDENTITY_REQUIRED`, `SIGNUP_IDENTITY_INVALID` ou `SIGNUP_IDENTITY_CONFLICT`, ou **503** com `SIGNUP_IDENTITY_UNAVAILABLE`. O cadastro também tem um limite por CPF, 10 conferências a cada 24 horas (`revalle.signup-identity`, ajustável em `NEXT_PRIVATE_REVALLE_RATE_LIMITS`): passou disso, `SIGNUP_IDENTITY_LIMITED` (**429**). Confira que o login por Google, Microsoft e OIDC continua desligado (tabela de variáveis). Detalhes em `verificacao.md`, "Cadastro: só colaborador cria conta".
9. **Tela mais simples.** Saem de vista a IA do Documenso, marca, e-mail e preferências de documento nas configurações, certificado e log de auditoria nas configurações, perfil público, link direto de modelo, modelos e envio em lote (a API de modelos continua), o papel Assistente, Idioma e Suporte. O endereço direto dessas telas redireciona. **Tokens de API e webhooks** agora só o ADMIN cria, na tela e no servidor (**403** para os outros); os tokens que já existem continuam valendo. Nada é apagado.

## Antes de atualizar (Fase 8)

Vale para quem atualiza uma instalação que já está em uso. A Fase 8 faz a IA ler da nota o fornecedor, o número, o valor
e a chave de acesso, e avisa quando uma nota **parece já ter sido enviada** (seção "Alerta de nota duplicada" de
`notas-fiscais.md`). Nada muda no que as pessoas assinam.

1. **Backup antes** (seção "Backup antes de atualizar"). As duas migrações abaixo rodam sozinhas na subida e só
   ACRESCENTAM colunas e índices; nada se apaga e a tabela de classificações **não é reescrita**:
   - `20261105100000_revalle_invoice_data` (fornecedor, número e valor lidos pela IA);
   - `20261105110000_revalle_invoice_access_keys` (as chaves de acesso de cada nota, com um índice para a busca de
     "alguma chave em comum", e um índice no hash do arquivo). A coluna nova tem valor padrão fixo (vazio), então a subida
     não demora, mesmo com muitas notas.
2. **Notas que já existem não têm chaves guardadas** (não há preenchimento): o alerta as acha só pelo **mesmo arquivo**.
   Nota nova, ou com o arquivo trocado, guarda as chaves.
3. **A sugestão guardada de antes não tem os dados novos.** O cache daquele arquivo deixa de ser reaproveitado: a próxima
   sugestão chama a IA **uma vez** (cerca de US$ 0,004 por arquivo) e passa a ter o fornecedor, o número, o valor e a chave.
4. **Política de privacidade.** O texto de `/privacidade` agora diz que a IA também lê o fornecedor, o número, o valor e a
   chave de acesso, e a data do cabeçalho passou para 05/11/2026. A **versão do termo continua `1`**: ninguém precisa
   aceitar de novo. O jurídico ainda precisa validar a página.
5. **Avise o Financeiro e a Contabilidade.** A lista **Notas fiscais** ganha o selo **Possível duplicada**, a página da
   nota ganha o alerta com o título e o link da outra nota, e a planilha ganha as colunas `chave_acesso` e
   `possivel_duplicada` no fim. O alerta não impede nada: aprovar e validar continuam possíveis. No envio, a pessoa marca
   **Sei disso e quero enviar mesmo assim**; pela API o envio não é bloqueado.
6. **Conferência de primeiro uso.** Depois de atualizar, envie uma NF de teste (um DANFE em PDF) pela tela: o bloco da nota
   no diálogo de envio deve mostrar **Lido pela IA: fornecedor · Nº número · valor**. Se, em vez disso, a sugestão falha
   ("Não foi possível sugerir; escolha na lista"), procure no log do app a linha `revalle.invoice.suggestion`:
   `providerStatusCode: 400` indica que o Gemini **recusou o formato** pedido (o esquema com os quatro campos novos); os
   outros códigos (`429`, `403`, `404`) são cota, chave e modelo, como antes. Esse formato só se confirma com o Gemini de
   verdade: os testes usam um servidor falso.

## Notas fiscais enviadas pela API ou por modelo (Fase 5)

Uma nota fiscal só é enviada para assinatura com a conta contábil escolhida. A escolha é feita na tela, no diálogo **Enviar documento** (ou pela rota `revalle.invoice.setChoice` da sessão). Por isso:

- **API (v1 e v2).** Criar o documento funciona; o envio (`/envelope/distribute`, `/api/v1/documents/:id/send`, `/envelope/use` com `distributeDocument`) de uma nota fiscal sem conta ou sem centro de custo responde **400** com o código `INVOICE_ACCOUNT_REQUIRED` e a mensagem "Escolha a conta contábil e o centro de custo.". O documento fica como **rascunho**: abra-o no site, escolha a conta e o centro de custo e envie. A escolha fica no bloco **Nota fiscal · Conta contábil**: no editor novo, dentro do diálogo **Enviar documento**; num documento v1 (criado por `/api/v2-beta/document/create`, pela API v1 com transporte S3 ou por um modelo antigo), que abre no editor antigo, no topo da página do editor. Documentos que não são nota fiscal não mudam em nada.
- **PDF escaneado pela API.** Na tela, o remetente precisa responder "Este documento é uma nota fiscal?" para enviar. Pela API, o servidor não exige a resposta: o PDF escaneado é enviado como documento comum (fora da lista de notas). Se era uma NF, o dono ou o admin usa **Marcar como nota fiscal** na página do documento e escolhe a conta.
- **Usar modelo com "enviar" e envio em lote.** Se o PDF do modelo for uma nota fiscal, o documento é criado como rascunho e não é enviado; a tela avisa e o e-mail de conclusão do envio em lote mostra `INVOICE_ACCOUNT_REQUIRED` na linha. Abra cada rascunho, escolha a conta e o centro de custo e envie.
- Reenviar um documento já enviado nunca é bloqueado.

## Tabela de todas as variáveis

Legenda de "segredo?": **sim** = nunca no repositório, só no EasyPanel e no cofre.

### Serviço App (`revsign`)

| Nome | Para que serve | Valor na homologação | Segredo? |
|---|---|---|---|
| `PORT` | Porta do app dentro do container | `3000` | não |
| `NODE_ENV` | Modo de produção (evita mostrar detalhes de erro) | `production` | não |
| `TZ` | Fuso horário (horas no certificado e no log). A inativação pela folha roda às 03:00 desse fuso (v.26): sem a variável, roda às 03:00 UTC (meia-noite na Bahia) | `America/Bahia` | não |
| `NEXT_PRIVATE_INTERNAL_WEBAPP_URL` | Endereço do app para ele mesmo | `http://localhost:3000` | não |
| `NEXT_PUBLIC_UPLOAD_TRANSPORT` | Onde guardar os PDFs (no banco) | `database` | não |
| `NEXT_PRIVATE_REVALLE_GOTENBERG_URL` | v.37: endereço interno do Gotenberg, que converte o contrato em Word para PDF. Vazia: o contrato em Word fica desligado (o PDF continua) | `http://<projeto>_revsign-gotenberg:3000` | não |
| `NEXT_PRIVATE_JOBS_PROVIDER` | Fila de tarefas interna | `local` | não |
| `NEXT_PRIVATE_SMTP_TRANSPORT` | Tipo de envio de e-mail | `smtp-auth` | não |
| `NEXT_PRIVATE_SIGNING_TRANSPORT` | Onde fica o certificado de assinatura | `local` | não |
| `DOCUMENSO_DISABLE_TELEMETRY` | Desliga o envio de estatísticas ao upstream | `true` | não |
| `NEXT_PUBLIC_REVALLE_SOURCE_URL` | Link "Código-fonte" no rodapé (exigência da AGPL) | `https://github.com/enzononato/RevSign` | não |
| `NEXT_PRIVATE_ALLOWED_SIGNUP_DOMAINS` | Domínios da empresa: só eles se cadastram e recebem nota fiscal; e-mail de fora deles assina documento comum com CPF e data sempre | `revalle.com.br,revallenordeste.com.br,revallepe.com.br` | não |
| `NEXT_PRIVATE_REVALLE_RATE_LIMITS` | (Opcional) muda limites de tentativas. Sem ela valem os padrões do RevSign (cadastro, login, código por e-mail etc.; tabela em `verificacao.md`) | não definir | não |
| `NEXT_PRIVATE_SIGNING_REASON` | Motivo gravado na assinatura digital do PDF (aparece no leitor de PDF, no painel de assinaturas) | `Selado pelo RevSign da Revalle`. Um EasyPanel que já tenha o valor antigo `Selado pelo RevSign (Revalle)` precisa ser atualizado (os parênteses saíam com barras no PDF) | não |
| `NEXT_PUBLIC_SUPPORT_EMAIL` | E-mail de suporte mostrado nas telas (Suporte, avisos) e nos e-mails | `projetos.ti@revalle.com.br` | não |
| `NEXT_PRIVATE_REVALLE_ADMIN_EMAIL` | Conta promovida a ADMIN quando o app sobe. Também é o e-mail que se cadastra sem CPF e data de nascimento mesmo sem estar na base (v.73: é o único; os demais sempre informam CPF e data) | `projetos.ti@revalle.com.br` | não |
| `NEXT_PRIVATE_REVALLE_IDENTITY_CHECK` | Confere CPF e data de nascimento na base de colaboradores no cadastro e na primeira assinatura. `required` (padrão) ou `disabled` (pula a etapa; só homologação sem a base, nunca em produção) | não definir (vale `required`) ou `disabled` enquanto não houver base | não |
| `NEXT_PRIVATE_REVALLE_SOLIDES_TOKEN` | v.55: token da API do Sólides Gestão. Com ele, a base do RH é a cópia do Sólides (atualizada a cada hora) e as variáveis `COLABORADORES_*` ficam sem uso. Vazia: vale a base antiga (`COLABORADORES_DATABASE_URL`) | o token do Sólides | sim |
| `NEXT_PRIVATE_REVALLE_SOLIDES_URL` | v.55: (Opcional) endereço da API do Sólides. Só para testes | não definir (vale `https://app.solides.com/pt-BR/api/v1`) | não |
| `COLABORADORES_DATABASE_URL` | Conexão com a base de colaboradores (sem uso com `NEXT_PRIVATE_REVALLE_SOLIDES_TOKEN`, v.55). O RevSign só consulta: a sessão abre em modo leitura e o banco recusa qualquer gravação (ver `verificacao.md`) | `postgres://<usuário>:<senha>@agente_revalle_postgres:5432/agente_revalle` | sim |
| `COLABORADORES_TABLE` | Tabela (ou view) lida. As colunas são descobertas sozinhas pelo nome | `colaboradores-revalle` (padrão: `vw_colaboradores_assinatura`) | sim, na Revalle |
| `COLABORADORES_SCHEMA` | Schema da tabela | não definir (vale `public`) | não |
| `COLABORADORES_COLUMNS` | (Opcional) só se a detecção errar: `campo=coluna,campo=coluna`, com os campos `cpf`, `nome`, `data_nascimento`, `cargo`, `setor`, `unidade`, `matricula`, `email`, `telefone`, `situacao` | `data_nascimento=dt_nasc` | não |
| `NEXT_PRIVATE_DATABASE_URL` | Conexão com o banco | Internal Connection URL do passo 2 | sim |
| `NEXT_PRIVATE_DIRECT_DATABASE_URL` | Conexão direta com o banco (igual à anterior) | o mesmo valor | sim |
| `NEXT_PUBLIC_WEBAPP_URL` | Endereço público do site (links dos e-mails). A linha 5 do carimbo ("Confira em …/verificar") usa o valor no momento da selagem: trocar o endereço depois só muda PDFs selados ou reselados a partir daí | `https://assinatura-hml.revalle.com.br` | não |
| `NEXTAUTH_SECRET` | Protege o login | gerado pelo script | sim |
| `NEXT_PRIVATE_ENCRYPTION_KEY` | Cifra dados sensíveis no banco | gerado pelo script | sim |
| `NEXT_PRIVATE_ENCRYPTION_SECONDARY_KEY` | Segunda chave de cifra | gerado pelo script | sim |
| `NEXT_PUBLIC_DISABLE_SIGNUP` | Liga/desliga o cadastro (a restrição real é por domínio) | `false` | não |
| `NEXT_PRIVATE_GOOGLE_CLIENT_ID`, `NEXT_PRIVATE_MICROSOFT_CLIENT_ID`, `NEXT_PRIVATE_OIDC_*` | **Deixe todas fora do EasyPanel.** O login por Google, Microsoft ou OIDC cria conta sem passar pela conferência de CPF e data de nascimento do cadastro | não definir | não |
| `NEXT_PRIVATE_SMTP_HOST` | Servidor de e-mail | `mail.revalle.com.br` | não |
| `NEXT_PRIVATE_SMTP_PORT` | Porta do e-mail | `465` (ou `587`) | não |
| `NEXT_PRIVATE_SMTP_SECURE` | `true` para a porta 465, `false` para a 587 | `true` (ou `false`) | não |
| `NEXT_PRIVATE_SMTP_USERNAME` | Usuário do e-mail (endereço completo) | `assinaturas@revalle.com.br` | não |
| `NEXT_PRIVATE_SMTP_PASSWORD` | Senha da conta de e-mail | senha da conta no cPanel | sim |
| `NEXT_PRIVATE_SMTP_FROM_NAME` | Nome do remetente dos e-mails | `RevSign` | não |
| `NEXT_PRIVATE_SMTP_FROM_ADDRESS` | Endereço do remetente | `assinaturas@revalle.com.br` | não |
| `NEXT_PRIVATE_SIGNING_LOCAL_FILE_CONTENTS` | Certificado `.p12` em base64 (uma linha) | gerado pelo script | sim |
| `NEXT_PRIVATE_SIGNING_PASSPHRASE` | Senha do certificado | gerada pelo script | sim |
| `NEXT_PRIVATE_REVALLE_ICP_SEAL` | Selagem ICP-Brasil: política AD-RB nos atributos assinados e DocMDP P=2 (ver `certificado.md`). `false` volta à selagem do upstream. `NEXT_PRIVATE_USE_LEGACY_SIGNING_SUBFILTER=true` também a desliga | não definir (vale `true`) | não |
| `NEXT_PRIVATE_REVALLE_ICP_PDF_DICT` | Nomes no dicionário da assinatura: `etsi` (padrão: `Adobe.PPKLite` / `ETSI.CAdES.detached`) ou `pbad` (`PBAD_PAdES` / `PBAD.PAdES`, como a política escreve). Só troque se o validar.iti.gov.br reclamar do dicionário (ver `certificado.md`) | não definir (vale `etsi`) | não |
| `NEXT_PRIVATE_REVALLE_ICP_POLICY_HASH` | Hash da política no atributo assinado: `policy` (padrão: o hash ETSI que o arquivo da política traz) ou `lpa` (SHA-256 do arquivo, como na LPA). Só troque se o validar.iti.gov.br acusar hash da política diferente (ver `certificado.md`) | não definir (vale `policy`) | não |
| `NEXT_PRIVATE_REVALLE_GEOIP_DB_PATH` | (Opcional) caminho da base DB-IP Lite City (`.mmdb`) usada para a "Localização aproximada (IP)" do certificado. A imagem já traz a base em `/app/geoip/dbip-city-lite.mmdb`, baixada no build e congelada até a próxima imagem (a DB-IP publica uma base por mês). Só defina para usar outro arquivo (ex.: um volume montado com uma base mais nova). Base ausente ou vazia: o app funciona, o log mostra um aviso na subida e o certificado diz `não identificada` | não definir (vale `/app/geoip/dbip-city-lite.mmdb`) | não |
| `GEMINI_API_KEY` | (Opcional, Fase 5) chave da API do Gemini (Google AI Studio) para sugerir a conta contábil da nota fiscal. Sem ela, a nota é detectada e a conta é escolhida à mão, sem sugestão | chave do Google AI Studio, ou não definir | sim |
| `NEXT_PRIVATE_REVALLE_GEMINI_MODEL` | (Opcional) modelo do Gemini usado na sugestão. Precisa ser **Gemini 2.5 ou mais novo** (o app pede raciocínio mínimo, `thinkingLevel`/`thinkingBudget`, que modelos mais antigos não aceitam) | não definir (vale `gemini-3.6-flash`) | não |
| `NEXT_PRIVATE_REVALLE_INVOICE_AI` | `enabled` (padrão) ou `disabled`: desliga a sugestão sem apagar a chave | não definir (vale `enabled`) | não |
| `NEXT_PRIVATE_REVALLE_GEMINI_BASE_URL` | Endereço da API do Gemini. Só os testes usam (servidor falso, `compose.test.yml`) | **não definir** (vale o endereço do Google) | não |
| `NEXT_PRIVATE_REVALLE_PATRIMONIO_API_KEY` | (Opcional) chave da API da integração com o Patrimônio (`patrimonio.md`), 32+ caracteres. Sem ela (ou curta), a integração fica desligada e as rotas `/api/revalle/patrimonio/v1` respondem 404 | `openssl rand -hex 32`, ou não definir | sim |
| `NEXT_PRIVATE_REVALLE_PATRIMONIO_SENDER_EMAIL` | E-mail da conta do RevSign dona dos termos (remetente dos e-mails); precisa existir e estar ativa | `patrimonio@revalle.com.br` | não |
| `NEXT_PRIVATE_REVALLE_PATRIMONIO_WEBHOOK_URL` | Endereço que recebe os avisos (`termo.sent`, `termo.signed`…). Sem ela, nenhum aviso. `https://`, ou `http://` só para a rede interna (nome do serviço sem ponto ou IP privado). Não precisa de `NEXT_PRIVATE_WEBHOOK_SSRF_BYPASS_HOSTS`, e essa variável **não** deve ser definida para isso | URL do webhook do Patrimônio | não |
| `NEXT_PRIVATE_REVALLE_PATRIMONIO_WEBHOOK_SECRET` | Segredo do HMAC dos avisos (o mesmo do lado do Patrimônio). Sem ele, nenhum aviso | `openssl rand -hex 32` | sim |
| `NEXT_PRIVATE_REVALLE_COMPANY_CNPJS` | (v.29) CNPJs da Revalle (destinatária/tomadora das notas), separados por vírgula, com ou sem pontuação. A "Conferência da nota" procura um deles no texto de cada nota. Vazio: a conferência mostra "Configure os CNPJs da Revalle" | **o Enzo preenche** com os CNPJs de todas as empresas da Revalle | não |
| `NEXT_PRIVATE_REVALLE_CNPJ_LOOKUP` | (v.29) `disabled` desliga a consulta pública do CNPJ do emitente (BrasilAPI) na conferência da nota | não definir (vale ligada) | não |
| `NEXT_PRIVATE_REVALLE_CNPJ_LOOKUP_URL` | (v.29) Endereço da consulta de CNPJ. Só os testes usam (servidor falso, `compose.test.yml`) | **não definir** (vale `https://brasilapi.com.br/api/cnpj/v1`) | não |
| `NEXT_PRIVATE_REVALLE_HR_INACTIVATION_MAX` | (Opcional, v.26) máximo de contas que a inativação pela folha pode desativar numa noite. Acima disso, ninguém é desativado e o log mostra `REVALLE_HR_SWEEP_CAP_EXCEEDED`. Número inteiro, `0` ou mais | não definir (vale o maior entre 10 e 5% das contas ativas com CPF vinculado) | não |
| `NEXT_PRIVATE_REVALLE_CONTENT_OWNERS` | (Opcional, v.33) e-mails dos donos da permissão "Ver o conteúdo de todos os documentos", separados por vírgula (conta ativa e admin do sistema). Vazia: ninguém tem a permissão e o acesso fica como na v.32. Preenchida: admin sem a permissão segue o papel dele no time (`admin-documentos.md`) | o e-mail do dono, ou não definir | não |

### Serviço Postgres (`revsign-db`)

| Nome | Para que serve | Valor na homologação | Segredo? |
|---|---|---|---|
| `POSTGRES_PASSWORD` | Senha do usuário do banco (campo Password do serviço Postgres) | gerada por você (`openssl rand -hex 32`) | sim |

### Serviço de backup (`revsign-backup`)

| Nome | Para que serve | Valor na homologação | Segredo? |
|---|---|---|---|
| `BACKUP_DATABASE_URL` | Banco que será copiado | a mesma Internal Connection URL | sim |
| `BACKUP_AGE_RECIPIENT` | Chave PÚBLICA que cifra os backups (sem ela o serviço não sobe) | `age1...` gerada pelo script | não (é pública) |
| `BACKUP_CRON` | Horário do backup (formato cron) | padrão `0 2 * * *` (todo dia às 02:00) | não |
| `BACKUP_RETENTION_DAYS` | Quantos dias de cópias guardar | padrão `30` | não |
| `BACKUP_RUN_ON_START` | Faz um backup assim que o serviço sobe | padrão `false` | não |
| `BACKUP_REMOTE_TYPE` | Tipo de cópia externa: `none`, `sftp` ou `ftps` | `ftps` | não |
| `BACKUP_REMOTE_HOST` | Servidor da hospedagem | host da conta FTP no cPanel | não |
| `BACKUP_REMOTE_PORT` | Porta do servidor | `21` (ftps) ou a porta do SSH (sftp) | não |
| `BACKUP_REMOTE_USER` | Usuário da conta FTP/SFTP | usuário criado no cPanel | não |
| `BACKUP_REMOTE_PASSWORD` | Senha da conta FTP/SFTP | senha da conta | sim |
| `BACKUP_REMOTE_PATH` | Pasta de destino na hospedagem | `revsign-backups` | não |
| `BACKUP_REMOTE_KNOWN_HOSTS_FILE` | Só SFTP com arquivo `known_hosts` montado: caminho dele (`/known_hosts`). No FTPS, deixe a linha comentada | (comentada) | não |
| `BACKUP_REMOTE_INSECURE_TLS` | (Só testes) aceita certificado FTPS inválido | não definir (padrão `false`) | não |

Variáveis só do ensaio local (não use no EasyPanel): `REVSIGN_IMAGE`, `REVSIGN_BACKUP_IMAGE`.

## Antes de atualizar (conta e centro no PDF)

Vale para quem atualiza uma instalação que já está em uso. A selagem passa a escrever, em azul, a conta e o centro de
custo no PDF final da nota fiscal (seção "A conta e o centro de custo no PDF final" de `notas-fiscais.md`). Não há
migração, variável nova nem mudança no que as pessoas assinam.

1. **Notas já seladas não mudam.** O texto entra só nas selagens feitas depois da atualização. Se quiser o texto numa nota
   já concluída, use **Resselar** (admin): ela parte do PDF original e escreve o texto, sem duplicar (o PDF selado
   ganha um SHA-256 novo, e o `/verificar` lista o anterior como versão selada anterior).
2. **A fonte `noto-sans.ttf` precisa estar acessível** em `<endereço interno do app>/fonts/noto-sans.ttf` (já está na
   imagem, e é a mesma do carimbo). Sem ela a nota é selada **sem** o texto, e o log do app traz
   `revalle invoice annotation`; depois de corrigir, resselar escreve o texto.
3. Depois de atualizar, selar uma nota de teste e conferir no PDF final que `Conta: …` e `CC: …` aparecem uma vez só,
   acima do carimbo da primeira assinatura.

## Antes de atualizar (redesign v3, v2.21.1-revalle.19)

Vale para quem atualiza uma instalação que já está em uso. Esta versão muda só o visual: menu lateral azul, listas em
cartões com os encaixes de assinatura, novas fontes (Figtree e Nunito Sans, já dentro da imagem), login, assinatura,
`/verificar`, configurações e admin. Não há migração, variável nova, nem mudança em regra, permissão, texto legal ou no
que as pessoas assinam. A única novidade de dados é só leitura: a lista de Documentos mostra a conta e o centro de custo
das NFs que já têm.

1. **Backup antes**, como sempre (seção "Backup antes de atualizar").
2. Depois de atualizar, peça para as pessoas recarregarem a página (Ctrl+F5) se o visual antigo aparecer misturado:
   é cache do navegador.
3. O PDF do certificado e o carimbo não mudam nesta versão.

## Antes de atualizar (integração Patrimônio)

Vale para quem atualiza uma instalação que já está em uso. Esta versão traz a API para o Patrimônio criar termos de
equipamento e acompanhar a assinatura (`patrimonio.md`). Nada muda para quem usa o RevSign pela tela ou pela API comum: a
regra de domínio continua estrita fora dessa integração.

1. **Backup antes** (seção "Backup antes de atualizar"). A migração `20261112100000_revalle_patrimonio` roda sozinha na
   subida e só **cria duas tabelas novas** (`RevallePatrimonioTermo` e `RevallePatrimonioEvent`); nenhuma linha existente
   muda.
2. **A integração nasce desligada.** Sem `NEXT_PRIVATE_REVALLE_PATRIMONIO_API_KEY`, as rotas respondem 404 e nada mais
   muda. Para ligar, siga a seção "Configuração no EasyPanel" de `patrimonio.md`: crie a conta remetente, ponha as
   variáveis `NEXT_PRIVATE_REVALLE_PATRIMONIO_*` (seção "Tabela de todas as variáveis") e faça o Deploy.
3. **Webhook pelo endereço interno**: use `http://<nome-interno-do-serviço>:<porta>/<caminho>` direto. **Não** defina
   `NEXT_PRIVATE_WEBHOOK_SSRF_BYPASS_HOSTS` para isso (ela liberaria o host para os webhooks de time também); o aviso
   do Patrimônio só vai ao endereço configurado. `http://` com nome que tem ponto (fora da rede interna) é recusado:
   use `https://` (o log do app mostra `WEBHOOK_URL_NOT_HTTPS`).
4. **Termos travados**: a tela, a API comum e o admin não excluem, não reenviam, não alteram e não duplicam um termo do
   Patrimônio (só cancelar pela tela continua). A rota Zapier (`/api/v1/zapier/subscribe`) passa a criar webhook só
   para o admin do sistema, como a tela.
5. Depois de ligar, rode o roteiro "Testar em homologação" de `patrimonio.md` (criação, aviso com HMAC, assinatura,
   download do PDF, cancelamento).

## Antes de atualizar (só assinatura)

Vale para quem atualiza uma instalação que já está em uso. Não há migração nem variável nova. Muda o que o remetente
pode montar no editor:

1. **Só existe o campo Assinatura.** Nome, E-mail, Data, Texto, Número, Caixa de seleção, Opções, Lista, Iniciais e os
   demais saem do editor (documento e modelo). A API (v1, v2 e tRPC) recusa criar ou trocar um campo para outro tipo com
   400 e a mensagem `Só o campo de assinatura é permitido.`; marcador `{{tipo}}` no PDF que não seja de assinatura é
   apagado do PDF, mas não vira campo. **Documentos que já têm esses campos continuam funcionando** (assinar, selar,
   ver e editar a posição): nada é apagado nem convertido. Modelos antigos com esses campos continuam gerando documentos
   com eles.
2. **Cada signatário assina cada documento.** No envio, todo destinatário com papel de assinar precisa de ao menos uma
   posição de assinatura em **cada** arquivo do envelope; senão o envio é recusado com, por exemplo,
   `Falta a posição da assinatura de Fulano no documento contrato.pdf.` (a tela de envio mostra a mesma lista antes de
   chamar o servidor). Aprovador, visualizador, cópia e assistente não precisam de campo. Vale também para envio pela API
   e por modelo; documentos já enviados antes desta versão não são conferidos de novo. Integrações que mandam um
   envelope com vários arquivos precisam pôr a assinatura de cada signatário em todos eles (o Patrimônio já põe).
3. **Backup antes**, como sempre (seção "Backup antes de atualizar").

## Antes de atualizar (e-mail externo em documentos)

Vale para quem atualiza uma instalação que já está em uso. **Não há migração nem variável nova.** A lista de domínios
continua em `NEXT_PRIVATE_ALLOWED_SIGNUP_DOMAINS`, mas muda o que ela decide:

1. **Documento comum vai para qualquer e-mail** (pessoal ou de outra empresa), pela tela, pela API (v1, v2, tRPC) e por
   modelo. Integrações que contavam com a recusa `O e-mail … não é de um domínio da empresa.` não a recebem mais. O
   placeholder de modelo (`recipient.N@documenso.com`, `direct.link@documenso.com`) continua recusado num documento,
   com `O e-mail … é um exemplo do modelo, não de uma pessoa.`; e-mail vazio no envio dá `Todo destinatário precisa de
   um e-mail.`
2. **Nota fiscal continua só para e-mails da empresa.** O envio de uma NF com destinatário de fora é recusado com
   `400 INVOICE_EXTERNAL_RECIPIENT` ("Nota fiscal só pode ser enviada para e-mails da empresa (…). Troque o e-mail de
   …."), em todos os caminhos de envio, e **Marcar como nota fiscal** também recusa (`notas-fiscais.md`).
3. **Cadastro continua só com e-mail da empresa.** Quem recebe num e-mail de fora assina pelo link, sem conta.
4. **Quem assina por e-mail de fora** confirma CPF e data de nascimento (precisa estar na base do RH) **em todo
   documento**, e nenhum vínculo e-mail ↔ CPF é criado (`verificacao.md`). Sem a base do RH no ar, essas pessoas não
   conseguem assinar ("Não foi possível confirmar agora"). Vínculos que já existam para e-mails de fora (não deveriam,
   fora testes) passam a ser ignorados pelo portão; o admin pode removê-los em **Admin → Verificações**.
5. **Depois de enviar pelo editor**, a página do documento abre com a janela **Copiar links de assinatura**, para quem
   envia mandar o link por outro meio; os e-mails saem como antes.
6. A prova, o certificado e o `/verificar` de quem assina por e-mail de fora trazem o fator "E-mail externo à empresa"
   na linha **Verificação** (documentos já assinados não mudam).
7. **Backup antes**, como sempre (seção "Backup antes de atualizar").

## Antes de atualizar (comprovante de envio e conta obrigatória)

Sem migração e sem variável obrigatória.

1. **Conta obrigatória para quem assina com e-mail da empresa.** Depois de atualizar, quem recebe um documento num
   e-mail `@revalle.com.br`, `@revallenordeste.com.br` ou `@revallepe.com.br` precisa entrar na própria conta (ou
   criar, com CPF e data de nascimento) para assinar. Vale também para documentos pendentes enviados antes. Avise a
   equipe. Quem tem e-mail de fora da empresa continua assinando sem conta. Chave de emergência (só se algo travar):
   `NEXT_PRIVATE_REVALLE_ACCOUNT_REQUIRED=disabled`.
2. **Comprovante de envio.** Cada e-mail com o link de assinatura grava um comprovante no histórico; o PDF sai pelo
   botão "Baixar comprovante" na página do documento. Envios feitos antes da atualização não têm comprovante.

## Antes de atualizar (Fase 9)

Vale para quem atualiza uma instalação que já está em uso. A Fase 9 deixa um envio ter **várias notas fiscais e
boletos** (`notas-fiscais.md`, seção 10). Envios de uma nota continuam iguais.

1. **Backup antes** (seção "Backup antes de atualizar").
2. **Migração.** `20261116100000_revalle_invoice_files` roda sozinha na subida e só ACRESCENTA: a tabela por arquivo
   (`RevalleInvoiceFile`, uma linha por arquivo do envio, com a conta, o centro, a aprovação e a validação de cada
   nota), o cache do boleto (`RevalleBoletoCache`) e três colunas nulas (`RevalleInvoiceClassification.supersededEnvelopeItemId`,
   `RevalleRecipientGate.invoiceShown`, `RevalleSignatureProof.invoiceDocuments`). Ela cria a linha de cada NF que já
   existe, copiada da classificação, sem apagar nada. Envio de NF com dois ou mais arquivos é refeito pelo app na subida
   (e na primeira leitura, se escapar), com a nota no primeiro arquivo que o texto reconhece como NF; o log diz
   `[RevSign] notas sem linha por arquivo: N` (só o número). Na subida, o limite de arquivos por envio passa a ser pelo
   menos **10** (era 5); um limite maior posto pelo admin fica.
3. **Conferência depois da subida**, no console do `revsign-db` (só leitura):
   ```sql
   SELECT count(*) FROM "RevalleInvoiceClassification" c WHERE c."isInvoice" = 'YES' AND NOT EXISTS (SELECT 1 FROM "RevalleInvoiceFile" f WHERE f."envelopeId" = c."envelopeId" AND f.kind = 'NF');
   ```
   Tem de dar `0`. Desde esta versão, a lista **Notas fiscais**, a planilha, as filas e os contadores contam **notas**
   (as linhas por arquivo): um envio de NF sem linha some da lista até ser refeito. Se não der zero, veja quais são:
   ```sql
   select e.status, c."previousEnvelopeId" is not null as nv, count(*) from "RevalleInvoiceClassification" c join "Envelope" e on e.id=c."envelopeId" where c."isInvoice"='YES' and not exists (select 1 from "RevalleInvoiceFile" f where f."envelopeId"=c."envelopeId" and f.kind='NF') group by 1,2;
   ```
   As linhas com `status` diferente de `DRAFT`, ou com `nv` = `t`, precisam dar zero. Rascunhos comuns (`DRAFT` com
   `nv` = `f`) podem aparecer: eles se refazem quando o remetente abre o envio. Se sobrar alguma: reinicie o app (o
   refazer roda de novo na subida) ou abra a página da nota (`/notas-fiscais/<id>`). Se o número não baixar, procure no
   log `revalle.invoice.legacy-files.failed` (só o id e o tipo do erro) e chame o suporte. (Antes da atualização a
   tabela `RevalleInvoiceFile` não existe: a consulta dá erro de tabela inexistente, e não há nada a fazer.)
4. **Custo da IA.** Uma chamada por nota e uma por boleto (cerca de US$ 0,004 cada). Limites novos: 6 por arquivo, 120
   por usuário por hora e 1.440 em 24 horas, até 20 arquivos lidos por envio (`notas-fiscais.md`, seção 6, com a
   variável `NEXT_PRIVATE_REVALLE_RATE_LIMITS`).
5. **Política de privacidade.** O texto de `/privacidade` agora fala dos boletos (a IA lê deles o beneficiário, o CNPJ,
   o valor, o vencimento e a linha digitável; boleto sem nota não vai para a IA), com a data 16/11/2026. A **versão do
   termo continua `1`**: ninguém precisa aceitar de novo. O jurídico ainda precisa validar a página.
6. **Avise o Financeiro e a Contabilidade.** A lista tem **uma linha por nota**, e o contador do menu conta notas; o
   Financeiro **aprova cada nota** (o envio só conclui com todas aprovadas) e a Contabilidade valida cada uma; trocar a
   conta ou corrigir o centro de uma nota cria a nova versão e **todas as notas voltam a aguardar o Financeiro**. O
   boleto é conferido com as notas e os avisos (valor, beneficiário, vencido) não travam nada.
7. **Voltar à imagem anterior.** Envios de uma nota continuam funcionando na imagem antiga (a linha do envio continua
   com a conta, o centro e a aprovação da nota única). Envios com várias notas feitos depois da atualização ficam
   incompletos na imagem antiga (sem a conta e o centro de cada nota): para voltar com eles, restaure o backup.
   Voltar à imagem antiga é **só para emergência**. O que for feito nela (aprovações, conta e centro escolhidos) **não
   passa** para a versão nova quando você atualizar de novo, e pode até ser trocado pelo valor antigo. Para atualizar de
   novo depois de voltar: restaure o backup feito antes da primeira atualização. Se houve trabalho na imagem antiga que
   precisa ficar, **chame o suporte antes** de atualizar de novo.
8. **Conferência de primeiro uso.** Envie um teste com dois DANFEs e um boleto pela tela: o diálogo deve mostrar um bloco
   por arquivo ("Nota 1 de 2 · …", "Boleto · …") e, no boleto, "Lido: …". Se a leitura falhar, procure no log do app a
   linha `revalle.invoice.suggestion` com `kind` (`NF` ou `BOLETO`) e `providerStatusCode`: `400` no boleto indica que o
   Gemini **recusou o formato** pedido para o boleto; os outros códigos são cota, chave e modelo, como antes. Esse formato
   só se confirma com o Gemini de verdade: os testes usam um servidor falso.

## Antes de atualizar (conta e centro em bloco, v.20)

Vale para quem atualiza uma instalação que já está em uso. O texto azul da conta e do centro no PDF final da nota passa a
ser **opcional**: só sai onde o remetente coloca o bloco **Conta e centro de custo** no editor (`notas-fiscais.md`, seção
"A conta e o centro de custo no PDF final"). Sem variável nova.

1. **Backup antes** (seção "Backup antes de atualizar").
2. **Migração.** `20261117100000_revalle_annotation_box` roda sozinha na subida e só ACRESCENTA: a tabela do bloco
   (`RevalleInvoiceAnnotationBox`) e a coluna `RevalleInvoiceClassification.autoAnnotation`. A migração marca como
   automático (`autoAnnotation = true`) todo envio que já saiu do rascunho e todo rascunho de nova versão que já existe.
3. **Envios de antes da atualização não mudam:** os já enviados (e as novas versões deles) continuam com o texto
   automático acima da primeira assinatura, sem bloco. Só os envios novos dependem do bloco.
4. **Avise o Financeiro, a Contabilidade e quem envia notas.** A partir de agora o texto azul só aparece onde o
   remetente coloca o bloco (passo **Adicionar campos**, botão **Conta e centro de custo**). Sem o bloco, o PDF final da
   nota sai sem a conta e o centro; o diálogo de envio avisa ("No PDF: sem conta e centro (opcional …)"). Quem precisa do
   texto no PDF deve pedir ao remetente que ponha o bloco.
5. **Conferência de primeiro uso.** Crie uma nota de teste, ponha o bloco, envie, assine, aprove e confira que `Conta: …`
   e `CC: …` aparecem uma vez só dentro do bloco, e nada nas páginas do certificado.
6. **Voltar à imagem anterior.** A imagem antiga ignora a tabela e a coluna novas (só acrescentadas) e volta ao texto
   automático em todos os envios.

## Avise quem envia (envio simplificado e nome do destinatário, v.20)

Sem variável nem migração nova. Avise os remetentes de três mudanças no diálogo de envio:

- O diálogo só pergunta como o convite chega: **Enviar por e-mail (recomendado)** ou **Só gerar os links** (esta abre a
  tela dos links depois do envio). Os campos de e-mail para resposta, assunto e mensagem saíram.
- O assunto é automático: `{quem enviou} enviou "{título}" para você assinar`. As respostas vão para quem enviou. No
  reenvio e no lembrete o assunto ganha "Lembrete: ". Um assunto já gravado num documento continua valendo, e a API
  ainda aceita `subject`, `message` e `replyTo`.
- O nome de quem assina não é mais digitado: vem da conta (o editor mostra "Conta: {nome}") ou, quando a pessoa confirma
  o CPF no portão, da base do RH (`verificacao.md`, "Nome de quem assina").


**Menu "Documentos" (v.20).** O item **Documentos** aparece sempre no menu lateral. Dentro de um time ele leva aos
documentos desse time. Fora de um time leva ao último time que a pessoa abriu, senão ao primeiro time que não é o
pessoal, senão ao pessoal. Antes, quem estava em dois times (por exemplo "Equipe pessoal" e "TI") não via o item nas
páginas de Notas fiscais, Caixa de entrada e Configurações. A conta ativa que tiver ficado sem organização volta à sua
organização pessoal, ou ganha uma, na primeira página que abrir.

## Antes de atualizar (contrato para colaboradores, v.21)

Imagem `ghcr.io/enzononato/revsign:v2.21.1-revalle.21` (e `revsign-backup` com a mesma tag). Funcionamento da tela e do
envio: `contrato-colaboradores.md`.

1. **Backup antes** (seção "Backup antes de atualizar").
2. **Migração.** `20261123100000_revalle_collaborator_contract` roda sozinha na subida e só ACRESCENTA (tabelas e
   colunas novas). Nada existente é alterado.
3. **Variável opcional.** `NEXT_PRIVATE_REVALLE_BULK_SEND_PER_HOUR` (padrão `100` até a v.33, `60` desde a v.34): quantos
   convites por hora saem da fila do contrato. Mantenha no que o SMTP do cPanel aguenta. Até a v.33, cada rodada de 15
   minutos enviava 1/4 desse valor; desde a v.34, veja a seção da v.34.
4. **Tarefa nova.** `internal.revalle-collaborator-send-sweep`, a cada 15 minutos, envia a parte da fila. Não precisa
   configurar nada; ela nasce com o app.
5. **Teste pequeno primeiro.** Assine um documento comum, use-o como contrato, ponha o campo de assinatura do
   colaborador no modelo e envie uma planilha com 2 ou 3 e-mails, **incluindo o seu**. Espere a próxima rodada de 15
   minutos, confira os convites, assine um deles (CPF e data de nascimento) e veja a linha "Assinado pela empresa" no
   certificado. Só depois suba a planilha completa.
6. **Voltar à imagem anterior.** A imagem antiga ignora as tabelas e colunas novas (só acrescentadas). Documentos que
   ainda estavam na fila ficam parados.

## Antes de atualizar (contratos para colaboradores pela página, v.22)

Imagem `ghcr.io/enzononato/revsign:v2.21.1-revalle.22` (e `revsign-backup` com a mesma tag). Funcionamento: `contrato-colaboradores.md`.

1. **Backup antes** (seção "Backup antes de atualizar").
2. **Migração.** `20261124100000_revalle_collaborator_contract_page` roda sozinha na subida. Ela acrescenta colunas, **torna
   opcionais** algumas colunas da v.21 (origem e representante, desconhecidos até o representante assinar) e põe os
   contratos que já existiam da v.21 como "Enviando" (`SENDING`), para continuarem a fila.
3. **Dependência nova.** `read-excel-file@9.3.14` (leitura de .xlsx no navegador). Já vem na imagem; nada a configurar.
4. **Variável.** `NEXT_PRIVATE_REVALLE_BULK_SEND_PER_HOUR` (padrão `100`) continua valendo, sem mudança.
5. **Muda a tela.** O botão "Usar como contrato para colaboradores" e o quadro do modelo da v.21 somem; o admin usa o
   item **Contratos para colaboradores** do menu. Contratos da v.21 continuam funcionando e aparecem na lista nova.
6. **Teste pequeno primeiro.** Crie um contrato com **2 ou 3 pessoas**, incluindo você, e o representante de teste. Assine
   como representante, espere a rodada de 15 minutos, assine um convite (CPF e data de nascimento) e confira a linha
   "Assinado pela empresa" no certificado. Só depois faça o contrato completo.
7. **Voltar à imagem anterior.** A imagem antiga ignora as colunas novas, mas contratos criados pela página ficam
   sem tela e os documentos que estavam na fila ficam parados.

## Antes de atualizar (unidades, times e acesso, v.26)

Imagem `ghcr.io/enzononato/revsign:v2.21.1-revalle.26` (e `revsign-backup` com a mesma tag). Funcionamento das telas:
`unidades-e-acesso.md`.

1. **Notas antigas do espaço pessoal.** Não é mais preciso zerar as filas antes. Depois de pôr as pessoas nas unidades,
   use o botão **Levar as notas antigas para a unidade de quem enviou** (Admin → Unidades e times, cartão **Notas
   antigas do espaço pessoal**) para levar as notas antigas. Até lá, elas ficam só com o admin e com quem enviou.
   Rascunhos de nota no espaço pessoal também são levados. **Backup antes** (seção "Backup antes de atualizar").
2. **Migração.** `20261127100000_revalle_unidades` roda sozinha na subida e só ACRESCENTA (5 tabelas e 2 tipos novos).
   Nada existente é alterado.
3. **Fuso do container.** Confira que o serviço `revsign` tem `TZ=America/Bahia` na aba **Environment**. Se não tiver,
   acrescente. A inativação pela folha roda às 03:00 do fuso do container; sem a variável, roda às 03:00 UTC.
4. **Variável opcional.** `NEXT_PRIVATE_REVALLE_HR_INACTIVATION_MAX`: o teto da trava de segurança da inativação pela
   folha. Sem ela, vale o maior entre 10 e 5% das contas ativas com CPF vinculado. Só defina se precisar de outro número.
5. **Tarefa nova.** `internal.revalle-hr-inactivation-sweep`, toda noite às 03:00. Ela nasce com o app. Sem
   `COLABORADORES_DATABASE_URL` ou com a base do RH fora do ar, ela não faz nada.
   Documentos que a pessoa desativada enviou e ainda esperam assinatura ficam parados até o TI reativar a conta,
   resolver os documentos e desativar à mão (detalhes em `unidades-e-acesso.md`).
6. **Atenção ao Financeiro e à Contabilidade.** A partir desta versão, cada pessoa desses perfis só vê as notas das
   unidades escolhidas para ela. **Até o TI escolher as unidades, o Financeiro e a Contabilidade não veem nota nenhuma
   nas filas** (nem nos contadores do menu). Faça o passo 7 logo depois do deploy, de preferência fora do horário de
   trabalho.
7. **Logo depois do deploy**, como admin:
   1. Abra **Admin → Unidades e times**.
   2. Clique em **Criar as 7 unidades**. Os times nascem dos setores do RH. Se a base do RH não responder, as unidades
      ficam sem times; depois use **Criar times a partir dos setores do RH** em cada unidade.
   3. Em cada unidade, **Adicionar pessoa** e marque os times dela.
   4. Na lista de unidades, **Levar as notas antigas para a unidade de quem enviou**. Confira a prévia, ponha numa
      unidade quem aparece em "ficam" e clique de novo.
   5. Na seção **Financeiro e Contabilidade** da lista de unidades, clique em **Escolher unidades** para cada pessoa.
      Ninguém pode ficar com "Sem unidades: escolha as unidades desta pessoa".
   6. Detalhes e a lista completa em `unidades-e-acesso.md`, "Primeiros passos depois de atualizar".
8. **Muda o envio de nota fiscal.** Nota fiscal só sai de um time de unidade. No espaço pessoal o envio é recusado com
   "Nota fiscal deve ser enviada pelo time da sua unidade. Troque para o time no topo da tela." Avise quem envia notas
   e coloque essas pessoas numa unidade antes. "Apenas assinar" continua liberado no pessoal. Notas antigas do espaço
   pessoal ficam só com o admin, com quem enviou e com quem assina até o admin levá-las para a unidade (passo 7.4).
9. **Integrações pela API.** Um token de API do espaço pessoal não envia mais nota fiscal. Para enviar notas pela API,
   crie o token no time da unidade.
10. **Conferência de primeiro uso.** Com uma conta de teste numa unidade, envie uma nota pelo time da unidade e confira
    que ela aparece na fila do Financeiro daquela unidade. Tente enviar outra pelo espaço pessoal e confira a recusa.
    Em **Admin → Usuários**, confira que o botão **Inativados pela folha** abre (vazio até a primeira noite).
11. **Voltar à imagem anterior.** A imagem antiga ignora as tabelas novas (só acrescentadas). O Financeiro e a
    Contabilidade voltam a ver todas as notas, e a rotina da noite para. Contas já desativadas pela folha continuam
    desativadas: reative à mão em **Admin → Usuários**.

## Antes de atualizar (unidade do colaborador, v.27)

Imagem `ghcr.io/enzononato/revsign:v2.21.1-revalle.27` (e `revsign-backup` com a mesma tag). Funcionamento das telas:
`unidades-e-acesso.md`.

O que muda: o espaço pessoal some e fica travado; cada pessoa confirma as próprias unidades na tela "Suas unidades";
quem vê o quê passa a vir do papel no time (Membro vê só o seu, Gerente vê o time); a página **Admin → Pessoas**
reúne tudo de cada pessoa.

1. **Backup antes** (seção "Backup antes de atualizar"). Desta vez é obrigatório: o **Organizar pelo RH** (passo 7)
   leva documentos de lugar em massa.
2. **Migração.** `20261130100000_revalle_unidade_colaborador` roda sozinha na subida e só ACRESCENTA (2 tabelas e 1
   tipo novos: a escolha de unidade e as tentativas de setor sem time). Nada existente é alterado. A data em que ela
   rodou marca quem entra em "Revisar papel": não rode de novo à mão.
3. **Variáveis.** Nenhuma nova. Confira que `NEXT_PRIVATE_REVALLE_PATRIMONIO_SENDER_EMAIL` está preenchida: é por ela
   que o Organizar pelo RH deixa os termos do Patrimônio onde estão. `COLABORADORES_DATABASE_URL` precisa responder
   para o Organizar pelo RH pôr as pessoas nas unidades.
4. **Atenção: a visibilidade muda na hora do deploy.** A partir da v.27, **todo Membro de time vê só o que enviou ou
   recebeu para assinar**. Na v.26, quem estava no time via o time todo (a não ser que o TI ligasse "Ver só o que
   enviou ou recebeu"). Chefes e coordenadores deixam de ver os documentos do setor até o TI marcar cada um como
   **Gerente** (passo 7.3). Faça o deploy fora do horário de trabalho e o passo 7 logo em seguida.
5. **Espaço pessoal travado.** Ninguém cria nem envia mais pelo espaço pessoal (nem o admin, nem pela API). O servidor
   recusa com "O espaço pessoal foi desativado. Use o time da sua unidade." A Caixa de entrada, os links de assinatura,
   o Patrimônio e os contratos para colaboradores seguem como antes.
6. **Integrações pela API.** Um token de API do espaço pessoal não cria nem envia mais nada. Antes do deploy, confira
   se alguma integração usa token ou webhook do espaço pessoal e recrie no time da unidade. Confira também se há
   organização que não é pessoal nem unidade (criada antes da v.27). Ela não fica travada e nela o dono não é limitado
   pelo papel. No SQL: `SELECT id, name FROM "Organisation" o WHERE type = 'ORGANISATION' AND NOT EXISTS (SELECT 1 FROM
   "RevalleUnit" u WHERE u."organisationId" = o.id);`. Se aparecer alguma, decida antes do deploy o que fazer com ela.
7. **Logo depois do deploy**, como admin, nesta ordem:
   1. Abra **Admin → Pessoas** e clique em **Organizar pelo RH**. Leia a prévia (nada é gravado). Confira quantas
      pessoas entram em unidade, quantos documentos vão e quem fica de fora, com o motivo. Se a prévia avisar "A conta
      do Patrimônio não foi encontrada", corrija a variável antes. Depois clique em **Organizar**. Pode rodar de novo
      quando quiser: só faz o que falta.
   2. Abra os filtros **Sem unidade** e **Diferenças com o RH**. Corrija cada pessoa com **Usar o do RH** ou em
      **Editar**. Quem apareceu na prévia como "setor sem time" precisa do time criado em **Unidades e times**; depois
      rode o Organizar pelo RH de novo.
   3. Abra o filtro **Revisar papel**. Ali estão os Membros que já estavam nas unidades antes da v.27 e que agora veem
      só o seu. **Quem precisa ver o setor inteiro** (chefe, coordenador, quem confere os documentos do time) tem de
      virar **Gerente**: **Editar**, marque Gerente no time e salve. Salvar tira a pessoa da lista, mesmo sem mudar
      nada.
   4. Abra o filtro **Financeiro e Contabilidade**. Em **Editar**, confira as unidades das notas que cada pessoa
      acompanha (**Notas fiscais que acompanha**). Ninguém pode ficar com "sem unidades: não vê nota nenhuma".
   5. Avise as pessoas: no próximo acesso, todas veem a tela **Suas unidades**, já preenchida (com o que o TI fez,
      senão com o RH). Basta conferir e salvar. Depois de salvo, só o TI muda. Quem tem dúvida fala com o TI.
   6. Os documentos do espaço pessoal do **admin do sistema** não vão para unidade nenhuma, nem quando ele confirma
      "Suas unidades". Ele continua abrindo o espaço pessoal pelo endereço.
   7. Detalhes em `unidades-e-acesso.md`, "Primeiros passos depois de atualizar".
8. **Muda o painel.** "Perfis" sai do menu do admin e vira um atalho para **Pessoas**. **Unidades e times** fica só
   para criar unidades e times. O botão "Levar as notas antigas" da v.26 foi substituído pelo **Organizar pelo RH**.
   Só o admin cria organizações.
9. **Conferência de primeiro uso.** Com uma conta de teste da empresa ainda sem escolha: abra o site e confira a tela
   **Suas unidades**; salve e confira que o envio abre no time do setor. Envie uma nota e confira a linha "Enviando
   pela unidade …" e a nota na fila do Financeiro da unidade. Com outra conta Membro do mesmo time, confira que ela não
   vê o documento. Abra um endereço antigo do espaço pessoal e confira que leva ao time da unidade.
10. **Voltar à imagem anterior.** A imagem v.26 ignora as tabelas novas (só acrescentadas). Mas: os Membros voltam a
    ver o time todo (a regra da v.26, com a chave "Ver só o que enviou ou recebeu" como estava), o espaço pessoal volta
    a aparecer e a aceitar envio, e os documentos já levados ficam nos times de unidade. Quem o Organizar pelo RH pôs
    numa unidade continua nela.

## Antes de atualizar (unidade ligada ao código do RH, v.28)

Imagem `ghcr.io/enzononato/revsign:v2.21.1-revalle.28` (e `revsign-backup` com a mesma tag). Funcionamento:
`unidades-e-acesso.md`.

O que muda: a base do RH traz a unidade como código (ex.: "RV-JZ") e o setor com o código no fim (ex.: "ESTAGIO -
JZ"). As unidades criadas com o nome ("Juazeiro") não achavam ninguém no RH: "Criar times a partir dos setores do RH"
criava 0 times e o preenchimento de "Suas unidades", o **Organizar pelo RH**, o **Usar o do RH** e as **Diferenças com
o RH** não achavam a unidade. Agora cada unidade tem o campo **Unidade no RH** (escolhido numa lista da base do RH) e o
nome do time sai do setor ajustado: sem o código no fim, com maiúsculas e acentos ("ESTAGIO - JZ" → "Estágio").

1. **Backup antes** (seção "Backup antes de atualizar"). O Organizar pelo RH (passo 4.4) leva documentos de lugar.
2. **Migração e variáveis.** Nenhuma migração e nenhuma variável nova. A base do RH continua só leitura.
3. **Times que já existem** não mudam de nome. Criar os times pelo RH não repete um time que já existe com o mesmo nome
   sem acento nem maiúsculas ("ESTAGIO" ou "Estagio" já contam como "Estágio").
4. **Logo depois do deploy**, como admin, nesta ordem:
   1. Abra **Admin → Unidades e times** e abra cada uma das 7 unidades.
   2. Em **Unidade no RH**, clique em **Trocar**, escolha o código da unidade na lista (ex.: "RV-JZ · 364 pessoas") e
      salve. Confira a contagem de pessoas antes de salvar: com o código errado, "Criar times" cria times errados, que
      precisam ser removidos à mão. Um código que outra unidade já usa aparece como "Usada por …" e não dá para
      escolher. Se a base do RH não responder, a tela mostra um campo de texto: digite o código exatamente como está na
      base.
   3. Na mesma unidade, clique em **Criar times a partir dos setores do RH**. Confira os times criados. Se o código da
      unidade terminar numa palavra comum (ex.: "-A") ou só em números, confira antes os setores do RH desse código: o
      fim " - A" ou " - 01" de um setor seria tirado do nome do time.
   4. Depois de fazer as 7: **Admin → Pessoas** → **Organizar pelo RH**. Leia a prévia, clique em **Organizar** e
      confira os filtros **Sem unidade** e **Diferenças com o RH** (como no passo 7 da v.27).
5. **Conferência de primeiro uso.** Numa unidade, a lista **Unidade no RH** mostra a contagem de pessoas ativas. Com
   uma conta de teste ainda sem escolha e com CPF vinculado, abra **Suas unidades** e confira que a unidade e o setor
   vêm preenchidos pelo RH.
6. **Voltar à imagem anterior.** A imagem v.27 continua lendo `RevalleUnit.hrUnitName` (agora com o código): a
   unidade passa a bater com o RH, mas os setores voltam a ser comparados com o nome cru ("ESTAGIO - JZ"), então os
   times novos ("Estágio") não batem com o setor. Os times criados ficam.
   **Atenção:** na v.27 o botão **Criar as que faltam (7)** volta a aparecer em **Unidades e times**, porque ela não
   reconhece as unidades pelo código. **Não clique**: criaria 7 unidades novas e vazias ("Juazeiro"… "Serrinha").

## Antes de atualizar (conferência da nota, v.29)

Imagem `ghcr.io/enzononato/revsign:v2.21.1-revalle.29` (e `revsign-backup` com a mesma tag). Funcionamento:
`notas-fiscais.md`, seção 11.

O que muda: cada nota fiscal ganha o bloco **"Conferência da nota"** (chave de acesso, número × chave, situação do CNPJ
do emitente na Receita, fornecedor × razão social e Revalle como destinatária) e o botão **Conferir na Receita**, com
que o Financeiro ou a Contabilidade registram "Conferida: nota válida" ou "Conferida: problema". Na lista, a marca da
conferência e o filtro "Com atenção na conferência"; na planilha, a coluna `conferencia` no fim.

1. **Backup antes** (seção "Backup antes de atualizar").
2. **Migração.** `20261201100000_revalle_conferir_nota` e `20261201110000_revalle_conferir_nota_incompleta`, só
   acrescentam (as tabelas `RevalleInvoiceCheck`, `RevalleInvoiceReceitaCheck` e `RevalleCnpjCache`, e a situação
   "incompleta"). Rodam sozinhas na subida.
3. **Variáveis novas no serviço App** (tabela "Serviço App"):
   - `NEXT_PRIVATE_REVALLE_COMPANY_CNPJS`: **preencha com os CNPJs da Revalle** (todas as empresas que recebem nota),
     separados por vírgula, com ou sem pontuação. Sem ela, a conferência "Revalle como destinatária" fica "Configure os
     CNPJs da Revalle" em todas as notas.
   - `NEXT_PRIVATE_REVALLE_CNPJ_LOOKUP`: não defina (a consulta do CNPJ do emitente fica ligada). `disabled` desliga.
   - `NEXT_PRIVATE_REVALLE_CNPJ_LOOKUP_URL`: **não defina** (só os testes usam).
4. **Rede.** O servidor passa a chamar `https://brasilapi.com.br` (só o CNPJ da chave da nota, de empresa). Se a VPS
   bloquear a saída, a conferência fica "Não foi possível consultar agora" e a nota aparece como **"Conferência:
   incompleta"**, sem travar nada; a consulta é tentada de novo sozinha depois de 1 hora (até 5 vezes).
5. **Conferência de primeiro uso.** Abra uma nota fiscal enviada como Financeiro: o bloco mostra "Conferindo a nota…" e,
   em alguns segundos, as cinco conferências. Confira "Destinatária: Revalle (…)" numa nota da Revalle. Clique em
   **Conferir na Receita** (abre o portal e copia a chave), marque "Conferida: nota válida" e confira a marca na lista.
   As notas de antes da v.29 são conferidas na primeira vez que alguém abre a página delas.
6. **Voltar à imagem anterior.** A v.28 ignora as tabelas novas. A planilha volta a terminar em `possivel_duplicada`.
   As marcações ficam guardadas e voltam a aparecer na v.29.

## Antes de atualizar (farol mensal, v.30)

Imagem `ghcr.io/enzononato/revsign:v2.21.1-revalle.30` (e `revsign-backup` com a mesma tag). Funcionamento: `farol.md`
(farol e Novidades) e `notas-fiscais.md` ("Corrigir a conta").

O que muda: a página **Admin → Farol mensal** (o resumo do mês, comparado com o mês anterior, com planilha e impressão),
a página **Novidades** (menu da conta: o que mudou em cada versão) e o botão **Corrigir conta** (antes "Trocar conta"),
que agora também aparece na lista **Notas fiscais**.

1. **Backup antes** (seção "Backup antes de atualizar").
2. **Migração.** `20261202100000_revalle_farol` roda sozinha na subida e só ACRESCENTA (a tabela
   `RevalleFarolSnapshot` e o tipo `RevalleFarolSource`). Nada existente é alterado.
3. **Variáveis.** Nenhuma nova. Confira que o serviço `revsign` tem `TZ=America/Bahia` (já pedido na v.26): a tarefa
   nova segue o fuso do container.
4. **Tarefa nova.** `internal.revalle-farol-monthly`, no dia 1 de cada mês às 06:00, grava o retrato do mês que fechou
   (todas as unidades e cada uma). Ela nasce com o app. Sem `TZ`, roda às 06:00 UTC (03:00 na Bahia), ainda no dia 1,
   e grava o mesmo mês. Retrato já gravado não muda se ela rodar de novo.
5. **Meses anteriores.** Não há retrato de meses antes da v.30: a página calcula na hora e avisa "Mês fechado sem
   retrato gravado". Para congelar novembro de 2026, abra o mês e clique em **Recalcular** (uma vez em "Todas as
   unidades" e, se quiser, em cada unidade).
6. **Desativar conta.** A partir desta versão, o "Desativar conta" de **Admin → Usuários** fica no histórico da conta
   (conta em "Contas inativadas à mão" no farol). As desativações à mão de antes não aparecem no farol.
7. **Conferência de primeiro uso.** Como admin, abra **Admin → Farol mensal**: o mês padrão é o último fechado. Troque
   para o mês corrente ("parcial") e confira que os números batem com o uso conhecido (documentos enviados, notas
   enviadas). Clique em **Baixar planilha (.csv)** e abra no Excel; clique em **Imprimir / PDF** e confira que só o
   farol sai. No menu da conta, abra **Novidades** e confira a v.30 no topo. No dia 2 do mês seguinte, abra o mês que
   fechou e confira "Retrato gravado em … 06:00".
8. **Voltar à imagem anterior.** A v.29 ignora a tabela nova (só acrescentada). Os retratos ficam guardados e voltam a
   aparecer na v.30.
9. **Reparar a mudança de 01/12 (obrigatório nesta versão).** Na v.27–v.29, o "Organizar pelo RH" (e salvar uma pessoa
   ou a tela "Suas unidades") podia levar o espaço pessoal de TODAS as pessoas para o time de uma só, quando havia
   contrato para colaboradores gravado. Em produção, em 01/12 04:29, quase tudo foi para Juazeiro · Estágio.
   1. Conferência (só leitura, no `psql` do `revsign-db`):
      `select count(*) from "RevalleCollaboratorContract" where "representativeEnvelopeId" is not null;` (mais que 0).
   2. **Admin → Pessoas → Reparar a mudança de 01/12.** Leia a prévia: "Onde estão agora" deve mostrar sobretudo
      Juazeiro · Estágio; em "De quem são", veja se há pessoas cuja unidade principal o TI mudou depois de 01/12 (os
      documentos delas também voltam e seguem para a unidade nova). Clique em **Reparar**.
   3. No resultado, clique em **Organizar pelo RH agora**, leia a prévia e confirme. Quem aparecer "sem time na unidade
      principal": ponha num time pelo **Editar** e rode o Organizar de novo.
   4. Confira: os documentos do ti3.csc em Serrinha · ADM; o Financeiro de Juazeiro sem notas de outras unidades.
   5. Rodar o reparo de novo mostra "Nada a reparar". Nota ainda em outra unidade: **Pessoas → Diferenças com o RH →
      Editar → Levar também as notas**, ou **Mudar de unidade** na página da nota.
10. **Mudar nota de unidade.** Na página da nota (admin): **Mudar de unidade** escolhe unidade e time; a nota vai com as
    versões e o motivo fica no histórico. Em **Pessoas → Editar**, ao mudar a unidade principal, o sistema pergunta se
    leva as notas já enviadas (padrão: Não).

## Atualizar a versão depois

0. Antes de trocar a versão, confirme que as DUAS imagens existem para a tag nova: `ghcr.io/enzononato/revsign:<tag>` e `ghcr.io/enzononato/revsign-backup:<tag>` (GitHub → Packages; os dois jobs de publicação são independentes e um pode falhar sozinho).
1. Em **Source**, troque o número da versão na imagem (`...:v2.21.1-revalle.N`).
2. Clique em **Deploy**.
3. Rode as checagens do passo 9. Faça o backup antes (seção "Backup antes de atualizar").

## Antes de atualizar (página da nota, v.31)

Imagem `ghcr.io/enzononato/revsign:v2.21.1-revalle.31` (e `revsign-backup` com a mesma tag). Funcionamento:
`notas-fiscais.md` ("Seletor de notas" e "O que a página mostra").

O que muda: só a tela da página da nota fiscal (cabeçalho, um só **Baixar**, o seletor de notas e a "Conferência da nota"
mais curta). Nada muda no que é gravado.

1. **Backup antes** (seção "Backup antes de atualizar").
2. **Migração e variáveis.** Nenhuma.
3. **Conferência de primeiro uso.** Abra uma nota de um envio com várias notas: o título cabe numa linha, **Baixar** lista
   os arquivos e cada aba mostra só o PDF e os cartões daquela nota. Na lista, clique em **Corrigir conta** de uma nota que
   não seja a primeira: a página abre nela, com o diálogo (feche sem gravar). Confira também no celular.
4. **Voltar à imagem anterior.** Sem cuidado especial: basta a tag da v.30.

## Antes de atualizar (times padrão, v.32)

Imagem `ghcr.io/enzononato/revsign:v2.21.1-revalle.32` (e `revsign-backup` com a mesma tag). Funcionamento:
`unidades-e-acesso.md` ("Times padrão", "Documentos acompanham a pessoa" e "Levar os documentos para o time de cada
pessoa").

O que muda: os mesmos 14 times em todas as unidades e **um time por pessoa**, o mesmo em todas as unidades dela. **Nada
muda sozinho no deploy:** ninguém vê a tela "Suas unidades" de novo, e nenhum documento sai do lugar, até o admin agir.

Faça os passos 4 a 8 fora do horário de trabalho: no passo 5 a tela aparece para todo mundo.

1. **Backup antes** (seção "Backup antes de atualizar").
2. **Migração** (`20261202200000_revalle_times_padrao`, roda sozinha no start): uma tabela nova (`RevalleStandardTeam`,
   vazia) e duas colunas novas, nulas, em `RevalleUnitChoice`. Nenhuma linha existente muda.
3. **Variáveis.** Nenhuma.
4. **Reparar primeiro, se ainda faltar.** Em **Admin → Pessoas → Reparar a mudança de 01/12**: se a prévia ainda mostra
   documentos, repare e organize **antes** de criar os times padrão e de mexer nos times das pessoas. **Juntar em…** e
   **Levar os documentos** são recusados enquanto o reparo tiver algo a devolver. Na v.32 o **Organizar** só põe a pessoa
   num time se o setor do RH tiver o nome de um dos 14; quem fica "sem time" é resolvido no passo 6, e os documentos do
   pessoal esperam.
   - Depois da v.32, o reparo pode voltar a mostrar um documento da mudança de 01/12 que estava certo, se o dono mudar de
     unidade principal ou deixar um modelo num time padrão. Rode **Reparar** e **Organizar** de novo: até lá, os dois
     botões ficam recusados.
   - **Tokens de API e webhooks, antes do passo 5.** Liste o que está preso a times de unidade (leitura):

     ```sql
     select o.name as unidade, t.name as time, 'token' as tipo, a.name as nome, a."lastUsedAt"::text as ultimo_uso
     from "ApiToken" a join "Team" t on t.id = a."teamId" join "Organisation" o on o.id = t."organisationId"
     join "RevalleUnit" u on u."organisationId" = o.id
     union all
     select o.name, t.name, 'webhook', split_part(w."webhookUrl", '/', 3), null
     from "Webhook" w join "Team" t on t.id = w."teamId" join "Organisation" o on o.id = t."organisationId"
     join "RevalleUnit" u on u."organisationId" = o.id
     order by 1, 2;
     ```

     O token age em nome do dono, que precisa estar no time: se o dono trocar de time (tela ou linha), o sistema que usa o
     token para de enviar. Crie o token no time novo e troque no sistema antes. O webhook é do time: o documento que sai
     dele passa a usar os do time novo.
5. **Criar os times padrão.** Em **Admin → Unidades e times**, no bloco **Times padrão**, clique em **Criar os times
   padrão**. A prévia mostra, por unidade, quantos são novos e quantos são aproveitados (mesmo nome, sem contar acento nem
   maiúsculas). Confirme. Pode levar cerca de um minuto. Depois, o bloco mostra a lista com pessoas e documentos e nenhum
   aviso de time faltando.
   - Se algum time falhar numa unidade, clique em **Criar os que faltam**. Até completar, quem já confirmou não vê a tela;
     quem nunca confirmou e já está numa unidade incompleta fica na tela (a Caixa de entrada funciona).
   - Na tela, "Notas fiscais que você acompanha" fica só para leitura para quem já tinha confirmado: mudar, só em Pessoas.
   - **A partir daqui cada pessoa da empresa vê a tela "Suas unidades" de novo, uma vez**, para escolher o time. Avise
     antes: "Escolha a sua unidade e o seu time. Depois de salvo, só o TI muda."
6. **Colocar as pessoas.** Em **Admin → Pessoas**, filtro **Falta o time padrão**: escolha o time direto na linha (grava
   na hora). Quem ainda não tem unidade ganha também a escolha da unidade. Use a unidade e a busca para ir por partes, e
   **Mostrar quem ainda falta** para as próximas. Quem o TI já colocou vê a tela preenchida e só confirma.
7. **Levar os documentos.** Ainda em Pessoas, **Levar os documentos para o time de cada pessoa**: leia a prévia (as notas
   que mudam de unidade aparecem à parte) e confirme. Repita quando quiser, enquanto ajusta os times.
8. **Revisar papel.** No filtro **Revisar papel** aparece quem era Gerente e trocou de time. Marque **Gerente** em
   **Editar** quem precisa ver o time novo inteiro.
9. **Times antigos.** Na página de cada unidade, **Times antigos → Juntar em…** leva quem sobrou e o resto dos documentos
   e modelos para um time padrão (as pastas vão junto). Depois, remova o time vazio. Se ele tem **token de API ou webhook**,
   crie outro no time padrão, troque no sistema que o usa e só então tire o antigo. Nas configurações do time (tela do
   Documenso), renomear e excluir time de unidade não existe mais: só por aqui.
10. **Conferência de primeiro uso.** Entre com uma conta comum: a tela aparece uma vez, salva e some; o documento que a
    pessoa enviou antes abre no time novo. Um link antigo do painel, com o endereço do time antigo, deixa de abrir para
    quem saiu dele: abra pela lista de documentos.
11. **Voltar à imagem anterior (v.31 ou v.30).** Basta a tag: ela ignora a tabela e as colunas novas. Os times criados, os times
    das pessoas e os documentos ficam como estão. Nela o painel volta a aceitar mais de um time por pessoa.

## Antes de atualizar (documentos para o admin, v.33)

Imagem `ghcr.io/enzononato/revsign:v2.21.1-revalle.33` (e `revsign-backup` com a mesma tag). Funcionamento:
`admin-documentos.md`.

O que muda: **Admin → Documentos** vira a lista de todos os documentos, para todo administrador do sistema, com quem falta
assinar. O conteúdo (PDF) dos documentos dos outros passa a depender da permissão **Ver o conteúdo de todos os documentos**,
que só existe com a variável do passo 3.

1. **Backup antes** (seção "Backup antes de atualizar").
2. **Migração** (`20261203100000_revalle_admin_conteudo`, roda sozinha no start): duas tabelas novas e vazias
   (`RevalleContentGrant` e `RevalleContentAccessLog`). Nenhuma linha existente muda.
3. **Variável nova:** `NEXT_PRIVATE_REVALLE_CONTENT_OWNERS`, com o e-mail do dono da permissão (vários, separados por
   vírgula). Use o e-mail com que a pessoa entra no RevSign. A conta precisa estar ativa e ser administradora do sistema.
   - **Sem a variável:** ninguém vê o conteúdo em Admin → Documentos, nada é registrado e o acesso continua como na v.32 (o
     admin que é só Membro de um time vê o time inteiro).
   - **Com a variável:** só os donos, e os administradores que eles escolherem, veem o conteúdo de todos. Os outros
     administradores passam a seguir o papel no time nos documentos comuns. O que enviaram ou receberam, as notas fiscais e os
     Contratos para colaboradores continuam iguais.
   - **E-mail digitado errado:** a variável conta como preenchida e a proteção vale. O pedaço que não é um e-mail é ignorado, e
     o painel do admin mostra um aviso (sem o valor). Corrija e clique em **Deploy**.
   - **A permissão é só leitura**, também na tela do time: quem só tem a permissão não edita, não reenvia e não cancela.
4. **Antes de preencher, confira quem já vê times pelo papel.** Em **Admin → Pessoas**, abra cada administrador: quem "criou a
   unidade", "administra a unidade" ou é Gerente continua vendo os times dela, sem a permissão. Deixe poucos administradores.
5. **Conferência de primeiro uso.**
   1. Com a conta do dono: o menu do admin mostra **Acessos ao conteúdo**. Abra um documento de outra pessoa em **Admin →
      Documentos**, clique em **Ver o PDF** e confira a linha em **Acessos ao conteúdo**, com o seu nome e o IP.
   2. Com outro administrador: a lista aparece, e a página do documento diz que o conteúdo só abre para quem tem a permissão.
   3. Para dar a permissão: **Admin → Pessoas → Editar**, na conta do administrador.
6. **Também muda, mesmo com a variável vazia** (lista completa em `admin-documentos.md`). A conta desativada não abre mais o
   painel do admin, nem com a sessão aberta. O painel não recebe mais tokens de assinatura nem o desenho da assinatura salva. O
   endereço da organização pessoal (`/o/...`) e das configurações dela leva aos documentos do time da unidade,
   como o do time pessoal já fazia (o admin do sistema continua abrindo). E um e-mail com `_` (ex.: `a_b@`) deixa de casar com
   outro parecido (`axb@`): antes, quem tinha `_` no e-mail podia ver documentos recebidos por outra pessoa.
7. **Voltar à imagem anterior (v.32).** Basta a tag: ela ignora as tabelas novas e a variável. Nela, todo admin Membro de um
   time volta a ver o time inteiro, sem registro.

## Antes de atualizar (envio de 1 por minuto nos contratos, v.34)

Imagem `ghcr.io/enzononato/revsign:v2.21.1-revalle.34` (e `revsign-backup` com a mesma tag). Funcionamento:
`contrato-colaboradores.md`, seção "Depois de enviar".

O que muda: a fila do **Contrato para colaboradores** deixa de sair em lotes a cada 15 minutos (25 de uma vez, no padrão
antigo) e passa a sair **espaçada, a cada minuto**. O padrão cai de 100 para **60 por hora**, ou seja, 1 convite por minuto.

1. **Backup antes** (seção "Backup antes de atualizar").
2. **Sem migração.**
3. **Variável.** `NEXT_PRIVATE_REVALLE_BULK_SEND_PER_HOUR`:
   - **não definida:** 60 por hora (1 por minuto);
   - **definida:** o valor é repartido pelos 60 minutos. Se ela está com `100` no EasyPanel e você quer 60, troque para
     `60` ou apague a linha.
4. **O limite do cPanel vale para todos os e-mails da conta**, não só para os convites do contrato: o código de 6 dígitos,
   os avisos de assinatura, os convites dos outros documentos e as notas fiscais saem pela mesma conta. Deixe folga.
5. **Contrato que já está enviando** continua de onde parou, no ritmo novo. Nada é reenviado.
6. **O registro de tarefas cresce mais:** a varredura grava uma linha em `BackgroundJob` por minuto (cerca de 1.440 por
   dia). São linhas pequenas; não precisa fazer nada.
7. **Voltar à imagem anterior (v.33).** Basta a tag: volta para os lotes a cada 15 minutos, com o padrão de 100 por hora.

## Antes de atualizar (histórico de cada pessoa no contrato, v.35)

Imagem `ghcr.io/enzononato/revsign:v2.21.1-revalle.35` (e `revsign-backup` com a mesma tag). Funcionamento:
`contrato-colaboradores.md`, seção "Página de acompanhamento".

O que muda: na página do **Contrato para colaboradores**, cada pessoa passa a mostrar **Enviado em**, **Abriu em**,
**Assinou em** ou **Recusou em** e **Reenvios**, e o botão **Ver histórico** abre a linha do tempo do documento dela. A
planilha **Baixar situação** ganha essas colunas (e quando entrou na fila, quando falhou e o motivo da falha, cada um em
coluna própria).

1. **Backup antes** (seção "Backup antes de atualizar").
2. **Sem migração.** As datas vêm do que já era gravado (a fila, o destinatário e o histórico de cada documento). Contratos
   já enviados mostram tudo desde o começo, sem fazer nada.
3. **Sem variável nova.**
4. **Planilha com colunas novas.** Quem usa a planilha "Baixar situação" em outra planilha ou fórmula precisa ajustar: as
   colunas agora são nome; e-mail; CPF; situação; entrou na fila em; enviado em; abriu em; assinou em; recusou em;
   reenvios; falhou em; motivo da falha. A antiga coluna "data" saiu.
5. **Voltar à imagem anterior (v.34).** Basta a tag: a página volta a mostrar uma data só por pessoa. Nada é apagado.

## Antes de atualizar (nome do colaborador no contrato, v.36)

Imagem `ghcr.io/enzononato/revsign:v2.21.1-revalle.36` (e `revsign-backup` com a mesma tag). Funcionamento:
`contrato-colaboradores.md`, seção "1. Contrato".

O que muda: no assistente do **Contrato para colaboradores** há um terceiro quadro, opcional, **Nome do colaborador**.
Com ele, o PDF de cada colaborador sai com o nome dele (o do RH) em maiúsculas naquele lugar, sobre um retângulo branco. O
documento do representante não muda; sem o quadro, nada muda.

1. **Backup antes** (seção "Backup antes de atualizar").
2. **Migração** (`20261207100000_revalle_contrato_nome_colaborador`, roda sozinha no start): só acrescenta a coluna
   `nameRect` (vazia) em `RevalleCollaboratorContract`. Nenhum contrato existente muda: já enviados e os da v.21 continuam
   como estão.
3. **Sem variável nova.** A fonte do nome é a Inter em negrito, que já vem na imagem (`/fonts/inter-bold.ttf`).
4. **Voltar à imagem anterior (v.35).** Basta a tag: a coluna nova fica no banco e é ignorada. Contratos criados com o
   quadro que ainda estiverem criando documentos passam a criá-los sem o nome; os documentos já criados mantêm o nome.

## Antes de atualizar (contrato em Word, v.37)

Imagem `ghcr.io/enzononato/revsign:v2.21.1-revalle.37` (e `revsign-backup` com a mesma tag). Funcionamento:
`contrato-colaboradores.md`, seção "Contrato em Word (v.37)".

O que muda: no **Contrato para colaboradores**, o contrato pode subir em **Word (.docx)** com campos como `{{NOME}}`,
`{{CPF}}`, `{{RG}}` e `{{ENDEREÇO}}`. Cada colaborador recebe o PDF com os dados dele no próprio texto. Quem converte o
Word em PDF é um serviço novo, o **Gotenberg**. Sem ele, o contrato em PDF continua funcionando como antes; só o Word
fica desligado. Também: na página de assinatura dos documentos do contrato, "Documento enviado por" mostra o
representante (antes mostrava o administrador).

1. **Backup antes** (seção "Backup antes de atualizar").
2. **Criar o serviço Gotenberg** (uma vez), no mesmo projeto do `revsign`:
   1. **+ Service** → **App**. Em **Service Name**, escreva `revsign-gotenberg` → **Create**.
   2. Aba **Source** → **Docker Image** → `gotenberg/gotenberg:9.13.0-libreoffice` → **Save**.
   3. **Não crie domínio** nem publique porta para ele. O Gotenberg não tem senha: ele só pode ser alcançado de dentro
      da VPS, pelo nome interno.
   4. Aba **Resources** (se houver): memória de pelo menos **1 GB** (o LibreOffice usa uns 300 a 500 MB convertendo).
   5. **Deploy** e espere ficar verde. A porta interna é a **3000**.
   6. O nome interno é `<projeto>_revsign-gotenberg` (o mesmo formato do banco no passo 2; por exemplo,
      `revsign_revsign-gotenberg` se o projeto se chama `revsign`).
3. **Variável nova no `revsign`** (aba **Environment**):
   `NEXT_PRIVATE_REVALLE_GOTENBERG_URL=http://<projeto>_revsign-gotenberg:3000` → **Save**.
4. **Trocar a tag** do `revsign` e do `revsign-backup` para `v2.21.1-revalle.37` → **Deploy**. Indo direto da v.36 para a
   v.38, use a tag `v2.21.1-revalle.38` (ela traz tudo da v.37) e siga também a seção da v.38.
5. **Migração** (`20261209100000_revalle_contrato_modelo_word`, roda sozinha no start): cria a tabela `RevalleWordModel`
   (o Word de cada contrato) e a coluna `wordModelId` (vazia) em `RevalleCollaboratorContract`. Nenhum contrato existente
   muda.
6. **Conferir:** em **Contratos para colaboradores → Novo contrato**, suba um .docx com `{{NOME}}`. Em poucos segundos
   aparecem a prévia e a lista "Campos do Word". Se aparecer "A conversão de Word não está ligada neste servidor", falta a
   variável do passo 3; se aparecer "A conversão do Word não respondeu", o `revsign-gotenberg` está parado ou o nome
   interno está errado.
7. **Fontes:** o Gotenberg traz fontes com as mesmas medidas de Arial, Times New Roman, Calibri e Cambria. Um Word com
   outra fonte (rara) sai com uma parecida; confira no **Ver o exemplo** do passo 3 do assistente.
8. **Planilhas `.xls` antigas** (como as do DP) não são lidas: abra no Excel e use **Salvar como → .xlsx**.
9. **Voltar à imagem anterior (v.36).** Basta a tag: a tabela e a coluna novas ficam no banco e são ignoradas. Um contrato
   em Word que ainda estiver criando documentos passaria a criá-los com o PDF do modelo (com os campos à mostra): termine
   ou pause esses contratos antes de voltar. O serviço `revsign-gotenberg` pode ficar parado.

## Quando o envio de e-mails para (v.71)

O administrador do sistema vê o aviso vermelho no topo de qualquer tela. Ele acende com 3 falhas de conexão seguidas em pelo
menos 2 minutos, ou com 2 recusas de senha.

| O aviso diz | O que conferir |
|---|---|
| Não consegue falar com o servidor de e-mail | Se o servidor de e-mail está no ar, e se o firewall dele bloqueou o IP da VPS (no cPanel/WHM, costuma ser o cPHulk ou o CSF) |
| Recusou o usuário ou a senha | `NEXT_PRIVATE_SMTP_USERNAME` e `NEXT_PRIVATE_SMTP_PASSWORD`, no EasyPanel. Depois de corrigir, faça o deploy |

**Testar a conexão pelo Console do serviço `revsign`** (EasyPanel → serviço → **Console**). Nenhum comando mostra usuário nem
senha. Não cole senha no Console.

1. A porta abre? O primeiro é o servidor configurado; o segundo serve de comparação:

   ```sh
   node -e "const e=process.env;for(const [h,p] of [[e.NEXT_PRIVATE_SMTP_HOST,+e.NEXT_PRIVATE_SMTP_PORT],['smtp.gmail.com',465]]){const n=h===e.NEXT_PRIVATE_SMTP_HOST?'servidor configurado':h;const s=require('net').connect(p,h);s.setTimeout(8000);s.on('connect',()=>{console.log(n,'OK');s.destroy()});s.on('timeout',()=>{console.log(n,'BLOQUEADO');s.destroy()});s.on('error',x=>console.log(n,x.code))}"
   ```

   - os dois `OK`: a rede está boa; siga para o passo 2;
   - só o configurado `BLOQUEADO` ou `ETIMEDOUT`: o servidor de e-mail caiu ou o firewall dele bloqueou a VPS;
   - `ECONNREFUSED`: o servidor responde, mas não nessa porta; `ENOTFOUND`: o nome está errado ou o DNS caiu;
   - os dois `BLOQUEADO`: a VPS está sem saída para a porta 465. Fale com a hospedagem.
2. Usuário e senha valem? Só entra no servidor, sem mandar e-mail:

   ```sh
   cd /app/apps/remix && node -e "const e=process.env;require('nodemailer').createTransport({host:e.NEXT_PRIVATE_SMTP_HOST,port:+e.NEXT_PRIVATE_SMTP_PORT,secure:e.NEXT_PRIVATE_SMTP_SECURE==='true',auth:{user:e.NEXT_PRIVATE_SMTP_USERNAME,pass:e.NEXT_PRIVATE_SMTP_PASSWORD},connectionTimeout:15000}).verify().then(()=>console.log('OK')).catch(x=>console.log('FALHOU',x.code))"
   ```

   `FALHOU EAUTH` = usuário ou senha; `ESOCKET` ou `ETIMEDOUT` = conexão (passo 1). Não repita muitas vezes: o provedor pode bloquear a conta.
3. Clique em **Testar agora** no aviso (uma vez por minuto). Voltou: o aviso some, e a fila sai sozinha.

**O que o RevSign faz sozinho**

- Sem conexão, tenta depois de 2, 5, 10 e 15 minutos e, daí em diante, a cada 15. Com senha recusada, **não tenta**: só uma vez
  quando o serviço sobe, ou pelo botão.
- Convites e avisos de conclusão que não chegaram ao servidor ficam na fila (`RevalleHeldEmail`) por até 72 horas e saem a no
  máximo 5 por minuto, dentro do `NEXT_PRIVATE_REVALLE_SMTP_PER_HOUR`. Os lembretes saem na próxima rodada deles.
- O que ficou em dúvida (a conexão caiu no meio do envio) ou passou das 72 horas pede "Reenviar" na página do documento.
- Na volta, os administradores recebem um resumo por e-mail.
- O log do `revsign` traz `[RevSign] convite não saiu` e `[RevSign] fila do e-mail: não saiu`, sem o e-mail da pessoa.

## Antes de atualizar (assinatura padrão com o selo, v.74)

**Sem migração e sem variável nova.** Se a produção está antes da v.73, siga também a seção dela (a migração dela roda na
mesma subida, com um deploy só).

1. **Backup antes** (seção "Backup antes de atualizar").
2. **Trocar a tag** do `revsign` e do `revsign-backup` para `v2.21.1-revalle.74` → **Deploy**.
3. **Conferir na tela:** abra um documento de teste para assinar. No lugar do quadro de desenhar há o aviso de que o selo entra
   na conclusão. Conclua e baixe o PDF: o campo traz a logo e as 5 linhas.
4. **O que as pessoas vão notar:** ninguém desenha, digita nem envia imagem, e o cadastro e o perfil não pedem assinatura. Quem
   desenhou e não concluiu recebe só o selo. Documentos já concluídos não mudam.
5. **Voltar para a v.73:** a tag basta. O que foi concluído na v.74 continua válido. Quem criou a conta na v.74 não tem
   assinatura no perfil, e a v.73 pede uma para salvar o perfil.

## Antes de atualizar (identidade de quem assina, v.73)

**Migração nova** (`20261231120000_revalle_v73_identidade`; roda sozinha na subida): duas colunas em `RevalleOwnerCheck` e a
revisão dos documentos **ainda não assinados** que tinham sido reconhecidos só pelo e-mail do RH: a pessoa confirma CPF e data
ao abrir. Assinados não mudam. **Sem variável nova.** Se a produção está antes da v.72, siga também a seção dela.

1. **Backup antes** (seção "Backup antes de atualizar").
2. **Trocar a tag** do `revsign` e do `revsign-backup` para `v2.21.1-revalle.73` → **Deploy**.
3. **Conferir na tela:** em **Admin → Pessoas**, abra o filtro **Conferir identidade**. Cada conta mostra o motivo em **Editar**.
4. **Conta usada por outra pessoa:** **Editar → E-mail mudou de dono**, busque o nome em **Quem usa este e-mail agora?**,
   escolha e clique em **Marcar**. A pessoa cria uma senha em "Esqueci minha senha", entra e confirma CPF e data.
5. **O que as pessoas vão notar:** quem era reconhecido só pelo e-mail do RH (sem "CPF vinculado" em Pessoas) informa CPF e data
   **uma vez**, na próxima assinatura. O cadastro passa a pedir CPF e data de todos. Quem tem no RH um e-mail diferente do que usa
   fica com o documento bloqueado: resolva pelo passo 4, que também desbloqueia.
6. **Voltar para a v.72:** a tag basta, mas ela volta a confiar no e-mail do RH e ignora a pessoa escolhida no passo 4. Antes de
   voltar, desfaça as marcas pendentes (filtro **Aguardando confirmar**).

## Antes de atualizar (centro de custo nos contratos, v.72)

**Migração nova, só de acréscimo** (`20261229200000_revalle_v72_departamento`; roda sozinha na subida): a coluna `department`
em `RevalleHrPerson`. **Sem variável nova.** Se a produção ainda está antes da v.71, siga também a seção dela, com um deploy só.

1. **Backup antes** (seção "Backup antes de atualizar").
2. **Trocar a tag** do `revsign` e do `revsign-backup` para `v2.21.1-revalle.72` → **Deploy**.
3. **Esperar a cópia do Sólides.** Na subida, o RevSign vê que a cópia não tem o departamento e atualiza sozinho, em segundo
   plano (o log diz "cópia do Sólides sem o departamento"). Até terminar, o centro de custo aparece com o setor sem a cidade
   ("Distribuição"). Se demorar, **Admin → Pessoas → Atualizar agora**.
4. **Conferir na tela:** abra um contrato em **Contratos para colaboradores**: a coluna **Centro de custo** mostra
   "[CIDADE] - Setor", e o filtro **Todos os centros de custo** aparece embaixo da busca.
5. **Planilha com coluna nova.** "Baixar situação" ganha **centro de custo** no fim; as outras colunas não mudam de lugar.
6. **Voltar para a v.71:** a tag basta. A coluna fica no banco sem uso.

## Antes de atualizar (links de assinatura e e-mail parado, v.71)

**Migração nova, só de acréscimo** (`20261229120000_revalle_v71_email_health`; roda sozinha na subida): colunas em
`RevalleSmtpStatus` e as tabelas `RevalleSmtpOutage` e `RevalleHeldEmail`. **Sem variável nova.**

1. **Backup antes** (seção "Backup antes de atualizar").
2. **Trocar a tag** do `revsign` e do `revsign-backup` para `v2.21.1-revalle.71` → **Deploy**.
3. **Conferir na tela:**
   - com o e-mail funcionando, nenhum aviso vermelho no topo, nem para o administrador;
   - com uma conta de **Membro** que recebeu um documento de outra pessoa, o menu "…" não tem **Links de Assinatura** e o quadro
     Destinatários não tem o ícone de copiar. Para quem enviou, os dois continuam;
   - envie um documento de teste a você mesmo: o convite chega e o passo é **Enviado**.
4. **Convites que falharam antes desta versão não entram na fila.** Reenvie esses à mão, na página de cada documento.
5. **Integrações pela API:** o token age como a pessoa dele. Quem só recebeu o documento passa a receber `token` vazio dos
   outros destinatários (e `signingUrl` vazio na v1). Integração que copia link tem de usar o token de quem enviou, ou de um
   Gerente do time.
6. **Voltar para a v.70:** a tag basta. As tabelas e colunas novas ficam no banco sem uso. O que estiver na fila **não sai** na
   v.70: antes de voltar, espere o aviso dizer que não há convite na fila, ou anote os documentos com "Convite ainda não saiu" e
   reenvie depois. Os links voltam a aparecer para quem só recebeu. Ao subir a v.71 de novo, a fila de menos de 72 horas continua,
   e o que foi reenviado nesse meio-tempo não sai outra vez.

## Antes de atualizar (só altera quem pode, v.70)

**Sem migração e sem variável nova.** Se a produção ainda está antes da v.69, siga também as seções dela, com um deploy só.

1. **Backup antes** (seção "Backup antes de atualizar").
2. **Trocar a tag** do `revsign` e do `revsign-backup` para `v2.21.1-revalle.70` → **Deploy**.
3. **Conferir na tela**, com uma conta de **Membro** que recebeu um documento de outra pessoa do mesmo time:
   - o menu "…" do documento não tem **Editar**, **Renomear**, **Mover para Pasta** nem **Reenviar**, e tem **Baixar** e
     **Duplicar**;
   - o endereço do editor (`…/documents/<id>/edit`) mostra "Você não pode alterar este documento";
   - a pasta criada por outra pessoa não tem o menu "⋮";
   - **Configurações → Organizações** não tem **Sair** na linha da unidade e explica o motivo.
4. **O que muda para quem usa:** o Membro que mexia no documento que só recebeu, ou na pasta de um colega, passa a pedir a quem
   enviou ou ao Gerente. Quem precisa cuidar dos documentos do setor inteiro tem de ser **Gerente** do time (**Admin → Pessoas →
   Editar**).
5. **Integrações pela API:** o token age como a pessoa dele. Alterar documento que ela só recebeu responde `403`
   (`REVALLE_DOCUMENT_CHANGE_FORBIDDEN`); documento que ela não vê, `404`. Pasta de outra pessoa: `403`. Confira se a conta de cada
   token enviou os documentos que a integração altera, ou é Gerente do time.
6. **Voltar para a v.69:** a tag basta. Nada fica no banco. As três permissões voltam a ser como eram.

## Antes de atualizar (documento assinado nunca é excluído, v.69)

**Migração nova, só de acréscimo** (`20261229000000_revalle_v69_exclusao`; roda sozinha na subida): a tabela
`RevalleArchivedDocument` (o que cada pessoa arquivou), as funções `revalle_*` e o gatilho `revalle_protect_signed` em
`Envelope`, `Recipient`, `EnvelopeItem`, `DocumentAuditLog`, `Signature` e `RevalleSignatureProof`. Nenhum documento muda.
**Sem variável nova.** Se a produção ainda está antes da v.68, siga também as seções dela, com um deploy só.

1. **Backup antes** (seção "Backup antes de atualizar").
2. **Trocar a tag** do `revsign` e do `revsign-backup` para `v2.21.1-revalle.69` → **Deploy**.
3. **Conferir o gatilho** no banco (têm de vir 6 linhas, todas com `O`):

   ```sql
   SELECT tgrelid::regclass, tgenabled FROM pg_trigger WHERE tgname = 'revalle_protect_signed';
   ```

4. **Conferir na tela:** num documento assinado, o menu "…" mostra **Arquivar** e não mostra **Excluir**. Em **Admin →
   Documentos**, a situação **Assinado e excluído (antes da trava)** lista os que alguém excluiu antes desta versão. É só
   consulta: nada é restaurado.
5. **O que muda para quem usa:** ninguém exclui documento assinado, nem o administrador. Sem assinatura, exclui quem enviou, ou
   o Gerente ou Administrador do time. O "Ocultar" antigo virou **Arquivar**, e o que estava oculto aparece em **Arquivados**.
   Integração pela API que exclui documento recebe `409` no assinado e `403` sem permissão.
6. **Voltar para a v.68:** a tag basta. O gatilho continua no banco e protege: na v.68, excluir um pendente que já tem
   assinatura dá erro, e nada é apagado. O que foi arquivado volta a aparecer nas listas. O que a v.68 faz por conta dela
   (tirar das listas o concluído que alguém "exclui") volta a acontecer, sem apagar nada. Para tirar também do banco (só se for
   ficar na v.68), com o app parado:

   ```sql
   DROP FUNCTION IF EXISTS revalle_protect_signed_envelope() CASCADE;
   DROP FUNCTION IF EXISTS revalle_protect_signed_recipient() CASCADE;
   DROP FUNCTION IF EXISTS revalle_protect_signed_child() CASCADE;
   DROP FUNCTION IF EXISTS revalle_protect_signed_proof() CASCADE;
   DROP FUNCTION IF EXISTS revalle_refuse_signed_delete(TEXT, TEXT);
   DROP FUNCTION IF EXISTS revalle_document_is_signed(TEXT);
   DROP TABLE IF EXISTS "RevalleArchivedDocument";
   DELETE FROM "_prisma_migrations" WHERE migration_name = '20261229000000_revalle_v69_exclusao';
   ```

### Caso legal: apagar um documento assinado (só a TI, direto no banco)

O sistema não tem botão para isso, de propósito. Só com pedido por escrito do Jurídico ou ordem judicial, guardado fora do
RevSign com o motivo, quem autorizou e o código do documento. O pedido de um titular de dados não basta sozinho: quem decide é
o Jurídico.

1. Faça um backup e anote o `id` do documento (`envelope_…`), o título e os códigos de verificação.
2. No `psql`, troque o `id` nas **duas** linhas e rode tudo numa transação só. O gatilho é desligado apenas dentro dela; durante
   esse instante, as outras gravações nessas tabelas esperam:

   ```sql
   BEGIN;
   ALTER TABLE "Envelope" DISABLE TRIGGER "revalle_protect_signed";
   ALTER TABLE "Recipient" DISABLE TRIGGER "revalle_protect_signed";
   ALTER TABLE "EnvelopeItem" DISABLE TRIGGER "revalle_protect_signed";
   ALTER TABLE "DocumentAuditLog" DISABLE TRIGGER "revalle_protect_signed";
   ALTER TABLE "Signature" DISABLE TRIGGER "revalle_protect_signed";
   ALTER TABLE "RevalleSignatureProof" DISABLE TRIGGER "revalle_protect_signed";

   CREATE TEMP TABLE pdf_do_caso ON COMMIT DROP AS
     SELECT "documentDataId" AS id FROM "EnvelopeItem" WHERE "envelopeId" = 'envelope_TROCAR';
   DELETE FROM "Envelope" WHERE id = 'envelope_TROCAR';          -- tem de responder DELETE 1
   DELETE FROM "DocumentData" WHERE id IN (SELECT id FROM pdf_do_caso);

   ALTER TABLE "Envelope" ENABLE TRIGGER "revalle_protect_signed";
   ALTER TABLE "Recipient" ENABLE TRIGGER "revalle_protect_signed";
   ALTER TABLE "EnvelopeItem" ENABLE TRIGGER "revalle_protect_signed";
   ALTER TABLE "DocumentAuditLog" ENABLE TRIGGER "revalle_protect_signed";
   ALTER TABLE "Signature" ENABLE TRIGGER "revalle_protect_signed";
   ALTER TABLE "RevalleSignatureProof" ENABLE TRIGGER "revalle_protect_signed";
   COMMIT;                                                        -- ou ROLLBACK, se não veio DELETE 1
   ```

3. Rode de novo a consulta do passo 3 do deploy: as 6 linhas têm de estar com `O`.
4. O documento continua nos **backups** até eles vencerem, e nas cópias que as pessoas baixaram ou receberam por e-mail. Diga
   isso no registro do caso.

O gatilho não cobre `TRUNCATE` nem `UPDATE` feito direto no banco, e o dono do banco consegue desligá-lo. Ele protege do
sistema e do engano, não de quem tem a senha do banco.

## Antes de atualizar (manual completo, v.68)

Só conteúdo da Ajuda: **sem migração e sem variável nova**. Troque a tag do `revsign` e do `revsign-backup` para
`v2.21.1-revalle.68` e faça o **Deploy**. Se a produção ainda está antes da v.67, siga também a seção dela, com um deploy só.
Conferir: em **Ajuda**, busque "pasta" e abra "Organizar os documentos em pastas". Voltar para a v.67: só a tag.

## Antes de atualizar (Ajuda e servidor MCP, v.67)

**Migração nova, só de acréscimo** (`20261228200000_revalle_v67_ajuda_mcp`: tabelas `RevalleHelpAiUser`,
`RevalleMcpConnection`, `RevalleMcpAuthCode` e `RevalleMcpToken`; roda sozinha na subida). **Sem variável nova.** Se a
produção ainda está antes da v.66, siga também os passos das versões anteriores, com um deploy só.

1. **Backup antes** (seção "Backup antes de atualizar").
2. **Conferir `NEXT_PUBLIC_WEBAPP_URL`:** é o endereço público do RevSign, com `https://` e **sem barra no fim**. O endereço
   que as pessoas colam no Claude e no ChatGPT sai dela (`<endereço>/api/mcp`), e os dois comparam letra por letra.
3. **Proxy (EasyPanel):** o domínio do RevSign tem de passar para o app, sem senha, sem regra e sem cache, também
   `/.well-known/oauth-protected-resource`, `/.well-known/oauth-protected-resource/api/mcp`,
   `/.well-known/oauth-authorization-server` e `/api/mcp`. Com o domínio inteiro apontado para o app não há nada a mudar. O
   Claude e o ChatGPT chamam da internet: se houver firewall ou bloqueio por país, libere as faixas publicadas pela
   Anthropic e pela OpenAI.
4. **Saída para a internet:** o app busca, por https, o documento público do aplicativo em `claude.ai` e `chatgpt.com`. Sem
   essa saída, a tela de autorização mostra "Pedido de conexão inválido".
5. **Trocar a tag** do `revsign` e do `revsign-backup` para `v2.21.1-revalle.67` → **Deploy**.
6. **O que muda para quem usa:** item **Ajuda** no menu (qualquer conta); administradores veem na Ajuda a parte **Usar no
   Claude ou no ChatGPT**; em **Pessoas → Editar** há o perfil **Usar a IA de ajuda**, desligado para todos.
7. **Conferir**, trocando o endereço pelo do RevSign:

   ```bash
   curl -s https://<endereço>/.well-known/oauth-protected-resource/api/mcp   # "resource" igual a https://<endereço>/api/mcp
   curl -s https://<endereço>/.well-known/oauth-authorization-server         # "issuer" igual a https://<endereço>
   curl -si -X POST https://<endereço>/api/mcp | grep -i 'HTTP/\|www-authenticate'   # 401 com resource_metadata
   ```

   Depois conecte uma conta de administrador no Claude e faça uma pergunta (passo a passo em `ajuda-e-mcp.md`).
8. **Desligar só a IA, sem voltar a versão:** bloqueie `/api/mcp` no proxy. Para cortar todas as conexões, com o banco:
   `UPDATE "RevalleMcpConnection" SET "revokedAt" = now(), "revokedReason" = 'ACCESS' WHERE "revokedAt" IS NULL;`
9. **Voltar para a v.66:** a tag basta (a v.66 ignora as tabelas novas). Para tirá-las também (só se for ficar na v.66), com
   o app parado:

   ```sql
   DROP TABLE IF EXISTS "RevalleMcpToken";
   DROP TABLE IF EXISTS "RevalleMcpAuthCode";
   DROP TABLE IF EXISTS "RevalleMcpConnection";
   DROP TABLE IF EXISTS "RevalleHelpAiUser";
   DELETE FROM "_prisma_migrations" WHERE migration_name = '20261228200000_revalle_v67_ajuda_mcp';
   ```

## Antes de atualizar (conferência do titular na troca da chave PIX, v.66)

**Vá direto da v.64 para a v.66** (ela traz a v.65; siga também os passos da v.65 logo abaixo, mas faça um deploy só,
com a tag `.66`). **Sem migração nova** (a da v.65 roda na subida, se ainda não rodou). **Sem variável nova.**

1. **Backup antes** (seção "Backup antes de atualizar").
2. **Trocar a tag** do `revsign` e do `revsign-backup` para `v2.21.1-revalle.66` → **Deploy**.
3. **O que muda para quem usa:**
   - na nota **já aprovada**, o Financeiro que troca a chave PIX por uma de outro CNPJ (outra raiz) ou de um CPF precisa
     marcar **Conferi o titular da chave PIX** no editor da forma de pagamento; a marcação fica no histórico da nota.
     Trocar a chave digitada desmarca a caixa;
   - o editor mostra o alerta do titular da chave digitada; a filial e a chave de e-mail, telefone ou aleatória não pedem
     a marcação;
   - na nota ainda não aprovada, a troca continua livre (a aprovação pede a conferência);
   - a troca não muda a chave guardada do fornecedor (só a aprovação grava).
4. **Conferir:** numa nota aprovada com PIX, **Mudar forma de pagamento**, digite um CNPJ de outra empresa e veja
   **Salvar** só liberar com a caixa marcada.
5. **Voltar para a v.65:** só a tag.

## Antes de atualizar (titular da chave PIX, chave por fornecedor e Novidades em destaque, v.65)

**Vá direto para a v.65** (ela traz a v.64 e as anteriores; se a produção ainda está antes da v.64, siga também os passos
da v.64 e das anteriores logo abaixo, mas faça um deploy só, com a tag `.65`). **Migração nova, só de acréscimo**
(`20261228100000_revalle_v65_pix_fornecedor_novidades`: 5 colunas em `RevalleInvoiceFile` e as tabelas
`RevalleSupplierPixKey` e `RevalleReleaseSeen`; roda sozinha na subida). **Sem variável nova.**

1. **Backup antes** (seção "Backup antes de atualizar").
2. **Trocar a tag** do `revsign` e do `revsign-backup` para `v2.21.1-revalle.65` → **Deploy**.
3. **O que muda para quem usa:**
   - com a forma PIX, o envio e a página da nota avisam quando a chave **não é do fornecedor da nota** (o CNPJ vem da
     chave de acesso): chave de outro CNPJ ou de CPF = alerta forte; de outra filial do mesmo fornecedor = aviso leve;
     e-mail, telefone ou chave aleatória = "o sistema não consegue conferir o titular"; nota sem CNPJ lido (como a NFS-e
     sem chave de acesso) = "confira o titular". O alerta **não impede o envio**;
   - o Financeiro só aprova a nota de alerta forte marcando **Conferi o titular da chave PIX** (fica no histórico da nota
     com quem e quando; o PDF assinado não muda). Isso vale também na correção de conta ou centro de uma nota só;
   - ao aprovar uma nota PIX (sem alerta forte, ou com a conferência marcada), a chave fica guardada como a do
     fornecedor. No próximo envio desse fornecedor aparece **Usar a chave PIX já aprovada deste fornecedor** (quem envia
     vê só o final da chave). Se digitar outra, o Financeiro vê "Chave diferente da última aprovada para este fornecedor";
   - **Admin → Contas contábeis → Chaves PIX por fornecedor**: a lista das chaves guardadas, com **Apagar**;
   - **Novidades** entra no menu lateral (e no menu do celular) com o selo **Novo** até a pessoa abrir a página; no
     primeiro acesso depois de cada atualização aparece um aviso curto no topo, que some ao fechar ou ao abrir a página.
     Na primeira subida da v.65, **todos** veem o aviso uma vez.
4. **Conferir:** num rascunho de nota com a forma PIX, digite um CNPJ de outra empresa e veja o alerta. Envie, abra no
   Financeiro e veja que **Aprovar** só libera com a caixa marcada. Depois veja a chave em **Admin → Contas contábeis**.
   Abra **Novidades** e veja o selo sumir.
5. **Voltar para a v.64:** a tag basta (a v.64 ignora as colunas e as tabelas novas). Para tirá-las também (só se for
   ficar na v.64), com o app parado:

   ```sql
   DROP TABLE IF EXISTS "RevalleReleaseSeen";
   DROP TABLE IF EXISTS "RevalleSupplierPixKey";
   ALTER TABLE "RevalleInvoiceFile" DROP COLUMN IF EXISTS "pixKeyFromSupplier",
     DROP COLUMN IF EXISTS "pixHolderCheckedAt", DROP COLUMN IF EXISTS "pixHolderCheckedById",
     DROP COLUMN IF EXISTS "pixHolderCheckedByName", DROP COLUMN IF EXISTS "pixHolderCheckedKey";
   DELETE FROM "_prisma_migrations" WHERE migration_name = '20261228100000_revalle_v65_pix_fornecedor_novidades';
   ```

## Antes de atualizar (revisão do aviso a quem falta nos formulários, v.64)

**Vá direto para a v.64** (ela traz a v.63 e as anteriores; se a produção ainda está antes da v.63, siga também os passos
da v.63 e das anteriores logo abaixo, mas faça um deploy só, com a tag `.64`). **Sem migração nova** (a da v.63 roda na
subida, se ainda não rodou). **Sem variável nova.**

1. **Backup antes** (seção "Backup antes de atualizar").
2. **Trocar a tag** do `revsign` e do `revsign-backup` para `v2.21.1-revalle.64` → **Deploy**.
3. **O que muda para quem usa:**
   - a máscara do e-mail mostra menos letras em nomes curtos (9 ou mais: `enz*******10@gmail.com`; 7 a 8: `jo****c@x.com`;
     4 a 6: `ma***@gmail.com`; até 3: `a**@x.com`);
   - **Reenviar o link**: até 30 por hora de cada pessoa e 60 por hora em cada formulário; com
     `NEXT_PRIVATE_REVALLE_SMTP_PER_HOUR` e o teto da hora já gasto, a tela pede para tentar daqui a pouco;
   - quem acompanha vê os números só do "Avisar quem falta" que ele começou; o de outra pessoa aparece como "Há um aviso
     em andamento";
   - antes de cada e-mail do lote, o RevSign confere de novo se a pessoa ainda falta (ativa no RH, no público, no alcance
     de quem começou, sem resposta) e se o formulário segue aberto;
   - o link tem limite próprio por endereço (3 por dia, somando os formulários), separado do código;
   - sem `NEXT_PRIVATE_REVALLE_SMTP_PER_HOUR`, o "Avisar quem falta" e o "Reenviar para todos" das contas sem confirmar
     dividem o mesmo 1 e-mail por minuto (antes, cada fila mandava o seu).
4. **Conferir:** no "Quem falta" de um formulário, **Reenviar o link** para alguém com e-mail no Sólides; com uma pessoa
   de um time que acompanha, abra o mesmo "Quem falta" enquanto um lote do dono anda e veja "Há um aviso em andamento".
5. **Voltar para a v.63:** só a tag.

## Antes de atualizar (times que acompanham os formulários e aviso a quem falta, v.63)

**Vá direto para a v.63** (ela traz a v.62 e as anteriores; se a produção ainda está antes da v.62, siga também os passos
da v.62 e das anteriores logo abaixo, mas faça um deploy só, com a tag `.63`). **Migração nova, só de acréscimo**
(`20261224230000_revalle_v63_formulario_times`: as tabelas `RevalleFormTeam`, `RevalleFormLinkRun` e
`RevalleFormLinkNotice`; roda sozinha na subida). **Sem variável nova.**

1. **Backup antes** (seção "Backup antes de atualizar").
2. **Trocar a tag** do `revsign` e do `revsign-backup` para `v2.21.1-revalle.63` → **Deploy**.
3. **O que muda para quem usa:**
   - no construtor e na página do formulário, **Times que acompanham** (só o dono e o admin escolhem). Quem está num
     desses times vê a aba **Formulários** mesmo sem o perfil de criador, só para ler, com as respostas e o "Quem falta"
     **das revendas onde está nesse time**;
   - no "Quem falta", **Reenviar o link** (uma pessoa, na hora) e **Avisar quem falta** (todos, aos poucos: 1 por minuto
     sem `NEXT_PRIVATE_REVALLE_SMTP_PER_HOUR`, até 5 por minuto com ele). O link vai ao e-mail pessoal do Sólides; cada
     pessoa recebe no máximo um por dia em cada formulário. Dono, admin e quem acompanha (só para as revendas dele);
   - o e-mail mascarado da confirmação mostra mais letras (`enz*******10@gmail.com`; a v.64 ajusta os nomes curtos);
   - "fale com o RH" virou "fale com o DP" na página dos formulários e nos avisos por e-mail.
4. **Conferir:** num formulário, marque um time em **Times que acompanham** e abra a aba com uma pessoa desse time (só
   ler, só a revenda dela). No "Quem falta", **Reenviar o link** para alguém com e-mail no Sólides e veja o "Avisado em".
5. **Voltar para a v.62:** a tag basta (a v.62 ignora as tabelas novas; os times e os avisos ficam guardados). Para tirar
   também as tabelas (só se for ficar na v.62), com o app parado:

   ```sql
   DROP TABLE IF EXISTS "RevalleFormLinkNotice";
   DROP TABLE IF EXISTS "RevalleFormLinkRun";
   DROP TABLE IF EXISTS "RevalleFormTeam";
   DELETE FROM "_prisma_migrations" WHERE migration_name = '20261224230000_revalle_v63_formulario_times';
   ```

## Antes de atualizar (revisão da forma de pagamento das notas, v.62)

**Vá direto para a v.62** (ela traz a v.61 e as anteriores; se a produção ainda está antes da v.61, siga também os passos
da v.61 e das anteriores logo abaixo, mas faça um deploy só, com a tag `.62`). **Migração nova, só de acréscimo**
(`20261224220000_revalle_v62_boleto_da_nota`: a coluna nula `RevalleInvoiceFile.paysInvoiceItemId`; roda sozinha na
subida). **Sem variável nova.**

1. **Backup antes** (seção "Backup antes de atualizar").
2. **Trocar a tag** do `revsign` e do `revsign-backup` para `v2.21.1-revalle.62` → **Deploy**.
3. **O que muda para quem usa:**
   - a chave PIX inteira aparece só para o admin, para o Financeiro da revenda daquela nota e para quem está enviando o
     rascunho; os demais (inclusive o Financeiro de outra revenda num envio com várias notas) veem a chave mascarada,
     também na planilha;
   - com a forma Boleto, **cada nota** precisa do boleto dela (ou da caixa do boleto no PDF da nota). Um envio com 2+
     notas e um boleto cujo valor não bate com nenhuma passa a pedir **Boleto desta nota** antes de enviar;
   - boleto que bate só com o valor bruto de uma nota com retenção de impostos ganha o aviso "O boleto cobra o valor
     bruto; a nota tem retenção de impostos (líquido R$ X)" (só aviso, não trava);
   - na página da nota, a forma de pagamento fica no cartão **Pagamento**;
   - quem chama `/api/v2` com a sessão do navegador (cookie) também precisa da forma; a integração com token de API
     continua sem ela.
4. **Conferir:** abra uma nota enviada com PIX como o remetente (chave mascarada no cartão **Pagamento**) e como o
   Financeiro (chave inteira e o botão **Mudar forma de pagamento**).
5. **Voltar para a v.61:** a tag basta (a v.61 ignora a coluna nova; o boleto volta a valer para o envio todo). Para tirar
   também a coluna (só se for ficar na v.61), com o app parado:

   ```sql
   ALTER TABLE "RevalleInvoiceFile" DROP COLUMN IF EXISTS "paysInvoiceItemId";
   DELETE FROM "_prisma_migrations" WHERE migration_name = '20261224220000_revalle_v62_boleto_da_nota';
   ```

## Antes de atualizar (forma de pagamento e lançamento das notas, v.61)

**Vá direto para a v.61** (ela traz a v.57, a v.58, a v.59 e a v.60; se ainda não fez, siga também os passos delas logo
abaixo). **Migração nova, só de acréscimo** (`20261224180000_revalle_v61_nf_pagamento`: os tipos
`RevalleInvoicePaymentMethod` e `RevallePixKeyType`, 15 colunas novas em `RevalleInvoiceFile` (nulas ou com padrão), as
tabelas `RevalleInvoiceLaunchProof` e `RevalleInvoiceLaunchBackfill`, 2 índices e 1 FK; roda sozinha na subida).
**Sem variável nova.** Também entra o reforço do código por e-mail dos formulários (limite de tentativas por CPF e de
envios por endereço).

1. **Backup antes** (seção "Backup antes de atualizar").
2. **Trocar a tag** do `revsign` e do `revsign-backup` para `v2.21.1-revalle.61` → **Deploy**.
3. **Notas aprovadas antes da v.61.** Na primeira subida, toda nota já aprovada vira "Lançada (antes da v.61)", com a
   data do corte e sem "lançada por" (decisão do Enzo: tudo que já subiu e foi aprovado conta como lançado). Roda uma vez
   só (a linha única de `RevalleInvoiceLaunchBackfill` guarda quando e quantas). No log da subida aparece:

   ```
   [RevSign] bootstrap: N nota(s) aprovada(s) antes da v.61 marcada(s) como lançada(s)
   ```

   Se o Financeiro decidir que essas notas devem voltar para "A lançar": **Admin → Contas contábeis → Notas aprovadas
   antes da v.61 → Voltar as notas antigas para "A lançar"** (só o admin; mostra o número antes de confirmar; as notas que
   o Financeiro já marcou de novo não mudam).
4. **Envio por integração (API):** a nota enviada pela API pública continua saindo sem a forma de pagamento e aparece
   "Não informada"; o Financeiro preenche na página da nota (**Preencher forma de pagamento**). Só o envio pela tela
   exige a forma.
5. **Conferir:**
   - no envio de uma nota pela tela, o bloco **Forma de pagamento** aparece (Boleto ou PIX). Com PIX, a chave diz o tipo
     ("Chave do tipo CNPJ"); com Boleto sem arquivo de boleto, aparece a caixa **O boleto está no mesmo PDF da nota**;
   - para o Financeiro, **Notas fiscais** mostra as filas **A lançar** (com o número), **Lançadas** e **Boletos por
     vencimento**. Numa nota aprovada, **Marcar como lançada** pede o texto ou o print (opcionais) e a nota vai para
     **Lançadas**; **Desfazer lançamento** a devolve;
   - a planilha da lista tem 34 colunas (as 6 últimas: `forma_pagamento`, `chave_pix`, `vencimento`, `lancamento`,
     `lancada_em`, `lancada_por`). Quem lê a planilha por posição de coluna precisa conferir.
6. **Voltar para a v.60:** a tag basta para o app (a v.60 ignora as colunas e as tabelas novas; o envio pela tela volta
   a não pedir a forma). Para tirar também o que a migração criou (só se for ficar na v.60), com o app parado:

   ```sql
   ALTER TABLE "RevalleInvoiceFile" DROP CONSTRAINT IF EXISTS "RevalleInvoiceFile_launchProofId_fkey";
   DROP INDEX IF EXISTS "RevalleInvoiceFile_launchedAt_idx";
   DROP INDEX IF EXISTS "RevalleInvoiceFile_paymentMethod_paymentDueDate_idx";
   DROP TABLE IF EXISTS "RevalleInvoiceLaunchProof";
   DROP TABLE IF EXISTS "RevalleInvoiceLaunchBackfill";
   ALTER TABLE "RevalleInvoiceFile"
     DROP COLUMN IF EXISTS "grossAmountCents", DROP COLUMN IF EXISTS "netAmountCents",
     DROP COLUMN IF EXISTS "payableAmountCents", DROP COLUMN IF EXISTS "paymentMethod",
     DROP COLUMN IF EXISTS "pixKey", DROP COLUMN IF EXISTS "pixKeyType", DROP COLUMN IF EXISTS "paymentDueDate",
     DROP COLUMN IF EXISTS "paymentDueDateFromBoleto", DROP COLUMN IF EXISTS "boletoInInvoicePdf",
     DROP COLUMN IF EXISTS "launchedAt", DROP COLUMN IF EXISTS "launchedById", DROP COLUMN IF EXISTS "launchedByName",
     DROP COLUMN IF EXISTS "launchNote", DROP COLUMN IF EXISTS "launchProofId", DROP COLUMN IF EXISTS "launchedBeforeV61";
   DROP TYPE IF EXISTS "RevalleInvoicePaymentMethod";
   DROP TYPE IF EXISTS "RevallePixKeyType";
   DELETE FROM "_prisma_migrations" WHERE migration_name = '20261224180000_revalle_v61_nf_pagamento';
   ```

   Isso apaga as formas de pagamento, os lançamentos e as provas gravados na v.61. Os eventos do histórico
   (`REVALLE_INVOICE_*`) ficam e a v.60 não os mostra.

## Antes de atualizar (código no e-mail pessoal e documentos por revenda, v.60)

**Vá direto para a v.60** (ela traz a v.57, a v.58 e a v.59). **Migração nova, só de acréscimo**
(`20261224120000_revalle_v60_email_pessoal`: duas tabelas, `RevalleHrPersonalEmail` e `RevalleFormEmailCheck`, e colunas
opcionais em `RevalleForm` e `RevalleFormResponse`; roda sozinha na subida). **Sem variável nova.** Os e-mails saem pelo
mesmo SMTP de sempre.

1. **Backup antes** (seção "Backup antes de atualizar").
2. **Trocar a tag** do `revsign` e do `revsign-backup` para `v2.21.1-revalle.60` → **Deploy**.
3. **E-mail pessoal do Sólides:** a sincronização de toda hora passa a guardar o e-mail do Sólides numa tabela própria
   (só para o código dos termos; nunca para entrar ou cadastrar). Para não esperar a próxima hora: **Admin → Pessoas →
   Atualizar agora**. Sem o Sólides ligado (`NEXT_PRIVATE_REVALLE_SOLIDES_TOKEN` vazio, base antiga), ninguém tem
   e-mail do Sólides: todo mundo digita o e-mail e a resposta fica marcada "informado pela pessoa".
4. **Termos que já existem ficam sem o código.** Para ligar: abra o termo → **Editar** → **Confirmação por e-mail** →
   marque e **Salvar** (dá para mudar mesmo com respostas; vale para as próximas). Os termos novos já vêm com ele ligado.
5. **Conferir:**
   - abra o link de um termo com o código, informe CPF e data: aparece "Confirme que é você" com o e-mail mascarado; o
     código chega no e-mail; a resposta aparece nos resultados com "Código em jo****@…";
   - **Admin → Pessoas → E-mails pessoais informados → Ver a lista** abre (vazia no começo);
   - **Admin → Documentos:** a caixa **Revenda** (era "Unidade") filtra a lista e a contagem; links antigos com
     `?unidade=<id>` continuam valendo e **Baixar a lista** leva o `revenda=`;
   - quem está em 2 ou mais unidades vê **Revenda** no topo da página **Documentos** e troca de unidade sem perder a
     busca. Quem está em uma unidade só não vê a caixa.
6. **Voltar para a v.59:** pode (a migração só acrescentou; a v.59 ignora as tabelas e colunas novas). Os termos com o
   código voltam a não pedir o código.

## Antes de atualizar (pré-visualizar formulário, v.59)

**Vá direto para a v.59** (ela traz a v.57 e a v.58). Sem migração nova (a dos formulários é a da v.57) e **sem variável
nova**.

1. **Backup antes** (seção "Backup antes de atualizar").
2. **Trocar a tag** do `revsign` e do `revsign-backup` para `v2.21.1-revalle.59` → **Deploy**.
3. Se ainda não fez: os passos da v.58 e da v.57 logo abaixo (dar o perfil "Criador de formulários" e conferir).
4. **Conferir:** em **Formulários → Novo formulário**, escreva uma pergunta e clique em **Pré-visualizar**. A página do
   formulário abre numa janela, na largura do celular, com a faixa "Pré-visualização — nenhuma resposta é gravada".

## Antes de atualizar (Formulários, correções da revisão, v.58)

**Vá direto para a v.58** (não publique a v.57 antes): a v.58 traz a v.57 inteira, com as correções da revisão de
segurança. A migração é a da v.57 (`20261223200000_revalle_v57_formularios`), só de acréscimo; a v.58 não tem migração
nova. **Sem variável nova.**

1. **Backup antes** (seção "Backup antes de atualizar").
2. **Trocar a tag** do `revsign` e do `revsign-backup` para `v2.21.1-revalle.58` → **Deploy**.
3. **Dar o perfil** e **conferir**, como nos passos 3 e 4 da v.57 logo abaixo. O público **Lista de CPFs** agora é só do
   administrador: para o teste, use a sua própria conta de administrador ou o público por unidade.

O que muda em relação à v.57:

- **Termo com assinatura sem e-mail digitado.** O documento vai para o e-mail da empresa que está no RH (código de 6
  dígitos e cópia assinada nele). Quem não tem e-mail da empresa assina sem código (acabou de confirmar CPF e data de
  nascimento) e baixa o PDF assinado na própria página do formulário. O destinatário, nesse caso, é um endereço
  `resposta-…@formularios.revsign.invalid`, que não recebe e-mail e que o cadastro recusa.
- **Lista de CPFs** só para o administrador; **Quem falta** sem CPF.
- Limite por CPF conta só as **recusas**, em 24 horas móveis; a chave é um HMAC com a chave de criptografia do servidor.
- Termo **recusado** ou apagado: a pessoa pode responder de novo.
- Texto mudou com a página aberta: o envio é recusado e a pessoa recarrega.
- **Admin → Documentos** mostra os termos dos formulários como **Termo de formulário**.

## Antes de atualizar (Formulários, v.57)

**Tem migração** (`20261223200000_revalle_v57_formularios`), só de acréscimo: as tabelas `RevalleFormCreator`,
`RevalleForm` e `RevalleFormResponse`. Ela roda sozinha na subida. Faça o backup antes, como sempre.

**Sem variável nova.** A página pública usa a base do RH que já está configurada (Sólides, da v.55).

1. **Backup antes** (seção "Backup antes de atualizar").
2. **Trocar a tag** do `revsign` e do `revsign-backup` para `v2.21.1-revalle.57` → **Deploy**.
3. **Dar o perfil.** Em **Pessoas → Editar**, ligue **Criador de formulários** para quem vai criar (vale na hora; a pessoa
   recarrega a página e vê a aba **Formulários**). O administrador do sistema já vê a aba e todos os formulários.
4. **Conferir.** Crie um formulário de teste para você mesmo (público "Lista de CPFs" com o seu CPF), abra o link numa
   aba anônima, responda e confira a resposta e a planilha. Apague o formulário de teste depois (só dá para apagar sem
   respostas; com resposta, use **Encerrar**).

Como funciona: `formularios.md`.

## Antes de atualizar (confirmação de conta, v.56)

**Tem migração** (`20261223120000_revalle_v56_confirmacao`), só de acréscimo: as tabelas `RevalleEmailSendBucket`,
`RevalleConfirmationResend`, `RevalleSmtpStatus` e `RevalleConfirmationCampaign`. Ela roda sozinha na subida. Faça o
backup antes, como sempre.

O que aconteceu em 22/12: perto das 14h10 (Bahia), centenas de lembretes de assinatura saíram de uma vez. O servidor de
e-mail (`mail.revalle.com.br`) parou de aceitar conexões das 14h14 às 16h23. Nesse tempo, os e-mails de "Confirmar
e-mail" de cerca de 40 cadastros falharam: as 3 tentativas de cada um se gastaram em poucos minutos. Quem tentou se
cadastrar de novo recebia "já existe".

O que muda (detalhes em `verificacao.md`, "Confirmação de conta e envio de e-mails"):

- Quem se cadastra de novo com um e-mail **ainda não confirmado** recomeça o cadastro (o CPF e a data do dono são
  conferidos de novo) e recebe outro e-mail. O link de confirmação passa a valer **24 horas**.
- E-mail de confirmação que falha tenta de novo sozinho por cerca de 4h40 (2, 5, 10, 15, 20 e depois a cada 30 min).
- Os lembretes saem aos poucos: **2 por minuto** (eram até 1000 a cada 15 min).
- O RevSign usa no máximo 2 conexões com o servidor de e-mail e desiste de conectar depois de 30 s.
- Em **Admin → Pessoas**: quadro **Contas sem confirmar** com **Reenviar** e **Reenviar para todos**, aviso quando o
  servidor de e-mail recusa, a etapa do cadastro de cada pessoa e os filtros "Sem confirmar", "Confirmação falhou" e
  "Confirmado sem unidade".
- Corrigido: em **Pessoas → Editar**, o botão **E-mail mudou de dono** travava a tela (a confirmação abria atrás da
  janela). Vale para toda confirmação aberta de dentro de uma janela.

1. **Backup antes** (seção "Backup antes de atualizar").
2. **Variáveis novas (todas opcionais).** Sem nenhuma, vale o padrão descrito acima. No `revsign`, aba **Environment**:

   | Variável | Padrão | Para que serve |
   |---|---|---|
   | `NEXT_PRIVATE_REVALLE_SMTP_PER_HOUR` | sem teto | Teto de e-mails por hora do RevSign. Com ele, lembretes, contratos para colaboradores e "Reenviar para todos" usam só o que sobra do teto, guardando 25% para o transacional (código de acesso, confirmação, convite), que nunca espera |
   | `NEXT_PRIVATE_REVALLE_REMINDERS_PER_MINUTE` | `2` | Lembretes por minuto (mínimo 1). Com o teto por hora, vale o menor dos dois |
   | `NEXT_PRIVATE_REVALLE_SMTP_MAX_CONNECTIONS` | `2` | Conexões ao mesmo tempo com o servidor de e-mail |
   | `NEXT_PRIVATE_REVALLE_SMTP_RATE_PER_MINUTE` | sem ritmo | Máximo de e-mails por minuto no envio (todos, inclusive o transacional, que espera na fila) |
   | `NEXT_PRIVATE_REVALLE_SMTP_POOL` | ligado | `false` volta a abrir uma conexão por e-mail (como até a v.55) |

   **Como escolher o `NEXT_PRIVATE_REVALLE_SMTP_PER_HOUR`.** No cPanel, veja o limite de envio por hora do domínio
   (pergunte à hospedagem ou, se tiver acesso ao WHM, veja **Tweak Settings → "Max hourly emails per domain"**). Desconte o que a empresa manda pelas outras contas de `revalle.com.br` no horário de pico e use metade
   do que sobrar. Exemplo: limite 500/h, a empresa manda cerca de 150/h → sobram 350 → `NEXT_PRIVATE_REVALLE_SMTP_PER_HOUR=175`.
   Sem saber o limite, comece com `150`. Não ponha `NEXT_PRIVATE_REVALLE_SMTP_RATE_PER_MINUTE` se não tiver motivo: ele
   atrasa também o código de acesso.
3. **Trocar a tag** do `revsign` e do `revsign-backup` para `v2.21.1-revalle.56` → **Deploy**.
4. **Reenviar para quem ficou sem o e-mail (TI).** Em **Admin → Pessoas**, no quadro **Contas sem confirmar**, clique
   em **Ver contas**. A lista mostra cada conta, quando o último e-mail saiu e se falhou. Clique em **Reenviar para
   todos**: a tela mostra antes quantos e-mails vão sair, o ritmo (sem teto: um a cada 60 s; com teto, até 5 por minuto)
   e o tempo total. Confirme e acompanhe no quadro (enviados, na fila, falharam). Para uma pessoa só, **Reenviar** na
   linha dela (ou na etapa do cadastro, na lista de Pessoas).
5. **Avisar as pessoas.** Quem não confirmou pode também: entrar com o e-mail e a senha e clicar em **Reenviar**, ou se
   cadastrar de novo com o mesmo e-mail (o cadastro recomeça e pede o CPF e a data). "Enviado" no RevSign quer dizer
   que o servidor de e-mail aceitou; se não chegou, a pessoa olha o spam e a pasta de lixo eletrônico.
6. **Conferir:** depois do deploy, o log do `revsign` não deve ter `[RevSign] SMTP: o servidor de e-mail não aceitou o
   envio`. Se aparecer, o quadro **Contas sem confirmar** mostra o aviso com o código (por exemplo `ETIMEDOUT`: o
   servidor não respondeu) e quando foi a última falha; as confirmações tentam de novo sozinhas.
7. **Voltar para a v.55.** Troque a tag. As tabelas novas ficam no banco sem uso; os lembretes voltam a sair até 1000 a
   cada 15 min. Links de confirmação de antes da troca continuam valendo até vencer.

## Antes de atualizar (base do RH pelo Sólides, v.55)

**Tem migração** (`20261222180000_revalle_v55_solides`), só de acréscimo: as tabelas `RevalleHrPerson` (a cópia do
cadastro do Sólides) e `RevalleHrSyncState` (quando atualizou e quantas pessoas). Ela roda sozinha na subida. Faça o
backup antes, como sempre.

O que muda: a base do RH deixa de ser a planilha no Postgres (`COLABORADORES_DATABASE_URL`) e passa a ser a API do
**Sólides Gestão**. O RevSign guarda uma cópia no próprio banco e atualiza a cada hora (detalhes em `verificacao.md`,
"Base do RH pelo Sólides").

1. **Backup antes** (seção "Backup antes de atualizar").
2. **Variável nova no `revsign`** (aba **Environment**): `NEXT_PRIVATE_REVALLE_SOLIDES_TOKEN=<token da API do Sólides>`
   → **Save**. É segredo: só no EasyPanel e no cofre. O token vem do Sólides Gestão (peça a quem administra o Sólides).
   `NEXT_PRIVATE_REVALLE_SOLIDES_URL` não precisa: o padrão já é o endereço da API.
3. **Trocar a tag** do `revsign` e do `revsign-backup` para `v2.21.1-revalle.55` → **Deploy**.
4. **Primeira cópia.** Na subida, o RevSign lê o Sólides inteiro (cerca de 1 minuto). Até terminar, o cadastro e a tela
   de CPF respondem "Não foi possível conferir seus dados agora": suba fora do horário de trabalho.
5. **Conferir:** em **Admin → Pessoas**, o quadro "Base do RH: Sólides" mostra a hora da última atualização e quantas
   pessoas há (ativas e no total). Se mostrar um erro, veja a tabela de erros em `verificacao.md`. **Atualizar agora**
   lê o Sólides de novo na hora.
6. **Escolher de novo a Unidade no RH de cada unidade** (logo depois do passo 5, antes do primeiro "Organizar pelo
   RH"). O Sólides chama as unidades pelo nome, não pelo código ("RV-JZ"). Em **Admin → Unidades e times**, abra cada
   unidade, em **Unidade no RH** clique em **Trocar**, escolha na lista e salve:

   | Unidade do RevSign | Unidade no RH (Sólides) |
   |---|---|
   | Juazeiro | Juazeiro |
   | Bonfim | Senhor do Bonfim |
   | Petrolina | Pernambuco |
   | Ribeira do Pombal | Ribeira do Pombal |
   | Paulo Afonso | Paulo Afonso |
   | Alagoinhas | Alagoinhas |
   | Serrinha | Serrinha |

   Até trocar, o RH não acha a unidade de ninguém: "Suas unidades" chega vazia, o contrato para colaboradores não acha a
   revenda e o "Organizar pelo RH" não move ninguém. Não rode o Organizar pelo RH antes.
7. **E-mail do RH.** No Sólides, a maioria das pessoas tem e-mail pessoal (gmail etc.). A cópia guarda só o e-mail que é
   de um domínio da empresa (`NEXT_PRIVATE_ALLOWED_SIGNUP_DOMAINS`); o pessoal é ignorado. Por isso, quem tem só e-mail
   pessoal no Sólides informa CPF e data de nascimento uma vez, como quem não tinha e-mail na planilha.
8. **A planilha deixa de ser lida.** Com o token, `COLABORADORES_DATABASE_URL`, `COLABORADORES_TABLE`,
   `COLABORADORES_SCHEMA` e `COLABORADORES_COLUMNS` ficam sem uso. Deixe-as onde estão até conferir o passo 5 (é a volta
   rápida); depois podem sair.
9. **Voltar para a v.54.** Troque a tag. Para continuar na v.55 com a planilha (o Sólides fora do ar por muito tempo),
   apague a linha `NEXT_PRIVATE_REVALLE_SOLIDES_TOKEN` e reinicie: o RevSign volta a ler `COLABORADORES_DATABASE_URL`.
   Nos dois casos, a Unidade no RH precisa voltar aos códigos ("RV-JZ" etc.).

## Antes de atualizar (ajustes de tela, v.54)

Sem migração e sem variável nova: basta trocar a tag. Com "Enviar por e-mail", o envio não abre mais a janela **Copiar
links de assinatura** (só "Só gerar os links" abre; os links seguem no ícone de copiar de cada destinatário na página do
documento). "Criar equipe" fica só para o administrador do sistema. O termo de assinatura sai sem o aviso "Versão
provisória" (o texto e a versão `1` não mudam: ninguém aceita de novo). Voltar para a v.53: troque a tag.

## Antes de atualizar (Confirme seus dados, v.53)

Sem migração e sem variável nova: basta trocar a tag. A tela "Confirme seus dados" passa a abrir sem o menu, o time e o
nome da conta, e o botão "E-mail mudou de dono?" some das contas que o sistema não deixa marcar (Patrimônio, administrador,
e-mail de fora). Voltar para a v.52: troque a tag.

## Antes de atualizar (E-mail mudou de dono, v.52)

**Tem migração** (`20261222120000_revalle_v52_email_dono`), só de acréscimo: a tabela `RevalleOwnerCheck` (a marca
"E-mail mudou de dono") e valores novos no histórico de situação da conta. Ela roda sozinha na subida. Faça o backup
antes, como sempre. Sem variável nova.

- **Muda o reconhecimento pelo e-mail do RH.** Antes, o e-mail que estava no cadastro do RH identificava a pessoa no
  portão sem pedir CPF, mesmo que ela já tivesse saído. Agora só identifica quem está **ativo**, e só quando é a única
  pessoa ativa com aquele e-mail. Quem estava sendo reconhecido pelo e-mail de uma pessoa que saiu passa a informar CPF e
  data de nascimento uma vez (aí nasce o vínculo e as próximas seguem sem pedir). Vínculos que já existem não mudam.
- Depois de subir, **Pessoas → Editar** tem a seção "E-mail mudou de dono?" (`verificacao.md`, "E-mail mudou de dono").
- Voltar para a v.51: troque a tag. A tabela nova fica sem uso; uma conta marcada e ainda não confirmada deixa de ser
  levada à tela "Confirme seus dados" (o vínculo antigo já saiu, então o próximo documento pede o CPF).

## Antes de atualizar (Termos de equipamento, v.51)

**Tem migração** (`20261221120000_revalle_v51_termos_equipamento`), só de acréscimo: a tabela
`RevallePatrimonioViewerTeam` (os times que veem a página). Ela roda sozinha na subida. Faça o backup antes, como sempre.
Sem variável nova.

- Depois de subir, só o administrador vê **Termos de equipamento** no menu. Para liberar a página a um time (ex.:
  Departamento Pessoal ou TI), abra a página e use **Escolher times** (`patrimonio.md`, seção 13).
- A conta remetente do Patrimônio se cria em **Admin → Usuários → Criar usuário**, sem CPF, e precisa entrar uma vez
  (`patrimonio.md`, seção 11).
- Voltar para a v.50: troque a tag. A tabela nova fica no banco sem uso e a página some do menu.

## Antes de atualizar (revenda por nota, descrição, aviso de cancelamento e caixa de texto, v.50)

**Tem migração** (`20261218120000_revalle_v50_descricao_unidade_texto`), só de acréscimos: duas colunas novas em
`RevalleInvoiceFile` (`description` e `unitOrganisationId`) e a tabela `RevalleTextBox`. Ela roda sozinha na subida. Faça o
backup antes, como sempre. Sem variável nova.

- Na primeira subida, o servidor lê o texto das notas dos envios com 2 ou mais notas (até 300 envios por subida, sem IA) e
  grava a revenda de cada nota pelo CNPJ da Revalle nela. Envio antigo de várias revendas (como o de 7 notas de 26/11)
  passa a aparecer para o Financeiro de cada revenda. O log diz só quantos foram lidos.
- O aviso de cancelamento sai pelo mesmo e-mail dos convites (fila de jobs).
- Voltar para a v.49: troque a tag. As colunas e a tabela novas ficam no banco sem uso (a v.49 não as lê); a revenda de
  cada nota deixa de valer e volta a valer a do envio, e as caixas de texto deixam de sair nos documentos selados depois
  da volta.

## Antes de atualizar (trocar o e-mail de uma pessoa no contrato, v.49)

Sem migração e sem variável nova: só a troca de tag (com o backup antes, como sempre). Na página do contrato para
colaboradores, "Trocar e-mail" (admin e times que acompanham o contrato) corrige o e-mail de quem recebeu o convite e
ainda não assinou: o convite sai na hora para o e-mail novo e o link antigo para de funcionar. A troca fica no "Ver
histórico" e no histórico do documento (`RECIPIENT_UPDATED`). Voltar para a v.48 é só trocar a tag; as trocas feitas
continuam valendo.

## Antes de atualizar ("Enviado em" com a hora real do e-mail, v.48)

Sem migração e sem variável nova: só a troca de tag (com o backup antes, como sempre). Na página do contrato para
colaboradores, "Enviado em" passa a ser a hora em que o servidor de e-mail aceitou o convite (`Recipient.sentAt`), e não a
hora em que a fila processou a pessoa. Quem recebeu numa nova tentativa da v.47 ou pelo "Reenviar" mostra a hora desse
e-mail; quem ainda está em "E-mail não saiu" continua com a hora da fila. Vale também para a planilha exportada e o "Ver
histórico". Voltar para a v.47 é só trocar a tag.

## Antes de atualizar (convites cujo e-mail não saiu, v.47)

Corrige o envio de 15/12/2026: com o ritmo em 1.300 por hora, cerca de 980 convites ficaram "Enviado" no RevSign sem o
e-mail sair (o servidor de e-mail recusou; a tarefa do e-mail desistiu depois de 3 tentativas seguidas e nada tentava de
novo). Agora a página mostra **E-mail não saiu** e o RevSign manda de novo sozinho, no ritmo por hora. Detalhes:
`contrato-colaboradores.md`, "E-mail não saiu (v.47)".

1. **Backup antes** (seção "Backup antes de atualizar").
2. **Ritmo abaixo do limite do cPanel (importante).** As novas tentativas usam o mesmo
   `NEXT_PRIVATE_REVALLE_BULK_SEND_PER_HOUR`. Com 1.300, o cPanel recusa de novo e as tentativas se gastam. Antes do
   Deploy, no mesmo **Environment** da troca de tag, ponha um valor **abaixo do limite por hora da conta de e-mail no
   cPanel**, com folga para os outros e-mails da empresa (código de 6 dígitos, avisos, notas fiscais). Sem saber o
   limite, use **120**. Ex.: limite de 200 por hora, use 120 a 150. Sai tudo num Deploy só.
3. **Migração:** `20261215180000_revalle_convite_email_nao_saiu`, roda sozinha na subida e só **acrescenta** duas
   colunas na fila (`emailRetries`, `emailRetriedAt`).
4. **Depois da subida**, a varredura começa a mandar de novo, do mais antigo para o mais novo. Quanto demora: pessoas
   sem e-mail ÷ ritmo por hora (ex.: 980 com 120 por hora, umas 8 horas). Cada pessoa tem até 5 tentativas, uma a cada
   30 minutos; na primeira recusa do servidor de e-mail num minuto, a varredura para até o minuto seguinte.
5. **Conferir na tela:** a página do contrato mostra **E-mail não saiu** (contagem, filtro e, na etapa Envio, "N
   e-mails não saíram"); o número cai a cada minuto. No cPanel, Rastrear entrega: os convites aparecem como entregues,
   aos poucos.
6. **Conferir no banco (só leitura),** no console do `revsign-db` (`psql -U revsign -d revsign`, depois
   `SET default_transaction_read_only = on;`):

   ```sql
   SELECT r."sendStatus", count(*) FROM "RevalleBulkSendQueue" q JOIN "Recipient" r ON r.id = q."recipientId"
   WHERE q.status = 'SENT' AND r."signingStatus" = 'NOT_SIGNED' GROUP BY 1;
   SELECT "emailRetries", count(*) FROM "RevalleBulkSendQueue" WHERE status = 'SENT' GROUP BY 1 ORDER BY 1;
   ```

   `NOT_SENT` cai a cada hora. Muita gente com `emailRetries` 2 ou mais e `NOT_SENT` parado: o cPanel ainda recusa;
   baixe o ritmo. No log do serviço `revsign`, "o e-mail do convite não saiu de novo" traz o código do erro.
7. **Quem já recebeu o e-mail não recebe de novo:** a tarefa que enviou o e-mail e caiu depois (no comprovante) só
   marca a pessoa como avisada.
8. **Voltar à imagem anterior (v.46):** basta a tag. As colunas novas ficam no banco, sem uso, e as novas tentativas
   param.

## Antes de atualizar (encerrar contrato para colaboradores, v.46)

Imagem `ghcr.io/enzononato/revsign:v2.21.1-revalle.46` (e `revsign-backup` com a mesma tag). Na página de um contrato
para colaboradores já enviado, o admin ganha **Encerrar contrato** (com motivo e a opção "Avisar que um termo novo,
atualizado, vai ser enviado"): quem ainda não assinou não assina mais (o link diz que o termo foi encerrado), nada mais
sai do contrato e **nenhum e-mail é enviado**; os assinados ficam (Ver assinado e o .zip da v.45 continuam). Não dá para
desfazer. Detalhes: `contrato-colaboradores.md`, "Encerrar contrato (v.46)".

1. **Backup antes** (seção "Backup antes de atualizar"). Duas migrações rodam sozinhas na subida, como as anteriores, e
   só ACRESCENTAM:
   - `20261215120000_revalle_contrato_encerrado_status`: o valor `ENDED` na situação do contrato
     (`RevalleCollaboratorContractStatus`) e na situação da linha da fila (`RevalleBulkSendStatus`). Fica sozinha porque
     o Postgres não deixa usar um valor novo de enum na mesma transação em que ele foi criado (como na v.41).
   - `20261215120100_revalle_contrato_encerrado`: cinco colunas vazias no contrato (`endedAt`, `endedById`, `endReason`,
     `endNewTermNotice` com padrão `false`, `endedCount`).

   Nada é apagado nem reescrito. **Nada para configurar no env.**
2. **Trocar a tag** do `revsign` e do `revsign-backup` para `v2.21.1-revalle.46` → **Deploy**.
3. **Conferir as migrações** (console do banco, só leitura):

   ```sql
   SELECT migration_name, finished_at FROM _prisma_migrations WHERE migration_name LIKE '20261215%' ORDER BY 1;
   SELECT enum_range(NULL::"RevalleCollaboratorContractStatus"), enum_range(NULL::"RevalleBulkSendStatus");
   ```

   As duas migrações com `finished_at` preenchido e `ENDED` no fim das duas listas.
4. **Conferir na tela:** abra um contrato enviado como admin: o botão vermelho **Encerrar contrato** aparece ao lado de
   **Baixar assinados (.zip)** (não aparece em rascunho, nem para quem só acompanha pelo time). Abra o quadro e feche em
   **Voltar** sem encerrar: ele mostra quantos documentos ainda não assinados seriam encerrados. **Não encerre um
   contrato de verdade só para testar**: não dá para desfazer. Para testar, use um contrato de teste com um colaborador
   seu.
5. **Depois de encerrar o contrato real:** a página mostra no topo "Contrato encerrado em ... por ... Motivo: ..." e a
   situação **Encerrado**; o link de quem não assinou mostra "Este termo foi encerrado pela empresa e não precisa mais
   ser assinado." (e a frase do termo novo, se marcada). Nenhum e-mail sai no encerramento: quem não assinou só fica
   sabendo ao abrir o link (ou pelo termo novo que o RH mandar).
6. **Voltar à imagem anterior (v.45).** Enquanto **nenhum** contrato foi encerrado, basta a tag. Depois de encerrar um,
   a v.45 **não conhece** o valor `ENDED`: a lista de contratos (e a página desse contrato) dá erro para todos, porque o
   Prisma da v.45 não sabe ler a situação nova. Os valores de enum não podem ser tirados do banco, então antes de trocar
   a tag rode no console do banco (com backup):

   ```sql
   BEGIN;
   UPDATE "RevalleBulkSendQueue" SET status = 'FAILED', "lastErrorCode" = 'CONTRACT_ENDED' WHERE status = 'ENDED';
   UPDATE "RevalleCollaboratorContract" SET status = 'PAUSED', paused = true WHERE status = 'ENDED';
   COMMIT;
   ```

   Na v.45 o contrato encerrado aparece como **Pausado** e quem foi encerrado como **Falhou** ("Erro no envio
   (CONTRACT_ENDED)"). Os documentos continuam cancelados (o link segue sem assinar, com o texto genérico "documento
   cancelado"), nada volta a sair (não há linha na fila) e **Retomar envio** não envia ninguém; mesmo assim, não use.
   As colunas novas ficam no banco, sem uso. Ao subir a v.46 de novo, devolva a situação:

   ```sql
   BEGIN;
   UPDATE "RevalleBulkSendQueue" SET status = 'ENDED', "lastErrorCode" = NULL
     WHERE status = 'FAILED' AND "lastErrorCode" = 'CONTRACT_ENDED';
   UPDATE "RevalleCollaboratorContract" SET status = 'ENDED' WHERE "endedAt" IS NOT NULL;
   COMMIT;
   ```

## Antes de atualizar (contratos assinados: ver e baixar .zip por unidade, v.45)

Imagem `ghcr.io/enzononato/revsign:v2.21.1-revalle.45` (e `revsign-backup` com a mesma tag). Na página de um contrato
para colaboradores, quem assinou ganha **Ver assinado** (o PDF selado, numa aba nova) e a página ganha **Baixar assinados
(.zip)**, de uma unidade ou de todas (uma pasta por unidade). Vale para o admin e para os times que acompanham o contrato
(v.40). A unidade de cada pessoa sai da base do RH, pelo CPF, na hora. Cada abertura e cada .zip ficam em **Admin →
Acessos ao conteúdo**. Detalhes: `contrato-colaboradores.md`, "Contratos assinados (v.45)".

1. **Nenhuma migração** e **nada para configurar no env** (usa a base do RH que o contrato já usa).
2. **Trocar a tag** do `revsign` e do `revsign-backup` para `v2.21.1-revalle.45` → **Deploy**.
3. **Conferir:** abra um contrato com alguém que já assinou. Na linha da pessoa, **Ver assinado** abre o PDF com as
   assinaturas. **Baixar assinados (.zip)** mostra as unidades com a contagem (por exemplo "Juazeiro (312)"); baixe uma e
   confira as pastas. Em **Admin → Acessos ao conteúdo** aparecem "Abriu o documento" e "Baixou o documento" com o
   contrato. Quem não é admin nem está num time que acompanha recebe "Só o administrador ou um time que acompanha este
   contrato pode fazer isso." (403).
4. **Se todos caírem em "Sem unidade"**, a base do RH não respondeu ou o CPF não está nela: confira
   `COLABORADORES_DATABASE_URL` como para a prévia do contrato. Pessoa numa unidade com nome estranho (o código do RH,
   como "RV-XX"): a unidade do RH dela não está ligada a nenhuma unidade do RevSign nem é de uma das 7 revendas (Admin →
   Unidades e times → **Unidade no RH**).
5. **Voltar à imagem anterior (v.44).** Basta a tag. Os botões somem; os registros em "Acessos ao conteúdo" ficam.

## Antes de atualizar (endereço da empresa com "S/N" no contrato em Word, v.44)

Imagem `ghcr.io/enzononato/revsign:v2.21.1-revalle.44` (e `revsign-backup` com a mesma tag). Traz também a v.43 (razão
social "...DA BAHIA LTDA" de Ribeira do Pombal e Paulo Afonso). Só muda um dado da tabela das revendas:
`{{ENDEREÇO EMPRESA}}` de Juazeiro, Serrinha e Paulo Afonso passa a dizer "S/N" onde os termos do DP traziam o número
"0". Detalhes: `contrato-colaboradores.md`, "Dados da empresa (v.42)".

1. **Nenhuma migração** e **nada para configurar no env**.
2. **Trocar a tag** do `revsign` e do `revsign-backup` para `v2.21.1-revalle.44` → **Deploy**.
3. **Conferir:** em **Contratos para colaboradores → Novo contrato**, com um Word que use `{{ENDEREÇO EMPRESA}}` e uma
   pessoa de Juazeiro na lista, **Ver o exemplo** mostra "01, S/N, DISTRITO INDUSTRIAL". Não é preciso enviar.
4. **Voltar à imagem anterior (v.43).** Basta a tag. Contratos já enviados guardaram o endereço de cada pessoa e não
   mudam.

## Antes de atualizar (razão social completa no contrato em Word, v.43)

Imagem `ghcr.io/enzononato/revsign:v2.21.1-revalle.43` (e `revsign-backup` com a mesma tag). Só muda um dado da
tabela das revendas: `{{EMPRESA}}` de Ribeira do Pombal e Paulo Afonso passa a ser "REVENDA REVALLE DO NORDESTE DA
BAHIA LTDA" (era "LTD", como nos termos do DP). Detalhes: `contrato-colaboradores.md`, "Dados da empresa (v.42)".

1. **Nenhuma migração** e **nada para configurar no env**.
2. **Trocar a tag** do `revsign` e do `revsign-backup` para `v2.21.1-revalle.43` → **Deploy**.
3. **Conferir:** em **Contratos para colaboradores → Novo contrato**, com um Word que use `{{EMPRESA}}` e uma pessoa de
   Ribeira do Pombal ou Paulo Afonso na lista, **Ver o exemplo** mostra "...DA BAHIA LTDA". Não é preciso enviar.
4. **Voltar à imagem anterior (v.42).** Basta a tag. Contratos já enviados guardaram a razão social de cada pessoa e
   não mudam.

## Antes de atualizar (contrato em Word com os dados da empresa da revenda, v.42)

Imagem `ghcr.io/enzononato/revsign:v2.21.1-revalle.42` (e `revsign-backup` com a mesma tag). O contrato para
colaboradores em Word ganha quatro campos que o RevSign preenche sozinho pela revenda do colaborador na base do RH:
`{{EMPRESA}}`, `{{CNPJ EMPRESA}}`, `{{ENDEREÇO EMPRESA}}` e `{{CIDADE EMPRESA}}`. Os dados das 7 revendas estão no
código. Funcionamento: `contrato-colaboradores.md`, "Dados da empresa (v.42)".

1. **Nenhuma migração** e **nada para configurar no env**: não há variável nova.
2. **Antes de subir, confira a ligação das unidades ao RH** (já é assim desde a v.28): em **Admin → Unidades e times**,
   cada uma das 7 unidades precisa ter a **Unidade no RH** preenchida com o código dela (ex.: Juazeiro → "RV-JZ"). É por
   ela que o RevSign acha a revenda de cada pessoa; sem a ligação, vale o código do RH (RV-JZ, RV-BF, RV-AL, RV-SE,
   RV-RP, RV-PA, RV-PE). Pessoa cuja unidade do RH não leva a nenhuma revenda fica com "Revenda do RH sem dados da
   empresa" na prévia.
3. **Trocar a tag** do `revsign` e do `revsign-backup` para `v2.21.1-revalle.42` → **Deploy**.
4. **Conferir:** em **Contratos para colaboradores → Novo contrato**, suba um Word com `{{EMPRESA}}` e `{{CNPJ EMPRESA}}`,
   cole a lista no passo 3 e veja, em **Dados para o Word**, os dois campos com "vem da revenda do colaborador (RH)" e
   **Ver o exemplo** com a razão social e o CNPJ. Cole na lista pessoas de duas ou três revendas e confira que nenhuma
   fica com "Revenda do RH sem dados da empresa". Não é preciso enviar.
5. **Voltar à imagem anterior (v.41).** Basta a tag. Contratos enviados na v.42 já guardaram os dados da empresa de
   cada pessoa e continuam iguais; um Word com esses campos subido depois da volta passa a pedir as colunas nas
   planilhas de dados, como qualquer campo.

## Antes de atualizar (notas sem etapa da Contabilidade, busca e cancelar, v.41)

Imagem `ghcr.io/enzononato/revsign:v2.21.1-revalle.41` (e `revsign-backup` com a mesma tag). O Financeiro passa a
conferir conta e centro, corrigir um deles (ou os dois) e aprovar para encerrar a nota; a Contabilidade só consulta. A
lista de notas ganha busca, e o Financeiro pode cancelar uma nota, com motivo, sem apagá-la. Funcionamento:
`notas-fiscais.md`, seções 5 e 9 ("Corrigir conta ou centro" e "Cancelar nota").

1. **Backup antes** (seção "Backup antes de atualizar"). Duas migrações rodam sozinhas na subida e só ACRESCENTAM:
   `20261212150000_revalle_nf_cancelada_status` (um valor novo, `CANCELLED`, na situação da nota no Financeiro) e
   `20261212150100_revalle_nf_cancelada` (cinco colunas vazias na classificação da nota). Nada é apagado nem reescrito.
   **Nada para configurar no env**: não há variável nova.
2. **Trocar a tag** do `revsign` e do `revsign-backup` para `v2.21.1-revalle.41` → **Deploy**.
3. **Depois de subir**, quem está na Contabilidade mantém o perfil, agora **só de leitura**: vê lista, nota, PDF e planilha,
   sem os botões de validar ou corrigir centro, sem fila e sem contador no menu. Avise essas pessoas: o que elas faziam
   agora é do Financeiro. Notas que já estavam validadas continuam com a validação no histórico.
4. **Conferir:** com uma conta do Financeiro, abra uma nota em **Notas fiscais** e confira **Corrigir conta ou centro**,
   a busca no alto da lista (fornecedor, número da nota, remetente ou CNPJ) e, na página da nota, **Cancelar nota** e **Ver
   notas deste fornecedor**. Com uma conta da Contabilidade, a lista abre sem fila e a nota não tem botões de ação.
5. **Planilha:** as colunas `validacao_contabilidade` e `validado_por` saíram; entraram `cancelada_em`, `cancelada_por`
   e `motivo_cancelamento`, no fim. Quem usa a planilha por posição deve conferir.
6. **Notas aprovadas sem centro (antes da v.41).** Até a v.40, "Definir e aprovar" podia deixar a nota aprovada sem
   centro, esperando a Contabilidade. Agora nenhuma fila mostra essas notas. Para achá-las (só leitura), no console do
   banco:

   ```sql
   SELECT c."envelopeId", e.title
   FROM "RevalleInvoiceClassification" c
   JOIN "RevalleInvoiceFile" f ON f."envelopeId" = c."envelopeId"
   JOIN "Envelope" e ON e.id = c."envelopeId"
   WHERE c."financeStatus" = 'APPROVED' AND f.kind = 'NF' AND f."costCenterCode" IS NULL AND e."deletedAt" IS NULL;
   ```

   Para cada uma, o admin (ou quem enviou) escolhe o centro na página da nota, sem nova versão; ou o Financeiro usa
   **Corrigir conta ou centro**, que cria nova versão e pede as assinaturas de novo.
7. **Voltar à imagem anterior (v.40).** Basta a tag, enquanto nenhuma nota foi cancelada. Depois que o Financeiro cancelou
   uma nota, a v.40 não conhece a situação nova e pode dar erro ao listar ou abrir essa nota: nesse caso, não volte sem
   antes falar com a TI.

## Antes de atualizar (times que acompanham contratos, v.40)

Imagem `ghcr.io/enzononato/revsign:v2.21.1-revalle.40` (e `revsign-backup` com a mesma tag). Na página de um contrato
para colaboradores, o admin escolhe os **times que acompanham**; quem está num deles vê **Contratos** no menu e faz o
acompanhamento. Funcionamento: `contrato-colaboradores.md`, "Times que acompanham".

1. **Backup antes** (seção "Backup antes de atualizar"). A migração `20261211150000_revalle_contrato_times` roda sozinha
   na subida e só ACRESCENTA uma tabela (`RevalleCollaboratorContractTeam`); nada é apagado. Sem variável nova.
2. **Trocar a tag** do `revsign` e do `revsign-backup` para `v2.21.1-revalle.40` → **Deploy**.
3. **Conferir:** abra um contrato enviado em **Contratos para colaboradores** → **Escolher times** → marque o
   **Departamento Pessoal** → **Salvar**. Com uma conta do DP de qualquer unidade, o menu mostra **Contratos** e só esse
   contrato aparece.
4. **Voltar à imagem anterior (v.39).** Basta a tag. A tabela nova fica sem uso; os times deixam de ver **Contratos**
   até atualizar de novo.

## Antes de atualizar (unidade só, no envio da nota, v.39)

Imagem `ghcr.io/enzononato/revsign:v2.21.1-revalle.39` (e `revsign-backup` com a mesma tag). No envio da nota fiscal,
**Trocar a unidade** lista só as unidades (sem o time) e a linha em destaque mostra "Nota da unidade <unidade>". A nota
vai para o time da pessoa na unidade escolhida.

1. **Backup antes** (seção "Backup antes de atualizar").
2. **Trocar a tag** do `revsign` e do `revsign-backup` para `v2.21.1-revalle.39` → **Deploy**. Sem migração e sem
   variável nova. Quem ainda está na v.36 pode ir direto para a .39 (traz a v.37 e a v.38).
3. **Conferir:** com uma conta em duas unidades, suba um PDF, abra o envio, escolha **Nota fiscal** e clique em
   **Trocar a unidade**: o menu mostra cada unidade uma vez, sem o time.
4. **Voltar à imagem anterior (v.38).** Basta a tag.

## Antes de atualizar (unidade da nota no envio, v.38)

Imagem `ghcr.io/enzononato/revsign:v2.21.1-revalle.38` (e `revsign-backup` com a mesma tag). Traz tudo da v.37: quem
ainda está na v.36 faz antes os passos 1 a 3 da seção da v.37 (backup, serviço Gotenberg e a variável) e troca a tag
direto para a `.38`.

O que muda: no envio de **nota fiscal**, quem está em mais de uma unidade escolhe de que unidade é a nota (**Trocar a
unidade**), e o rascunho vai junto para o time da pessoa naquela unidade. Antes, o **Trocar** só abria o outro time e
era preciso subir o arquivo de novo. Funcionamento: `unidades-e-acesso.md`, "Suas unidades" e o envio.

1. **Backup antes** (seção "Backup antes de atualizar").
2. **Trocar a tag** do `revsign` e do `revsign-backup` para `v2.21.1-revalle.38` → **Deploy**. Sem migração nova além
   da da v.37 e sem variável nova.
3. **Conferir:** com uma conta que está em duas unidades, suba um PDF, abra o envio, escolha **Nota fiscal** e clique em
   **Trocar a unidade**. Ao escolher a outra unidade, a página recarrega com o mesmo rascunho na unidade nova; a linha
   passa a mostrar "Nota da unidade <outra>".
4. **Voltar à imagem anterior (v.37).** Basta a tag. As notas que já mudaram de unidade ficam onde estão.
