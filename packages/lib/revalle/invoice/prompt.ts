export type InvoicePromptAccount = {
  code: string;
  name: string;
  description: string;
  kind: string | null;
};

const KIND_LABELS: Record<string, string> = { PAYABLE: 'a pagar', RECEIVABLE: 'a receber' };

export const buildInvoicePrompt = (input: { userPrompt: string; accounts: InvoicePromptAccount[] }): string => {
  const accountLines = input.accounts.map((account) => {
    const details = [account.kind ? (KIND_LABELS[account.kind] ?? account.kind) : null, account.description]
      .filter((part) => part)
      .join('; ');

    return details ? `- ${account.code} — ${account.name} (${details})` : `- ${account.code} — ${account.name}`;
  });

  const fixedBlock = [
    'Contas contábeis disponíveis:',
    ...accountLines,
    '',
    'Escolha a conta mais adequada para a nota fiscal enviada, usando somente os códigos da lista acima.',
    'Responda só com JSON, sem texto antes ou depois, neste formato:',
    '{"accountCode": "<código da lista>", "confidence": "alta" | "media" | "baixa", "reason": "<motivo em até 200 caracteres>", "supplierName": "<razão social do emitente>", "invoiceNumber": "<número da nota>", "totalAmount": <valor total da nota (a pagar) em reais, número com ponto decimal>, "grossAmount": <valor bruto dos serviços ou produtos em reais, antes das retenções>, "netAmount": <valor líquido em reais, depois das retenções (ISS retido, IRRF, INSS, PIS/COFINS/CSLL)>, "accessKey": "<chave de acesso desta nota, 44 dígitos, só números, não a de notas citadas>"}',
    'Copie supplierName, invoiceNumber, totalAmount, grossAmount, netAmount e accessKey do documento. Se um deles não estiver claro, responda null, sem aspas, em vez de adivinhar.',
    'A nota pode mostrar vários valores. Não some nem calcule: copie cada um do campo dele. netAmount é o campo "valor líquido" (com retenção de impostos, menor que o bruto); se a nota não tem esse campo, netAmount é null. Valores de impostos e de base de cálculo não são nenhum dos três.',
  ].join('\n');

  const userPrompt = input.userPrompt.trim();

  return userPrompt ? `${userPrompt}\n\n${fixedBlock}` : fixedBlock;
};
