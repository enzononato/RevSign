import { z } from 'zod';

/**
 * REVALLE (v.30): os números do farol mensal, como ficam gravados no retrato (`RevalleFarolSnapshot.data`). Só contagens
 * e nomes de unidade e time: nunca nome, e-mail ou CPF de pessoa. `version` muda se o formato mudar (retrato de formato
 * antigo é recalculado na hora, sem quebrar a página).
 */
export const FAROL_DATA_VERSION = 1;

/** Chave da unidade "todas" no retrato e no filtro. */
export const FAROL_ALL_UNITS = 'all';

const ZCount = z.number().int().nonnegative();

export const ZFarolRankRowSchema = z.object({
  /** Id da organização (unidade) ou do time; "outros" = fora das unidades. */
  key: z.string(),
  name: z.string(),
  /** No ranking de times: o nome da unidade do time. */
  unitName: z.string().nullable(),
  documentsSent: ZCount,
  invoicesSent: ZCount,
  peopleSignedIn: ZCount,
});

export type TFarolRankRow = z.infer<typeof ZFarolRankRowSchema>;

export const ZFarolDataSchema = z.object({
  version: z.literal(FAROL_DATA_VERSION),
  month: z.string(),
  unitKey: z.string(),
  unitName: z.string(),
  people: z.object({
    /** Contas ativas no fim do mês (para a unidade: membros da unidade). */
    activeAtEnd: ZCount,
    /** Pessoas diferentes que entraram (login com sucesso) no mês. */
    signedIn: ZCount,
    newAccounts: ZCount,
    inactivatedByHr: ZCount,
    inactivatedByAdmin: ZCount,
  }),
  documents: z.object({
    sent: ZCount,
    completed: ZCount,
    rejected: ZCount,
    cancelled: ZCount,
    /** Média, em horas, do envio à conclusão dos concluídos no mês. Nulo sem concluído. */
    avgHoursToComplete: z.number().nonnegative().nullable(),
  }),
  invoices: z.object({
    sent: ZCount,
    approved: ZCount,
    /** v.41: não é mais calculado nem mostrado (a validação saiu do fluxo); fica opcional para os retratos antigos. */
    costCenterValidated: ZCount.optional(),
    corrected: ZCount,
    /** Média, em horas, do envio à aprovação do Financeiro das aprovadas no mês. Nulo sem aprovação. */
    avgHoursToApprove: z.number().nonnegative().nullable(),
    checkOk: ZCount,
    checkAttention: ZCount,
    checkIncomplete: ZCount,
    receitaValid: ZCount,
    receitaProblem: ZCount,
  }),
  errors: z.object({
    /** E-mails que não saíram (tarefa de envio com falha). Nulo com uma unidade escolhida (o e-mail não tem unidade). */
    emailFailed: ZCount.nullable(),
    bulkSendFailed: ZCount,
    unsealed: ZCount,
  }),
  ranking: z.object({
    units: z.array(ZFarolRankRowSchema),
    teams: z.array(ZFarolRankRowSchema),
  }),
});

export type TFarolData = z.infer<typeof ZFarolDataSchema>;

/** Lê o JSON de um retrato; `null` se o formato não é o atual (a página recalcula). */
export const parseFarolData = (value: unknown): TFarolData | null => {
  const parsed = ZFarolDataSchema.safeParse(value);

  return parsed.success ? parsed.data : null;
};
