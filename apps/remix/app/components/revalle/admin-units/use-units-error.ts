import { AppError } from '@documenso/lib/errors/app-error';
import { useToast } from '@documenso/ui/primitives/use-toast';
import { useLingui } from '@lingui/react/macro';

/** Toast de erro do painel de unidades: os códigos conhecidos ganham uma frase clara; o resto, a frase padrão. */
export const useUnitsErrorToast = () => {
  const { t } = useLingui();
  const { toast } = useToast();

  return (error: unknown, fallback?: string) => {
    const { code, userMessage } = AppError.parseError(error);

    const messages: Record<string, string> = {
      REVALLE_UNIT_EXISTS: t`Já existe uma unidade com essa Unidade no RH.`,
      // REVALLE (v.28): a mensagem do servidor diz qual unidade já usa.
      REVALLE_HR_UNIT_IN_USE: userMessage ?? t`Outra unidade já usa essa Unidade no RH. Escolha outra.`,
      REVALLE_TEAM_EXISTS: userMessage ?? t`Já existe um time com esse nome nesta unidade.`,
      REVALLE_TEAM_HAS_DOCUMENTS: t`Este time tem documentos ou modelos (também os excluídos) e não pode ser removido.`,
      // REVALLE (v.32): times padrão e times antigos.
      REVALLE_TEAM_HAS_PEOPLE: t`Este time tem pessoas e não pode ser removido.`,
      REVALLE_TEAM_HAS_FOLDERS: t`Este time tem pastas e não pode ser removido. Use "Juntar em…": as pastas vão junto.`,
      REVALLE_TEAM_HAS_WEBHOOKS: t`Este time tem webhook. Tire o webhook antes de remover.`,
      REVALLE_REPAIR_PENDING:
        userMessage ?? t`Primeiro use "Reparar a mudança de 01/12" em Pessoas: ainda há documentos para devolver.`,
      REVALLE_BRING_PREVIEW_CHANGED: t`A prévia mudou: agora mais notas mudariam de unidade. Confira de novo antes de levar.`,
      REVALLE_TEAM_HAS_API_TOKENS: t`Este time tem token de API. Tire o token antes de remover.`,
      REVALLE_STANDARD_TEAM: t`Time padrão sai pela lista "Times padrão", em todas as unidades.`,
      REVALLE_MERGE_INVALID: t`Junte um time antigo num time padrão da mesma unidade.`,
      REVALLE_STANDARD_TEAM_EXISTS: t`Esse time já está na lista dos times padrão.`,
      REVALLE_STANDARD_TEAM_LAST: t`A lista precisa de pelo menos um time padrão.`,
      REVALLE_STANDARD_TEAMS_NOT_CREATED: t`Crie os times padrão primeiro.`,
      REVALLE_STANDARD_TEAMS_BUSY: t`Outra mudança de times ou de documentos está em andamento. Espere terminar e tente de novo.`,
      REVALLE_UNIT_OWNER: t`Quem criou a unidade não pode sair dela.`,
      REVALLE_USER_DISABLED: t`Esta conta está desativada. Reative a conta antes de pôr na unidade.`,
      FORBIDDEN: t`Só o administrador pode fazer isso.`,
      NOT_FOUND: t`Não encontrado. Atualize a página e tente de novo.`,
    };

    toast({
      title: messages[code] ?? fallback ?? t`Não foi possível salvar. Tente de novo.`,
      variant: 'destructive',
    });
  };
};
