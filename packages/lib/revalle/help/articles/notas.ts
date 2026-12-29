import type { HelpArticle } from '../types';

export const NOTAS_ARTICLES: HelpArticle[] = [
  {
    id: 'caminho-da-nota-fiscal',
    title: 'O caminho da nota fiscal e o que cada situação quer dizer',
    area: 'NOTAS',
    audience: 'Quem envia, assina ou acompanha notas fiscais.',
    summary:
      'A nota é enviada, as pessoas assinam e o Financeiro aprova a conta. Só fica concluída com as duas coisas ' +
      'prontas. Depois, o Financeiro marca que ela foi lançada.',
    keywords: ['NF', 'status', 'etapa', 'fluxo', 'andamento', 'parada', 'pendente', 'aguardando'],
    steps: [
      'Quem envia sobe o PDF, escolhe a conta contábil, o centro de custo e a forma de pagamento, e envia.',
      'As pessoas escolhidas recebem o pedido e assinam.',
      'O Financeiro da revenda confere e aprova a conta. Isso pode acontecer antes ou depois das assinaturas.',
      'Quando todos assinaram e o Financeiro aprovou, a nota fica concluída.',
      'A nota aprovada entra em "A lançar". O Financeiro lança no sistema dele e marca a nota como "Lançada" aqui.',
      'Para ver em que ponto está, abra "Notas fiscais" no menu e procure a nota.',
    ],
    notes: [
      '"Aguardando assinaturas": falta alguém assinar.',
      '"Todos assinaram" com "Aguardando aprovação do Financeiro": só falta o Financeiro.',
      '"Aprovada" ou "Conta aprovada": o Financeiro aprovou a conta. Ainda pode faltar assinatura.',
      '"Concluída": todos assinaram e o Financeiro aprovou.',
      '"A lançar" e "Lançada": mostram se o Financeiro já marcou o lançamento.',
      '"Recusada": alguém recusou assinar. A nota parou.',
      '"Substituída": o Financeiro corrigiu a nota e existe uma versão mais nova. Use a nova.',
      '"Cancelada" ou "Cancelada pelo Financeiro": o envio foi cancelado e não volta.',
      '"Não enviada": ainda é rascunho.',
      '"Aprovada, ainda não enviada": a correção do Financeiro foi feita, mas a nova versão não saiu.',
      '"Lançada (antes da v.61)": nota aprovada antes de existir a marca de lançamento.',
      '"Antiga, sem aprovação": nota de antes de existir a aprovação do Financeiro.',
    ],
    limits: [
      'A nota não fica concluída sem a aprovação do Financeiro, mesmo com todas as assinaturas.',
      'O RevSign não paga a nota e não lança no sistema do Financeiro. Ele só registra que foi lançada.',
    ],
    questions: [
      {
        question: 'Todo mundo já assinou, por que a nota não concluiu?',
        answer:
          'Falta a aprovação do Financeiro da revenda. Se o envio tem várias notas, todas precisam ser ' + 'aprovadas.',
      },
      {
        question: 'Lançada quer dizer que a nota foi paga?',
        answer: 'Não. Quer dizer que o Financeiro marcou a nota como lançada no sistema dele.',
      },
    ],
    link: { label: 'Abrir Notas fiscais', to: '/notas-fiscais' },
  },
  {
    id: 'enviar-nota-fiscal',
    title: 'Enviar uma nota fiscal',
    area: 'NOTAS',
    audience: 'Quem recebe a nota do fornecedor e precisa das assinaturas.',
    summary:
      'Suba o PDF da nota, coloque quem assina e, na hora de enviar, escolha "Nota fiscal", a conta contábil, o ' +
      'centro de custo e a forma de pagamento.',
    keywords: [
      'mandar',
      'subir',
      'NF',
      'NFe',
      'DANFE',
      'conta contábil',
      'centro de custo',
      'sugestão da IA',
      'OBZ',
      'descrição',
    ],
    steps: [
      'No menu, abra "Notas fiscais" e clique em "Enviar nota fiscal". Você vai para a página Documentos da sua ' +
        'unidade.',
      'Clique em "Enviar Documento" e escolha o PDF da nota. Também dá para arrastar o arquivo para a página.',
      'Coloque as pessoas que vão assinar, com o e-mail da empresa.',
      'No passo "Adicionar Campos", coloque o campo de assinatura de cada pessoa. Com vários documentos, coloque ' +
        'em cada um.',
      'Clique para enviar. Na janela "Enviar Documento", deixe marcado "Nota fiscal".',
      'Confira a unidade da nota. Se estiver errada e aparecer "Trocar a unidade", use essa opção antes de enviar.',
      'Escolha a conta contábil. Se a sugestão da IA estiver certa, clique em "Usar sugestão". Se não, escolha ' +
        'na lista.',
      'Escolha o centro de custo: Puxada, Armazém, Administrativo, Vendas ou Entrega.',
      'Escolha a forma de pagamento: "Boleto" ou "PIX".',
      'Se quiser, conte do que se trata em "Descrição (opcional)".',
      'Escolha "Enviar por e-mail (recomendado)" ou "Só gerar os links" e confirme.',
    ],
    notes: [
      'A IA só sugere. Quem escolhe a conta é você, e o Financeiro confere depois.',
      'Para trocar a conta escolhida, clique em "Trocar". Para pedir outra sugestão, clique em "Sugerir de novo".',
      'Quem assina vê a conta e o centro de custo, porque fazem parte do que está sendo assinado.',
      'A nota vai para o Financeiro da revenda dela, mostrada em "Unidade desta nota". ' +
        'O RevSign usa o CNPJ da Revalle que está na nota. Se não achar, usa a unidade do envio.',
      'Em arquivo escaneado, o RevSign pode não saber o que é. Escolha você mesmo "Nota fiscal" ou "Apenas assinar".',
      'A descrição tem até 500 letras e é salva sozinha.',
      'Mande a nota em PDF. Há um limite de tamanho, e a tela avisa quando ele passa.',
      'Em "Notas fiscais", o botão "Enviar nota fiscal" só leva você para "Documentos". É lá que o arquivo é enviado.',
    ],
    limits: [
      'Nota fiscal só vai para e-mail da empresa. Pessoa de fora não assina nota.',
      'Nota fiscal só sai pelo time de uma unidade.',
      'O botão de enviar fica travado enquanto faltar conta, centro de custo ou forma de pagamento.',
      'Depois do envio, você não muda a conta, o centro de custo, a forma de pagamento nem a descrição.',
    ],
    questions: [
      {
        question: 'Por que o botão "Enviar" não libera?',
        answer:
          'Falta alguma coisa na nota: conta contábil, centro de custo, pagamento completo, ' +
          'responder um aviso de nota repetida ou dizer o que é um arquivo escaneado.',
      },
      {
        question: 'Posso mandar a nota para o fornecedor assinar?',
        answer: 'Não. Nota fiscal só vai para e-mail da empresa.',
      },
      {
        question: 'Errei a conta contábil e já enviei. E agora?',
        answer: 'Fale com o Financeiro da revenda. Ele corrige e uma nova versão vai para todos assinarem de novo.',
      },
      {
        question: 'Enviei a nota como documento comum. Tem conserto?',
        answer:
          'Sim. Na página do documento, quem enviou clica em "Marcar como nota fiscal". ' +
          'Veja o artigo "Transformar um documento já enviado em nota fiscal".',
      },
    ],
    link: { label: 'Abrir Notas fiscais', to: '/notas-fiscais' },
  },
  {
    id: 'varias-notas-no-mesmo-envio',
    title: 'Mandar várias notas fiscais no mesmo envio',
    area: 'NOTAS',
    audience: 'Quem tem mais de uma nota para as mesmas pessoas assinarem.',
    summary:
      'Suba os PDFs juntos. Cada nota tem a própria conta, centro de custo, pagamento e descrição, e é aprovada ' +
      'em separado.',
    keywords: ['lote', 'juntas', 'mais de uma', 'muitas notas', 'anexos', 'arquivos', 'de uma vez'],
    steps: [
      'Suba todos os arquivos no mesmo documento: as notas, os boletos e outros anexos.',
      'Coloque quem assina e um campo de assinatura para cada pessoa em cada arquivo.',
      'Na janela de envio, marque "Nota fiscal".',
      'Preencha o bloco de cada nota. Ele mostra a posição e o nome do arquivo, como "Nota 2 de 3".',
      'Se o RevSign perguntar "Este arquivo é:", responda "Nota fiscal", "Boleto" ou "Outro documento".',
      'Se um arquivo foi tratado como nota por engano, clique em "Não é nota fiscal".',
      'Se todas forem pagas do mesmo jeito, use "Forma de pagamento de todas as notas".',
      'Confira a unidade de cada nota e envie.',
    ],
    notes: [
      'A chave PIX e o vencimento do boleto continuam sendo de cada nota.',
      'Notas de revendas diferentes podem ir juntas. Cada uma vai para o Financeiro da revenda dela.',
      'O envio só conclui quando todos assinarem e todas as notas forem aprovadas.',
    ],
    limits: [
      'Há um limite de arquivos por envio. Se passar, a tela avisa. Divida em dois envios.',
      'Recusar ou cancelar vale para o envio inteiro, não para uma nota só.',
    ],
    questions: [
      {
        question: 'Se uma nota do envio estiver errada, o que acontece com as outras?',
        answer:
          'Se o Financeiro corrigir a conta ou o centro de uma nota, o envio todo ganha nova versão, ' +
          'todos assinam de novo e todas as notas voltam a aguardar o Financeiro.',
      },
      {
        question: 'O boleto pode ir junto com a nota?',
        answer: 'Sim. Suba o boleto como outro arquivo do mesmo envio.',
      },
    ],
    link: { label: 'Abrir Notas fiscais', to: '/notas-fiscais' },
  },
  {
    id: 'pagar-nota-com-boleto',
    title: 'Nota fiscal paga por boleto',
    area: 'NOTAS',
    audience: 'Quem envia nota que será paga por boleto.',
    summary:
      'Escolha "Boleto", junte o arquivo do boleto no mesmo envio e confira o vencimento. Se o boleto está no ' +
      'PDF da nota, marque essa opção.',
    keywords: ['vencimento', 'código de barras', 'parcela', 'pagamento', 'cobrança', 'data de pagar'],
    steps: [
      'Suba o PDF da nota e o PDF do boleto no mesmo envio.',
      'Na janela de envio, em "Forma de pagamento", clique em "Boleto".',
      'Se o boleto está dentro do PDF da nota, marque "O boleto está no mesmo PDF da nota".',
      'Confira o "Vencimento do boleto". O RevSign tenta ler a data sozinho. Corrija se estiver errada.',
      'Se aparecer "Boleto desta nota", escolha qual boleto do envio é o dela.',
      'Leia os avisos sobre valor, beneficiário e vencimento. Confira com o fornecedor se algo não bater.',
      'Termine de preencher a nota e envie.',
    ],
    notes: [
      'Os avisos do boleto não travam o envio. Eles pedem que você confira.',
      'O valor do boleto pode bater com o da nota, com a soma de várias notas ou com a soma das parcelas.',
      'Nota paga em parcelas: suba todos os boletos no mesmo envio.',
      'O aviso "O boleto cobra o valor bruto; a nota tem retenção de impostos" mostra o valor líquido. ' +
        'Fale com o Financeiro antes de pagar.',
      'Mandar o boleto em arquivo separado é melhor: o RevSign consegue comparar o boleto com a nota.',
      'Se um arquivo foi tratado como boleto por engano, clique em "Não é boleto".',
    ],
    limits: [
      'Não dá para enviar com "Boleto" sem o arquivo do boleto ou sem a marca de que ele está no PDF da nota.',
      'Não dá para enviar sem o vencimento.',
      'O RevSign não paga o boleto.',
    ],
    questions: [
      {
        question: 'O aviso diz que o valor do boleto não bate. Posso enviar?',
        answer: 'O envio não trava, mas confira antes. Veja se o boleto é mesmo dessa nota e fale com o fornecedor.',
      },
      {
        question: 'A data do vencimento veio errada. O que faço?',
        answer: 'Corrija no campo "Vencimento do boleto" antes de enviar. Depois do envio, só o Financeiro muda.',
      },
    ],
    link: { label: 'Abrir Notas fiscais', to: '/notas-fiscais' },
  },
  {
    id: 'pagar-nota-com-pix',
    title: 'Nota fiscal paga por PIX',
    area: 'NOTAS',
    audience: 'Quem envia nota que será paga por PIX.',
    summary:
      'Escolha "PIX" e digite a chave do fornecedor. Se aparecer um alerta sobre o titular, confirme a chave com ' +
      'o fornecedor antes de enviar.',
    keywords: ['chave', 'transferência', 'titular', 'CNPJ diferente', 'golpe', 'dados bancários', 'pagamento'],
    steps: [
      'Na janela de envio, em "Forma de pagamento", clique em "PIX".',
      'Se aparecer "Usar a chave PIX já aprovada deste fornecedor", clique nela para não precisar digitar.',
      'Se não aparecer, digite a chave em "Chave PIX". Pode ser CPF, CNPJ, e-mail, telefone ou chave aleatória.',
      'Confira o tipo que aparece em "Chave do tipo". Se um celular foi lido como CPF, use a opção que corrige isso.',
      'Leia o aviso sobre o titular da chave.',
      'Se houver alerta, ligue para o fornecedor em um contato que você já conhece e confirme a chave.',
      'Termine de preencher a nota e envie.',
    ],
    notes: [
      'O aviso verde diz que a chave é do mesmo CNPJ do fornecedor da nota.',
      'Outros avisos dizem que a chave é de outra filial, de outro CNPJ, de pessoa física, ' +
        'ou que o sistema não consegue conferir o titular.',
      'O Financeiro também vê o alerta e precisa conferir o titular antes de aprovar.',
      'A chave já aprovada aparece escondida em parte. Para usar outra, clique em "Digitar outra chave".',
      'Não confirme a chave por um contato que veio junto com o pedido de troca. Use o que a empresa já tinha.',
    ],
    limits: [
      'Não dá para enviar com uma chave que não é válida.',
      'A opção da chave já aprovada só aparece se o Financeiro já aprovou uma nota por PIX desse fornecedor.',
      'Depois do envio, você não muda a chave. Só o Financeiro muda.',
      'O RevSign não faz o PIX.',
    ],
    questions: [
      {
        question: 'Apareceu que a chave PIX é de outro CNPJ. O que eu faço?',
        answer:
          'Pare e confirme com o fornecedor, por um telefone que você já conhece. Na dúvida, fale com o Financeiro ' +
          'antes de enviar.',
      },
      {
        question: 'Digitei a chave errada e já enviei. Como arrumo?',
        answer: 'Avise logo o Financeiro da revenda. Ele muda a chave na página da nota, e ninguém assina de novo.',
      },
    ],
    link: { label: 'Abrir Notas fiscais', to: '/notas-fiscais' },
  },
  {
    id: 'mudar-forma-de-pagamento',
    title: 'Mudar a forma de pagamento depois do envio',
    area: 'NOTAS',
    audience: 'Financeiro da revenda da nota.',
    profiles: ['FINANCEIRO'],
    summary:
      'Depois do envio, só o Financeiro da revenda da nota ou o administrador muda boleto, vencimento ou chave ' +
      'PIX. Ninguém precisa assinar de novo.',
    keywords: ['trocar', 'boleto para PIX', 'corrigir chave', 'vencimento errado', 'não informada'],
    steps: [
      'Abra "Notas fiscais" e entre na nota.',
      'No quadro "Pagamento", clique em "Mudar forma de pagamento". Se a nota não tem forma, clique em ' +
        '"Preencher forma de pagamento".',
      'Escolha "Boleto" ou "PIX" e preencha o vencimento ou a chave.',
      'Se for pedido, confirme o titular com o fornecedor e só então marque "Conferi o titular da chave PIX".',
      'Clique em "Salvar".',
    ],
    notes: [
      'A mudança fica no histórico com o nome de quem mudou.',
      'Se você enviou a nota e não é do Financeiro, peça a mudança ao Financeiro da revenda.',
      'Nota enviada por outro sistema, ou marcada como nota depois do envio, pode chegar com a forma "Não informada".',
      'Na nota já aprovada, trocar para uma chave de outro CNPJ ou de CPF pede a conferência do titular.',
    ],
    limits: [
      'Quem enviou a nota não muda o pagamento depois do envio.',
      'Não dá para mudar em nota cancelada, substituída ou apagada.',
    ],
    questions: [
      {
        question: 'Mudar de boleto para PIX faz todo mundo assinar de novo?',
        answer: 'Não. A forma de pagamento não faz parte do que foi assinado.',
      },
    ],
    link: { label: 'Abrir Notas fiscais', to: '/notas-fiscais' },
  },
  {
    id: 'caixa-conta-e-centro-no-pdf',
    title: 'Mostrar a conta e o centro de custo no PDF da nota',
    area: 'NOTAS',
    audience: 'Quem envia a nota e quer a conta escrita no PDF final.',
    summary:
      'No passo "Adicionar Campos", coloque o bloco "Conta e centro de custo" na página. Ele sai escrito em azul ' +
      'no PDF final. É opcional.',
    keywords: ['carimbo', 'caixinha', 'bloco', 'escrever na nota', 'imprimir', 'CC'],
    steps: [
      'Suba a nota e vá até o passo "Adicionar Campos".',
      'Embaixo de "Assinatura", clique em "Conta e centro de custo" e depois no lugar da página. Também dá para ' +
        'arrastar.',
      'Mova ou mude o tamanho do bloco para não cobrir nada importante.',
      'Se forem várias notas, faça o mesmo em cada arquivo.',
      'Na janela de envio, confira a linha "No PDF", que diz em que página a conta vai sair.',
    ],
    notes: ['O texto aparece no PDF final, depois que todos assinarem e o Financeiro aprovar.'],
    limits: [
      'Cabe um bloco por arquivo. Colocar de novo só muda o lugar.',
      'Só sai em arquivo que é nota fiscal.',
      'Só dá para colocar antes do envio.',
    ],
    questions: [
      {
        question: 'Sou obrigado a colocar esse bloco?',
        answer: 'Não. A nota pode ser enviada sem ele.',
      },
      {
        question: 'Coloquei o bloco e a conta não aparece no PDF. Por quê?',
        answer: 'Ela só aparece no PDF final, quando todos assinaram e o Financeiro aprovou.',
      },
    ],
    link: { label: 'Abrir Notas fiscais', to: '/notas-fiscais' },
  },
  {
    id: 'avisos-da-nota-fiscal',
    title: 'Avisos da nota: nota repetida e conferência na Receita',
    area: 'NOTAS',
    audience: 'Quem envia nota, o Financeiro e a Contabilidade.',
    summary:
      'O RevSign avisa quando a nota parece já ter sido enviada e ajuda a conferir a nota no site da Receita. O ' +
      'aviso pede atenção: confira antes de seguir.',
    keywords: ['duplicada', 'duplicidade', 'mesma nota', 'nota falsa', 'chave de acesso', 'SEFAZ', 'validar', 'alerta'],
    steps: [
      'Se aparecer "Esta nota parece já ter sido enviada", veja quem enviou, quando e a situação.',
      'Fale com essa pessoa ou com o Financeiro antes de continuar.',
      'Só marque "Sei disso e quero enviar mesmo assim" se tiver certeza de que o envio é necessário.',
      'Para conferir uma nota já enviada, o Financeiro abre a página dela e olha o quadro "Conferência da nota".',
      'Clique em "Conferir na Receita". O site oficial abre e a chave da nota já fica copiada para colar.',
      'O Financeiro marca o resultado: "Conferida: nota válida" ou "Conferida: problema".',
    ],
    notes: [
      'A marca "Possível duplicada" na lista aparece para o Financeiro, a Contabilidade e o administrador.',
      'O aviso compara a chave de acesso e o arquivo com as notas de todas as revendas.',
      'Nota recusada, cancelada, substituída ou apagada não conta como repetida.',
      'O RevSign confere sozinho a chave de acesso, o número, a situação do CNPJ do fornecedor na Receita, o nome dele ' +
        'e se a nota é para a Revalle.',
      '"Conferência: ok": nada chamou a atenção. "Conferência: atenção": algo não bateu, leia a linha marcada.',
      '"Conferência: incompleta": faltou algum dado ou a consulta não respondeu.',
      '"Conferida na Receita" e "Conferida: problema": uma pessoa olhou o site e marcou o resultado.',
      'Quem mudou de ideia pode marcar de novo. O "Histórico da conferência na Receita" guarda as marcas anteriores.',
      'O aviso de nota repetida é um alerta, não uma prova. A falta de aviso também não garante que está tudo certo.',
      'Se aparecer "Sem chave de acesso: confira no site da prefeitura", a conferência é feita no site da prefeitura.',
      'Ao marcar problema, o Financeiro escolhe o motivo: cancelada, não encontrada, dados diferentes ou outro.',
      'Para refazer a conferência, use "Conferir de novo".',
    ],
    limits: [
      'Com o aviso de nota repetida, o envio fica travado até você marcar que está ciente.',
      'O RevSign confere sozinho o CNPJ do fornecedor, mas não consulta a nota no site da Receita. ' +
        'Isso uma pessoa faz e marca o resultado.',
      'Nota de serviço da prefeitura sem chave de acesso só é vista como repetida se o arquivo for o mesmo.',
      'Só o Financeiro da revenda da nota e o administrador marcam o resultado da conferência.',
    ],
    questions: [
      {
        question: 'Apareceu que a nota já foi enviada. O que eu faço?',
        answer: 'Veja no aviso quem enviou e a situação. Fale com essa pessoa. Se for a mesma nota, não envie de novo.',
      },
      {
        question: 'Uma nota marcada com problema pode ser aprovada?',
        answer: 'O RevSign avisa quem vai aprovar, mas não trava. O Financeiro deve resolver o problema antes.',
      },
    ],
    link: { label: 'Abrir Notas fiscais', to: '/notas-fiscais' },
  },
  {
    id: 'aprovar-nota-fiscal',
    title: 'Aprovar a conta de uma nota fiscal',
    area: 'NOTAS',
    audience: 'Financeiro das revendas que acompanha.',
    profiles: ['FINANCEIRO'],
    summary:
      'Em "Aguardando o Financeiro", abra a nota, confira conta, centro de custo e pagamento, e clique em ' +
      '"Aprovar conta".',
    keywords: ['liberar', 'autorizar', 'aprovação', 'fila', 'conferir PIX', 'titular da chave'],
    steps: [
      'Abra "Notas fiscais". A página já começa em "Aguardando o Financeiro".',
      'Clique em "Aprovar conta" na nota. A página dela abre.',
      'Confira o PDF, a conta contábil, o centro de custo e o pagamento.',
      'Leia os avisos de nota repetida, conferência, boleto e PIX.',
      'Se houver alerta do titular do PIX, confirme a chave com o fornecedor por um contato conhecido. ' +
        'Só depois marque "Conferi o titular da chave PIX".',
      'No quadro "Financeiro", clique em "Aprovar conta" e confirme.',
      'Se a conta ou o centro estiver errado, não aprove. Use "Corrigir conta ou centro".',
    ],
    notes: [
      'Você pode aprovar antes ou depois das assinaturas.',
      'A confirmação do titular fica registrada com o seu nome e a hora.',
      'Se a nota estiver sem centro de custo, escolha um antes de aprovar.',
      'Se a nota foi marcada depois do envio e está sem conta, escolha a conta e clique em "Definir e aprovar".',
      'Fique atento a "Chave diferente da última aprovada para este fornecedor".',
      'Se a nota foi marcada com problema na conferência, a tela pergunta se você quer aprovar mesmo assim.',
      'Ao aprovar uma nota por PIX, a chave fica guardada para as próximas notas do fornecedor.',
      'O número ao lado de "Notas fiscais" no menu mostra quantas esperam você.',
    ],
    limits: [
      'Você só aprova notas das revendas que acompanha.',
      'A Contabilidade consulta, mas não aprova. O administrador só aprova se também tiver o perfil Financeiro.',
      'Não há botão para desfazer a aprovação. Se algo estiver errado, corrija ou cancele a nota.',
      'Em envio com várias notas, cada uma é aprovada em separado.',
    ],
    questions: [
      {
        question: 'Aprovei a nota e ela não ficou concluída. Por quê?',
        answer: 'Ainda falta alguém assinar, ou falta aprovar outra nota do mesmo envio.',
      },
      {
        question: 'Não vejo o botão de aprovar. O que pode ser?',
        answer: 'Você precisa do perfil Financeiro e acompanhar a revenda da nota. Peça ao administrador.',
      },
    ],
    link: { label: 'Abrir Notas fiscais', to: '/notas-fiscais' },
  },
  {
    id: 'corrigir-conta-ou-centro',
    title: 'Corrigir a conta contábil ou o centro de custo',
    area: 'NOTAS',
    audience: 'Financeiro das revendas que acompanha.',
    profiles: ['FINANCEIRO'],
    summary:
      'O Financeiro corrige em "Corrigir conta ou centro". O RevSign cria uma nova versão da nota e todos ' +
      'assinam de novo.',
    keywords: ['conta errada', 'trocar conta', 'mudar centro', 'nova versão', 'assinar de novo', 'v2', 'substituída'],
    steps: [
      'Abra "Notas fiscais" e encontre a nota.',
      'Clique em "Corrigir conta ou centro".',
      'Escolha a conta certa, o centro certo ou os dois.',
      'Escreva o "Motivo da correção", com 10 a 500 letras. As pessoas vão ler esse texto.',
      'Clique em "Continuar", confira e clique em "Corrigir".',
      'Se aparecer que a nova versão não foi enviada, clique em "Enviar de novo".',
    ],
    notes: [
      'A nova versão usa o mesmo PDF e as mesmas pessoas.',
      'A versão antiga fica como "Substituída" e o link dela para de funcionar.',
      'Quem enviou e quem assina recebem e-mail com o motivo.',
      'Com uma nota só, a nova versão já sai aprovada por quem corrigiu. ' +
        'Com várias notas, todas voltam a aguardar o Financeiro.',
      'Se a nota já estava lançada, a nova versão volta para "A lançar".',
      '"Enviar de novo" manda a nova versão a todos, em nome de quem enviou a nota. A conta e o centro não mudam.',
      'Na nova versão ficam a forma de pagamento, a chave PIX, o vencimento e a descrição.',
      'Na página da nota, o quadro "Versões" leva à versão anterior e à nova.',
      'Se aparecer "A nova versão não existe mais: corrija de novo.", faça a correção outra vez.',
    ],
    limits: [
      'Quem enviou a nota não faz essa correção. Precisa pedir ao Financeiro.',
      'Não dá para corrigir sem que todos assinem de novo.',
      'Não dá para corrigir nota recusada, cancelada ou já substituída.',
    ],
    questions: [
      {
        question: 'Por que recebi a mesma nota para assinar de novo?',
        answer:
          'O Financeiro corrigiu a conta ou o centro de custo. O motivo está no e-mail. ' +
          'A assinatura anterior valia para a versão antiga.',
      },
      {
        question: 'Dá para corrigir uma nota já concluída?',
        answer: 'Sim. O Financeiro corrige do mesmo jeito, e a nova versão precisa de novas assinaturas.',
      },
    ],
    link: { label: 'Abrir Notas fiscais', to: '/notas-fiscais' },
  },
  {
    id: 'cancelar-nota-fiscal',
    title: 'Cancelar uma nota fiscal',
    area: 'NOTAS',
    audience: 'Financeiro das revendas que acompanha.',
    profiles: ['FINANCEIRO'],
    summary:
      'O Financeiro cancela na página da nota, com um motivo. O cancelamento vale para o envio inteiro e não tem ' +
      'volta.',
    keywords: ['anular', 'desistir', 'excluir nota', 'nota errada', 'parar assinatura', 'estornar'],
    steps: [
      'Abra "Notas fiscais" e entre na nota.',
      'No fim do quadro "Financeiro", clique em "Cancelar nota".',
      'Leia o aviso. Se o envio tem várias notas, todas serão canceladas.',
      'Escreva o "Motivo do cancelamento", com 10 a 500 letras.',
      'Clique em "Cancelar nota" para confirmar, ou em "Voltar" para desistir.',
    ],
    notes: [
      'Dá para cancelar antes ou depois da aprovação.',
      'Nota com alguma assinatura não é excluída por ninguém: cancele. A cancelada continua guardada.',
      'Ninguém mais consegue assinar. O PDF e o histórico ficam guardados.',
      'Quem enviou recebe um e-mail com o motivo.',
      'Para achar as canceladas, use o filtro "Financeiro" e escolha "Canceladas".',
    ],
    limits: [
      'Não dá para desfazer o cancelamento. Se foi engano, a nota precisa ser enviada de novo.',
      'Não dá para cancelar só uma nota de um envio com várias.',
      'Se o envio tem notas de revendas que você não acompanha, fale com o administrador.',
      'Não dá para cancelar rascunho, nota recusada, substituída ou já cancelada.',
    ],
    questions: [
      {
        question: 'Enviei a nota errada. Como cancelo?',
        answer: 'Peça ao Financeiro da revenda para cancelar e diga o motivo. Depois envie a nota certa.',
      },
    ],
    link: { label: 'Abrir Notas fiscais', to: '/notas-fiscais' },
  },
  {
    id: 'lancar-nota-fiscal',
    title: 'Marcar notas como lançadas',
    area: 'NOTAS',
    audience: 'Financeiro das revendas que acompanha.',
    profiles: ['FINANCEIRO'],
    summary:
      'A nota aprovada entra em "A lançar". Depois de lançar no sistema do Financeiro, clique em "Marcar como ' +
      'lançada".',
    keywords: ['lançamento', 'dar baixa', 'a lançar', 'comprovante', 'prova', 'desfazer', 'em lote'],
    steps: [
      'Abra "Notas fiscais" e, em "Suas filas", clique em "A lançar".',
      'Lance a nota no sistema do Financeiro.',
      'Volte ao RevSign, abra a nota e clique em "Marcar como lançada" no quadro "Lançamento".',
      'Se quiser, escreva o "Texto da prova" ou junte um print ou PDF.',
      'Para marcar várias, volte à lista "A lançar" e marque "Escolher para lançar" em cada nota, ou use ' +
        '"Marcar todas desta página".',
      'Clique no botão que marca as notas escolhidas como lançadas.',
      'Se marcou por engano, abra a nota e clique em "Desfazer lançamento". Ela volta para "A lançar".',
    ],
    notes: [
      'A prova é opcional. O arquivo pode ser PNG, JPG ou PDF, com até 5 MB.',
      'O histórico guarda quem marcou e quem desfez.',
      'No lote, o mesmo texto e o mesmo arquivo de prova valem para todas as notas escolhidas.',
      'O texto da prova tem até 500 letras.',
      'Para ver a prova depois, abra a nota e clique em "Abrir a prova". Só o Financeiro, a Contabilidade e o ' +
        'administrador abrem.',
      'Ao desfazer, a prova sai da página da nota.',
      '"Lançada (antes da v.61)" é nota antiga, marcada pelo sistema. "Desfazer lançamento" também funciona nela.',
      'A Contabilidade vê se a nota foi lançada, mas não marca.',
    ],
    limits: [
      'O RevSign não lança a nota no sistema do Financeiro. Você lança lá e marca aqui.',
      'Só entra em "A lançar" a nota enviada e aprovada. Nota recusada, cancelada ou substituída não entra.',
      'O lote vale só para as notas da página aberta. Ao mudar de página, a escolha é limpa.',
      'Se uma nota do lote não puder ser lançada, nenhuma é marcada. Tire essa nota e tente de novo.',
    ],
    questions: [
      {
        question: 'Marquei a nota errada como lançada. Dá para voltar?',
        answer: 'Sim. Abra a nota e clique em "Desfazer lançamento".',
      },
      {
        question: 'Preciso esperar todas as assinaturas para a nota aparecer em "A lançar"?',
        answer: 'Não. Ela entra na fila quando o Financeiro aprova. Veja na nota se ainda falta assinatura.',
      },
    ],
    link: { label: 'Abrir Notas fiscais', to: '/notas-fiscais' },
  },
  {
    id: 'boletos-por-vencimento',
    title: 'Ver os boletos por vencimento',
    area: 'NOTAS',
    audience: 'Financeiro e Contabilidade.',
    profiles: ['FINANCEIRO', 'CONTABILIDADE'],
    summary:
      'A lista "Boletos por vencimento" mostra as notas pagas por boleto, da data mais próxima para a mais ' +
      'distante.',
    keywords: ['vencido', 'contas a pagar', 'vence hoje', 'data', 'atrasado', 'agenda'],
    steps: [
      'Abra "Notas fiscais".',
      'Se você é do Financeiro, clique em "Boletos por vencimento" em "Suas filas".',
      'Se você é da Contabilidade, abra o filtro "Financeiro" e escolha "Boletos por vencimento".',
      'Veja primeiro os vermelhos, que já venceram, e os amarelos, que vencem em até 3 dias.',
      'Clique na nota para abrir o boleto e os detalhes.',
    ],
    notes: [
      'A lista também mostra nota ainda não aprovada ou não lançada. Confira a situação.',
      'Nota de boleto sem vencimento também aparece. O Financeiro pode preencher a data na página da nota.',
    ],
    limits: [
      'O RevSign não sabe se o boleto foi pago. Um boleto pago pode continuar na lista.',
      'Boleto vencido há mais de 30 dias sai desta lista. Procure a nota pela busca.',
    ],
    questions: [
      {
        question: 'Já paguei o boleto e ele aparece como vencido. Está errado?',
        answer: 'Não. O RevSign mostra só a data de vencimento e não acompanha o pagamento.',
      },
    ],
    link: { label: 'Abrir Notas fiscais', to: '/notas-fiscais' },
  },
  {
    id: 'nota-fiscal-recusada',
    title: 'Nota fiscal recusada: o que acontece e como mandar de novo',
    area: 'NOTAS',
    audience: 'Quem enviou a nota ou foi chamado para assinar.',
    summary:
      'Quando alguém recusa, a nota para e não pode ser reaberta. Para continuar, quem enviou faz um novo envio ' +
      'com a nota certa.',
    keywords: [
      'rejeitada',
      'rejeitar',
      'recusar',
      'não quis assinar',
      'reenviar',
      'corrigida',
      'negada',
      'duplicar',
      'cópia',
    ],
    steps: [
      'Abra "Notas fiscais" e encontre a nota. No filtro "Status", escolha "Recusado".',
      'Fale com quem recusou e entenda o que precisa mudar.',
      'Peça a nota certa ao fornecedor, se o erro for nela.',
      'Se o PDF mudou, clique em "Enviar nota fiscal" e faça um novo envio com o PDF certo.',
      'Se o PDF é o mesmo, abra o documento em "Documentos", clique no menu de três pontos e em "Duplicar". ' +
        'Deixe marcados "Incluir destinatários" e "Incluir campos" e confirme.',
      'Na janela de envio, marque "Nota fiscal" e escolha de novo a conta contábil, o centro de custo e a forma de ' +
        'pagamento.',
      'Confira os avisos e envie.',
    ],
    notes: [
      'A recusa vale para o envio inteiro. Se havia várias notas, todas param.',
      'A nota recusada sai das filas do Financeiro.',
      'A cópia leva todos os arquivos do envio, sem as assinaturas, inclusive o boleto. Também leva as pessoas, os ' +
        'campos e o bloco "Conta e centro de custo".',
      'A cópia não leva a conta, o centro de custo, a forma de pagamento, a chave PIX, o vencimento nem a descrição.',
      'A nota recusada não gera o aviso de nota repetida no novo envio.',
      'Se só a conta ou o centro de custo está errado, não precisa recusar. Peça ao Financeiro para corrigir.',
    ],
    limits: [
      'Quem recusou não consegue voltar atrás.',
      'Nota recusada não pode ser aprovada, corrigida, cancelada nem lançada.',
      'A cópia não reabre a nota recusada. É um documento novo, e a recusada continua na lista.',
    ],
    questions: [
      {
        question: 'Posso duplicar a nota recusada em vez de começar do zero?',
        answer:
          'Sim, se o PDF estiver certo. Você só precisa preencher de novo a conta, o centro de custo, o pagamento e a ' +
          'descrição.',
      },
      {
        question: 'Recusei sem querer. Dá para desfazer?',
        answer: 'Não. Avise quem enviou para mandar a nota de novo.',
      },
      {
        question: 'As pessoas que já tinham assinado precisam assinar outra vez?',
        answer: 'Sim. O novo envio é outro documento e precisa de todas as assinaturas.',
      },
    ],
    link: { label: 'Abrir Notas fiscais', to: '/notas-fiscais' },
  },
  {
    id: 'buscar-e-exportar-notas',
    title: 'Buscar, filtrar e baixar a planilha de notas',
    area: 'NOTAS',
    audience: 'Todos que veem notas. Muito usado pela Contabilidade.',
    summary:
      'Em "Notas fiscais", use a busca e os filtros. O botão "Exportar planilha" baixa as notas que estão no ' +
      'filtro, para abrir no Excel.',
    keywords: [
      'procurar',
      'achar nota',
      'Excel',
      'CSV',
      'relatório',
      'Contabilidade',
      'período',
      'consultar',
      'baixar PDF',
    ],
    steps: [
      'Abra "Notas fiscais" no menu.',
      'Na busca, digite o fornecedor, o número da nota, quem enviou ou o CNPJ.',
      'Use os filtros "Financeiro", "Conferência", "Enviadas", "Revenda", "Conta" e "Status" para diminuir a lista.',
      'Em "Enviadas", escolha a data de início e a de fim.',
      'Clique na nota para ver os detalhes e baixar o PDF.',
      'Para levar a lista ao Excel, clique em "Exportar planilha".',
      'Para ver tudo de novo, clique em "Limpar filtros".',
    ],
    notes: [
      'A busca também acha pelo título, pela descrição e pela chave de acesso. Não importa acento nem letra maiúscula.',
      'A planilha tem uma linha por nota.',
      'A planilha traz, entre outras colunas, remetente, datas, conta, centro de custo, fornecedor, número, valor, chave ' +
        'de acesso, revenda, pagamento, vencimento, aprovação, lançamento e cancelamento.',
      'A chave PIX sai inteira na planilha só para quem já a vê inteira na tela.',
      'A lista mostra 20 notas por página. Use "Anterior" e "Próxima".',
      'O filtro "Conferência" tem "Com atenção na conferência", para achar o que precisa ser olhado.',
      'Se você enviou a nota, o clique abre a página do documento. Para os demais, abre a página da nota.',
      'Na página da nota, "Ver notas deste fornecedor" mostra as outras notas dele.',
      'Fornecedor, número e valor são lidos pela IA. Confira no PDF antes de usar.',
      'Na planilha, não lance as linhas "Substituída" ou "Cancelada pelo Financeiro".',
    ],
    limits: [
      'A planilha só traz as notas que você pode ver.',
      'Cada planilha tem até 10.000 notas. Se passar disso, filtre por período.',
      'Se a data de início for depois da data de fim, a planilha não sai. Acerte as datas.',
      'A busca precisa de pelo menos 2 letras ou números.',
      'O filtro "Revenda" só aparece para o Financeiro, a Contabilidade e o administrador.',
      'A Contabilidade só consulta. Não aprova, não corrige e não marca como lançada.',
      'Ninguém edita o fornecedor, o número ou o valor lidos pela IA.',
    ],
    questions: [
      {
        question: 'Como baixo as notas do mês para a Contabilidade?',
        answer: 'Em "Enviadas", escolha o primeiro e o último dia do mês. Depois clique em "Exportar planilha".',
      },
      {
        question: 'Não acho uma nota. O que pode ser?',
        answer: 'Clique em "Limpar filtros" e busque de novo. Se não aparecer, talvez você não tenha acesso a ela.',
      },
    ],
    link: { label: 'Abrir Notas fiscais', to: '/notas-fiscais' },
  },
  {
    id: 'quem-ve-as-notas-fiscais',
    title: 'Quem vê as notas fiscais e a chave PIX',
    area: 'NOTAS',
    audience: 'Todos que enviam, assinam ou consultam notas.',
    summary:
      'Você vê as notas que enviou e as que recebeu para assinar. O Financeiro e a Contabilidade veem também as ' +
      'das revendas que acompanham.',
    keywords: [
      'acesso',
      'permissão',
      'privacidade',
      'sigilo',
      'não aparece',
      'não encontrada',
      'mascarada',
      'asteriscos',
    ],
    steps: [
      'Abra "Notas fiscais" para ver todas as notas a que você tem acesso.',
      'Se falta uma nota que você enviou ou assina, clique em "Limpar filtros".',
      'Se você é do Financeiro ou da Contabilidade e falta uma revenda, peça ao administrador para incluir.',
      'O administrador muda isso em "Pessoas", no botão "Editar", em "Notas fiscais que acompanha".',
    ],
    notes: [
      'O administrador vê todas as notas.',
      'O aviso de nota repetida, na página da nota, não aparece para quem só assina.',
      'A chave PIX inteira aparece para o Financeiro da revenda da nota e para o administrador.',
      'Quem envia vê a chave que digitou só até enviar. Depois, ela aparece escondida em parte.',
      'Quem assina e a Contabilidade veem a chave PIX escondida em parte.',
      'Em envio com notas de várias revendas, o Financeiro só age nas notas da revenda dele.',
    ],
    limits: [
      'Você não vê notas de colegas só por ser do mesmo time.',
      'Não dá para liberar a chave PIX inteira para quem não é do Financeiro da revenda.',
    ],
    questions: [
      {
        question: 'Por que aparece "Nota fiscal não encontrada"?',
        answer: 'Ou você não tem acesso a essa nota, ou ela foi excluída antes de alguém assinar.',
      },
      {
        question: 'Por que a chave PIX aparece com pontinhos?',
        answer: 'Para proteger o fornecedor. Só o Financeiro da revenda e o administrador veem a chave inteira.',
      },
    ],
    link: { label: 'Abrir Notas fiscais', to: '/notas-fiscais' },
  },
  {
    id: 'pagina-da-nota-fiscal',
    title: 'A página da nota: o que tem em cada quadro',
    area: 'NOTAS',
    audience: 'Financeiro, Contabilidade, quem assina e quem abre uma nota pela lista.',
    summary:
      'A página da nota junta o PDF, a situação, quem assinou, a conta, o pagamento, a conferência e as versões. Os ' +
      'botões mudam conforme o seu perfil.',
    keywords: ['detalhes', 'cartão', 'quem assinou', 'comprovante', 'baixar nota', 'versões', 'informações', 'tela'],
    steps: [
      'Abra "Notas fiscais" e clique na nota.',
      'No alto, veja a situação, a versão, quem enviou e quando.',
      'Se o envio tem várias notas, escolha no alto da página qual você quer ver.',
      'Para guardar o arquivo, clique em "Baixar PDF". Com vários arquivos, clique em "Baixar" e escolha na lista.',
      'Em "Destinatários", veja quem assinou, quem aprovou, quem marcou como visto e quem recusou.',
      'Em "O que foi assinado", veja a conta contábil e o centro de custo.',
      'Em "Pagamento", veja se é boleto ou PIX, o vencimento e os avisos sobre a chave.',
      'No celular, use "Ir para os dados da nota" para pular o PDF.',
    ],
    notes: [
      '"Boletos do envio" mostra o valor, o vencimento, o beneficiário e qual nota cada boleto paga.',
      '"Conferência da nota" mostra o que o RevSign conferiu e o que uma pessoa marcou.',
      '"Financeiro" mostra a situação, quem escolheu a conta, a sugestão da IA e quem aprovou.',
      '"Lançamento" aparece para o Financeiro, a Contabilidade e o administrador.',
      '"Versões" aparece quando a nota foi corrigida. Use sempre a mais nova.',
      '"Lidos pela IA, confira no PDF" quer dizer que fornecedor, número e valor podem ter erro de leitura.',
      'Quem enviou a nota cai na página do documento. Lá também estão a conta, o centro e a situação no Financeiro.',
      'Se aparecer "Nota da unidade" com o nome de outra unidade, quem aprova é o Financeiro de lá.',
      'Em "Destinatários", "Abriu o link" quer dizer que a pessoa abriu a nota, mas ainda pode faltar a parte dela. "Convite ainda não saiu" quer dizer que o envio de e-mails falhou.',
    ],
    limits: [
      'Quem só assina não vê os botões do Financeiro.',
      'A Contabilidade vê a página, mas não aprova, não corrige, não cancela e não lança.',
      'Não dá para mudar o PDF, o fornecedor, o número ou o valor nesta página.',
    ],
    questions: [
      {
        question: 'Como vejo quem ainda não assinou a nota?',
        answer:
          'No quadro "Destinatários". Quem falta aparece como "Ainda não assinou", "Ainda não aprovou" ou "Ainda não marcou como visto", conforme o papel da pessoa.',
      },
      {
        question: 'Onde baixo o boleto da nota?',
        answer: 'Se ele foi enviado em arquivo separado, clique em "Baixar" no alto da página e escolha o boleto.',
      },
      {
        question: 'Alguém abriu a nota e continua faltando. Por quê?',
        answer:
          'Abrir não basta. Quem recebeu para ver ainda precisa clicar em "Marcar como visto"; quem aprova, em "Aprovar"; quem assina, em "Assinar".',
      },
    ],
    link: { label: 'Abrir Notas fiscais', to: '/notas-fiscais' },
  },
  {
    id: 'leitura-automatica-da-nota',
    title: 'O que a IA lê na nota e no boleto',
    area: 'NOTAS',
    audience: 'Quem envia notas.',
    summary:
      'Na janela de envio, a IA lê a nota, sugere a conta contábil e mostra fornecedor, número e valor. Ela ajuda, mas ' +
      'quem confere e escolhe é você.',
    keywords: [
      'inteligência artificial',
      'sugestão',
      'automático',
      'leitura errada',
      'escaneada',
      'foto',
      'sugerir de novo',
      'preencher sozinho',
    ],
    steps: [
      'Suba a nota e abra a janela de envio com "Nota fiscal" marcado.',
      'Espere a mensagem "Buscando sugestão…" terminar.',
      'Leia a linha "Lido pela IA" e compare com o PDF.',
      'Leia a "Sugestão da IA". Se estiver certa, clique em "Usar sugestão".',
      'Se não estiver, escolha a conta na lista ou clique em "Sugerir de novo".',
      'Se a nota tem boleto, confira o vencimento que veio preenchido.',
    ],
    notes: [
      'A sugestão nunca entra sozinha. Você precisa clicar nela ou escolher na lista.',
      'Se aparecer "Não foi possível sugerir; escolha na lista", siga sem a sugestão. O envio funciona igual.',
      'Se aparecer "Limite de sugestões atingido. Escolha na lista.", escolha a conta na lista.',
      'Em arquivo escaneado, a leitura erra mais. Prefira o PDF original do fornecedor.',
      'O vencimento lido vem do boleto. Se ele estiver errado, corrija no campo.',
    ],
    limits: [
      'A IA não aprova nota, não escolhe a conta por você e não preenche o centro de custo.',
      'Depois do envio, a IA não lê a nota de novo.',
      'Não dá para corrigir o fornecedor, o número ou o valor lidos.',
      'Boleto enviado sem nenhuma nota junto não é lido.',
    ],
    questions: [
      {
        question: 'A IA leu o fornecedor errado. Atrapalha a nota?',
        answer:
          'O que vale é o PDF, e o envio não trava por isso. Mas a busca, a planilha e os avisos usam o que foi lido. ' +
          'Conte a diferença ao Financeiro na descrição.',
      },
      {
        question: 'A sugestão da IA não apareceu. Posso enviar?',
        answer: 'Sim. Escolha a conta contábil na lista.',
      },
    ],
    link: { label: 'Abrir Notas fiscais', to: '/notas-fiscais' },
  },
  {
    id: 'escolher-unidade-da-nota',
    title: 'Escolher de qual unidade é a nota antes de enviar',
    area: 'NOTAS',
    audience: 'Quem envia notas e está em mais de uma unidade.',
    summary:
      'Na janela de envio, use "Trocar a unidade". O rascunho vai junto, e o Financeiro da unidade escolhida recebe a ' +
      'nota.',
    keywords: ['revenda errada', 'filial', 'trocar unidade', 'mudar revenda', 'CNPJ da Revalle', 'Financeiro errado'],
    steps: [
      'Abra o rascunho da nota e clique para enviar.',
      'Marque "Nota fiscal" e leia a linha "Nota da unidade".',
      'Se não for a certa, clique em "Trocar a unidade" e escolha a unidade na lista.',
      'Confira o bloco de cada nota. Se aparecer "Unidade desta nota", a nota vai para o Financeiro dessa unidade.',
      'Termine de preencher e envie.',
    ],
    notes: [
      'O arquivo, as pessoas e o que você já escolheu continuam no rascunho.',
      'Sem escolha sua, o RevSign procura o CNPJ da Revalle na nota. Se achar o de uma unidade só, a nota vai para ela.',
      'Em arquivo escaneado, ou com CNPJ de mais de uma unidade, vale a unidade do envio.',
    ],
    limits: [
      '"Trocar a unidade" só aparece para quem está em mais de uma unidade.',
      'Fora do time de uma unidade, a nota não sai. Troque para o time da unidade no topo da tela.',
      'Depois do envio, você não troca a unidade. Fale com um administrador.',
    ],
    questions: [
      {
        question: 'Enviei a nota pela revenda errada. E agora?',
        answer: 'Fale com um administrador. Ele muda a unidade da nota, e ninguém precisa assinar de novo.',
      },
    ],
    link: { label: 'Documentos', to: '/dashboard' },
  },
  {
    id: 'marcar-documento-como-nota',
    title: 'Transformar um documento já enviado em nota fiscal',
    area: 'NOTAS',
    audience: 'Quem enviou a nota como "Apenas assinar".',
    summary:
      'Na página do documento, clique em "Marcar como nota fiscal" e escolha a conta e o centro de custo. A nota ' +
      'passa a esperar o Financeiro.',
    keywords: ['esqueci de marcar', 'apenas assinar', 'documento comum', 'enviei errado', 'virar nota', 'converter'],
    steps: [
      'Abra "Documentos" e clique no documento.',
      'Procure a pergunta "É uma nota fiscal?" e clique em "Marcar como nota fiscal".',
      'Escolha a conta contábil na lista.',
      'Escolha o centro de custo.',
      'Peça ao Financeiro da revenda para preencher a forma de pagamento na página da nota.',
    ],
    notes: [
      'Funciona com documento que ainda espera assinatura e com documento concluído.',
      'Quem já assinou não precisa assinar de novo.',
      'Se você não escolher a conta, o Financeiro pode escolher e aprovar em "Definir e aprovar".',
    ],
    limits: [
      'Só quem enviou o documento e o administrador podem marcar.',
      'Todas as pessoas do envio precisam ter e-mail da empresa.',
      'O documento precisa ter saído pelo time de uma unidade.',
      'Não há sugestão da IA nesse caso. Escolha a conta na lista.',
      'Depois de escolher a conta e o centro, só o Financeiro corrige.',
    ],
    questions: [
      {
        question: 'Marquei como nota um documento que não é. Como desfaço?',
        answer: 'Não há botão para desmarcar depois do envio. Fale com o Financeiro da revenda.',
      },
    ],
    link: { label: 'Documentos', to: '/dashboard' },
  },
  {
    id: 'emails-da-nota-fiscal',
    title: 'Os e-mails da nota fiscal: quem recebe o quê',
    area: 'NOTAS',
    audience: 'Quem envia, assina ou aprova notas.',
    summary:
      'Quem assina recebe o pedido e os lembretes. Quem enviou é avisado de recusa, correção, cancelamento e ' +
      'conclusão. O Financeiro acompanha pela lista, não por e-mail.',
    keywords: ['notificação', 'lembrete', 'aviso', 'não recebi', 'resumo', 'cobrança', 'mensagem'],
    steps: [
      'No envio, escolha "Enviar por e-mail (recomendado)" para o pedido chegar a quem assina.',
      'Se a pessoa não assinar, o RevSign manda lembretes sozinho.',
      'Para mandar de novo na hora, abra o documento, clique no menu de três pontos e em "Reenviar".',
      'Se você é do Financeiro, abra "Notas fiscais" todos os dias e olhe o número ao lado do menu.',
    ],
    notes: [
      'Recusa: quem enviou recebe um e-mail, e quem recusou recebe a confirmação.',
      'Correção da conta ou do centro: quem enviou e todas as pessoas da nota recebem o motivo. Quem assina recebe o ' +
        'link da nova versão.',
      'Cancelamento pelo Financeiro: quem enviou recebe o motivo.',
      'Conclusão: o e-mail com o documento final só sai depois das assinaturas e da aprovação do Financeiro.',
      'Se quem enviou é a mesma pessoa do Financeiro que cancelou, o e-mail de cancelamento não sai.',
    ],
    limits: [
      'O Financeiro não recebe e-mail quando chega nota nova para aprovar.',
      'Não há resumo diário ou semanal de notas por e-mail.',
      'Não há e-mail avisando que um boleto vai vencer. Use a lista "Boletos por vencimento".',
      'Aprovar, lançar ou mudar o pagamento não manda e-mail.',
      'Com "Só gerar os links", o pedido e os lembretes não saem por e-mail. Mande você o link.',
      'Se o envio de e-mails do RevSign parar, o convite para assinar e os lembretes saem sozinhos na volta. Os outros avisos da nota podem não sair: confira a situação na página da nota.',
    ],
    questions: [
      {
        question: 'O Financeiro é avisado quando eu envio uma nota?',
        answer: 'Não por e-mail. A nota entra na fila "Aguardando o Financeiro". Se for urgente, avise você.',
      },
    ],
    link: { label: 'Abrir Notas fiscais', to: '/notas-fiscais' },
  },
  {
    id: 'filas-do-financeiro',
    title: 'As filas do Financeiro e o número no menu',
    area: 'NOTAS',
    audience: 'Financeiro das revendas que acompanha.',
    profiles: ['FINANCEIRO'],
    summary:
      '"Suas filas" separa as notas em "Aguardando o Financeiro", "A lançar", "Lançadas" e "Boletos por vencimento". O ' +
      'número no menu conta só as que esperam aprovação.',
    keywords: ['pendências', 'contador', 'bolinha', 'trabalho do dia', 'tarefas', 'quantas faltam', 'rotina'],
    steps: [
      'Abra "Notas fiscais". A página começa em "Aguardando o Financeiro".',
      'Aprove ou corrija as notas dessa fila.',
      'Clique em "A lançar" para ver as aprovadas que ainda não foram lançadas.',
      'Clique em "Boletos por vencimento" para ver o que vence primeiro.',
      'Clique em "Lançadas" para consultar o que já foi feito.',
      'Quando a fila estiver vazia, clique em "Ver todas as notas" para ver o resto.',
    ],
    notes: [
      '"Aguardando o Financeiro" e "A lançar" mostram quantas notas têm.',
      'O número do menu se atualiza sozinho a cada minuto. Acima de 99, aparece "99+".',
      'Ao fazer uma busca, a página procura em todas as notas, não só na fila.',
      'No filtro "Financeiro" também há "Aprovadas", "Substituídas", "Antigas, sem aprovação" e "Canceladas".',
    ],
    limits: [
      'O número do menu não conta as notas "A lançar".',
      'As filas mostram só as notas das revendas que você acompanha.',
      'A Contabilidade não vê "Suas filas". Ela usa o filtro "Financeiro".',
    ],
    questions: [
      {
        question: 'O número do menu sumiu. O que quer dizer?',
        answer: 'Que nenhuma nota espera a sua aprovação. Ainda pode haver notas em "A lançar".',
      },
    ],
    link: { label: 'Abrir Notas fiscais', to: '/notas-fiscais' },
  },
  {
    id: 'admin-contas-contabeis',
    title: 'Contas contábeis e chaves PIX guardadas',
    area: 'ADMIN',
    audience: 'Administrador do RevSign.',
    adminOnly: true,
    summary:
      'Em Admin, "Contas contábeis", você importa a lista de contas, ajusta a sugestão da IA e apaga chaves PIX ' +
      'guardadas por fornecedor.',
    keywords: [
      'plano de contas',
      'importar',
      'CSV',
      'planilha de contas',
      'prompt',
      'IA',
      'fornecedor',
      'conta inativa',
    ],
    steps: [
      'Abra "Admin" e clique em "Contas contábeis".',
      'Prepare a lista em CSV, separada por ponto e vírgula, nesta ordem: numero;nome;descricao;tipo. ' +
        'O tipo é pagar, receber ou vazio.',
      'Em "Importar lista de contas", clique em "Escolher arquivo CSV". Se preferir, cole a lista e clique em ' +
        '"Ver prévia".',
      'Confira a prévia. Se houver erro, ela mostra a linha. Corrija a lista e tente de novo.',
      'Clique em "Aplicar".',
      'Para procurar uma conta, use a busca por número ou nome. Marque "Mostrar inativas" para ver as antigas.',
      'Para mudar como a IA sugere a conta, edite o "Prompt" em "Sugestão da IA" e clique em "Salvar".',
      'Para tirar uma chave guardada, vá em "Chaves PIX por fornecedor" e clique em "Apagar".',
    ],
    notes: [
      'Importe sempre a lista completa. A conta que não estiver nela fica inativa e some da escolha.',
      'Conta inativa volta a ficar ativa se aparecer em uma nova lista. As notas antigas não mudam.',
      'No Excel, use "Salvar como" e escolha CSV UTF-8.',
      'A chave PIX é guardada quando o Financeiro aprova uma nota por PIX. A lista mostra quem aprovou e quando.',
      'Apagar uma chave não muda notas já enviadas. Ela volta a ser guardada na próxima aprovação.',
      'Mudar o "Prompt" não refaz as sugestões que já apareceram.',
      'No alto da tela aparece se a sugestão da IA está funcionando. Sem ela, quem envia escolhe a conta na lista.',
      'Na mesma tela fica "Notas aprovadas antes da v.61". Veja o artigo "Voltar notas antigas para A lançar".',
    ],
    limits: [
      'Não dá para criar ou editar uma conta só pela tela. É preciso importar a lista.',
      'Com erro na lista, nada é salvo.',
      'O arquivo pode ter até 1 MB e 5.000 contas.',
      'Não dá para digitar ou editar uma chave PIX nesta tela. Só apagar.',
      'A lista de centros de custo não muda pela tela.',
      'O "Prompt" tem até 10.000 letras.',
    ],
    questions: [
      {
        question: 'Como incluo uma conta contábil nova?',
        answer: 'Coloque a conta na sua lista completa, com as outras, e importe de novo.',
      },
      {
        question: 'Aparece "Nenhuma conta contábil cadastrada" no envio. O que faço?',
        answer: 'Importe a lista de contas. Sem conta ativa, ninguém consegue enviar nota fiscal.',
      },
    ],
    link: { label: 'Abrir Contas contábeis', to: '/admin/revalle-contas-contabeis' },
  },
  {
    id: 'admin-mudar-unidade-da-nota',
    title: 'Mudar uma nota já enviada de unidade',
    area: 'ADMIN',
    audience: 'Administrador do RevSign.',
    adminOnly: true,
    summary:
      'Na página da nota, clique em "Mudar de unidade" e escolha a unidade e o time. A nota e todas as versões dela vão ' +
      'juntas, e ninguém assina de novo.',
    keywords: ['revenda errada', 'trocar revenda', 'transferir', 'filial', 'levar as notas', 'Financeiro errado'],
    steps: [
      'Abra "Notas fiscais" e encontre a nota.',
      'Clique na nota. Se abrir o painel do documento, clique em "Abrir a página da nota fiscal".',
      'No alto da página da nota, clique em "Mudar de unidade".',
      'Escolha a unidade e o time.',
      'Se quiser, escreva o motivo.',
      'Clique em "Mudar de unidade" para confirmar.',
    ],
    notes: [
      'O Financeiro e a Contabilidade da unidade nova passam a ver a nota na hora. Os da antiga deixam de ver.',
      'As assinaturas não mudam.',
      'Em envio com várias notas, todas passam a ser da unidade escolhida.',
      'O motivo tem até 500 letras e fica no histórico.',
      'Ao trocar a unidade principal de alguém em "Pessoas", a tela pergunta se quer levar também as notas dela.',
    ],
    limits: [
      'Só o administrador do sistema muda a unidade de nota já enviada.',
      'Documento do Patrimônio e contrato para colaboradores não mudam de unidade.',
      'Se a unidade ainda não tem time, crie um antes em "Unidades e times".',
    ],
    questions: [
      {
        question: 'Mudei a nota para a unidade errada. Dá para voltar?',
        answer: 'Sim. Clique em "Mudar de unidade" de novo e escolha a unidade certa.',
      },
    ],
    link: { label: 'Abrir Notas fiscais', to: '/notas-fiscais' },
  },
  {
    id: 'admin-notas-antigas-a-lancar',
    title: 'Voltar notas antigas para "A lançar"',
    area: 'ADMIN',
    audience: 'Administrador do RevSign.',
    adminOnly: true,
    summary:
      'Em Admin, "Contas contábeis", o botão "Voltar as notas antigas para "A lançar"" devolve à fila do Financeiro ' +
      'todas as notas marcadas como "Lançada (antes da v.61)".',
    keywords: ['antes da v.61', 'lançamento antigo', 'devolver', 'desfazer em massa', 'histórico', 'fila'],
    steps: [
      'Combine antes com o Financeiro, porque a fila dele vai crescer.',
      'Abra "Admin" e clique em "Contas contábeis".',
      'Vá até "Notas aprovadas antes da v.61" e veja quantas ainda estão marcadas assim.',
      'Clique em "Voltar as notas antigas para "A lançar"".',
      'Leia o aviso e clique em "Voltar para "A lançar"".',
    ],
    notes: [
      'As notas que o Financeiro marcou como lançadas não mudam.',
      'A tela mostra quem fez, quando e quantas notas voltaram.',
      'Para devolver uma nota só, o Financeiro abre a nota e clica em "Desfazer lançamento".',
    ],
    limits: [
      'Não dá para escolher algumas notas. O botão vale para todas as antigas.',
      'Não há botão para marcar todas de novo. O Financeiro marca as notas como lançadas na fila.',
      'Sem nota antiga marcada, o botão fica desligado.',
    ],
    questions: [
      {
        question: 'Voltar as notas antigas muda a aprovação ou as assinaturas?',
        answer: 'Não. Só muda a marca de lançamento.',
      },
    ],
    link: { label: 'Abrir Contas contábeis', to: '/admin/revalle-contas-contabeis' },
  },
];
