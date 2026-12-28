import { DO_NOT_INVALIDATE_QUERY_ON_MUTATION } from '@documenso/lib/constants/trpc';
import { AppError } from '@documenso/lib/errors/app-error';
import { formatRevalleDateTime } from '@documenso/lib/revalle/date-format';
import {
  CHANGE_REASON_MAX,
  CHANGE_REASON_MIN,
  isValidChangeReason,
} from '@documenso/lib/revalle/finance/account-change';
import {
  financeStatusLabel,
  invoiceViewPath,
  isNewVersionDraftRow,
} from '@documenso/lib/revalle/finance/finance-status';
import { costCenterLabel } from '@documenso/lib/revalle/invoice/cost-centers';
import { trpc } from '@documenso/trpc/react';
import type { TGetFinanceCardResponse } from '@documenso/trpc/server/revalle-router/finance/get.types';
import { Button } from '@documenso/ui/primitives/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@documenso/ui/primitives/dialog';
import { Label } from '@documenso/ui/primitives/label';
import { Textarea } from '@documenso/ui/primitives/textarea';
import { useToast } from '@documenso/ui/primitives/use-toast';
import { Trans, useLingui } from '@lingui/react/macro';
import { type ReactNode, useEffect, useId, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';

import { AccountCombobox } from '../invoice/account-combobox';
import { CostCenterSelect } from '../invoice/cost-center-select';
import {
  InvoicePixHolderAlert,
  InvoicePixHolderCheckbox,
  InvoiceSupplierKeyNotice,
} from '../invoice/invoice-pix-holder';
import {
  financeTone,
  InvoiceCard,
  InvoiceCode,
  InvoiceRow,
  InvoiceRows,
  InvoiceStatePill,
  splitCodeLabel,
} from '../invoice/invoice-ui';

type Card = TGetFinanceCardResponse;

/** Erros que não são falha de verdade: a correção criou a nova versão (o envio dela falhou) e o envio em andamento. */
const PARTIAL_SUCCESS = 'FINANCE_NEW_VERSION_NOT_SENT';
const SEND_IN_PROGRESS = 'FINANCE_SEND_IN_PROGRESS';

const formatAccount = (account: { code: string; name: string | null } | null) =>
  account ? `${account.code} – ${account.name ?? ''}` : null;

/** O que o Financeiro pode fazer agora (a mesma regra das rotas do servidor, que conferem de novo). */
const actionsFor = (card: Card) => {
  const sent = card.envelopeStatus === 'PENDING' || card.envelopeStatus === 'COMPLETED';
  const live = !card.rejected && card.envelopeStatus !== 'REJECTED' && card.envelopeStatus !== 'CANCELLED';
  const isPendingApproval = live && sent && card.financeStatus === 'PENDING_APPROVAL';

  return {
    approve: isPendingApproval && card.account !== null,
    // NF marcada depois do envio, ainda sem conta: ninguém viu conta ao assinar, então define e aprova de uma vez.
    defineApprove: isPendingApproval && card.account === null,
    change:
      live &&
      ((sent && card.financeStatus === 'PENDING_APPROVAL' && card.account !== null) ||
        (sent && card.financeStatus === 'APPROVED') ||
        (card.envelopeStatus === 'COMPLETED' && card.financeStatus === 'LEGACY') ||
        // Versão substituída cuja nova versão foi apagada (ou a troca morreu no meio): troca de novo.
        (sent && card.canRetakeChange)),
    // Nova versão cujo envio não saiu: manda de novo, mesma conta.
    resend: card.envelopeStatus === 'DRAFT' && isNewVersionDraftRow(card),
  };
};

export type FinanceCardProps = {
  envelopeId: string;
  /** Fase 9: a nota do cartão (o arquivo). Obrigatório num envio com 2+ notas; sem ele, a nota única. */
  envelopeItemId?: string;
  /** Depois de uma ação (a página recarrega os dados dela: estado, versões). */
  onChanged?: () => void;
  /**
   * REVALLE v3: a página da NF já mostra a conta e o centro no cartão "O que foi assinado"; com `false`, o cartão não
   * repete as duas linhas.
   */
  showSignedValues?: boolean;
  /** v.41: `viewer.canCancel` da página (o servidor confere de novo). */
  canCancel?: boolean;
};

const CORRECT_PARAM = 'acao';
// `corrigir-conta` é o link que a lista já usava; `corrigir` é o nome novo (a correção agora também troca o centro).
const CORRECT_VALUES = ['corrigir-conta', 'corrigir'];

/**
 * Cartão "Financeiro" na página da NF, só para quem é do Financeiro: a conta atual, quem escolheu, a sugestão da IA e o
 * estado, com as ações "Aprovar conta" (pede o centro de custo se a nota não tem), "Definir e aprovar" (NF enviada sem
 * conta), "Corrigir conta ou centro" (conta e/ou centro + motivo; todos assinam de novo uma nova versão) e "Enviar de
 * novo" (nova versão cujo envio falhou). Toda ação que grava ou envia pede confirmação.
 */
export const FinanceCard = ({
  envelopeId,
  envelopeItemId,
  onChanged,
  showSignedValues = true,
  canCancel = false,
}: FinanceCardProps) => {
  const { t } = useLingui();
  const { toast } = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const utils = trpc.useUtils();
  const reasonId = useId();

  const { data: me } = trpc.revalle.finance.me.useQuery(undefined, DO_NOT_INVALIDATE_QUERY_ON_MUTATION);
  const isFinance = me?.isFinance === true;

  const { data: card, isError } = trpc.revalle.finance.get.useQuery(
    { envelopeId, envelopeItemId },
    { ...DO_NOT_INVALIDATE_QUERY_ON_MUTATION, enabled: isFinance },
  );

  const actions = card ? actionsFor(card) : null;
  // Fase 9: o envio com várias notas; "Enviar de novo" é do envio e fica só no cartão da primeira nota.
  const isMulti = (card?.position.total ?? 1) > 1;

  if (actions && card && card.position.index > 1) {
    actions.resend = false;
  }

  const { data: accountsData } = trpc.revalle.invoice.findAccounts.useQuery(undefined, {
    ...DO_NOT_INVALIDATE_QUERY_ON_MUTATION,
    enabled: Boolean(actions?.change || actions?.defineApprove),
  });

  const approve = trpc.revalle.finance.approve.useMutation();
  const change = trpc.revalle.finance.correct.useMutation();
  const resend = trpc.revalle.finance.resendVersion.useMutation();
  const cancel = trpc.revalle.finance.cancel.useMutation();
  const isBusy = approve.isPending || change.isPending || resend.isPending || cancel.isPending;

  const [dialog, setDialog] = useState<
    'approve' | 'define-approve' | 'change' | 'change-confirm' | 'resend' | 'cancel' | null
  >(null);
  const [cancelReason, setCancelReason] = useState('');
  const [newCode, setNewCode] = useState<string | null>(null);
  const [newCenter, setNewCenter] = useState<string | null>(null);
  const [approveCenter, setApproveCenter] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [definedCode, setDefinedCode] = useState<string | null>(null);
  // v.65: "Conferi o titular da chave PIX" (o alerta forte pede para aprovar; vale também na correção que aprova).
  const [pixChecked, setPixChecked] = useState(false);

  // O diálogo parte da conta e do centro atuais da nota; só o que a pessoa mudar vai para o servidor.
  const openChange = () => {
    setPixChecked(false);
    setNewCode(card?.account?.code ?? null);
    setNewCenter(card?.costCenterCode ?? null);
    setReason('');
    setDialog('change');
  };

  // Lista de notas: "Corrigir conta ou centro" abre a página com ?acao=corrigir-conta (ou ?acao=corrigir; e #nota-… no
  // envio com várias notas) e este cartão abre o diálogo da correção; o parâmetro sai da URL logo depois (replace, sem
  // entrada no histórico).
  const wantsCorrect = CORRECT_VALUES.includes(new URLSearchParams(location.search).get(CORRECT_PARAM) ?? '');
  const isTargetNote = location.hash ? location.hash === `#nota-${envelopeItemId}` : (card?.position.index ?? 1) === 1;

  useEffect(() => {
    if (!wantsCorrect || !card || !actions || !isTargetNote) {
      return;
    }

    if (actions.change) {
      openChange();
    }

    const params = new URLSearchParams(location.search);
    params.delete(CORRECT_PARAM);
    const search = params.toString();

    void navigate(
      { pathname: location.pathname, search: search ? `?${search}` : '', hash: location.hash },
      { replace: true },
    );
    // biome-ignore lint/correctness/useExhaustiveDependencies: roda uma vez, quando o cartão carrega com o parâmetro.
  }, [wantsCorrect, Boolean(card), isTargetNote]);

  if (!isFinance) {
    return null;
  }

  if (!card || !actions) {
    return (
      <InvoiceCard title={<Trans>Financeiro</Trans>} testId="finance-card">
        <p className="text-muted-foreground">
          {isError ? <Trans>Não foi possível carregar o Financeiro. Tente de novo.</Trans> : <Trans>Carregando…</Trans>}
        </p>
      </InvoiceCard>
    );
  }

  const refresh = async () => {
    // Todas as notas do envio (a aprovação da última muda a situação do envio).
    await utils.revalle.finance.get.invalidate({ envelopeId });
    onChanged?.();
  };

  const showError = async (err: unknown) => {
    const error = AppError.parseError(err);
    const message = error.userMessage || error.message;

    if (error.code === PARTIAL_SUCCESS) {
      // A correção foi feita e a nova versão existe; só o envio dela falhou.
      toast({ title: t`Correção feita, mas a nova versão não foi enviada`, description: message, duration: 15000 });
      setDialog(null);
      await refresh();

      return;
    }

    if (error.code === SEND_IN_PROGRESS) {
      toast({ title: t`Envio em andamento. Aguarde um instante.`, description: message, duration: 7500 });
      await refresh();

      return;
    }

    toast({ title: t`Não foi possível concluir.`, description: message, variant: 'destructive', duration: 10000 });
  };

  const onApprove = async (code?: string) => {
    try {
      // O centro só vai quando a nota ainda não tem (o servidor o exige; com centro, a mudança é por "Corrigir").
      await approve.mutateAsync({
        envelopeId,
        envelopeItemId,
        code,
        costCenterCode: card.costCenterCode ? undefined : (approveCenter ?? undefined),
        pixHolderChecked: needsPixCheck ? pixChecked : undefined,
      });
      toast({ title: code ? t`Conta definida e aprovada.` : t`Conta aprovada.`, duration: 5000 });
      setDialog(null);
      await refresh();
    } catch (err) {
      setDialog(null);
      await showError(err);
    }
  };

  const onChange = async () => {
    if (!hasChange) {
      return;
    }

    try {
      const { newEnvelopeId } = await change.mutateAsync({
        envelopeId,
        envelopeItemId,
        accountCode: isAccountChanged ? (newCode ?? undefined) : undefined,
        costCenterCode: isCenterChanged ? (newCenter ?? undefined) : undefined,
        reason: reason.trim(),
        pixHolderChecked: needsPixCheckOnChange ? pixChecked : undefined,
      });

      toast({
        title: t`Correção feita. A nova versão foi enviada para todos assinarem de novo.`,
        duration: 7500,
      });
      setDialog(null);
      // v.31: a nova versão abre na mesma nota (pela posição: os ids dos arquivos são outros).
      void navigate(`${invoiceViewPath(newEnvelopeId)}${isMulti ? `#nota-${card.position.index}` : ''}`);
    } catch (err) {
      // Falha de verdade: o diálogo continua aberto com a conta, o centro e o motivo digitados, para tentar de novo ou cancelar.
      if (AppError.parseError(err).code !== PARTIAL_SUCCESS) {
        setDialog('change');
      }

      await showError(err);
    }
  };

  const onCancel = async () => {
    try {
      await cancel.mutateAsync({ envelopeId, reason: cancelReason.trim() });
      toast({ title: t`Nota cancelada.`, duration: 5000 });
      setDialog(null);
      await refresh();
    } catch (err) {
      // O diálogo continua aberto com o motivo digitado; o aviso diz o que houve.
      await showError(err);
    }
  };

  const onResend = async () => {
    try {
      const { sent } = await resend.mutateAsync({ envelopeId });

      toast({
        title: sent ? t`Enviado de novo para assinatura.` : t`Este documento já tinha sido enviado.`,
        duration: 7500,
      });
      setDialog(null);
      await refresh();
    } catch (err) {
      setDialog(null);
      await showError(err);
    }
  };

  const account = formatAccount(card.account);
  // REVALLE (v.29): marcada "Conferida: problema" em "Conferir na Receita": avisa ao aprovar, sem bloquear.
  const receitaReason = card.receitaProblem?.reason ?? null;
  const receitaAlert = receitaReason ? (
    <span
      className="mt-3 block rounded-lg bg-danger-bg px-3 py-2 font-semibold text-destructive"
      role="alert"
      data-testid="finance-approve-receita-problem"
    >
      <Trans>Esta nota foi marcada com problema na conferência: {receitaReason}. Aprovar mesmo assim?</Trans>
    </span>
  ) : null;
  const situation = financeStatusLabel(card.financeStatus, card.envelopeStatus);
  const reasonLength = reason.trim().length;
  const isReasonValid = isValidChangeReason(reason);
  const cancelReasonLength = cancelReason.trim().length;
  const isCancelReasonValid = isValidChangeReason(cancelReason);
  const accounts = accountsData?.accounts ?? [];
  const chosen = accountsData?.accounts.find((option) => option.code === newCode);
  const isAccountChanged = newCode !== null && newCode !== (card.account?.code ?? null);
  const isCenterChanged = newCenter !== null && newCenter !== (card.costCenterCode ?? null);
  const hasChange = isAccountChanged || isCenterChanged;
  // Nota sem conta (ou sem centro): o servidor exige o que falta, junto com o que a pessoa mudou.
  const isMissingRequired =
    (card.account === null && newCode === null) || (card.costCenterCode === null && newCenter === null);
  const currentCenter = card.costCenterCode ? costCenterLabel(card.costCenterCode) : null;
  const centerLabel = currentCenter ?? '-';
  const needsApproveCenter = card.costCenterCode === null;
  const definedAccount = accountsData?.accounts.find((option) => option.code === definedCode);
  const definedLabel = formatAccount(definedAccount ?? null) ?? '-';
  const accountLabel = account ?? '-';
  // O que é do envio (motivo da substituição, nova versão, troca a retomar) aparece uma vez, no cartão da primeira nota.
  const isFirstNote = card.position.index === 1;
  // v.65: o alerta forte do titular da chave PIX sem conferência: aprovar pede a marca (o servidor confere de novo). A
  // correção só aprova a nova versão num envio com uma nota.
  const needsPixCheck = card.pixHolder?.requiresCheck === true;
  const needsPixCheckOnChange = needsPixCheck && !isMulti;
  const pixAlert = card.pixHolder ? (
    <div className="flex flex-col gap-2" data-testid="finance-pix-holder">
      <InvoicePixHolderAlert
        code={card.pixHolder.code}
        pixKeyType={card.pixHolder.pixKeyType}
        keyLabel={card.pixHolder.keyLabel}
        supplier={card.pixHolder.supplier}
        testId="finance-pix-holder-alert"
      />
      {card.supplierKey?.differs && <InvoiceSupplierKeyNotice supplierKey={card.supplierKey} />}
    </div>
  ) : null;

  // REVALLE v3: cartão macio, linhas "rótulo à esquerda, valor à direita", códigos em azul, ações em pílula na largura
  // toda (a coluna da direita é estreita); as regras e as confirmações não mudam.
  return (
    <InvoiceCard title={<Trans>Financeiro</Trans>} testId="finance-card">
      <InvoiceRows>
        <InvoiceRow label={<Trans>Situação</Trans>}>
          <InvoiceStatePill tone={financeTone(card.financeStatus, card.envelopeStatus)} testId="finance-card-situation">
            {situation || '-'}
          </InvoiceStatePill>
        </InvoiceRow>

        {showSignedValues && (
          <>
            <InvoiceRow label={<Trans>Conta contábil</Trans>} testId="finance-card-account">
              {card.account ? <InvoiceCode code={card.account.code} name={card.account.name} /> : '-'}
            </InvoiceRow>

            <InvoiceRow label={<Trans>Centro de custo</Trans>} testId="finance-card-cost-center">
              {card.costCenterLabel ? <InvoiceCode {...splitCodeLabel(card.costCenterLabel)} /> : '-'}
            </InvoiceRow>
          </>
        )}

        {card.choiceBy && (
          <InvoiceRow label={<Trans>Quem escolheu</Trans>} stacked>
            {card.choiceAt ? `${card.choiceBy} · ${formatRevalleDateTime(card.choiceAt)}` : card.choiceBy}
          </InvoiceRow>
        )}

        <InvoiceRow label={<Trans>Sugestão da IA</Trans>} stacked>
          {card.suggestion ? (
            <>
              <InvoiceCode code={card.suggestion.code} name={card.suggestion.name} />{' '}
              <span className="font-normal text-muted-foreground">
                <Trans>(confiança {card.suggestion.confidence})</Trans>
              </span>
              {card.suggestion.reason && (
                <span className="mt-0.5 block font-normal text-muted-foreground">{card.suggestion.reason}</span>
              )}
            </>
          ) : (
            <span className="font-normal text-muted-foreground">
              <Trans>Sem sugestão</Trans>
            </span>
          )}
        </InvoiceRow>

        {card.approvedBy && card.approvedAt && card.financeStatus !== 'PENDING_APPROVAL' && (
          <InvoiceRow label={<Trans>Aprovada por</Trans>}>
            {`${card.approvedBy} · ${formatRevalleDateTime(card.approvedAt)}`}
          </InvoiceRow>
        )}

        {isFirstNote && card.financeStatus === 'SUPERSEDED' && card.supersedeReason && (
          <InvoiceRow
            stacked
            label={
              card.supersedeKind === 'COST_CENTER' ? <Trans>Motivo da correção</Trans> : <Trans>Motivo da troca</Trans>
            }
          >
            {card.supersedeReason}
          </InvoiceRow>
        )}
      </InvoiceRows>

      {isFirstNote && card.financeStatus === 'SUPERSEDED' && card.canRetakeChange && (
        <p className="rounded-lg bg-warning-bg px-3 py-2 text-warning-text" data-testid="finance-card-retake">
          <Trans>A nova versão não existe mais: corrija de novo.</Trans>
        </p>
      )}

      {isFirstNote && card.financeStatus === 'SUPERSEDED' && card.supersededByEnvelopeId && (
        <Button asChild variant="outline" className="w-full whitespace-normal">
          <Link to={invoiceViewPath(card.supersededByEnvelopeId)}>
            <Trans>Abrir a nova versão</Trans>
          </Link>
        </Button>
      )}

      {actions.resend && (
        <div className="flex flex-col gap-2" data-testid="finance-card-resend">
          <p className="text-muted-foreground">
            {card.financeStatus === 'APPROVED' ? (
              <Trans>
                A conta já está aprovada, mas o documento ainda não foi enviado. Se o envio falhou, corrija o problema e
                envie de novo (mesma conta).
              </Trans>
            ) : (
              <Trans>
                A nova versão ainda não foi enviada. Se o envio falhou, corrija o problema e envie de novo (mesma conta
                e mesmo centro).
              </Trans>
            )}
          </p>
          <Button
            type="button"
            className="w-full whitespace-normal"
            disabled={isBusy}
            loading={resend.isPending}
            onClick={() => setDialog('resend')}
          >
            <Trans>Enviar de novo</Trans>
          </Button>
        </div>
      )}

      {actions.defineApprove && (
        <div className="flex flex-col gap-2" data-testid="finance-card-define-approve">
          <p className="text-muted-foreground">
            <Trans>
              Esta nota fiscal foi marcada depois do envio e ainda não tem conta. Escolha a conta: ela fica aprovada na
              hora, sem nova versão (ninguém viu conta ao assinar).
            </Trans>
          </p>
          <AccountCombobox
            accounts={accountsData?.accounts ?? []}
            value={definedCode}
            disabled={isBusy}
            onSelect={setDefinedCode}
          />
          {definedAccount && (
            <p className="break-words">
              <Trans>
                Conta escolhida: {definedAccount.code} – {definedAccount.name}
              </Trans>
            </p>
          )}
          <Button
            type="button"
            className="w-full whitespace-normal"
            disabled={!definedCode || isBusy}
            loading={approve.isPending}
            onClick={() => {
              setApproveCenter(null);
              setPixChecked(false);
              setDialog('define-approve');
            }}
          >
            <Trans>Definir e aprovar</Trans>
          </Button>
        </div>
      )}

      {(actions.approve || actions.defineApprove) && (
        <p className="text-muted-foreground" data-testid="finance-card-checks">
          <Trans>O Financeiro confere a conta e o centro de custo da nota antes de aprovar.</Trans>
        </p>
      )}

      {(actions.approve || actions.change) && (
        <div className="flex flex-col gap-2">
          {actions.approve && (
            <Button
              type="button"
              className="w-full whitespace-normal"
              disabled={isBusy}
              onClick={() => {
                setApproveCenter(null);
                setPixChecked(false);
                setDialog('approve');
              }}
            >
              <Trans>Aprovar conta</Trans>
            </Button>
          )}
          {actions.change && (
            <Button
              type="button"
              variant="outline"
              className="w-full whitespace-normal"
              disabled={isBusy}
              onClick={openChange}
            >
              <Trans>Corrigir conta ou centro</Trans>
            </Button>
          )}
        </div>
      )}

      {canCancel && (
        <div className="flex flex-col gap-1 border-border border-t pt-3" data-testid="finance-card-cancel">
          <Button
            type="button"
            variant="ghost"
            className="h-11 w-full whitespace-normal text-destructive hover:bg-danger-bg hover:text-destructive"
            disabled={isBusy}
            onClick={() => {
              setCancelReason('');
              setDialog('cancel');
            }}
            data-testid="finance-cancel-button"
          >
            <Trans>Cancelar nota</Trans>
          </Button>
        </div>
      )}

      <ConfirmDialog
        open={dialog === 'cancel'}
        isBusy={isBusy}
        isLoading={cancel.isPending}
        testId="finance-cancel-dialog"
        cancelLabel={<Trans>Voltar</Trans>}
        title={<Trans>Cancelar a nota?</Trans>}
        description={
          <Trans>
            A nota sai das filas e quem ainda não assinou não consegue mais assinar. O PDF e o histórico ficam
            guardados. Não dá para desfazer.
          </Trans>
        }
        confirmLabel={<Trans>Cancelar nota</Trans>}
        confirmDisabled={!isCancelReasonValid}
        destructive
        extra={
          <div className="flex flex-col gap-2">
            {isMulti && (
              <p className="font-semibold text-sm" data-testid="finance-cancel-multi">
                <Trans>Cancela o envio inteiro (todas as notas deste envio).</Trans>
              </p>
            )}
            <div className="flex flex-col gap-1">
              <Label htmlFor={`${reasonId}-cancel`}>
                <Trans>Motivo do cancelamento</Trans>
              </Label>
              <Textarea
                id={`${reasonId}-cancel`}
                value={cancelReason}
                maxLength={CHANGE_REASON_MAX + 50}
                rows={3}
                disabled={isBusy}
                onChange={(event) => setCancelReason(event.target.value)}
                data-testid="finance-cancel-reason"
              />
              <p
                className={
                  cancelReasonLength > 0 && !isCancelReasonValid
                    ? 'text-destructive text-xs'
                    : 'text-muted-foreground text-xs'
                }
                data-testid="finance-cancel-counter"
              >
                <Trans>
                  {cancelReasonLength} de {CHANGE_REASON_MAX} caracteres (mínimo {CHANGE_REASON_MIN})
                </Trans>
              </p>
            </div>
          </div>
        }
        onCancel={() => setDialog(null)}
        onConfirm={() => void onCancel()}
      />

      <Dialog open={dialog === 'approve'} onOpenChange={(open) => !open && !isBusy && setDialog(null)}>
        <DialogContent position="center" data-testid="finance-approve-dialog">
          <DialogHeader>
            <DialogTitle>
              <Trans>Aprovar a conta?</Trans>
            </DialogTitle>
            <DialogDescription className="break-words">
              {isMulti ? (
                <Trans>
                  Conta: {account}. O envio é concluído quando todas as notas estiverem aprovadas e todos tiverem
                  assinado.
                </Trans>
              ) : (
                <Trans>
                  Conta: {account}. Depois de aprovada, a nota fiscal é concluída quando todos tiverem assinado (se
                  todos já assinaram, na hora).
                </Trans>
              )}
              {receitaAlert}
            </DialogDescription>
          </DialogHeader>
          {needsApproveCenter ? (
            <div className="flex flex-col gap-1" data-testid="finance-approve-cost-center">
              <p className="text-muted-foreground text-sm">
                <Trans>Esta nota ainda não tem centro de custo. Escolha o centro para aprovar.</Trans>
              </p>
              <CostCenterSelect value={approveCenter} disabled={isBusy} onSelect={setApproveCenter} />
            </div>
          ) : (
            <p className="break-words text-sm">
              <Trans>Centro de custo: {centerLabel}</Trans>
            </p>
          )}
          {pixAlert}
          {needsPixCheck && (
            <InvoicePixHolderCheckbox checked={pixChecked} disabled={isBusy} onCheckedChange={setPixChecked} />
          )}
          <DialogFooter className="gap-2">
            <Button
              type="button"
              variant="secondary"
              className="h-11"
              disabled={isBusy}
              onClick={() => setDialog(null)}
            >
              <Trans>Cancelar</Trans>
            </Button>
            <Button
              type="button"
              className="h-11"
              loading={approve.isPending}
              disabled={(needsApproveCenter && !approveCenter) || (needsPixCheck && !pixChecked)}
              onClick={() => void onApprove()}
            >
              <Trans>Aprovar conta</Trans>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={dialog === 'define-approve'}
        isBusy={isBusy}
        isLoading={approve.isPending}
        testId="finance-define-approve-dialog"
        title={<Trans>Definir e aprovar a conta?</Trans>}
        description={
          isMulti ? (
            <Trans>
              Conta: {definedLabel}. Ela fica aprovada na hora; o envio é concluído quando todas as notas estiverem
              aprovadas e todos tiverem assinado.
            </Trans>
          ) : (
            <Trans>
              Conta: {definedLabel}. Ela fica aprovada na hora; a nota fiscal é concluída quando todos tiverem assinado
              (se todos já assinaram, na hora).
            </Trans>
          )
        }
        alert={receitaAlert}
        confirmDisabled={(needsApproveCenter && !approveCenter) || (needsPixCheck && !pixChecked)}
        confirmLabel={<Trans>Definir e aprovar</Trans>}
        extra={
          needsApproveCenter || pixAlert ? (
            <div className="flex flex-col gap-2">
              {needsApproveCenter && (
                <div data-testid="finance-define-approve-cost-center">
                  <CostCenterSelect value={approveCenter} disabled={isBusy} onSelect={setApproveCenter} />
                </div>
              )}
              {pixAlert}
              {needsPixCheck && (
                <InvoicePixHolderCheckbox checked={pixChecked} disabled={isBusy} onCheckedChange={setPixChecked} />
              )}
            </div>
          ) : null
        }
        onCancel={() => setDialog(null)}
        onConfirm={() => definedCode && void onApprove(definedCode)}
      />

      <ConfirmDialog
        open={dialog === 'resend'}
        isBusy={isBusy}
        isLoading={resend.isPending}
        testId="finance-resend-dialog"
        title={<Trans>Enviar de novo?</Trans>}
        description={
          <Trans>
            Conta: {accountLabel}. O documento é enviado agora, em nome do remetente, para todos os destinatários
            assinarem.
          </Trans>
        }
        confirmLabel={<Trans>Enviar de novo</Trans>}
        onCancel={() => setDialog(null)}
        onConfirm={() => void onResend()}
      />

      <Dialog
        open={dialog === 'change' || dialog === 'change-confirm'}
        onOpenChange={(open) => !open && !isBusy && setDialog(null)}
      >
        <DialogContent position="center" className="max-h-[90dvh] overflow-y-auto" data-testid="finance-change-dialog">
          {dialog === 'change' ? (
            <>
              <DialogHeader>
                <DialogTitle>
                  <Trans>Corrigir conta ou centro</Trans>
                </DialogTitle>
                <DialogDescription className="break-words">
                  <Trans>
                    Conta atual: {account ?? '-'}. Centro de custo atual: {centerLabel}. Mude a conta, o centro ou os
                    dois, e escreva o motivo.
                  </Trans>
                </DialogDescription>
              </DialogHeader>

              <div className="flex min-w-0 flex-col gap-2">
                <AccountCombobox accounts={accounts} value={newCode} disabled={isBusy} onSelect={setNewCode} />
                {chosen && (
                  <p className="break-words text-sm">
                    <Trans>
                      Conta: {chosen.code} – {chosen.name}
                    </Trans>
                  </p>
                )}
                {card.account === null && newCode === null && (
                  <p className="text-muted-foreground text-xs" data-testid="finance-change-account-hint">
                    <Trans>Escolha a conta.</Trans>
                  </p>
                )}
              </div>

              <div className="flex flex-col gap-1">
                <CostCenterSelect value={newCenter} disabled={isBusy} onSelect={setNewCenter} />
                {card.costCenterCode === null && newCenter === null && (
                  <p className="text-muted-foreground text-xs" data-testid="finance-change-center-hint">
                    <Trans>Escolha o centro de custo.</Trans>
                  </p>
                )}
              </div>

              <div className="flex flex-col gap-1">
                <Label htmlFor={reasonId}>
                  <Trans>Motivo da correção</Trans>
                </Label>
                <Textarea
                  id={reasonId}
                  value={reason}
                  maxLength={CHANGE_REASON_MAX + 50}
                  rows={3}
                  disabled={isBusy}
                  onChange={(event) => setReason(event.target.value)}
                />
                <p
                  className={
                    reasonLength > 0 && !isReasonValid ? 'text-destructive text-xs' : 'text-muted-foreground text-xs'
                  }
                  data-testid="finance-change-counter"
                >
                  <Trans>
                    {reasonLength} de {CHANGE_REASON_MAX} caracteres (mínimo {CHANGE_REASON_MIN})
                  </Trans>
                </p>
              </div>

              <DialogFooter className="gap-2">
                <Button type="button" variant="secondary" className="h-11" onClick={() => setDialog(null)}>
                  <Trans>Cancelar</Trans>
                </Button>
                <Button
                  type="button"
                  className="h-11"
                  disabled={!hasChange || isMissingRequired || !isReasonValid}
                  onClick={() => setDialog('change-confirm')}
                >
                  <Trans>Continuar</Trans>
                </Button>
              </DialogFooter>
            </>
          ) : (
            <>
              <DialogHeader>
                <DialogTitle>
                  <Trans>Corrigir a nota?</Trans>
                </DialogTitle>
                <DialogDescription className="break-words">
                  <Trans>
                    Todos vão assinar de novo uma nova versão. A versão atual deixa de valer, e o remetente e quem
                    assina recebem um aviso com o motivo.
                  </Trans>
                  {isMulti && (
                    <>
                      {' '}
                      <Trans>
                        Todas as notas do envio voltam a aguardar a aprovação do Financeiro (a conta e o centro das
                        outras notas ficam).
                      </Trans>
                    </>
                  )}
                </DialogDescription>
              </DialogHeader>
              {isAccountChanged && chosen && (
                <p className="break-words text-sm">
                  <Trans>
                    Conta: de {account ?? '-'} para {chosen.code} – {chosen.name}.
                  </Trans>
                </p>
              )}
              {isCenterChanged && newCenter && (
                <p className="break-words text-sm">
                  <Trans>
                    Centro de custo: de {centerLabel} para {costCenterLabel(newCenter)}.
                  </Trans>
                </p>
              )}
              {needsPixCheckOnChange && (
                <>
                  {pixAlert}
                  <InvoicePixHolderCheckbox checked={pixChecked} disabled={isBusy} onCheckedChange={setPixChecked} />
                </>
              )}
              <DialogFooter className="gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  className="h-11"
                  disabled={isBusy}
                  onClick={() => setDialog('change')}
                >
                  <Trans>Voltar</Trans>
                </Button>
                <Button
                  type="button"
                  className="h-11"
                  loading={change.isPending}
                  disabled={needsPixCheckOnChange && !pixChecked}
                  onClick={() => void onChange()}
                >
                  <Trans>Corrigir</Trans>
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </InvoiceCard>
  );
};

type ConfirmDialogProps = {
  open: boolean;
  isBusy: boolean;
  isLoading: boolean;
  testId: string;
  title: ReactNode;
  description: ReactNode;
  confirmLabel: ReactNode;
  confirmDisabled?: boolean;
  /** Ação sem volta (v.41, cancelar a nota): o botão de confirmar fica vermelho. */
  destructive?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
  /** REVALLE (v.29): aviso extra embaixo da descrição (a nota marcada com problema na conferência). */
  alert?: ReactNode;
  /** Conteúdo entre o cabeçalho e os botões (campos não podem ficar dentro do texto da descrição). */
  extra?: ReactNode;
  /** Texto do botão que fecha sem fazer nada (padrão "Cancelar"). */
  cancelLabel?: ReactNode;
};

export const ConfirmDialog = ({
  open,
  isBusy,
  isLoading,
  testId,
  title,
  description,
  confirmLabel,
  confirmDisabled = false,
  destructive = false,
  onCancel,
  onConfirm,
  alert,
  extra,
  cancelLabel,
}: ConfirmDialogProps) => (
  <Dialog open={open} onOpenChange={(isOpen) => !isOpen && !isBusy && onCancel()}>
    <DialogContent position="center" data-testid={testId}>
      <DialogHeader>
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription className="break-words">
          {description}
          {alert}
        </DialogDescription>
      </DialogHeader>
      {extra}
      <DialogFooter className="gap-2">
        <Button type="button" variant="secondary" className="h-11" disabled={isBusy} onClick={onCancel}>
          {cancelLabel ?? <Trans>Cancelar</Trans>}
        </Button>
        <Button
          type="button"
          variant={destructive ? 'destructive' : 'default'}
          className="h-11"
          loading={isLoading}
          disabled={confirmDisabled}
          onClick={onConfirm}
        >
          {confirmLabel}
        </Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
);
