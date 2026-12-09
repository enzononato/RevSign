import {
  MAX_COLLABORATOR_ROWS,
  type ParsedRow,
  type PreviewResult,
  parseCollaboratorTable,
  parseCollaboratorText,
  type RowIssue,
} from '@documenso/lib/revalle/collaborator-rows';
import { normalizeCpf } from '@documenso/lib/revalle/cpf';
import { pickWordFields, wordRowIssues } from '@documenso/lib/revalle/word-fields';
import { validateCollaboratorRows } from '@documenso/lib/server-only/revalle/collaborator-contract/validate-rows';
import { parseWordPlaceholders } from '@documenso/lib/server-only/revalle/collaborator-contract/word-model';
import { isAdmin } from '@documenso/lib/utils/is-admin';
import { prisma } from '@documenso/prisma';
import { TRPCError } from '@trpc/server';

import { authenticatedProcedure } from '../../../trpc';
import { ZPreviewResultSchema, ZPreviewRowsRequestSchema } from './preview-rows.types';

/** REVALLE (v.22): confere a lista de colaboradores (só administrador do sistema). Nada é gravado nem registrado em log. */
export const previewRowsRoute = authenticatedProcedure
  .input(ZPreviewRowsRequestSchema)
  .output(ZPreviewResultSchema)
  .mutation(async ({ ctx, input }) => {
    const user = await prisma.user.findUniqueOrThrow({ where: { id: ctx.user.id }, select: { roles: true } });

    if (!isAdmin(user)) {
      throw new TRPCError({ code: 'FORBIDDEN', message: 'Só o administrador pode fazer isso.' });
    }

    let parsed: ParsedRow[];

    try {
      parsed = input.text !== undefined ? parseCollaboratorText(input.text) : parseCollaboratorTable(input.rows ?? []);
    } catch (error) {
      if (error instanceof Error && error.message === 'ROW_LIMIT') {
        throw new TRPCError({
          code: 'BAD_REQUEST',
          message: `A lista tem mais de ${MAX_COLLABORATOR_ROWS.toLocaleString('pt-BR')} linhas.`,
        });
      }

      throw error;
    }

    const result = await validateCollaboratorRows(parsed);

    if (!input.wordModelId) {
      return result;
    }

    return await withWordFields(result, input.wordModelId, input.wordData ?? []);
  });

/**
 * v.37: junta os dados das planilhas pelo CPF e marca o que falta para o documento de cada pessoa. A contagem muda: a
 * linha sem os dados de um campo obrigatório fica com erro.
 */
const withWordFields = async (
  result: PreviewResult,
  wordModelId: string,
  wordData: Array<{ cpf: string; fields: Record<string, string> }>,
): Promise<PreviewResult> => {
  const model = await prisma.revalleWordModel.findUnique({
    where: { id: wordModelId },
    select: { placeholders: true },
  });

  if (!model) {
    throw new TRPCError({ code: 'BAD_REQUEST', message: 'Suba o Word do contrato de novo.' });
  }

  const placeholders = parseWordPlaceholders(model.placeholders);
  const byCpf = new Map(wordData.map((entry) => [normalizeCpf(entry.cpf).padStart(11, '0'), entry.fields]));

  let ready = 0;
  let withErrors = 0;

  const rows = result.rows.map((row) => {
    const fields = byCpf.get(row.cpf);
    const wasReady = row.issues.length === 0;
    const issues: RowIssue[] = [...row.issues, ...(wordRowIssues(placeholders, fields) as RowIssue[])];

    if (issues.length === 0) {
      ready += 1;
    } else if (wasReady) {
      withErrors += 1;
    }

    return { ...row, issues, fields: pickWordFields(placeholders, fields) };
  });

  return {
    rows,
    ready,
    // Repetidas continuam contadas à parte; quem estava pronta e ficou sem dados passa a ter erro.
    withErrors: result.withErrors + withErrors,
    duplicates: result.duplicates,
  };
};
