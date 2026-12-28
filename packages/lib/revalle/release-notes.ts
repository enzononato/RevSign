/**
 * REVALLE (v.30): registro das versões publicadas, em linguagem simples. Alimenta a página "Novidades" (menu do usuário)
 * e o bloco "O que mudou no mês" do farol mensal. A cada versão nova, acrescente a entrada no TOPO (a mais recente
 * primeiro): versão, data da publicação ("AAAA-MM-DD", horário da Bahia), 3 a 5 linhas do que mudou para quem usa e o que
 * ficou para depois (pode ficar vazio). Sem nome de pessoa.
 */
export type ReleaseNote = {
  /** "v.30" */
  version: string;
  /** Tag da imagem, "v2.21.1-revalle.30". */
  tag: string;
  /** "AAAA-MM-DD" */
  date: string;
  title: string;
  changes: string[];
  later: string[];
};

export const RELEASE_NOTES: ReleaseNote[] = [
  {
    version: 'v.67',
    tag: 'v2.21.1-revalle.67',
    date: '2026-12-28',
    title: 'Ajuda no RevSign, no Claude e no ChatGPT',
    changes: [
      'O menu ganhou "Ajuda": o manual do RevSign, com busca, passo a passo e o que não dá para fazer em cada função. Vale para qualquer pessoa com conta.',
      'Os artigos de administração aparecem só para administradores. Os do Financeiro, da Contabilidade e dos formulários avisam o perfil necessário.',
      'Administradores podem ligar o Claude ou o ChatGPT à Ajuda e perguntar por lá como usar o RevSign. A IA lê só o manual e as Novidades: não vê documentos, notas nem pessoas, e não faz nada no RevSign.',
      'Para liberar a IA a outra pessoa, o administrador liga "Usar a IA de ajuda" em Pessoas → Editar. Cada pessoa vê e desliga as próprias conexões na página Ajuda.',
    ],
    later: ['Botão de ajuda dentro de cada tela.'],
  },
  {
    version: 'v.66',
    tag: 'v2.21.1-revalle.66',
    date: '2026-12-28',
    title: 'Conferência do titular também na troca da chave PIX',
    changes: [
      'Na nota já aprovada, trocar a chave PIX por uma de outro CNPJ ou de um CPF passa a pedir "Conferi o titular da chave PIX", como na aprovação. A marcação fica no histórico da nota, com quem marcou e quando.',
      'O editor da forma de pagamento mostra o alerta do titular da chave digitada. Trocar a chave desmarca a caixa.',
      'Na nota ainda não aprovada, a troca continua livre: a conferência é pedida na aprovação.',
      'A troca da chave não muda a chave guardada do fornecedor: ela continua sendo gravada só na aprovação.',
    ],
    later: ['Formas de pagamento "A definir" e "Transferência".'],
  },
  {
    version: 'v.65',
    tag: 'v2.21.1-revalle.65',
    date: '2026-12-28',
    title: 'Conferência do titular da chave PIX e Novidades em destaque',
    changes: [
      'Ao informar o PIX, o RevSign compara o titular da chave com o fornecedor da nota: avisa quando a chave é de outro CNPJ, de outra filial do mesmo fornecedor ou de uma pessoa física (CPF), e diz quando não dá para conferir (e-mail, telefone ou chave aleatória). O aviso não impede o envio.',
      'Quando a chave é de outro CNPJ ou de um CPF, o Financeiro só aprova a nota depois de marcar "Conferi o titular da chave PIX". A marcação fica no histórico da nota, com quem marcou e quando.',
      'Quando o Financeiro aprova uma nota com PIX, a chave fica guardada para o fornecedor. Na próxima nota dele, quem envia pode usar essa chave num clique, sem ver a chave inteira. Se digitar outra, o Financeiro vê o aviso "chave diferente da última aprovada para este fornecedor".',
      'O admin vê e apaga as chaves guardadas em Admin → Contas contábeis.',
      'Novidades agora aparece no menu principal, com o selo "Novo" até você abrir a versão mais recente, e um aviso curto no topo depois de cada atualização.',
    ],
    later: ['Formas de pagamento "A definir" e "Transferência".'],
  },
  {
    version: 'v.64',
    tag: 'v2.21.1-revalle.64',
    date: '2026-12-24',
    title: 'Revisão do aviso a quem falta nos formulários',
    changes: [
      'O e-mail mascarado mostra menos letras quando o nome do e-mail é curto, e sempre esconde ao menos duas.',
      '"Reenviar o link" tem limite: 30 por hora de cada pessoa e 60 por hora em cada formulário. Quando o servidor de e-mail já está no limite da hora, a tela pede para tentar daqui a pouco.',
      'Quem acompanha vê o andamento só do "Avisar quem falta" que ele mesmo começou; o de outra pessoa aparece como "Há um aviso em andamento".',
      'Antes de cada e-mail do "Avisar quem falta", o RevSign confere de novo se a pessoa ainda falta, ainda está ativa no RH e se o formulário segue aberto.',
      'Os links têm limite próprio por e-mail (3 por dia), separado do código de confirmação: um link nunca impede o código de chegar.',
    ],
    later: [
      'Decidir se os times que acompanham passam a ver todas as revendas, e não só as deles.',
      'Pesquisa anônima, perguntas condicionais e anexos nos formulários.',
    ],
  },
  {
    version: 'v.63',
    tag: 'v2.21.1-revalle.63',
    date: '2026-12-24',
    title: 'Times que acompanham os formulários e aviso a quem falta',
    changes: [
      'Quem cria um formulário (ou o admin) escolhe os "Times que acompanham" (por exemplo, Departamento Pessoal), já na criação ou depois, na página do formulário.',
      'Quem está num desses times vê o formulário na aba Formulários: as respostas, o "Quem falta", a planilha, o termo assinado, o link, o QR code e a pré-visualização, só das pessoas das revendas onde está nesse time. Não edita, não encerra e não apaga.',
      'No "Quem falta", quem criou, o admin e quem acompanha (só para as pessoas das revendas dele) podem usar "Reenviar o link", que manda o link do formulário para o e-mail pessoal do Sólides da pessoa, e "Avisar quem falta" avisa todos aos poucos, com o andamento na tela. Cada pessoa recebe no máximo um link por dia em cada formulário, e a linha mostra "Avisado em".',
      'O e-mail mostrado na confirmação ficou mais fácil de reconhecer.',
      'Nos formulários e nos avisos por e-mail, "fale com o RH" virou "fale com o DP".',
    ],
    later: [
      'Decidir se os times que acompanham passam a ver todas as revendas, e não só as deles.',
      'Pesquisa anônima, perguntas condicionais e anexos nos formulários.',
    ],
  },
  {
    version: 'v.62',
    tag: 'v2.21.1-revalle.62',
    date: '2026-12-24',
    title: 'Revisão da forma de pagamento das notas',
    changes: [
      'A chave PIX inteira aparece só para o admin, para o Financeiro da revenda daquela nota e para quem está enviando a nota (enquanto ela é rascunho). Os demais, inclusive o Financeiro de outra revenda num envio com várias notas, veem a chave mascarada, na tela, na lista e na planilha.',
      'Com a forma Boleto, cada nota precisa do boleto dela (ou da caixa "o boleto está no PDF da nota"). Quando o valor do boleto não bate com nenhuma nota, quem envia escolhe em "Boleto desta nota" qual nota ele paga.',
      'Novo aviso quando o boleto cobra o valor bruto de uma nota com retenção de impostos: "O boleto cobra o valor bruto; a nota tem retenção de impostos (líquido R$ X)".',
      'Na página da nota, a forma de pagamento saiu do "O que foi assinado" e foi para o cartão "Pagamento", com o botão de mudar.',
      'O envio por quem está logado exige a forma de pagamento por qualquer caminho; só a integração com token de API continua sem ela.',
    ],
    later: [
      'Decidir com o Financeiro se as notas aprovadas antes da v.61 ficam como lançadas (o admin pode voltá-las para "A lançar").',
      'Relatório da Contabilidade com a forma de pagamento.',
    ],
  },
  {
    version: 'v.61',
    tag: 'v2.21.1-revalle.61',
    date: '2026-12-24',
    title: 'Forma de pagamento e lançamento das notas',
    changes: [
      'No envio da nota fiscal, quem envia diz a forma de pagamento de cada nota: PIX (com a chave, que a tela confere e diz o tipo) ou Boleto (com o arquivo do boleto e o vencimento, que já vem lido do boleto). Se o boleto está no mesmo PDF da nota, basta marcar a caixa.',
      'Notas enviadas por integração (API) chegam com a forma "Não informada", e o Financeiro preenche ou corrige a forma na página da nota. Cada mudança fica no histórico.',
      'Depois de aprovar, o Financeiro tem a fila "A lançar": marca cada nota (ou várias de uma vez) como lançada no sistema dele, com um texto ou print opcional de prova, e ela vai para "Lançadas". Dá para desfazer. A Contabilidade só consulta.',
      'Nova fila "Boletos por vencimento", com o vencimento em vermelho quando venceu e em âmbar quando faltam até 3 dias. O valor da nota passa a ser o líquido (o boleto é conferido contra o líquido, o total e o bruto), e a planilha ganhou as colunas da forma de pagamento e do lançamento. As notas aprovadas antes desta versão entram como "Lançada (antes da v.61)".',
      'Reforço do código por e-mail dos formulários (limite de tentativas por CPF e de envios por endereço).',
    ],
    later: [
      'Decidir com o Financeiro se as notas aprovadas antes da v.61 ficam como lançadas (o admin pode voltá-las para "A lançar").',
      'Relatório da Contabilidade com a forma de pagamento.',
    ],
  },
  {
    version: 'v.60',
    tag: 'v2.21.1-revalle.60',
    date: '2026-12-24',
    title: 'Código no e-mail pessoal e documentos por revenda',
    changes: [
      'Nos termos da aba Formulários, depois do CPF e da data de nascimento, a pessoa recebe um código de 6 números no e-mail pessoal do Sólides (a tela mostra o e-mail mascarado e pergunta se é dela). Vem ligado nos termos novos; quem cria pode desligar.',
      'Quem diz "não é meu e-mail" informa outro e assina na hora: a resposta fica marcada "e-mail informado pela pessoa, não confirmado pelo RH", o e-mail do Sólides recebe um aviso e, depois de assinar, chega o aviso "Não foi você? Avise o RH".',
      'Em Admin → Pessoas, a lista "E-mails pessoais informados" (com busca e planilha) mostra quem informou outro e-mail, para acompanhar e atualizar o Sólides.',
      'Documentos por revenda: em Admin → Documentos, o filtro "Unidade" agora se chama Revenda ("Todas as revendas" ou Juazeiro, Petrolina…) e vale para a lista, a contagem e a planilha. Na página Documentos, quem trabalha em mais de uma unidade escolhe a Revenda no topo e vai direto para o seu time naquela unidade, mantendo a busca e os filtros.',
      'Ninguém passa a ver mais do que já via.',
    ],
    later: [
      'Atualizar o e-mail no Sólides direto pelo RevSign (hoje o RevSign só lê o Sólides).',
      'Pesquisa anônima, perguntas condicionais e anexos nos formulários.',
    ],
  },
  {
    version: 'v.59',
    tag: 'v2.21.1-revalle.59',
    date: '2026-12-24',
    title: 'Pré-visualizar formulário',
    changes: [
      'Novo botão "Pré-visualizar" no construtor de formulários: mostra a página exatamente como o colaborador vê, mesmo antes de salvar.',
      'Dá para ver na largura do celular ou na largura toda, passar por todas as telas (CPF e data, respostas, "li e concordo" e protocolo) e testar as perguntas obrigatórias.',
      'Nada é gravado na pré-visualização: o CPF não é conferido no RH, a pessoa aparece como "Nome de exemplo" e, no termo com assinatura, um aviso mostra onde a pessoa assina.',
      'O botão também aparece na página do formulário, ao lado de "Editar".',
    ],
    later: [
      'Pesquisa anônima, perguntas condicionais e anexos nos formulários.',
      'Forma de pagamento (PIX e boleto) na nota.',
    ],
  },
  {
    version: 'v.58',
    tag: 'v2.21.1-revalle.58',
    date: '2026-12-23',
    title: 'Formulários mais seguros',
    changes: [
      'Termo com assinatura: a página não pede mais e-mail. Quem tem e-mail da empresa no RH recebe o código e a cópia nele; quem não tem assina direto, logo depois de confirmar CPF e data de nascimento.',
      'Depois de assinar, a pessoa baixa o termo assinado na própria página do formulário.',
      'Público por lista de CPFs fica só com o administrador, e "Quem falta" mostra nome, cargo, setor e unidade, sem CPF.',
      'Quem recusou o termo pode responder de novo; e se o texto do formulário mudar com a página aberta, a pessoa é avisada para recarregar.',
      'Em Admin → Documentos, os termos dos formulários aparecem como "Termo de formulário".',
    ],
    later: [
      'Pesquisa anônima, perguntas condicionais e anexos nos formulários.',
      'Forma de pagamento (PIX e boleto) na nota.',
    ],
  },
  {
    version: 'v.57',
    tag: 'v2.21.1-revalle.57',
    date: '2026-12-23',
    title: 'Formulários',
    changes: [
      'Nova aba Formulários: crie formulários, termos "li e concordo" e termos com assinatura do RevSign, e mande o link ou o QR code para os colaboradores.',
      'A pessoa responde sem conta: confirma o CPF e a data de nascimento na base do RH, responde uma vez e recebe um protocolo.',
      'Dá para escolher quem responde (todos os ativos, unidades e setores ou uma lista de CPFs), pôr prazo e encerrar ou reabrir.',
      'Nos resultados: filtros, "Quem falta", planilha e, no termo com assinatura, o PDF assinado de cada pessoa.',
      'O administrador dá o perfil "Criador de formulários" em Pessoas; quem cria vê só os próprios formulários.',
    ],
    later: [
      'Pesquisa anônima, perguntas condicionais e anexos nos formulários.',
      'Forma de pagamento (PIX e boleto) na nota.',
    ],
  },
  {
    version: 'v.56',
    tag: 'v2.21.1-revalle.56',
    date: '2026-12-23',
    title: 'Confirmação de conta',
    changes: [
      'Quem não recebeu o e-mail de confirmação pode se cadastrar de novo com o mesmo e-mail: o cadastro recomeça, confere o CPF e a data de nascimento, e sai outro e-mail.',
      'O link de confirmação vale 24 horas e dá para pedir outro e-mail a cada 2 minutos; se o servidor de e-mail estiver fora do ar, o envio tenta de novo sozinho por algumas horas.',
      'Os lembretes de assinatura saem aos poucos, para não sobrecarregar o servidor de e-mail.',
      'Em Pessoas, o administrador vê as contas sem confirmar, a etapa do cadastro de cada pessoa e pode reenviar o e-mail.',
      'Corrigido: o botão "E-mail mudou de dono" travava a tela.',
    ],
    later: ['Forma de pagamento (PIX e boleto) na nota.', 'Relatório da Contabilidade com a forma de pagamento.'],
  },
  {
    version: 'v.55',
    tag: 'v2.21.1-revalle.55',
    date: '2026-12-22',
    title: 'Base do RH pelo Sólides',
    changes: [
      'A conferência de CPF e data de nascimento passa a usar o cadastro do Sólides, e não mais a planilha do RH.',
      'O cadastro do Sólides é atualizado a cada hora; quem foi contratado hoje consegue se identificar poucos minutos depois de tentar.',
      'Em Pessoas, o administrador vê quando a base do RH foi atualizada e pode clicar em "Atualizar agora".',
      'Os setores "Entrega" e "Marketing e Cultura" do Sólides sugerem os times Distribuição e Cultura e Marketing.',
    ],
    later: ['Forma de pagamento (PIX e boleto) na nota.', 'Relatório da Contabilidade com a forma de pagamento.'],
  },
  {
    version: 'v.54',
    tag: 'v2.21.1-revalle.54',
    date: '2026-12-22',
    title: 'Ajustes de tela',
    changes: [
      'Com "Enviar por e-mail", o envio só manda os e-mails; a tela dos links abre apenas em "Só gerar os links" (os links continuam no ícone de copiar de cada destinatário).',
      'Quando todos já assinaram e a nota espera o Financeiro, o documento mostra "Todos assinaram · Aguardando aprovação do Financeiro".',
      '"Criar equipe" aparece só para o administrador do sistema (TI).',
      'Tempos como "há 9 min" em português e sem o aviso de versão provisória no termo de assinatura.',
    ],
    later: ['Forma de pagamento (PIX e boleto) na nota.', 'Relatório da Contabilidade com a forma de pagamento.'],
  },
  {
    version: 'v.53',
    tag: 'v2.21.1-revalle.53',
    date: '2026-12-22',
    title: 'Confirme seus dados mais limpa',
    changes: [
      'A tela "Confirme seus dados" abre sozinha, como a do login: sem o menu, o time e o nome da conta.',
      'O nome que aparece na conta só muda depois que a pessoa confirma os dados.',
      'Em Pessoas → Editar, o botão "E-mail mudou de dono?" só aparece nas contas que podem ser marcadas (não na conta do Patrimônio nem na de administrador).',
    ],
    later: ['Forma de pagamento (PIX e boleto) na nota.', 'Relatório da Contabilidade com a forma de pagamento.'],
  },
  {
    version: 'v.52',
    tag: 'v2.21.1-revalle.52',
    date: '2026-12-22',
    title: 'E-mail que mudou de dono',
    changes: [
      'Em Pessoas → Editar, o administrador marca "E-mail mudou de dono" quando o e-mail passou para outra pessoa.',
      'Quem entrar na conta marcada confirma CPF e data de nascimento antes de usar o RevSign; a conta passa para o nome dela, como no RH.',
      'Documentos ainda não assinados para esse e-mail voltam a pedir o CPF; os assinados não mudam.',
      'O e-mail de quem saiu da empresa, ou de duas pessoas ativas ao mesmo tempo no RH, não identifica mais ninguém sozinho.',
    ],
    later: ['Forma de pagamento (PIX e boleto) na nota.', 'Relatório da Contabilidade com a forma de pagamento.'],
  },
  {
    version: 'v.51',
    tag: 'v2.21.1-revalle.51',
    date: '2026-12-21',
    title: 'Termos de equipamento numa página própria',
    changes: [
      'Nova página "Termos de equipamento" com os termos de empréstimo e de devolução que o Patrimônio manda assinar.',
      'O administrador escolhe os times que veem a página; quem está num deles, em qualquer unidade, vê os termos de todas as revendas.',
      'Filtros por tipo e situação, busca por nome, "Ver assinado" para abrir o PDF e "Baixar situação" em planilha.',
    ],
    later: ['Forma de pagamento (PIX e boleto) na nota.', 'Relatório da Contabilidade com a forma de pagamento.'],
  },
  {
    version: 'v.50',
    tag: 'v2.21.1-revalle.50',
    date: '2026-12-18',
    title: 'Cada nota com a sua revenda, descrição e caixa de texto',
    changes: [
      'Num envio com notas de várias revendas, cada nota vai para o Financeiro da revenda dela (pelo CNPJ da Revalle na nota), e cada um só aprova as notas da sua revenda.',
      'A lista de notas fiscais ganhou a coluna e o filtro "Revenda".',
      'No envio, cada nota e cada boleto têm o campo "Descrição", que o Financeiro vê na página da nota.',
      'Quando o Financeiro cancela uma nota, quem enviou recebe um e-mail com o motivo.',
      'No passo de pôr os campos há o botão "Texto": arraste para a página e escreva até 96 letras; o texto quebra a linha sozinho e sai no documento.',
    ],
    later: ['Forma de pagamento (PIX e boleto) na nota.', 'Relatório da Contabilidade com a forma de pagamento.'],
  },
  {
    version: 'v.49',
    tag: 'v2.21.1-revalle.49',
    date: '2026-12-18',
    title: 'Trocar o e-mail de uma pessoa no contrato',
    changes: [
      'Na página do contrato para colaboradores, "Trocar e-mail" corrige o e-mail de quem recebeu o convite e ainda não assinou.',
      'O convite sai na hora para o e-mail novo, e o link mandado ao e-mail antigo para de funcionar.',
      'O administrador e os times que acompanham o contrato podem trocar.',
      'O "Ver histórico" da pessoa mostra a troca: o e-mail antigo, o novo, quem trocou e quando.',
    ],
    later: ['Tela para editar os dados das empresas.', 'Data automática no contrato.'],
  },
  {
    version: 'v.48',
    tag: 'v2.21.1-revalle.48',
    date: '2026-12-16',
    title: '"Enviado em" com a hora real do e-mail',
    changes: [
      'Na página do contrato para colaboradores, "Enviado em" agora mostra a hora em que o servidor de e-mail aceitou o convite, e não a hora em que a pessoa saiu da fila.',
      'Quem recebeu o convite numa nova tentativa ou pelo "Reenviar" passa a mostrar a hora desse e-mail.',
      'A planilha exportada e o "Ver histórico" usam a mesma hora.',
    ],
    later: ['Tela para editar os dados das empresas.', 'Data automática no contrato.'],
  },
  {
    version: 'v.47',
    tag: 'v2.21.1-revalle.47',
    date: '2026-12-15',
    title: 'Convites do contrato cujo e-mail não saiu',
    changes: [
      'Na página do contrato para colaboradores, quem ficou como "Enviado" mas nunca recebeu o e-mail do convite aparece como "E-mail não saiu", com contagem e filtro.',
      'O RevSign manda de novo o convite dessas pessoas sozinho, no mesmo ritmo por hora do envio: até 5 tentativas por pessoa, uma a cada 30 minutos. Depois disso, use "Reenviar".',
      'Quem nunca recebeu o convite recebe o convite mesmo, sem "Lembrete" no assunto, também pelo "Reenviar".',
      'Os envios de um mesmo minuto saem espaçados, sem rajada no servidor de e-mail.',
    ],
    later: ['Tela para editar os dados das empresas.', 'Data automática no contrato.'],
  },
  {
    version: 'v.46',
    tag: 'v2.21.1-revalle.46',
    date: '2026-12-15',
    title: 'Encerrar contrato para colaboradores',
    changes: [
      'O administrador pode encerrar um contrato para colaboradores já enviado (por exemplo, quando o texto saiu errado), com o motivo. Não dá para desfazer.',
      'Quem ainda não assinou não consegue mais assinar: o link mostra que o termo foi encerrado e, se o administrador marcar, que um termo novo vai ser enviado. Nenhum e-mail sai.',
      'Os documentos já assinados continuam guardados: "Ver assinado" e "Baixar assinados (.zip)" seguem funcionando.',
      'A página do contrato mostra quem encerrou, quando e o motivo, e a situação "Encerrado" na tabela, no filtro e na planilha. Lembretes, reenvios e a fila param.',
    ],
    later: ['Tela para editar os dados das empresas.', 'Data automática no contrato.'],
  },
  {
    version: 'v.45',
    tag: 'v2.21.1-revalle.45',
    date: '2026-12-14',
    title: 'Contratos assinados: ver e baixar por unidade',
    changes: [
      'Na página de um contrato para colaboradores, quem já assinou ganha "Ver assinado": o PDF com as assinaturas abre numa aba nova.',
      '"Baixar assinados (.zip)" baixa os PDFs assinados de uma unidade ou de todas, com uma pasta por unidade e um arquivo com o nome de cada pessoa.',
      'A unidade de cada pessoa vem da base do RH, pelo CPF; quem não está na base fica em "Sem unidade".',
      'Vale para o administrador e para os times que acompanham o contrato. Cada abertura e cada .zip ficam em "Acessos ao conteúdo".',
    ],
    later: ['Tela para editar os dados das empresas.', 'Data automática no contrato.'],
  },
  {
    version: 'v.44',
    tag: 'v2.21.1-revalle.44',
    date: '2026-12-14',
    title: 'Endereço da empresa com "S/N" no contrato',
    changes: [
      'No contrato para colaboradores em Word, {{ENDEREÇO EMPRESA}} de Juazeiro, Serrinha e Paulo Afonso passa a dizer "S/N" (sem número) onde os termos do DP traziam "0".',
      'O resto dos endereços, as razões sociais, os CNPJs e as cidades não mudam.',
      'Contratos já enviados guardaram o endereço de cada pessoa e não mudam.',
    ],
    later: ['Tela para editar os dados das empresas.', 'Data automática no contrato.'],
  },
  {
    version: 'v.43',
    tag: 'v2.21.1-revalle.43',
    date: '2026-12-14',
    title: 'Razão social completa de Ribeira do Pombal e Paulo Afonso no contrato',
    changes: [
      'No contrato para colaboradores em Word, {{EMPRESA}} de Ribeira do Pombal e Paulo Afonso passa a ser "REVENDA REVALLE DO NORDESTE DA BAHIA LTDA", como na Receita.',
      'Os termos do DP traziam "LTD": o nome saiu de um sistema que corta em 40 letras.',
      'As outras 5 revendas, os CNPJs, os endereços e as cidades não mudam.',
    ],
    later: ['Tela para editar os dados das empresas.', 'Data automática no contrato.'],
  },
  {
    version: 'v.42',
    tag: 'v2.21.1-revalle.42',
    date: '2026-12-12',
    title: 'Contrato em Word com os dados da empresa de cada revenda',
    changes: [
      'No contrato para colaboradores em Word, os campos {{EMPRESA}}, {{CNPJ EMPRESA}}, {{ENDEREÇO EMPRESA}} e {{CIDADE EMPRESA}} são preenchidos pelo sistema.',
      'Os dados vêm da revenda de cada colaborador: a unidade dele no RH (a unidade do RevSign ligada ao código do RH, ou o próprio código, como RV-JZ). Cada pessoa recebe o termo com a razão social, o CNPJ, o endereço da sede e a cidade da revenda dela.',
      'Esses campos não precisam de coluna nas planilhas de dados e entram no teste do texto mais longo antes do envio.',
      'Quem está numa unidade do RH que não leva a nenhuma das 7 revendas aparece na prévia com "Revenda do RH sem dados da empresa" e não recebe o contrato.',
    ],
    later: ['Tela para editar os dados das empresas.', 'Data automática no contrato.'],
  },
  {
    version: 'v.41',
    tag: 'v2.21.1-revalle.41',
    date: '2026-12-12',
    title: 'Notas fiscais: Financeiro encerra, busca e cancelar',
    changes: [
      'O Financeiro confere a conta e o centro de custo, corrige um deles (ou os dois) numa nova versão em "Corrigir conta ou centro" e aprova para encerrar a nota.',
      'A Contabilidade deixou de validar: continua vendo a lista, a nota, o PDF e a planilha, sem botões.',
      'Em Notas fiscais, a busca acha por fornecedor, número da nota, remetente ou CNPJ, e a planilha respeita a busca. Na nota, "Ver notas deste fornecedor" abre a lista dele.',
      'O Financeiro pode "Cancelar nota", sempre com motivo, antes ou depois de aprovar. As assinaturas pendentes param e o PDF e o histórico ficam.',
      'A nota cancelada aparece como "Cancelada pelo Financeiro", no filtro "Canceladas", na planilha e no /verificar.',
    ],
    later: [],
  },
  {
    version: 'v.40',
    tag: 'v2.21.1-revalle.40',
    date: '2026-12-11',
    title: 'Times acompanham contratos para colaboradores',
    changes: [
      'Na página de um contrato enviado, o admin escolhe os times que acompanham, como o Departamento Pessoal.',
      'Quem está num desses times, em qualquer unidade, vê "Contratos" no menu, só com os contratos liberados ao time.',
      'O time faz o mesmo acompanhamento do admin: ver quem abriu e assinou, reenviar, pausar, ver o histórico e baixar a situação.',
      'Criar contrato e escolher os times continuam só com o admin; desmarcar um time tira o acesso na hora.',
    ],
    later: [],
  },
  {
    version: 'v.39',
    tag: 'v2.21.1-revalle.39',
    date: '2026-12-11',
    title: 'Trocar a unidade da nota mostra só as unidades',
    changes: [
      'No envio da nota fiscal, "Trocar a unidade" lista só as unidades, sem o time: a nota é da unidade.',
      'A nota vai para o time da pessoa na unidade escolhida, sem precisar escolher o time.',
      'A faixa do envio mostra "Nota da unidade" e o nome da unidade.',
    ],
    later: [],
  },
  {
    version: 'v.38',
    tag: 'v2.21.1-revalle.38',
    date: '2026-12-11',
    title: 'Escolher a unidade da nota fiscal no envio',
    changes: [
      'Quem está em mais de uma unidade escolhe, no envio da nota fiscal, de que unidade ela é ("Trocar a unidade").',
      'O rascunho vai junto para a unidade escolhida, com o arquivo e o que já foi preenchido: não é preciso subir o arquivo de novo.',
      'A nota fica na unidade escolhida e o Financeiro dela é quem recebe.',
    ],
    later: [],
  },
  {
    version: 'v.37',
    tag: 'v2.21.1-revalle.37',
    date: '2026-12-09',
    title: 'Contrato em Word com os dados de cada pessoa',
    changes: [
      'No Contrato para colaboradores, o contrato pode subir em Word, com campos como {{NOME}}, {{CPF}}, {{RG}} e {{ENDEREÇO}}.',
      'Cada colaborador recebe o documento com os dados dele escritos no próprio texto, vindos da base do RH, da lista e das planilhas de dados.',
      'Antes de enviar, o sistema testa o texto mais longo de cada campo e avisa se ele chegaria perto das assinaturas.',
      'Na página de assinatura desses contratos, aparece que o documento foi enviado pelo representante da empresa.',
    ],
    later: ['Contratos de empresas diferentes (cada uma com o seu representante) num envio só.'],
  },
  {
    version: 'v.36',
    tag: 'v2.21.1-revalle.36',
    date: '2026-12-07',
    title: 'O nome de cada pessoa no contrato dela',
    changes: [
      'No Contrato para colaboradores, um quadro opcional "Nome do colaborador" marca onde vai o nome de cada pessoa no PDF.',
      'No documento de cada colaborador, o nome dele (o do RH) aparece ali em letras maiúsculas, sobre um fundo branco que cobre o que estava impresso.',
      'O documento do representante não muda, e sem o quadro tudo continua como antes.',
      'A revisão antes de enviar mostra se o nome vai no PDF e em que página.',
    ],
    later: [],
  },
  {
    version: 'v.35',
    tag: 'v2.21.1-revalle.35',
    date: '2026-12-07',
    title: 'Tudo o que aconteceu com cada pessoa no contrato',
    changes: [
      'Na página do Contrato para colaboradores, cada pessoa mostra quando o convite foi enviado, quando ela abriu o link e quando assinou ou recusou.',
      'A coluna "Reenvios" diz quantas vezes o convite foi mandado de novo, pelo botão "Reenviar" ou pelos lembretes automáticos.',
      'O botão "Ver histórico" mostra, em ordem, cada passo da pessoa: convite, abertura do link, termo, CPF, código, assinatura ou recusa, com data e hora.',
      'A planilha "Baixar situação" traz essas datas e os reenvios em colunas próprias.',
    ],
    later: [],
  },
  {
    version: 'v.34',
    tag: 'v2.21.1-revalle.34',
    date: '2026-12-07',
    title: 'Contratos para colaboradores saem aos poucos',
    changes: [
      'Os convites do Contrato para colaboradores saem um por minuto, 60 por hora, em vez de lotes a cada 15 minutos.',
      'A estimativa de tempo antes de enviar já usa o ritmo novo.',
      'Um contrato que já estava enviando continua de onde parou, no ritmo novo, sem reenviar nada.',
    ],
    later: [],
  },
  {
    version: 'v.33',
    tag: 'v2.21.1-revalle.33',
    date: '2026-12-02',
    title: 'Acompanhamento dos documentos pelo administrador',
    changes: [
      'Os administradores veem a lista de todos os documentos, do mais recente para o mais antigo, com quem já assinou e quem falta.',
      'A lista tem filtros por período, unidade, time, situação e tipo, busca por nome ou e-mail e pode ser baixada em planilha.',
      'O conteúdo dos documentos de outras pessoas só abre para administradores com uma permissão própria.',
      'Cada abertura ou download feito por essa permissão fica registrado, com data e hora.',
    ],
    later: [],
  },
  {
    version: 'v.32',
    tag: 'v2.21.1-revalle.32',
    date: '2026-12-02',
    title: 'Os mesmos times em todas as unidades',
    changes: [
      'Todas as unidades passam a ter os mesmos times, e cada pessoa fica num time só.',
      'A tela "Suas unidades" aparece mais uma vez, para cada pessoa escolher o time. Depois de salvo, só o TI muda.',
      'Ao trocar de time, os documentos que a pessoa enviou vão junto, dentro da mesma unidade.',
      'O TI escolhe o time de cada pessoa direto na lista de Pessoas e pode levar os documentos já enviados para o time certo.',
      'Os times antigos podem ser juntados num dos novos, com as pessoas e os documentos.',
    ],
    later: [],
  },
  {
    version: 'v.31',
    tag: 'v2.21.1-revalle.31',
    date: '2026-12-02',
    title: 'Página da nota fiscal mais fácil de ler',
    changes: [
      'O título da nota tem a linha dele, e um só botão "Baixar" lista os arquivos do envio.',
      'Envio com várias notas: escolha a nota no alto da página e veja só o PDF e os cartões dela.',
      'Cada nota mostra ali se aguarda o Financeiro ou a Contabilidade, se está aprovada e se a conferência pede atenção.',
      'A "Conferência da nota" ficou mais curta: sem chave de acesso, uma frase só, com o botão para conferir.',
      'No celular, os cartões ficam depois do PDF, com um botão que leva direto a eles.',
    ],
    later: [],
  },
  {
    version: 'v.30',
    tag: 'v2.21.1-revalle.30',
    date: '2026-12-02',
    title: 'Farol mensal, Novidades, "Corrigir conta" e mudar nota de unidade',
    changes: [
      'Correção: documentos levados para o time errado em 01/12 voltam para o lugar certo (feito pelo TI).',
      'Admin → Farol mensal: o resumo do mês, comparado com o mês anterior, gravado todo dia 1; e a página Novidades (menu da conta) com o que mudou em cada versão.',
      '"Trocar conta" virou "Corrigir conta" e também aparece na lista "Notas fiscais".',
      'O TI pode mudar uma nota fiscal de unidade, com as versões dela, e levar as notas de quem mudou de unidade.',
      'Documentos do espaço pessoal só vão para um time da unidade principal da pessoa.',
    ],
    later: [
      'Enviar o farol por e-mail para a liderança.',
      'Gráficos mais elaborados (por enquanto, números com setas e barras simples).',
    ],
  },
  {
    version: 'v.29',
    tag: 'v2.21.1-revalle.29',
    date: '2026-12-01',
    title: 'Conferência da nota',
    changes: [
      'Cada nota fiscal ganha o bloco "Conferência da nota": chave de acesso, número, situação do CNPJ do emitente na Receita, fornecedor e Revalle como destinatária.',
      'O botão "Conferir na Receita" abre o portal oficial e copia a chave; o Financeiro ou a Contabilidade marcam "nota válida" ou "problema".',
      'Na lista de notas, a marca da conferência e o filtro "Com atenção na conferência"; na planilha, a coluna "conferencia".',
      'Se a consulta do CNPJ não responder, a nota fica "Conferência: incompleta" e a consulta é tentada de novo sozinha.',
    ],
    later: [
      'Consulta automática na SEFAZ (precisa do certificado digital da empresa).',
      'Ler o CNPJ da Revalle pela posição no DANFE (por enquanto vale qualquer CNPJ da Revalle no texto).',
    ],
  },
  {
    version: 'v.28',
    tag: 'v2.21.1-revalle.28',
    date: '2026-12-01',
    title: 'Unidade ligada ao código do RH',
    changes: [
      'Cada unidade tem o campo "Unidade no RH", escolhido numa lista da base do RH (ex.: "RV-JZ").',
      'O nome do time sai do setor do RH já ajustado: sem o código no fim, com maiúsculas e acentos ("ESTAGIO - JZ" vira "Estágio").',
      '"Suas unidades", "Organizar pelo RH", "Usar o do RH" e "Diferenças com o RH" voltam a achar a unidade de cada pessoa.',
    ],
    later: [],
  },
  {
    version: 'v.27',
    tag: 'v2.21.1-revalle.27',
    date: '2026-11-30',
    title: 'Unidade de cada colaborador',
    changes: [
      'Cada pessoa confirma as próprias unidades e o setor na tela "Suas unidades"; depois de salvo, só o TI muda.',
      'Quem é Membro do time vê só o que enviou ou recebeu; quem é Gerente vê o time todo.',
      'O espaço pessoal foi desativado: tudo é enviado pelo time da unidade.',
      'Admin → Pessoas reúne unidade, time, papel e perfis de cada pessoa, com o botão "Organizar pelo RH".',
    ],
    later: [],
  },
  {
    version: 'v.26',
    tag: 'v2.21.1-revalle.26',
    date: '2026-11-27',
    title: 'Unidades, times e acesso',
    changes: [
      'As 7 unidades viram organizações, com os times criados a partir dos setores do RH.',
      'O Financeiro e a Contabilidade veem só as notas das unidades escolhidas para cada pessoa.',
      'Nota fiscal só sai pelo time de uma unidade.',
      'Toda noite, às 03:00, as contas de quem foi desligado na folha são inativadas (o TI pode manter uma conta ativa).',
    ],
    later: ['Acesso restrito por IP.', 'Conferência da NFS-e e rateio de uma nota em várias contas.'],
  },
  {
    version: 'v.25',
    tag: 'v2.21.1-revalle.25',
    date: '2026-11-26',
    title: '"Apenas assinar" ou "Nota fiscal" no envio',
    changes: [
      'O diálogo de envio começa com a escolha: "Apenas assinar" ou "Nota fiscal".',
      '"Apenas assinar" não passa pelo Financeiro; a nota fiscal continua pedindo conta e centro.',
      'Um rascunho novo já traz quem cria como primeiro signatário.',
    ],
    later: [],
  },
  {
    version: 'v.24',
    tag: 'v2.21.1-revalle.24',
    date: '2026-11-24',
    title: 'E-mails simples',
    changes: [
      'O convite, o reenvio e o lembrete viraram uma carta simples, sem imagens, para não cair em "Promoções".',
      'O e-mail diz quem enviou o quê, traz a mensagem de quem enviou e o endereço por extenso.',
      'Os outros e-mails também saem sem imagens, com a marca em texto.',
      'Saíram o "denunciar o remetente" e o aviso de conta nova.',
    ],
    later: [],
  },
  {
    version: 'v.23',
    tag: 'v2.21.1-revalle.23',
    date: '2026-11-23',
    title: 'Assinatura com localização imprecisa',
    changes: [
      'Um computador sem GPS mandava uma localização muito imprecisa e a assinatura era recusada.',
      'Agora a localização que não serve fica como "localização indisponível" e a assinatura segue.',
      'Nada muda para quem envia.',
    ],
    later: [],
  },
  {
    version: 'v.22',
    tag: 'v2.21.1-revalle.22',
    date: '2026-11-23',
    title: 'Contratos para colaboradores pela página',
    changes: [
      'O item "Contratos para colaboradores" do menu do admin guia o envio em passos: o PDF, o representante e a lista de colaboradores.',
      'O envio começa sozinho depois que o representante da empresa assina.',
      'A página do contrato mostra quem já assinou e quem falta, com "Reenviar".',
      'A lista pode vir de uma planilha .xlsx.',
    ],
    later: ['Editor de campos completo: na página só se posicionam os dois quadros de assinatura.'],
  },
  {
    version: 'v.21',
    tag: 'v2.21.1-revalle.21',
    date: '2026-11-23',
    title: 'Contrato para colaboradores',
    changes: [
      'Um documento assinado pelo representante da empresa vira contrato, e cada colaborador da planilha recebe a sua cópia.',
      'Os convites saem em lotes a cada 15 minutos, no ritmo que o e-mail da empresa aguenta.',
      'O colaborador assina sem criar conta, confirmando CPF e data de nascimento.',
      'O certificado mostra a linha "Assinado pela empresa".',
    ],
    later: [],
  },
  {
    version: 'v.20',
    tag: 'v2.21.1-revalle.20',
    date: '2026-11-17',
    title: 'Várias notas por envio e envio mais simples',
    changes: [
      'Um envio pode ter várias notas fiscais e boletos (até 10 arquivos); cada nota tem conta, centro, aprovação e validação próprias.',
      'A conta e o centro saem no PDF só onde o remetente põe o bloco "Conta e centro de custo".',
      'O envio pergunta só como o convite chega: por e-mail ou só os links. O assunto é automático e o nome de quem assina vem da conta ou do RH.',
      'Quem assina com e-mail da empresa entra na própria conta, e cada e-mail com o link grava um comprovante de envio.',
      '"Documentos" aparece sempre no menu.',
    ],
    later: ['Bloco de conta e centro em envio feito pela API ou por modelo sem passar pelo editor.'],
  },
];

/** As versões publicadas num mês ("AAAA-MM"), a mais recente primeiro. */
export const releaseNotesOfMonth = (month: string, notes: ReleaseNote[] = RELEASE_NOTES): ReleaseNote[] =>
  notes.filter((note) => note.date.slice(0, 7) === month);

/** v.65: o número da versão ("v.65" → 65); fora do formato, 0. */
export const releaseNumber = (version: string | null | undefined): number => {
  const match = /^v\.(\d+)$/.exec(version ?? '');

  return match ? Number(match[1]) : 0;
};

/**
 * v.65: Novidades em destaque. `isNew` (o selo "Novo" no menu): a pessoa ainda não abriu a página desde a versão mais
 * recente. `showBanner` (o aviso curto depois da atualização): além disso, ela não fechou o aviso desta versão. Uma
 * versão vista mais nova que a do código (a volta para uma versão anterior) conta como vista.
 */
export const releaseNotesStatus = (
  seen: { seenVersion: string | null; bannerDismissedVersion: string | null } | null,
  notes: ReleaseNote[] = RELEASE_NOTES,
): { latestVersion: string; latestTitle: string; isNew: boolean; showBanner: boolean } => {
  const latest = notes[0];
  const latestNumber = releaseNumber(latest.version);
  const isNew = releaseNumber(seen?.seenVersion) < latestNumber;

  return {
    latestVersion: latest.version,
    latestTitle: latest.title,
    isNew,
    showBanner: isNew && releaseNumber(seen?.bannerDismissedVersion) < latestNumber,
  };
};
