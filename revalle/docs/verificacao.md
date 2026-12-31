# RevSign — verificação de identidade de quem assina

Para quem: Enzo (TI) e o time de TI da Revalle.

Resumo: antes de assinar, cada pessoa aceita um termo e, na primeira vez, confirma o CPF e a data de nascimento com a base de colaboradores. Depois disso o sistema "lembra" quem é a pessoa pelo e-mail da empresa. Quem recebe o documento num e-mail de fora da empresa (pessoal) confirma CPF e data em **todo** documento (seção "E-mail de fora da empresa"). Ao concluir, o RevSign sempre pede um código enviado por e-mail.

Esta etapa se chama **portão** nos textos técnicos. Quem **cria conta** passa por uma conferência parecida no cadastro (seção "Cadastro: só colaborador cria conta").

O que fica registrado no PDF final (carimbo, certificado) e como conferir um documento pelo código: `prova.md`.

## Como funciona para quem assina

As telas, na ordem em que a pessoa vê:

1. **Termo** ("Antes de assinar"): texto curto sobre a assinatura eletrônica, o link "Política de privacidade" e a caixa "Li e concordo". Botão "Continuar". Aparece em todo documento novo.
2. **CPF e data de nascimento** ("Confirme que é você"): campos "CPF" e "Data de nascimento" (dd/mm/aaaa). Botão "Confirmar".
   - Num e-mail da empresa, só aparece na primeira vez de cada pessoa (e-mail ainda sem vínculo). Num e-mail de fora da
     empresa, aparece **em todo documento** (seção "E-mail de fora da empresa").
   - Se os dados estiverem certos, a tela mostra "Você é <primeiro nome>" (com cargo e unidade) e os botões "Sim, sou eu" e "Não sou eu".
   - Se estiverem errados, a mensagem é sempre a mesma: `CPF ou data de nascimento não conferem.` (vale para CPF que não existe na base e para data errada). A tela informa quantas tentativas restam.
3. **Documento**: a pessoa lê o PDF e assina cada posição de assinatura, uma por uma (o único campo que o remetente
   pode pôr; documentos antigos podem ter outros campos, que continuam funcionando).
   - Em nota fiscal, o quadro **"O que você está assinando"** mostra a conta contábil e o centro de custo da nota
     (`Nota fiscal · Conta contábil: 2.1.03 – Fornecedores · Centro de custo: 101 – Puxada`). Eles fazem parte do que é
     assinado e ficam na prova (ver `prova.md`).
   - **Envio com duas ou mais notas fiscais** (Fase 9): o quadro acompanha o documento aberto. Acima dele vem
     `Este envio tem 3 notas fiscais. A conta e o centro de custo de cada uma aparecem no documento dela.`; com uma nota
     aberta, aparecem a conta e o centro **dela**; com um boleto ou outro arquivo aberto, só essa frase. A prova guarda,
     por nota, a conta e o centro que a página mostrou. Com uma nota só, o quadro é o de sempre, em qualquer documento.
4. **Assinar**: botão de concluir.
5. **Código por e-mail**: botão "Enviar código para meu e-mail", depois o código de 6 dígitos que chega na caixa de entrada.
   - **App autenticador** (desde a v.26): quem está logado na **própria conta** (a do e-mail que recebeu o documento) e
     ligou o autenticador (2FA) vê "Digite o código do seu app autenticador" **no lugar** do código por e-mail. O botão
     **Prefiro receber o código por e-mail** volta ao código por e-mail. Detalhes em `unidades-e-acesso.md`,
     "Autenticador na assinatura".
   - Fora isso, só o código por e-mail conclui a assinatura: login, senha ou o autenticador de outra conta (ou sem
     login) não valem.
   - O código vale por 5 minutos. Cada código errado ou vencido conta como tentativa: no **5º erro** o link é bloqueado (ver abaixo). Acertar o código zera a contagem.
6. **Concluído**: o documento é selado.

### O que é "vínculo"

Depois da primeira confirmação ("Sim, sou eu"), o sistema guarda a ligação **e-mail ↔ CPF**. Isso é o vínculo. Nos documentos seguintes a pessoa não vê mais a tela de CPF: só o termo, o documento e o código por e-mail.

**v.73:** o e-mail constar na base de colaboradores **não identifica mais ninguém sozinho**. A ficha pode ser de quem usava a
caixa antes, e a assinatura sairia no nome errado. Quem ainda não tem vínculo confirma CPF e data uma vez, e aí o vínculo nasce.
(Se o CPF já está ligado a outro e-mail e o RH diz que este também é da pessoa, ela assina, mas confirma os dados em cada
documento: o vínculo não muda de lugar sozinho.)

### E-mail de fora da empresa (desde 16/11/2026)

Documento comum pode ser enviado para **qualquer e-mail** (pessoal ou de outra empresa), pela tela, pela API e por
modelo. **Nota fiscal** continua só para e-mails da empresa (`notas-fiscais.md`, "Nota fiscal só para e-mails da
empresa"), e **criar conta** continua só com e-mail da empresa: quem recebe num e-mail de fora assina pelo link, sem
conta (a página de conclusão nem oferece "Criar conta").

Para quem assina ou aprova por um e-mail de fora dos domínios da empresa (`NEXT_PRIVATE_ALLOWED_SIGNUP_DOMAINS`), o
portão é mais rígido:

- A tela de **CPF e data de nascimento aparece em todo documento**: o vínculo salvo daquele e-mail (se houver) e o
  e-mail da base não dispensam a etapa.
- A pessoa precisa estar na **base de colaboradores**: a mesma consulta, a mesma mensagem `CPF ou data de nascimento
  não conferem.` e o mesmo limite de 5 tentativas (o 5º erro bloqueia o link).
- Não há bloqueio por "CPF já ligado a outro e-mail" nem por "e-mail da base diferente": o colaborador que já tem o CPF
  ligado ao e-mail da empresa assina normalmente pelo e-mail pessoal.
- **Nenhum vínculo é criado**: um e-mail de fora nunca vira credencial para outros documentos (nem trava o CPF para o
  e-mail da empresa).
- O resto é igual: termo, código de 6 dígitos no mesmo e-mail, prova, carimbo, certificado e `/verificar`. O CPF
  confirmado fica na linha do portão (para a prova). Na prova, o certificado e o `/verificar` mostram, na linha
  **Verificação**, o fator **"E-mail externo à empresa"** (ver `prova.md`).
- No editor, abaixo do e-mail de fora, aparece o aviso "E-mail de fora da empresa: a pessoa precisa estar na base do RH
  e confirma CPF e data de nascimento em todo documento. Nota fiscal só vai para e-mails da empresa."

E-mail da empresa continua como antes no portão (vínculo na primeira confirmação, vínculo pelo e-mail da base,
checagens de conflito), e desde 16/11/2026 também exige a conta do RevSign (seção "E-mail da empresa: assinar com a
conta").

### E-mail da empresa: assinar com a conta (desde 16/11/2026)

Quem recebe o documento num **e-mail da empresa** (`NEXT_PRIVATE_ALLOWED_SIGNUP_DOMAINS`) e precisa agir nele
(**assinar, aprovar ou recusar**) só age **logado na conta do RevSign desse mesmo e-mail** (maiúsculas não importam).
Vale sozinho, pelo domínio do e-mail: o remetente não marca nada e não tem como esquecer. Vale também para documentos
enviados antes desta versão que ainda estão pendentes (a regra é sobre como se assina daqui para frente).

Ao abrir o link do e-mail (o mesmo link de sempre):

- **Sem estar logado, com conta**: vai para **Entrar**, com o e-mail preenchido e o aviso "Depois de entrar, você volta
  direto ao documento". Depois do login, cai no documento.
- **Sem estar logado, sem conta**: vai para **Criar conta**, com o e-mail do documento **travado** (não dá para trocar).
  É o cadastro normal: CPF e data de nascimento conferidos na base de colaboradores e confirmação do e-mail. Ao abrir o
  link de confirmação **no mesmo navegador**, a pessoa já entra na conta e volta direto ao documento. Em outro aparelho,
  basta abrir de novo o link do e-mail do documento, agora com a conta.
- **Logado com outra conta**: a tela "Este documento é para outra conta", com o e-mail do documento, o e-mail da conta
  logada e o botão **"Sair e entrar com <e-mail do documento>"** (leva a Entrar ou a Criar conta, como acima). Nada do
  documento aparece nessa tela.
- **Logado na conta certa**: o portão de sempre. Como o cadastro já cria o vínculo e-mail ↔ CPF, a tela de CPF
  normalmente não aparece; o **termo** e o **código de 6 dígitos** por e-mail continuam.

O que **não** muda:

- **E-mail de fora da empresa**: sem conta, pelo link, com CPF e data de nascimento em todo documento.
- **Só visualizar** e **cópia** (CC), e quem **já assinou** (ou recusou): abrem o link como antes, sem login. O
  documento concluído continua abrindo pelo link (a pessoa já assinou com a conta; o link e o PDF assinado já eram dela).
- **Criar conta** continua só para e-mail da empresa. A página de conclusão não oferece mais "Criar conta" (quem assina
  pelo e-mail da empresa já tem a conta).
- **Termos do Patrimônio**: num e-mail da empresa, a conta também é exigida, além do CPF do termo; num e-mail pessoal,
  nada muda (`patrimonio.md`, seção 10).

No servidor, a regra vale em **toda ação pelo link**, não só na página: assinar e desfazer campo, concluir, recusar, as
etapas do portão (termo, CPF, "Sim, sou eu"), pedir o código por e-mail, os anexos e o PDF do documento pendente. Sem
sessão, a resposta é `REVALLE_ACCOUNT_REQUIRED` (401); logado com outra conta, `REVALLE_ACCOUNT_MISMATCH` (403). A
sessão só vale para conta com e-mail confirmado e ativa. A volta para o documento só aceita o caminho `/sign/<token>`
(nunca outro endereço).

Emergência: `NEXT_PRIVATE_REVALLE_ACCOUNT_REQUIRED=disabled` desliga a regra (volta a assinatura só pelo link, com o
portão de sempre). Não use no dia a dia.

### Termos do Patrimônio (e-mail pessoal)

Os termos de equipamento criados pela integração com o Patrimônio (`patrimonio.md`) seguem a regra do e-mail de fora
da empresa (acima), com o e-mail que for (da empresa ou pessoal), e mais uma:

- Só passa o **CPF que o Patrimônio informou** no termo, com a data de nascimento da base. Outro CPF (mesmo de outro
  colaborador, com a data certa) dá a mesma mensagem `CPF ou data de nascimento não conferem.` e conta tentativa
  (5 erros bloqueiam o link, como nos outros documentos).
- Assim como no e-mail de fora: CPF e data sempre, sem as checagens de conflito (o Patrimônio responde pela ligação
  e-mail ↔ colaborador) e **nenhum vínculo criado**.

### Nome de quem assina (desde 17/11/2026)

Quem envia informa só o **e-mail**; o editor não tem mais o campo Nome. Ao gravar, se o nome está vazio e o e-mail é de
uma conta, o nome passa a ser o da conta (no editor aparece a dica "Conta: {nome}"). Quando a pessoa passa pelo portão
(CPF confirmado, vínculo salvo ou e-mail na base), o nome passa a ser o da **base do RH**. O histórico registra "Nome do
destinatário atualizado/definido pela base do RH", sem CPF. Antes disso, quem não tem conta aparece pelo e-mail (convite,
lembrete, código e tela do portão). Com a base fora do ar, o nome fica como estava.

### Quem não passa pelo portão

- Papéis **só visualizar** e **cópia** (CC): não assinam, então não veem termo nem CPF.
- Quem **já assinou** o documento (inclusive antes da Fase 3) abre o documento sem portão.

### Que dados são guardados

| Dado | Guardado? | Onde |
|---|---|---|
| Data de nascimento digitada | **Não.** Só é comparada com a base na hora | em lugar nenhum |
| CPF | Sim, completo, na tabela de vínculos (e-mail ↔ CPF) | banco do RevSign |
| CPF informado no cadastro (conta nova) | Sim, completo, **de lado**, até a pessoa confirmar o e-mail. Depois vira o vínculo e a cópia de lado é apagada. Se a pessoa nunca confirmar, a cópia fica até a conta ser removida. Não fica no cadastro da pessoa (usuário) | banco do RevSign |
| CPF na trava de tentativas do cadastro | **Não.** A trava guarda só um código embaralhado do CPF (HMAC com a chave do app), nunca o CPF | banco do RevSign |
| Data de nascimento do cadastro | **Não.** Só é comparada com a base na hora | em lugar nenhum |
| CPF nos registros de auditoria do documento | Só mascarado (`***.456.789-**`); o CPF digitado não vai inteiro para a auditoria | auditoria |
| CPF no certificado anexado ao documento | Só mascarado | PDF final |
| CPF nos logs do sistema | Não é registrado (nenhuma chamada de log do portão ou do cadastro recebe o CPF; o cadastro recusado registra só o código do motivo) | — |
| Cadastro do RH (v.55, com o Sólides) | Cópia do Sólides: CPF, nome, cargo, setor, unidade, matrícula, situação e o e-mail **só se for da empresa**. A data de nascimento **não**: só um código (HMAC com a chave do app, de CPF + data), que serve para conferir e não mostra a data. Trocada inteira a cada hora | banco do RevSign |
| Aceite do termo | Versão, data, IP e navegador | banco do RevSign |
| Código de 6 dígitos | Não é registrado | — |

A página pública `/privacidade` diz o mesmo: o CPF aparece só mascarado na auditoria e no certificado, e o vínculo e-mail ↔ CPF fica no banco. Ela também diz que, ao criar a conta, a pessoa informa CPF e data de nascimento para confirmar que é colaborador, que o CPF fica guardado para ligar o e-mail a ele e que a data de nascimento não é gravada.

Desde a Fase 8, a página também diz que a inteligência artificial (Google Gemini) lê da nota fiscal o fornecedor, o número, o valor e a chave de acesso, além de sugerir a conta contábil. Esses dados, e o aviso de nota duplicada, **não fazem parte do que é assinado**: não aparecem na tela de assinatura, na prova, no certificado nem no `/verificar`.

## Cadastro: só colaborador cria conta

Quem clica em **Criar conta** informa o e-mail da empresa (como antes) e também o **CPF** e a **data de nascimento**. O RevSign confere os dois na base de colaboradores antes de criar a conta.

O que a pessoa vê:

- **Dado errado** (CPF inválido, CPF que não está na base ou data diferente): sempre a mesma mensagem, `CPF ou data de nascimento não conferem com o cadastro de colaboradores.`, e a conta não é criada. Quem erra não descobre qual dos dois estava errado.
- **CPF já ligado a outro e-mail** (ou que, na base, tem outro e-mail): `Você já está no RevSign ou no RH com o e-mail con********a2@... Use esse e-mail ou, se você mudou de e-mail, fale com o administrador.` (v.73: mostra o e-mail mascarado; só aparece a quem acertou CPF e data). O e-mail da base não conta quando já está ligado ao CPF de outra pessoa. O administrador resolve como em "Remover um vínculo", mais abaixo.
- **Base fora do ar**: `Não foi possível conferir seus dados agora. Tente de novo em alguns minutos.` O cadastro não passa sem conferir.
- **E-mail de fora da empresa**: continua a mensagem de cadastro indisponível, antes de olhar o CPF.

Quando o vínculo e-mail ↔ CPF nasce:

- Só quando a pessoa **confirma o e-mail** (clica no link que chega na caixa de entrada). Antes disso o CPF fica guardado de lado e nenhum vínculo existe.
- Por isso a primeira assinatura dessa pessoa não pede o CPF de novo, e ninguém prende o CPF de outra pessoa usando um e-mail que não é dele.
- Se duas contas informarem o mesmo CPF e nenhuma confirmar, nada acontece. A primeira que confirmar o e-mail fica com o vínculo. A outra confirma o e-mail normalmente, mas não ganha vínculo (na primeira assinatura o portão pede o CPF).

Quem se cadastra **sem** informar CPF:

- A conta de `NEXT_PRIVATE_REVALLE_ADMIN_EMAIL`, que pode nem estar na base de colaboradores (é a conta do passo "Criar a conta do administrador", no `deploy.md`).
- Mais ninguém. **v.73:** e-mail com vínculo ou na base de colaboradores não dispensa mais o CPF, porque a caixa pode ter passado para outra pessoa. Sem CPF, aparece a mensagem `Para criar a conta, informe o CPF e a data de nascimento na página de cadastro.` e a pessoa se cadastra em **Criar conta** com CPF e data. (Desde 16/11/2026 a página de conclusão não tem mais o botão **Criar conta**: quem assina pelo e-mail da empresa cria a conta antes de assinar.)

Outras regras:

- A situação na base (afastado, desligado) não bloqueia o cadastro, como na assinatura.
- Os limites de tentativa são os do cadastro (`auth.signup`, por IP) e mais um **por CPF**: 10 conferências a cada 24 horas, não importa o IP (`revalle.signup-identity`, tabela mais abaixo). Só conta quando o CPF e a data têm formato válido. Passou do limite, a pessoa vê `Muitas tentativas com este CPF. Tente de novo amanhã ou fale com o administrador.` (também para quem acerta os dados) e o administrador pode liberar apagando as linhas dessa ação da tabela `RateLimit`. O limite existe porque, sem ele, o cadastro serviria para descobrir a data de nascimento de um CPF conhecido.
- O cadastro por Google, Microsoft e OIDC não passa por esta conferência: mantenha esses logins desligados (ver `deploy.md`).
- Com `NEXT_PRIVATE_REVALLE_IDENTITY_CHECK=disabled` os campos de CPF e data somem e o cadastro volta a pedir só e-mail e senha.
- Contas criadas antes desta versão não precisam fazer nada: o portão cuida delas na primeira assinatura.

## Quando um link é bloqueado

O link de assinatura (do destinatário daquele documento) é bloqueado por segurança em três casos:

- **Excesso de tentativas**: 5 erros de CPF ou data de nascimento naquele link.
- **CPF ligado a outro e-mail**: a pessoa digitou um CPF que já está vinculado a outro e-mail (ou que, na base, tem outro e-mail cadastrado). O log de auditoria do documento registra o CPF digitado só mascarado.
- **Excesso de códigos errados**: 5 códigos por e-mail errados ou vencidos na hora de concluir, naquele link.

O que a pessoa vê: "Este link foi bloqueado por segurança. Avisamos quem enviou o documento e a equipe de TI. Aguarde o desbloqueio ou peça um novo envio para outro e-mail."

### Quem recebe o aviso

Um e-mail "Link de assinatura bloqueado — <nome do documento>" vai para:

1. quem **enviou** o documento (o remetente);
2. o e-mail de `NEXT_PRIVATE_REVALLE_ADMIN_EMAIL` (se for diferente do remetente).

O e-mail diz o motivo e manda desbloquear em **Admin → Verificações**.

### Como desbloquear

1. Entre no RevSign com uma conta de administrador.
2. Abra `/admin` e clique em **Verificações**.
3. Na lista **Links bloqueados**, ache o documento e o e-mail da pessoa. A coluna de motivo mostra "Excesso de tentativas", "Excesso de códigos errados" ou "CPF ligado a outro e-mail".
4. Se o motivo for **"Excesso de tentativas"** ou **"Excesso de códigos errados"**, vá ao passo 8. No caso dos códigos, confirme antes com a pessoa que foi ela mesma quem errou (se não foi, alguém está tentando assinar com o link dela: não desbloqueie e peça ao remetente um novo envio).
5. Se o motivo for **"CPF ligado a outro e-mail"**, o conflito pode ter duas origens. Olhe abaixo do motivo:
   - aparece **"Vínculo atual: <e-mail>"**: esse CPF já está vinculado àquele e-mail. Na lista **Vínculos de e-mail**, busque por esse e-mail (o mostrado na linha).
   - não aparece nada: não há vínculo desse CPF; o conflito vem da base de RH (ver passo 7).
6. Confirme com a pessoa (ou com o RH) qual e-mail é o correto.
7. **Se existe um vínculo desse CPF com outro e-mail** (o "Vínculo atual" da linha): se o vínculo estiver errado, clique em **Remover vínculo** e confirme. Faça isto ANTES de desbloquear; senão a pessoa tenta de novo e o link bloqueia outra vez. Se o vínculo estiver certo, não desbloqueie: o remetente reenvia o documento para o e-mail do vínculo.
   **Se NÃO existe vínculo** para esse CPF: o conflito vem do e-mail cadastrado na base de RH para esse CPF, que é diferente do e-mail do destinatário. Não há vínculo para remover, e só desbloquear não resolve (o link bloqueia de novo). Escolha uma saída e só depois desbloqueie: (a) o RH corrige o e-mail na base; ou (b) o remetente reenvia o documento para o e-mail que a base tem.
8. Volte à lista **Links bloqueados** e clique em **Desbloquear** na linha do documento.
9. Avise a pessoa para abrir o link de novo. Os contadores (CPF/data e códigos por e-mail) voltam a zero e o evento "Link desbloqueado pelo administrador" fica no log de auditoria.

Trocar o e-mail do destinatário no documento **não desbloqueia** o link (de propósito, por segurança): o bloqueio e as tentativas continuam valendo. Sempre desbloqueie pela tela de Verificações.

Trocar o e-mail do destinatário também gera um **link novo**: o link enviado ao e-mail anterior deixa de abrir (página não encontrada). Reenvie o documento para o e-mail novo. A pessoa nova começa do zero: o aceite do termo e a confirmação de identidade são apagados (ela aceita o termo e confirma de novo). O bloqueio e as tentativas são mantidos.

## Remover um vínculo

Use quando o vínculo foi feito com a pessoa errada ou para resolver um "CPF ligado a outro e-mail". Se o e-mail passou para outra pessoa, use "E-mail mudou de dono" (abaixo), que também cuida da conta e dos documentos pendentes.

1. Entre como administrador e abra **Admin → Verificações**.
2. Em **Vínculos de e-mail**, busque pelo e-mail (campo "Buscar por e-mail"). A lista mostra o e-mail, o nome (quando a base está ligada) e o CPF mascarado.
3. Clique em **Remover vínculo** e confirme em "Remover este vínculo?".

Efeito: vale só para documentos **novos**. Na próxima vez que esse e-mail receber um documento, a pessoa confirma CPF e data de novo. Quem já foi reconhecido ou confirmou naquele documento (que ainda está em andamento) continua passando nele, mesmo com o vínculo removido: o sistema só consulta o vínculo para quem ainda não passou pela identidade no documento. Se o termo mudar de versão, o termo é pedido de novo, mas a identidade já confirmada continua valendo.

## E-mail mudou de dono (v.52)

Use quando um e-mail da empresa passou para outra pessoa (a anterior saiu ou mudou de função), ou quando a pessoa passou a
usar outro e-mail. A conta e o vínculo ainda são da pessoa anterior: sem isso, a pessoa nova assinaria com o nome e o CPF
de quem usava o e-mail antes.

1. Entre como administrador e abra **Admin → Pessoas**. Busque a conta pelo e-mail e clique em **Editar**.
2. Na seção **E-mail mudou de dono?**, clique em **E-mail mudou de dono**, leia o resumo e clique em **Marcar**. A seção
   só aparece em contas que podem ser marcadas: some na conta de administrador do sistema, no e-mail isento da
   verificação, na conta de serviço do Patrimônio e em e-mail de fora da empresa (v.53).
3. **No RH:** tire o e-mail do cadastro da pessoa anterior e, se for o caso, ponha no da pessoa nova. Enquanto o RH tiver
   esse e-mail na pessoa nova com outro CPF, ou em outra pessoa, a confirmação dá "Este CPF já está vinculado a outro
   e-mail".

O que acontece ao marcar:

- O vínculo e-mail ↔ CPF sai. O CPF anterior não fica guardado, só uma marca (HMAC) para a pessoa anterior não confirmar
  de novo, nem na tela ("Este e-mail não está mais ligado a você. Fale com o administrador.") nem num documento (o link
  bloqueia por "CPF ligado a outro e-mail" e o admin é avisado).
- A senha, o autenticador (2FA), as chaves de acesso e os tokens de API da conta deixam de valer. Só quem tem a caixa de
  e-mail entra de novo, criando a senha em "Esqueci minha senha": a pessoa anterior que ainda sabe a senha fica de fora.
- Documentos **pendentes** para esse e-mail voltam a pedir CPF e data, mesmo para quem já tinha passado pela identidade
  neles (o termo aceito fica). Os assinados não mudam.
- Quem estava logado na conta sai, e o endereço recebe o e-mail **"Confirme seus dados no RevSign"** (com o link de
  "Esqueci minha senha", para a pessoa nova criar a senha dela).
- Marcar de novo (a conta ainda aguardando) refaz tudo isso; serve, por exemplo, se o e-mail de aviso se perdeu.
- A conta aparece em Pessoas com o selo e o filtro **Aguardando confirmar**. O histórico de situação registra quem marcou.

Quando alguém entra na conta, qualquer página leva à tela **Confirme seus dados** (CPF e data de nascimento), com
"Não é você? Sair". Desde a v.53 ela abre na moldura da tela de login, sem o menu, o seletor de time e o nome da conta
(que ainda seria o da pessoa anterior). A conferência é a do cadastro (pessoa ativa no RH, data certa, CPF sem vínculo com outro e-mail e sem
outro e-mail no RH), com o limite de 10 tentativas por conta a cada 24 horas (`revalle.owner-check`, ajustável em
`NEXT_PRIVATE_REVALLE_RATE_LIMITS`). Deu certo: o vínculo novo nasce, a conta passa para o nome do RH, a marca sai e a
pessoa escolhe o time dela na tela "Suas unidades".

O que **não** muda sozinho: perfis (Financeiro, Contabilidade), a permissão de ver conteúdo e os documentos que já estão
na conta (quem entra vê o que foi mandado para aquele e-mail, inclusive para a pessoa anterior). Tire os perfis no mesmo
**Editar**. Os times mudam quando a pessoa escolhe o dela em "Suas unidades" (ela sai dos outros times; as unidades
ficam). Marcou por engano: **Desfazer**, na mesma seção. A marca sai, mas o vínculo removido não volta (o próximo
documento pede o CPF). Conta de administrador do sistema, a do Patrimônio e conta de fora da empresa não podem ser
marcadas.

### Quem usa este e-mail agora? (v.73)

Ao marcar, o admin pode buscar no RH e escolher de quem a conta passa a ser. Use quando a pessoa **já tem outro
e-mail** no RevSign ou no RH: sem a escolha, o CPF dela dá conflito.

- Só a pessoa escolhida confirma (tela "Confirme seus dados" ou um documento); outro CPF é recusado.
- Ela ainda prova quem é, com CPF e data de nascimento. Aí o vínculo sai do e-mail antigo e vem para este.
- A conta antiga continua existindo: desative-a em **Admin → Usuários** se não for mais usada. A inativação pela folha segue
  o vínculo, então não alcança mais a conta antiga. Enquanto o RH trouxer o e-mail antigo para a pessoa, ela ainda assina os
  documentos de lá, confirmando CPF e data em cada um.
- Documentos deste e-mail bloqueados por conflito de CPF voltam a abrir quando a pessoa escolhida confirma.
- O banco guarda o HMAC do CPF e o nome, nunca o CPF. A busca da tela também não mostra CPF.

### Conferir identidade (v.73)

Filtro de **Pessoas** com as contas ativas da empresa em que o CPF ligado (ou, sem ele, o e-mail) é, no RH, de alguém cujo nome
não tem o primeiro nome da conta (ou só ele em comum), e as contas com o mesmo CPF ou o mesmo nome completo (a mesma pessoa duas vezes, ou homônimos).

## Base do RH pelo Sólides (v.55)

Desde a v.55, a base do RH pode vir da API do **Sólides Gestão** em vez da planilha no Postgres. Vale quando existe
`NEXT_PRIVATE_REVALLE_SOLIDES_TOKEN` no serviço `revsign`; sem ela, o RevSign continua lendo `COLABORADORES_DATABASE_URL`
(seção seguinte). O passo a passo do deploy está em `deploy.md`, "Antes de atualizar (base do RH pelo Sólides, v.55)".

### Como funciona

- O RevSign guarda uma **cópia** do cadastro no próprio banco e consulta só ela: o portão, o cadastro, "Confirme seus
  dados", a unidade e o time sugeridos, os contratos para colaboradores, o Patrimônio e a inativação da noite.
- **Atualiza a cada hora** (no minuto 17), na subida quando a cópia está vazia, e quando alguém clica em **Atualizar
  agora** em **Admin → Pessoas**. Lê a lista inteira (todas as páginas) e só então troca tudo de uma vez: ninguém vê uma
  cópia pela metade.
- **CPF que não está na cópia** (contratado hoje) pede uma atualização na hora, no máximo uma a cada 10 minutos. A
  pessoa tenta de novo em 1 ou 2 minutos.
- **Enquanto a primeira cópia não termina**, o RevSign responde como "base do RH fora do ar" (cadastro e tela de CPF:
  "Não foi possível conferir seus dados agora").
- **Desligado:** quem tem `active` falso no Sólides, ou data de desligamento até hoje (fuso da Bahia). Desligamento com
  data futura (aviso prévio) ainda conta como ativo, e também a ficha com admissão depois do desligamento (recontratado na
  mesma ficha). Duas fichas com o mesmo CPF (recontratado) viram uma: vale a ativa.
- **Setor:** sai o prefixo da unidade ("[JUAZEIRO] - Entrega" → "Entrega"). Dois setores têm outro nome nos times
  padrão e vêm trocados: "Entrega" → **Distribuição** e "Marketing e Cultura" → **Cultura e Marketing**.
- **Unidade:** o nome da unidade no Sólides (Juazeiro, Senhor do Bonfim, Pernambuco...). A **Unidade no RH** de cada
  unidade do RevSign precisa ser escolhida de novo na lista (`unidades-e-acesso.md`, "Unidade no RH").
- **E-mail:** só o da empresa (domínios de `NEXT_PRIVATE_ALLOWED_SIGNUP_DOMAINS`). O e-mail pessoal do Sólides é
  ignorado: se ficasse, o cadastro e o portão achariam que o e-mail da empresa é de outra pessoa.
- **Data de nascimento:** nunca é gravada. A cópia guarda só um código de conferência (ver "Que dados são guardados").
  Trocar `NEXT_PRIVATE_ENCRYPTION_KEY` invalida os códigos até a próxima atualização (no máximo 1 hora; ou clique em
  **Atualizar agora**).
- O Sólides não tem telefone: o campo fica vazio.

### Travas

Qualquer erro deixa a cópia anterior como está. O quadro "Base do RH: Sólides", em **Admin → Pessoas**, mostra o último
erro; o log do app mostra só o código (nunca CPF, nome ou o token).

| Código | O que houve | O que fazer |
|---|---|---|
| `SOLIDES_TOKEN_REJECTED` | O Sólides recusou o token (401/403) | Gere outro token no Sólides e troque a variável |
| `SOLIDES_NETWORK` | O Sólides não respondeu, demorou (20 s para começar, 60 s por página) ou devolveu erro 429/5xx | Nada: tenta de novo na hora seguinte |
| `SOLIDES_FORMAT` | Resposta num formato inesperado (ou redirecionamento) | Avise o TI: a API pode ter mudado |
| `SOLIDES_TOO_MANY_PAGES` | Mais de 200 páginas (20 mil fichas) | Avise o TI |
| `SOLIDES_EMPTY` | A lista veio vazia | Confira o Sólides; a cópia anterior fica |
| `SOLIDES_SUSPICIOUS_DROP` | Os ativos caíram mais que 10 pessoas e mais que 20% de uma vez | Confira o Sólides. Se a queda for real, o TI libera no banco com `UPDATE "RevalleHrSyncState" SET "activeCount" = 0;` e clica em **Atualizar agora** (a cópia atual continua valendo até lá). Não apague a linha: sem ela, o RevSign trata a base como fora do ar até a próxima atualização dar certo |
| `SOLIDES_NO_SECRET` | Falta `NEXT_PRIVATE_ENCRYPTION_KEY` | Configure a variável (o app nem deveria subir sem ela) |
| `SOLIDES_SAVE_FAILED` | Erro ao gravar a cópia no banco | Veja o log do app e o banco |
| `SOLIDES_UNEXPECTED` | Outro erro no meio da atualização | Veja o log do app; tenta de novo na hora seguinte |

## Confirmação de conta e envio de e-mails (v.56)

O passo a passo do deploy está em `deploy.md`, "Antes de atualizar (confirmação de conta, v.56)".

### Cadastro de novo com o mesmo e-mail

- **Conta ainda não confirmada:** o cadastro recomeça. O RevSign confere o CPF e a data de nascimento de novo e eles
  têm de ser os do dono da conta (o CPF já ligado a ela, ou o do RH para aquele e-mail). Bateu: troca o nome, a senha e
  a assinatura, os links antigos deixam de valer ("Este link não vale mais") e sai outro e-mail. Nada é duplicado: a
  conta, a unidade e o time continuam os mesmos.
- **CPF e data de outra pessoa:** "Este e-mail já tem um cadastro esperando confirmação com outros dados. Fale com o TI."
  A conta não muda.
- **Sem como saber quem é o dono** (conta antiga sem CPF ligado e e-mail que não está no RH, ou o e-mail do
  administrador): o cadastro não recomeça; a pessoa entra com o e-mail e a senha e pede outro e-mail, ou fala com o TI.
- **Conta já confirmada:** continua "já existe uma conta com este e-mail".

### O e-mail de confirmação

- O link vale **24 horas**. Depois disso, a pessoa entra com o e-mail e a senha e clica em **Reenviar**.
- **Reenviar** manda no máximo um e-mail a cada **2 minutos** por conta (pedir antes disso não manda outro, e a tela
  diz que deu certo, para não revelar se a conta existe). O e-mail digitado no cadastro ou no login já vem preenchido.
- **Falhou no envio** (servidor de e-mail fora do ar): o RevSign tenta de novo sozinho depois de 2, 5, 10, 15 e 20 min
  e então a cada 30 min, 12 vezes no total (cerca de 4h40). Até 10 novas tentativas por minuto. Deu certo: a conta sai
  da fila, sem e-mail repetido.
- **"Enviado" quer dizer que o servidor de e-mail aceitou.** Não garante que chegou na caixa de entrada (spam, caixa
  cheia, filtro do destinatário).

### Em Admin → Pessoas (só o administrador do sistema)

- **Quadro "Contas sem confirmar"**: aparece quando há conta sem confirmar, fila de reenvio ou falha do servidor de
  e-mail nas últimas 24 horas. Mostra a última falha com o código (por exemplo `ETIMEDOUT`: o servidor não respondeu;
  `EAUTH`: usuário ou senha do SMTP recusados) e o andamento do "Reenviar para todos".
- **Ver contas**: cada conta com quando se cadastrou, quantos e-mails saíram, quando saiu o último, se falhou e quando
  é a próxima tentativa. **Reenviar** manda na hora (se o último tem mais de 2 minutos).
- **Reenviar para todos**: antes de confirmar, a tela diz quantos e-mails, o ritmo e o tempo total. Sem
  `NEXT_PRIVATE_REVALLE_SMTP_PER_HOUR`, sai **um a cada 60 segundos** (60 por hora). Com o teto, até 5 por minuto, nunca
  mais do que o teto menos a reserva de 25%. Clicar de novo não duplica: quem já está na fila fica uma vez só.
- **Etapa do cadastro** em cada pessoa: conta sem confirmar mostra "Cadastro feito", a situação do e-mail (na fila,
  enviado, falhou) e o botão **Reenviar**; conta confirmada mostra E-mail confirmado → Unidade e time → CPF vinculado.
- **Filtros**: "Sem confirmar", "Confirmação falhou" (o último envio falhou) e "Confirmado sem unidade" (confirmou mas
  ainda não escolheu unidade e time).

### Ritmo dos e-mails

- O RevSign usa no máximo **2 conexões** com o servidor de e-mail (`NEXT_PRIVATE_REVALLE_SMTP_MAX_CONNECTIONS`) e desiste
  de conectar depois de **30 segundos**.
- **Lembretes de assinatura:** saem **2 por minuto** (`NEXT_PRIVATE_REVALLE_REMINDERS_PER_MINUTE`), do mais antigo para o
  mais novo. Antes da v.56 saíam até 1000 a cada 15 minutos, e foi essa rajada que derrubou o servidor de e-mail em 22/12.
- **Teto por hora** (`NEXT_PRIVATE_REVALLE_SMTP_PER_HOUR`, opcional): o RevSign conta cada destinatário aceito pelo
  servidor, minuto a minuto. Lembretes, contratos para colaboradores e "Reenviar para todos" usam só o que sobra do
  teto na última hora, menos 25% de reserva. O código de acesso, a confirmação de conta e o convite para assinar nunca
  esperam pelo teto.
- **Log:** uma linha `[RevSign] SMTP: o servidor de e-mail não aceitou o envio (CÓDIGO)` na primeira falha e a cada 25
  seguidas, e uma linha quando volta a funcionar. Sem e-mail de pessoa no log.

## Ligar a base real de colaboradores

Em homologação o RevSign usa uma base fictícia (`revalle/colaboradores/dev-seed.sql`). Para produção, ligue a base real de RH. O RevSign só **lê**, e só uma view chamada `vw_colaboradores_assinatura`; nunca altera a base.

Quem faz: quem administra o banco de RH (TI), com Enzo.

### Parte 1 — Criar a view e o usuário de leitura

1. Abra o arquivo `revalle/colaboradores/criar-view-e-usuario.sql` e salve uma cópia para editar.
2. Peça ao administrador do banco de RH o nome da tabela e das colunas de CPF, nome, nascimento, cargo, setor, unidade, matrícula, e-mail, telefone e situação.
3. Na cópia, troque tudo que está entre `< >` pelos nomes reais.
   - `cpf` precisa ter só dígitos (11 caracteres). O modelo já tira a máscara.
   - `data_nascimento` precisa ser do tipo `date`.
   - `unidade` usa os nomes: Juazeiro, Senhor do Bonfim, Petrolina, Paulo Afonso, Ribeira do Pombal, Serrinha, Alagoinhas.
   - `situacao` é `ativo`, `afastado` ou `desligado`. Não filtre ninguém: desligados e afastados também assinam.
   - `email` pode ser `NULL::text` se a base não tem e-mails.
4. No lugar de `<definir>`, escreva uma senha forte para o usuário `revsign_leitura` e guarde no cofre de senhas.
5. Abra um terminal SQL no banco de RH, como administrador, e rode o bloco da view (item 1 do arquivo).
6. Rode o bloco que cria o usuário e dá permissão só na view (itens 2 e 3 do arquivo).
7. Rode a conferência 3b:
   `SELECT has_table_privilege('public', '<tabela>', 'SELECT') AS publico_pode_ler;`
   - Resultado `f`: certo, siga em frente.
   - Resultado `t`: qualquer usuário do banco lê a tabela, inclusive o `revsign_leitura`. Peça ao dono da tabela para rodar `REVOKE SELECT ON <tabela> FROM PUBLIC;` (antes, veja se outros usuários dependem disso) e rode a conferência de novo.
8. Rode a conferência 3c (devem dar, nesta ordem, `f` e `t`):
   `SELECT has_table_privilege('revsign_leitura', '<tabela>', 'SELECT') AS le_a_tabela;`
   `SELECT has_table_privilege('revsign_leitura', 'vw_colaboradores_assinatura', 'SELECT') AS le_a_view;`
   - Se `le_a_tabela` deu `t`, pare: o usuário enxerga mais do que deveria. Corrija antes de continuar.
9. Conecte-se como `revsign_leitura` e rode `SELECT count(*) FROM vw_colaboradores_assinatura;`. Deve listar pessoas.
10. Ainda como `revsign_leitura`, tente ler a tabela real: deve dar `permission denied`.

### Sem criar nada no banco (Revalle)

A Parte 1 é opcional. Na Revalle, o RevSign lê direto a tabela `"colaboradores-revalle"` do banco `agente_revalle`, sem view e sem usuário novo:

- `COLABORADORES_DATABASE_URL=postgres://<usuário>:<senha>@agente_revalle_postgres:5432/agente_revalle`
- `COLABORADORES_TABLE=colaboradores-revalle`

O RevSign descobre as colunas pelo nome (CPF, nome, data de nascimento, cargo, setor, unidade, matrícula, e-mail, telefone, situação), consultando só o catálogo do banco. CPF com máscara e data em texto (`dd/mm/aaaa` ou `aaaa-mm-dd`) são convertidos na própria consulta. A conexão abre em modo leitura: o banco recusa qualquer gravação vinda do RevSign, mesmo com um usuário que poderia gravar.

Se faltar uma coluna obrigatória (CPF, nome ou data de nascimento), o log do app mostra `Base de colaboradores: coluna não encontrada para ...`, e a assinatura e o cadastro respondem que a base está indisponível. Corrija com `COLABORADORES_COLUMNS`, por exemplo `data_nascimento=dt_nasc`.

### Parte 2 — Configurar no EasyPanel

1. Monte a URL de conexão: `postgres://revsign_leitura:<senha>@<host>:5432/<banco>`.
   - Se a senha tiver caracteres especiais (`@`, `:`, `/`, `#`, `%`), troque-os pelo código com `%` (por exemplo `@` vira `%40`). Para evitar o trabalho, use uma senha só com letras e números.
   - `<host>`: se o Postgres de RH roda na mesma VPS pelo EasyPanel, use o nome interno do serviço, no formato `<projeto>_<serviço-postgres>` (o mesmo padrão do passo 2 do `deploy.md`). Esse nome só funciona de dentro da VPS. Se o banco de RH fica em outro servidor, use o endereço dele e libere o IP da VPS no firewall.
2. No EasyPanel, abra o serviço `revsign` e a aba **Environment**.
3. Crie (ou troque) a linha `COLABORADORES_DATABASE_URL=<a URL do item 1>`. A mesma base vale para a assinatura e, desde a Fase 7, para o cadastro: sem ela no ar, ninguém cria conta (seção "Cadastro: só colaborador cria conta").
4. Confira que NÃO existe a linha `NEXT_PRIVATE_REVALLE_IDENTITY_CHECK=disabled`. Sem a variável, vale `required`.
5. Clique em **Save**.
6. Clique em **Restart** (ou **Deploy**) e espere ficar verde.

### Parte 3 — Conferir que funciona

1. Escolha um colaborador real que ainda não assinou nada no RevSign (e que concorde com o teste).
2. Envie um documento de teste para o e-mail corporativo dele.
3. Peça que abra o link, aceite o termo e veja a tela "Confirme que é você". Isso mostra que o e-mail ainda não tem vínculo.
4. Peça que digite o CPF e a data de nascimento e confirme.
5. Esperado: aparece "Você é <primeiro nome>" com cargo e unidade. Isso prova que a leitura da base funciona.
6. Peça que clique em "Sim, sou eu" e conclua a assinatura com o código por e-mail.
7. Em **Admin → Verificações → Vínculos de e-mail**, o e-mail da pessoa aparece com o CPF mascarado e o nome.
8. Se aparecer "Não foi possível confirmar agora", o RevSign não conseguiu ler a base: confira host, usuário, senha e se o firewall deixa a VPS chegar ao banco. O log do serviço `revsign` mostra `base de colaboradores indisponível` (sem dados pessoais).

O RevSign sobe mesmo sem a base. Sem ela, só quem precisa da tela de CPF fica sem poder assinar (aparece "Não foi possível confirmar agora"); quem já tem vínculo assina normalmente.

## Homologação sem a base

Se a base real ainda não está pronta, dá para testar o resto do fluxo:

1. No EasyPanel, serviço `revsign`, aba **Environment**: adicione `NEXT_PRIVATE_REVALLE_IDENTITY_CHECK=disabled`.
2. **Save** e **Restart**.

Efeito: a tela de CPF e data de nascimento é **pulada** (e o cadastro deixa de pedir CPF e data). A etapa fica registrada como **não verificada** no estado do destinatário e no log de auditoria do documento ("Verificação de identidade desativada nesta instalação (não verificado)", com IP e navegador), e nenhum vínculo e-mail ↔ CPF é criado. O termo e o código por e-mail continuam obrigatórios.

**Nunca use em produção**: sem a conferência, qualquer pessoa com o link assina sem provar quem é. Para voltar ao normal, apague a linha (ou troque por `required`), salve e reinicie.

## Limites de tentativas e de uso

Os limites do upstream contam por IP, e na Revalle cada unidade inteira sai para a internet por um único IP. Por isso os padrões do RevSign foram ajustados para caber uma unidade toda sem travar o uso normal.

| Ação (nome técnico) | Limite padrão | Por quê |
|---|---|---|
| `auth.signup` | 30 cadastros por hora, por IP | Uma unidade inteira cadastrando gente no mesmo dia. Só e-mails dos domínios da empresa se cadastram (documentos vão para qualquer e-mail, mas conta não) |
| `revalle.signup-identity` | 10 conferências de CPF a cada 24 horas, por CPF (não por IP) | Quem sabe um CPF não consegue testar datas de nascimento pelo cadastro. A janela é fixa (zera à meia-noite UTC). Ajuste com `revalle.signup-identity=10/24h` |
| `auth.request-2fa-email` | 5 pedidos de código em 15 min por destinatário; 200 por IP | O código por e-mail é pedido a cada conclusão. O teto por destinatário evita abuso; o por IP cabe a unidade toda |
| `auth.login` | 10 tentativas em 15 min por e-mail; 200 por IP | Protege contra adivinhar senha sem travar a unidade |
| `auth.verify-email` | 10 em 15 min por link; 300 por IP | Abrir o link de confirmação (v.56). A unidade inteira confirma no mesmo dia |
| `auth.resend-verify-email` | 5 por hora por e-mail; 200 por IP | Pedir outro e-mail de confirmação (v.56). Além disso, sai no máximo um e-mail a cada 2 minutos por conta |
| `auth.forgot-password` | 3 por hora por e-mail; 200 por IP | Pedir o e-mail de nova senha (v.56) |
| `auth.reset-password` | 5 por hora por link; 200 por IP | Gravar a nova senha (v.56) |
| `api.trpc` | 3000 por minuto, por IP | A tela faz muitas chamadas internas |
| `api.file-upload` | 300 por minuto, por IP | Envio de arquivos |
| `revalle.gate` (fixo) | 300 por 15 min, por IP | Telas do portão. Não se ajusta por variável |
| `revalle.complete` | 20 tentativas de concluir em 15 min, por link (não por IP) | Freia quem tenta concluir muitas vezes com o mesmo link. Passou do limite, a tela pede para tentar mais tarde |
| `revalle.patrimonio` | 120 pedidos por minuto com a chave certa (um balde só, o da chave, não o do IP) | API da integração com o Patrimônio (`patrimonio.md`). A chave é conferida antes: tráfego sem ela nunca consome este limite |
| `revalle.patrimonio-auth` | 20 pedidos sem chave válida em 15 min, por IP | Freia quem tenta adivinhar a chave da integração |

Além disso, cada link aceita no máximo **5 tentativas** de CPF e data e no máximo **5 códigos por e-mail errados ou vencidos**; no 5º erro de cada um o link é bloqueado (isso não é ajustável).

### Como ajustar

1. No EasyPanel, serviço `revsign`, aba **Environment**.
2. Crie ou edite `NEXT_PRIVATE_REVALLE_RATE_LIMITS`.
3. Formato de cada item: `acao=máximo/janela` ou `acao=máximo:máximoPorIp/janela`. Separe vários itens por vírgula. A janela usa `s`, `m`, `h` ou `d`.
   - Exemplo: `auth.signup=60/1h,auth.login=10:300/15m`
4. O que você escrever troca só aquela ação; as demais mantêm o padrão.
5. **Save** e **Restart**.
6. Itens com erro de formato são ignorados, e o log do serviço mostra `NEXT_PRIVATE_REVALLE_RATE_LIMITS: entradas ignoradas`.

## Termo e política

Desde a v.54 a tela do termo ("Antes de assinar") e a página `/privacidade` não mostram mais o aviso "Versão provisória —
a validar pelo jurídico." (pedido da Revalle). O texto do termo não mudou, então a versão continua `1`.

- **Termo de assinatura eletrônica**: arquivo `packages/lib/revalle/term.ts`. Versão atual: `1`. `REVALLE_TERM_NOTICE`
  é um aviso curto opcional abaixo do termo; vazio, nada aparece.
- **Política de privacidade**: página pública `/privacidade` (arquivo `apps/remix/app/routes/_share+/privacidade.tsx`). Tem campos "[a preencher pela Revalle]" (razão social, CNPJ, endereço e prazo de retenção) que o jurídico precisa completar.

### Como publicar uma nova versão do termo

1. Peça a alteração ao desenvolvedor (o texto fica no código).
2. No arquivo `term.ts`, o desenvolvedor aumenta `REVALLE_TERM_VERSION` (de `'1'` para `'2'`) e troca o texto.
3. Publica uma nova imagem e atualiza o serviço (ver "Atualizar a versão depois" no `deploy.md`).
4. Efeito: quem ainda vai assinar um documento aceita o termo novo de novo. Cada aceite grava versão, data, IP e navegador.
