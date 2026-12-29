import { getSession } from '@documenso/auth/server/lib/utils/get-session';
import { AppError, AppErrorCode } from '@documenso/lib/errors/app-error';
import { formatRevalleDateTime } from '@documenso/lib/revalle/date-format';
import { financeStatusLabel, invoiceViewPath } from '@documenso/lib/revalle/finance/finance-status';
import { formatInvoiceAmount, formatInvoiceAmountsLine } from '@documenso/lib/revalle/invoice/invoice-data'; // REVALLE: Fase 8, v.61
import { supplierLabel } from '@documenso/lib/revalle/invoice/pix-holder'; // REVALLE: v.65
import { recipientNotDoneLabel, SEND_STATUS_EXPLANATION } from '@documenso/lib/revalle/receipts/recipient-stage'; // REVALLE: situação de envio
import { getInvoiceView } from '@documenso/lib/server-only/revalle/finance/invoice-view';
import { getEnvelopeSendStatus } from '@documenso/lib/server-only/revalle/receipts/send-status'; // REVALLE:
import { cn } from '@documenso/ui/lib/utils'; // REVALLE: v.31
import { Button } from '@documenso/ui/primitives/button';
import { Card, CardContent } from '@documenso/ui/primitives/card';
import { msg } from '@lingui/core/macro';
import { Trans, useLingui } from '@lingui/react/macro'; // REVALLE: useLingui, Fase 9
import { RecipientRole, SigningStatus } from '@prisma/client';
import { ArrowDownIcon, ChevronLeft, ExternalLinkIcon, TriangleAlertIcon } from 'lucide-react';
import { useEffect, useRef } from 'react'; // REVALLE: v.29
import { isRouteErrorResponse, Link, useRevalidator } from 'react-router';

import { DocumentStatus } from '~/components/general/document/document-status';
import { GenericErrorLayout } from '~/components/general/generic-error-layout';
import PDFViewerLazy from '~/components/general/pdf-viewer/pdf-viewer-lazy';
import { FinanceCard } from '~/components/revalle/finance/finance-card';
import type { InvoiceBoletoOption } from '~/components/revalle/invoice/invoice-boleto-pick'; // REVALLE: v.62
import { InvoiceCheckBlock } from '~/components/revalle/invoice/invoice-check-block'; // REVALLE: v.29
import { InvoiceDownloadMenu } from '~/components/revalle/invoice/invoice-download-menu'; // REVALLE: v.31
import { InvoiceDuplicateSentence } from '~/components/revalle/invoice/invoice-duplicate-notice'; // REVALLE: Fase 8
import { InvoiceLaunchCard, InvoicePaymentRows } from '~/components/revalle/invoice/invoice-launch'; // REVALLE: v.61
import { InvoiceMoveUnitButton } from '~/components/revalle/invoice/invoice-move-unit-dialog'; // REVALLE: v.30
import {
  InvoiceNoteSwitcher,
  notePanelId,
  notePdfPanelId,
  noteTabId,
  useSelectedNote,
} from '~/components/revalle/invoice/invoice-note-switcher'; // REVALLE: v.31
import { InvoicePaymentEditor } from '~/components/revalle/invoice/invoice-payment-editor'; // REVALLE: v.61
import {
  InvoicePixHolderAlert,
  InvoicePixHolderChecked,
  InvoiceSupplierKeyNotice,
} from '~/components/revalle/invoice/invoice-pix-holder'; // REVALLE: v.65
import {
  financeTone,
  InvoiceCard,
  InvoiceCode,
  InvoiceDescriptionRow, // REVALLE: v.50
  InvoiceRow,
  InvoiceRows,
  InvoiceStatePill,
  splitCodeLabel,
} from '~/components/revalle/invoice/invoice-ui';
import { RecipientSendTimeline } from '~/components/revalle/receipts/recipient-send-timeline'; // REVALLE:
import { RecipientSignerSlots } from '~/components/tables/recipient-signer-slots';
import { appMetaTags } from '~/utils/meta';

import type { Route } from './+types/notas-fiscais.$envelopeId._index';

export function meta() {
  return appMetaTags(msg`Nota fiscal`);
}

/**
 * Página da NF só de leitura (Fase 6): para quem é do Financeiro (com o cartão "Financeiro"), para a Contabilidade (a
 * Contabilidade só consulta, sem cartão) e para quem está na NF. Quem não é de nenhum dos perfis nem está na NF recebe 404, sem
 * saber que ela existe.
 */
export async function loader({ request, params }: Route.LoaderArgs) {
  const { user } = await getSession(request);

  const view = await getInvoiceView({ envelopeId: params.envelopeId, userId: user.id }).catch((err) => {
    if (AppError.parseError(err).code === AppErrorCode.NOT_FOUND) {
      throw new Response('Not Found', { status: 404 });
    }

    throw err;
  });

  // REVALLE: Enviado / Abriu o link / Assinado de cada destinatário (o acesso já foi conferido acima).
  const sendStatus = await getEnvelopeSendStatus(view.id);
  const sendSteps = Object.fromEntries(sendStatus.recipients.map((item) => [String(item.recipientId), item.steps]));

  return { view, sendSteps };
}

/** REVALLE v3: a situação de cada destinatário em pílula (verde assinou, âmbar falta, vermelho recusou). */
const RecipientStatus = ({
  recipient,
}: {
  recipient: Route.ComponentProps['loaderData']['view']['recipients'][number];
}) => {
  if (recipient.role === RecipientRole.CC) {
    return (
      <InvoiceStatePill tone="neutral">
        <Trans>Recebe uma cópia</Trans>
      </InvoiceStatePill>
    );
  }

  if (recipient.signingStatus === SigningStatus.REJECTED) {
    return (
      <InvoiceStatePill tone="danger">
        <Trans>Recusou</Trans>
      </InvoiceStatePill>
    );
  }

  if (recipient.signingStatus === SigningStatus.SIGNED) {
    const at = recipient.signedAt ? formatRevalleDateTime(recipient.signedAt) : '';

    return (
      <InvoiceStatePill tone="success">
        {recipient.role === RecipientRole.APPROVER ? (
          <Trans>Aprovou em {at}</Trans>
        ) : recipient.role === RecipientRole.VIEWER ? (
          <Trans>Marcou como visto em {at}</Trans>
        ) : (
          <Trans>Assinou em {at}</Trans>
        )}
      </InvoiceStatePill>
    );
  }

  return (
    // v.71: o texto pelo papel: quem só precisa ver ou aprovar não "assina".
    <InvoiceStatePill tone="warning">{recipientNotDoneLabel(recipient.role)}</InvoiceStatePill>
  );
};

/** Fase 8: fornecedor, número e valor que a IA leu da NF. Podem estar errados: a página diz isso e manda conferir no PDF. */
const InvoiceReadData = ({
  data,
  amounts,
}: {
  data: NonNullable<Route.ComponentProps['loaderData']['view']['invoiceData']>;
  /** v.61: o bruto, o líquido e o total que a nota mostra; o valor de cima é o que se paga (o líquido, se houver). */
  amounts?: ViewDocument['amounts'];
}) => {
  const { supplierName, invoiceNumber } = data;
  const amount = data.totalAmountCents === null ? null : formatInvoiceAmount(data.totalAmountCents);
  const amountsLine = formatInvoiceAmountsLine(amounts);

  if (!supplierName && !invoiceNumber && !amount) {
    return null;
  }

  return (
    <div className="flex flex-col" data-testid="invoice-view-data">
      <p className="mt-1 border-border border-t pt-3 text-muted-foreground text-xs">
        <Trans>Lidos pela IA, confira no PDF</Trans>
      </p>
      <InvoiceRows>
        {amount && (
          <InvoiceRow label={<Trans>Value</Trans>}>
            <span className="font-extrabold">{amount}</span>
          </InvoiceRow>
        )}
        {amountsLine && (
          <InvoiceRow label={<Trans>Valores na nota</Trans>} stacked testId="invoice-view-amounts">
            {amountsLine}
          </InvoiceRow>
        )}
        {supplierName && (
          <InvoiceRow label={<Trans>Supplier</Trans>}>
            <span className="flex flex-col items-end gap-0.5 sm:items-start">
              {supplierName}
              {supplierName.trim().length >= 2 && (
                <Link
                  // A busca aceita até 100 caracteres: um nome maior busca pelo começo.
                  to={`/notas-fiscais?busca=${encodeURIComponent(supplierName.trim().slice(0, 100))}`}
                  className="font-bold text-brand-text text-xs hover:underline"
                  data-testid="invoice-view-supplier-link"
                >
                  <Trans>Ver notas deste fornecedor</Trans>
                </Link>
              )}
            </span>
          </InvoiceRow>
        )}
        {invoiceNumber && <InvoiceRow label={<Trans>Number</Trans>}>{invoiceNumber}</InvoiceRow>}
      </InvoiceRows>
    </div>
  );
};

/**
 * Fase 8: "Esta nota parece já ter sido enviada". O Financeiro, a Contabilidade e o admin veem o título (com o link para a
 * outra nota), a data, o remetente e a situação; o dono vê só data, remetente e situação (`id` e `title` vêm nulos).
 */
const InvoiceDuplicates = ({
  duplicates,
}: {
  duplicates: Route.ComponentProps['loaderData']['view']['duplicates'];
}) => (
  <InvoiceCard tone="warning" testId="invoice-view-duplicates">
    <h2 className="flex items-start gap-2 font-display font-extrabold text-[17px] text-warning-text leading-tight">
      <TriangleAlertIcon className="mt-0.5 h-4 w-4 shrink-0" />
      <Trans>Esta nota parece já ter sido enviada</Trans>
    </h2>
    <p>
      <Trans>Tem a mesma chave de acesso ou o mesmo arquivo de outra nota enviada. Confira antes de decidir.</Trans>
    </p>
    <ul className="flex flex-col gap-2">
      {duplicates.map((duplicate, index) => {
        return (
          <li
            key={duplicate.id ?? `${duplicate.sentAt?.toISOString() ?? 'sem-data'}-${index}`}
            className="min-w-0"
            data-testid="invoice-view-duplicate"
          >
            {duplicate.id && duplicate.title && (
              <Link
                to={invoiceViewPath(duplicate.id)}
                className="flex min-h-11 items-center break-words font-bold text-brand-text hover:underline"
                data-testid="invoice-view-duplicate-link"
              >
                {duplicate.title}
              </Link>
            )}
            <p className="break-words text-muted-foreground">
              <InvoiceDuplicateSentence duplicate={duplicate} />
            </p>
          </li>
        );
      })}
    </ul>
  </InvoiceCard>
);

type ViewDocument = Route.ComponentProps['loaderData']['view']['documents'][number];
type ViewBoleto = Route.ComponentProps['loaderData']['view']['boletos'][number];

/**
 * REVALLE (Fase 9): uma seção por nota num envio com 2+ notas (`#nota-{envelopeItemId}`, o link da lista leva até ela):
 * o que foi assinado naquela nota (conta e centro), a situação dela no Financeiro, o que a IA leu, as duplicadas dela e
 * o cartão do Financeiro daquela nota. v.31: só a da nota escolhida no seletor aparece; as outras
 * ficam montadas e escondidas (o HTML do servidor traz todas, e o cartão do Financeiro de cada uma continua pronto).
 */
const InvoiceNoteSection = ({
  note,
  isSelected,
  envelopeId,
  envelopeStatus,
  isFinance,
  isProfile,
  canCancel,
  canActOnCheck,
  onChanged,
  boletoOptions,
  noteCount,
}: {
  note: ViewDocument;
  isSelected: boolean;
  envelopeId: string;
  envelopeStatus: Route.ComponentProps['loaderData']['view']['status'];
  isFinance: boolean;
  /** REVALLE (v.50): abriu como Financeiro ou Contabilidade (a nota de outra unidade ganha o aviso, sem ações). */
  isProfile: boolean;
  canCancel: boolean;
  /** REVALLE (v.29): Financeiro ou admin: "Conferir de novo" e a marcação da Receita. */
  canActOnCheck: boolean;
  onChanged: () => void;
  /** REVALLE (v.62): os boletos do envio, para "Boleto desta nota" no editor da forma de pagamento. */
  boletoOptions: InvoiceBoletoOption[];
  noteCount: number;
}) => {
  const { t } = useLingui();
  const { index, total } = note.position;
  const title = note.title;
  // Um só nó de texto (o teste e quem copia a página leem a frase inteira). O mesmo texto do diálogo de envio.
  const heading = t`Nota ${index} de ${total} · ${title}`;
  const situation = financeStatusLabel(note.financeStatus, envelopeStatus);

  return (
    <div
      id={notePanelId(note.envelopeItemId)}
      role="tabpanel"
      aria-labelledby={noteTabId(note.envelopeItemId)}
      hidden={!isSelected}
      className={cn('scroll-mt-20 flex-col gap-4 lg:scroll-mt-4', isSelected ? 'flex' : 'hidden')}
      data-testid="invoice-view-note"
    >
      <InvoiceCard title={heading}>
        <InvoiceRows>
          {situation && (
            <InvoiceRow label={<Trans>Situação</Trans>}>
              <InvoiceStatePill tone={financeTone(note.financeStatus, envelopeStatus)}>{situation}</InvoiceStatePill>
            </InvoiceRow>
          )}
          <InvoiceRow label={<Trans>Conta contábil</Trans>}>
            {note.account ? <InvoiceCode code={note.account.code} name={note.account.name} /> : '-'}
          </InvoiceRow>
          <InvoiceRow label={<Trans>Centro de custo</Trans>}>
            {note.costCenterLabel ? <InvoiceCode {...splitCodeLabel(note.costCenterLabel)} /> : '-'}
          </InvoiceRow>
          {/* REVALLE (v.50): cada nota é da revenda dela (pelo CNPJ na nota), mesmo num envio com várias revendas. */}
          {note.unitName && (
            <InvoiceRow label={<Trans>Revenda</Trans>} testId="invoice-view-note-unit">
              {note.unitName}
            </InvoiceRow>
          )}
          {/* REVALLE (v.50): o que quem enviou escreveu sobre a nota */}
          {note.description && <InvoiceDescriptionRow description={note.description} />}
        </InvoiceRows>
        {note.invoiceData && <InvoiceReadData data={note.invoiceData} amounts={note.amounts} />}
        {isProfile && !note.canAct && (
          <p className="text-muted-foreground text-sm" data-testid="invoice-view-other-unit">
            {note.unitName ? (
              <Trans>Nota da unidade {note.unitName}: quem aprova é o Financeiro de lá.</Trans>
            ) : (
              <Trans>Nota de outra unidade: quem aprova é o Financeiro de lá.</Trans>
            )}
          </p>
        )}
      </InvoiceCard>

      {/* REVALLE (v.62): a forma de pagamento fica no cartão dela (não é parte do que foi assinado) */}
      <InvoicePaymentCard
        note={note}
        envelopeId={envelopeId}
        boletoOptions={boletoOptions}
        noteCount={noteCount}
        onChanged={onChanged}
      />

      {note.duplicates.length > 0 && <InvoiceDuplicates duplicates={note.duplicates} />}

      {/* REVALLE (v.29): conferência da nota */}
      <InvoiceCheckBlock
        check={note.check}
        envelopeId={envelopeId}
        envelopeItemId={note.envelopeItemId}
        canAct={canActOnCheck && note.canAct}
        onChanged={onChanged}
      />

      {isFinance && note.canAct && (
        <FinanceCard
          envelopeId={envelopeId}
          envelopeItemId={note.envelopeItemId}
          showSignedValues={false}
          canCancel={canCancel}
          onChanged={onChanged}
        />
      )}

      {/* REVALLE (v.61): "A lançar" / "Lançada", depois da aprovação */}
      {note.launch && (
        <InvoiceLaunchCard
          envelopeId={envelopeId}
          envelopeItemId={note.envelopeItemId}
          launch={note.launch}
          onChanged={onChanged}
        />
      )}
    </div>
  );
};

/**
 * REVALLE (v.62): "Pagamento" de uma nota: a forma, a chave PIX (mascarada para quem não é do Financeiro da revenda da
 * nota nem admin), o vencimento, "Boleto no PDF da nota" e o botão de mudar (Financeiro e admin). Fica fora do "O que foi
 * assinado": a forma de pagamento não é parte do que foi assinado.
 */
const InvoicePaymentCard = ({
  note,
  envelopeId,
  boletoOptions,
  noteCount,
  onChanged,
}: {
  note: ViewDocument;
  envelopeId: string;
  boletoOptions: InvoiceBoletoOption[];
  noteCount: number;
  onChanged: () => void;
}) => (
  <InvoiceCard title={<Trans>Pagamento</Trans>} testId="invoice-view-payment">
    <InvoicePaymentRows payment={note.payment} />
    {/* REVALLE (v.65): o titular da chave PIX e a chave aprovada do fornecedor */}
    <InvoicePixHolderBlock payment={note.payment} />
    {note.payment.canEdit && (
      <InvoicePaymentEditor
        envelopeId={envelopeId}
        envelopeItemId={note.envelopeItemId}
        payment={note.payment}
        boletoOptions={boletoOptions}
        noteCount={noteCount}
        onChanged={onChanged}
      />
    )}
  </InvoiceCard>
);

/**
 * REVALLE (v.65): no cartão "Pagamento", o alerta do titular da chave PIX (com a chave como a pessoa a vê), quem conferiu
 * e, para o Financeiro, a Contabilidade e o admin, a chave comparada com a última aprovada para o fornecedor.
 */
const InvoicePixHolderBlock = ({ payment }: { payment: ViewDocument['payment'] }) => {
  if (payment.method !== 'PIX' || !payment.pixKey || !payment.pixKeyType) {
    return null;
  }

  return (
    <div className="flex flex-col gap-2">
      {payment.pixHolder && (
        <InvoicePixHolderAlert
          code={payment.pixHolder.code}
          pixKeyType={payment.pixKeyType}
          keyLabel={payment.pixKey}
          supplier={supplierLabel(payment.supplierName, payment.supplierCnpj)}
        />
      )}
      {payment.pixHolder?.checkedAt && (
        <InvoicePixHolderChecked at={payment.pixHolder.checkedAt} byName={payment.pixHolder.checkedByName} />
      )}
      {payment.pixKeyFromSupplier && (
        <p className="text-muted-foreground text-sm" data-testid="invoice-view-pix-from-supplier">
          <Trans>Quem enviou usou a chave PIX já aprovada deste fornecedor.</Trans>
        </p>
      )}
      {payment.supplierKey && <InvoiceSupplierKeyNotice supplierKey={payment.supplierKey} />}
    </div>
  );
};

/**
 * REVALLE (Fase 9): "Boletos do envio": o que foi lido de cada boleto e a conferência com as notas (só aviso; o servidor só
 * manda os avisos para o Financeiro, a Contabilidade, o admin e o dono).
 */
const InvoiceBoletos = ({ boletos, notes }: { boletos: ViewBoleto[]; notes: ViewDocument[] }) => (
  <InvoiceCard title={<Trans>Boletos do envio</Trans>} testId="invoice-view-boletos">
    <ul className="flex flex-col">
      {boletos.map((boleto) => {
        const amount = boleto.data?.amountCents ? formatInvoiceAmount(boleto.data.amountCents) : null;
        const dueDate = boleto.data?.dueDate ? boleto.data.dueDate.split('-').reverse().join('/') : null;
        const beneficiary = boleto.data?.beneficiaryName ?? null;
        const paidNotes = boleto.invoiceItemIds
          .map((id) => notes.find((note) => note.envelopeItemId === id)?.title ?? id)
          .join('; ');

        return (
          <li
            key={boleto.envelopeItemId}
            className="flex min-w-0 flex-col gap-1.5 border-border border-t py-3 first:border-t-0 first:pt-0 last:pb-0"
            data-testid="invoice-view-boleto"
          >
            <p className="break-words font-semibold">{boleto.title}</p>
            {(amount || dueDate || beneficiary || boleto.description) && (
              <InvoiceRows>
                {amount && <InvoiceRow label={<Trans>Value</Trans>}>{amount}</InvoiceRow>}
                {dueDate && <InvoiceRow label={<Trans>Vencimento</Trans>}>{dueDate}</InvoiceRow>}
                {beneficiary && <InvoiceRow label={<Trans>Beneficiário</Trans>}>{beneficiary}</InvoiceRow>}
                {/* REVALLE (v.50): o que quem enviou escreveu sobre o boleto */}
                {boleto.description && <InvoiceDescriptionRow description={boleto.description} />}
              </InvoiceRows>
            )}
            {/* REVALLE (v.61): as notas que o boleto paga e com qual valor delas ele bateu */}
            {notes.length > 1 && boleto.invoiceItemIds.length > 0 && (
              <p className="break-words text-muted-foreground" data-testid="invoice-view-boleto-notes">
                <Trans>Paga: {paidNotes}</Trans>
              </p>
            )}
            {boleto.amountMatch && (
              <p className="break-words text-muted-foreground" data-testid="invoice-view-boleto-match">
                {boleto.amountMatch.message}
              </p>
            )}
            {boleto.warnings.map((warning) => (
              <p
                key={warning.code}
                className="flex items-start gap-2 rounded-lg bg-warning-bg px-3 py-2 text-warning-text"
                data-testid="invoice-view-boleto-warning"
              >
                <TriangleAlertIcon className="mt-0.5 h-4 w-4 shrink-0" />
                <span className="min-w-0 break-words">{warning.message}</span>
              </p>
            ))}
          </li>
        );
      })}
    </ul>
  </InvoiceCard>
);

/** A prévia de um arquivo do envio (o título em cima quando o envio tem mais de um arquivo). */
const InvoicePdfCard = ({
  envelopeId,
  item,
  showTitle,
}: {
  envelopeId: string;
  item: Route.ComponentProps['loaderData']['view']['items'][number];
  showTitle: boolean;
}) => (
  <Card>
    <CardContent className="p-2">
      {showTitle && <p className="break-words px-2 pb-2 font-semibold text-sm">{item.title}</p>}
      <PDFViewerLazy
        key={`${item.id}-${item.documentDataId}`}
        data={`/notas-fiscais/${envelopeId}/pdf/${item.id}?v=${item.documentDataId}`}
        scrollParentRef="window"
      />
    </CardContent>
  </Card>
);

/** REVALLE (v.29): quantas vezes a página se atualiza sozinha enquanto a conferência está em andamento. */
const MAX_CHECK_REFRESHES = 12;

const CARDS_COLUMN_ID = 'cartoes-da-nota';

export default function InvoiceViewPage({ loaderData }: Route.ComponentProps) {
  const { view, sendSteps } = loaderData;
  const { finance, invoiceData } = view;
  const isSent = view.status !== 'DRAFT'; // REVALLE:
  const revalidator = useRevalidator();

  const situation = financeStatusLabel(finance.status, view.status);
  const senderName = view.sender.name;
  // REVALLE (Fase 9): com 2+ notas, uma seção por nota no lugar de "O que foi assinado" e dos cartões do envio.
  const isMulti = view.documents.length > 1;
  const onChanged = () => void revalidator.revalidate();
  // REVALLE (v.29): quem age na conferência da nota (o servidor confere de novo).
  const canActOnCheck = view.viewer.isAdmin || view.viewer.isFinance;
  const singleNote = view.documents.length === 1 ? view.documents[0] : null;
  // REVALLE (v.62): os boletos do envio, para "Boleto desta nota" no editor da forma de pagamento.
  const boletoOptions = view.boletos.map((boleto) => ({
    envelopeItemId: boleto.envelopeItemId,
    title: boleto.title,
    amountCents: boleto.data?.amountCents ?? null,
  }));
  // REVALLE (v.29): a conferência roda num job; enquanto alguma nota está "Conferindo…", a página se atualiza (uma vez
  // para todas as notas, a cada 5 s, no máximo 12 vezes).
  const isCheckPending = view.documents.some((note) => note.check.status === 'PENDING');
  const checkRefreshes = useRef(0);

  useEffect(() => {
    if (!isCheckPending || checkRefreshes.current >= MAX_CHECK_REFRESHES) {
      return;
    }

    const timer = setTimeout(() => {
      checkRefreshes.current += 1;
      void revalidator.revalidate();
    }, 5000);

    return () => clearTimeout(timer);
  }, [isCheckPending, view]);

  // REVALLE (v.31): com 2+ notas, o seletor escolhe a nota: o PDF dela à esquerda e os cartões dela à direita. Os arquivos
  // que não são nota (o boleto) ficam embaixo do PDF da nota, em todas.
  const [selectedNoteId, selectNote] = useSelectedNote(view.documents.map((note) => note.envelopeItemId));
  const noteItemIds = new Set(view.documents.map((note) => note.envelopeItemId));
  const otherItems = view.items.filter((item) => !noteItemIds.has(item.id));
  const sentAt = view.sentAt ? formatRevalleDateTime(view.sentAt) : null;

  // REVALLE v3: cabeçalho (título 28/900, uma linha de situação, ações); no computador, a prévia do PDF à esquerda e a
  // coluna de cartões de 360px à direita. v.31: o título tem a linha dele (os botões espremiam o título numa coluna de
  // uma letra), um só "Baixar" para os arquivos, e no celular os cartões vêm depois do PDF.
  return (
    <div className="mx-auto w-full min-w-0 max-w-screen-xl px-4 md:px-8" data-testid="invoice-view-page">
      <Link
        to="/notas-fiscais"
        className="-ml-1 inline-flex min-h-11 items-center font-semibold text-brand-text text-sm hover:underline"
      >
        <ChevronLeft className="mr-1 inline-block h-4 w-4" />
        <Trans>Notas fiscais</Trans>
      </Link>

      <header className="mt-1 flex min-w-0 flex-col gap-3">
        <h1
          className="line-clamp-2 pb-0.5 font-black font-display text-[28px] leading-[1.15] tracking-[-0.03em] [overflow-wrap:anywhere] md:line-clamp-1"
          title={view.title}
          data-testid="invoice-view-title"
        >
          {view.title}
        </h1>

        <div className="flex flex-col gap-3 md:flex-row md:flex-wrap md:items-center md:justify-between">
          <div className="flex min-w-0 flex-wrap items-center gap-2 text-muted-foreground text-sm">
            <DocumentStatus pill status={view.status} />
            {situation && (
              <InvoiceStatePill
                tone={financeTone(finance.status, view.status)}
                className="whitespace-nowrap"
                testId="invoice-view-situation"
              >
                {situation}
              </InvoiceStatePill>
            )}
            <InvoiceStatePill tone="neutral" className="whitespace-nowrap">
              <Trans>Versão {finance.version}</Trans>
            </InvoiceStatePill>
            <span className="min-w-0 break-words" data-testid="invoice-view-sender">
              {sentAt ? (
                <Trans>
                  Enviada por {senderName} em {sentAt}
                </Trans>
              ) : (
                <Trans>Sent by {senderName}</Trans>
              )}
            </span>
          </div>

          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
            {/* REVALLE: "Baixar PDF" (Fase 7): quem vê a nota baixa o arquivo sem depender de e-mail */}
            <InvoiceDownloadMenu envelopeId={view.id} items={view.items} />
            {view.documentPath && (
              <Button asChild variant="outline" className="h-11 w-full whitespace-normal sm:w-auto">
                <Link to={view.documentPath}>
                  <ExternalLinkIcon className="mr-2 h-4 w-4 shrink-0" />
                  {view.viewer.isOwner ? (
                    <Trans>Abrir a página do documento</Trans>
                  ) : (
                    <Trans>Abrir no painel do admin</Trans>
                  )}
                </Link>
              </Button>
            )}
            {/* REVALLE (v.30): só o admin do sistema muda a nota (e as versões dela) de unidade */}
            {view.viewer.isAdmin && <InvoiceMoveUnitButton envelopeId={view.id} onMoved={onChanged} />}
          </div>
        </div>
      </header>

      {view.cancelled && (
        <InvoiceCard tone="danger" className="mt-4" testId="invoice-view-cancelled">
          <p className="font-extrabold text-destructive">
            <Trans>Cancelada pelo Financeiro</Trans>
          </p>
          <p className="break-words text-sm" data-testid="invoice-view-cancelled-by">
            {view.cancelled.byName ? (
              <Trans>
                {formatRevalleDateTime(view.cancelled.at)} · por {view.cancelled.byName}
              </Trans>
            ) : (
              formatRevalleDateTime(view.cancelled.at)
            )}
          </p>
          <p className="break-words" data-testid="invoice-view-cancelled-reason">
            <Trans>Motivo: {view.cancelled.reason}</Trans>
          </p>
          {view.cancelled.afterApproval && (
            <p className="text-muted-foreground text-xs" data-testid="invoice-view-cancelled-approved">
              <Trans>Esta nota já estava aprovada.</Trans>
            </p>
          )}
        </InvoiceCard>
      )}

      {isMulti && selectedNoteId && (
        <div className="mt-6">
          <InvoiceNoteSwitcher
            notes={view.documents.map((note) => ({
              envelopeItemId: note.envelopeItemId,
              title: note.title,
              index: note.position.index,
              status: note.status,
            }))}
            selectedId={selectedNoteId}
            onSelect={selectNote}
          />
        </div>
      )}

      {/* REVALLE (v.31): no celular os cartões (e as ações) ficam depois do PDF; este botão leva direto a eles. */}
      <Button
        type="button"
        variant="outline"
        className={cn('h-11 w-full lg:hidden', isMulti ? 'mt-3' : 'mt-6')}
        onClick={() =>
          document
            .getElementById(isMulti && selectedNoteId ? notePanelId(selectedNoteId) : CARDS_COLUMN_ID)
            ?.scrollIntoView()
        }
        data-testid="invoice-view-go-to-cards"
      >
        <ArrowDownIcon className="mr-2 h-4 w-4 shrink-0" aria-hidden />
        <Trans>Ir para os dados da nota</Trans>
      </Button>

      <div
        className={cn(
          'grid w-full grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_360px] lg:gap-8',
          isMulti ? 'mt-4' : 'mt-4 lg:mt-6',
        )}
      >
        <div className="flex min-w-0 flex-col gap-4">
          {isMulti
            ? view.documents.map((note) => {
                const isSelected = note.envelopeItemId === selectedNoteId;
                const item = view.items.find((candidate) => candidate.id === note.envelopeItemId);

                return (
                  <div
                    key={note.envelopeItemId}
                    id={notePdfPanelId(note.envelopeItemId)}
                    role="tabpanel"
                    aria-labelledby={noteTabId(note.envelopeItemId)}
                    hidden={!isSelected}
                    className={cn('min-w-0', isSelected ? 'block' : 'hidden')}
                  >
                    {isSelected && item && <InvoicePdfCard envelopeId={view.id} item={item} showTitle />}
                  </div>
                );
              })
            : null}
          {(isMulti ? otherItems : view.items).map((item) => (
            <InvoicePdfCard key={item.id} envelopeId={view.id} item={item} showTitle={view.items.length > 1} />
          ))}
        </div>

        <div id={CARDS_COLUMN_ID} className="flex min-w-0 scroll-mt-20 flex-col gap-4">
          {finance.status === 'SUPERSEDED' && (
            <InvoiceCard tone="warning" testId="invoice-view-superseded">
              <p className="font-semibold text-warning-text">
                {finance.supersedeKind === 'COST_CENTER' ? (
                  <Trans>Esta versão foi substituída (centro de custo corrigido).</Trans>
                ) : (
                  <Trans>Esta versão foi substituída (conta contábil alterada pelo Financeiro).</Trans>
                )}
              </p>
              {finance.supersedeReason && (
                <p className="break-words">
                  <Trans>Motivo: {finance.supersedeReason}</Trans>
                </p>
              )}
            </InvoiceCard>
          )}

          <InvoiceCard title={<Trans>Destinatários</Trans>}>
            {view.recipients.length === 0 ? (
              <p className="text-muted-foreground">
                <Trans>Nenhum destinatário.</Trans>
              </p>
            ) : (
              <>
                <RecipientSignerSlots recipients={view.recipients} documentStatus={view.status} />
                <ul className="flex flex-col" data-testid="invoice-view-recipients">
                  {view.recipients.map((recipient) => (
                    <li
                      key={recipient.id}
                      className="flex min-w-0 flex-col gap-1.5 border-border border-t py-3 last:pb-0"
                    >
                      <div className="min-w-0">
                        <p className="break-words font-semibold">{recipient.name || recipient.email}</p>
                        {recipient.name && <p className="break-all text-muted-foreground text-xs">{recipient.email}</p>}
                      </div>
                      <RecipientStatus recipient={recipient} />
                      {isSent && sendSteps[String(recipient.id)] && (
                        <RecipientSendTimeline steps={sendSteps[String(recipient.id)]} className="mt-0.5" />
                      )}
                    </li>
                  ))}
                </ul>
                {isSent && view.recipients.some((recipient) => recipient.role !== RecipientRole.CC) && (
                  <p className="text-muted-foreground text-xs" data-testid="recipient-send-explanation">
                    {SEND_STATUS_EXPLANATION}
                  </p>
                )}
              </>
            )}
          </InvoiceCard>

          {isMulti ? (
            view.documents.map((note) => (
              <InvoiceNoteSection
                key={note.envelopeItemId}
                note={note}
                isSelected={note.envelopeItemId === selectedNoteId}
                envelopeId={view.id}
                envelopeStatus={view.status}
                isFinance={view.viewer.isFinance}
                isProfile={view.viewer.isFinance || view.viewer.isAccounting}
                canCancel={view.viewer.canCancel}
                canActOnCheck={canActOnCheck}
                onChanged={onChanged}
                boletoOptions={boletoOptions}
                noteCount={view.documents.length}
              />
            ))
          ) : (
            <>
              {/* REVALLE v3: o que quem assinou viu (conta e centro); os dados lidos pela IA ficam embaixo, separados */}
              <InvoiceCard
                title={finance.status === 'LEGACY' ? <Trans>Conta contábil</Trans> : <Trans>What was signed</Trans>}
              >
                <InvoiceRows>
                  <InvoiceRow label={<Trans>Conta contábil</Trans>}>
                    {finance.account ? <InvoiceCode code={finance.account.code} name={finance.account.name} /> : '-'}
                  </InvoiceRow>
                  <InvoiceRow label={<Trans>Centro de custo</Trans>} testId="invoice-view-cost-center">
                    {finance.costCenterLabel ? <InvoiceCode {...splitCodeLabel(finance.costCenterLabel)} /> : '-'}
                  </InvoiceRow>
                  {/* REVALLE (v.50): o que quem enviou escreveu sobre a nota */}
                  {singleNote?.description && <InvoiceDescriptionRow description={singleNote.description} />}
                </InvoiceRows>
                {invoiceData && <InvoiceReadData data={invoiceData} amounts={singleNote?.amounts} />}
              </InvoiceCard>

              {/* REVALLE (v.62): a forma de pagamento fica no cartão dela (não é parte do que foi assinado) */}
              {singleNote && (
                <InvoicePaymentCard
                  note={singleNote}
                  envelopeId={view.id}
                  boletoOptions={boletoOptions}
                  noteCount={1}
                  onChanged={onChanged}
                />
              )}

              {/* REVALLE v3: o aviso de duplicada fica logo antes das decisões do Financeiro */}
              {view.duplicates.length > 0 && <InvoiceDuplicates duplicates={view.duplicates} />}

              {/* REVALLE (v.29): conferência da nota, antes das decisões do Financeiro */}
              {singleNote && (
                <InvoiceCheckBlock
                  check={singleNote.check}
                  envelopeId={view.id}
                  envelopeItemId={singleNote.envelopeItemId}
                  canAct={canActOnCheck}
                  onChanged={onChanged}
                />
              )}

              {view.viewer.isFinance && (
                <FinanceCard
                  envelopeId={view.id}
                  showSignedValues={false}
                  canCancel={view.viewer.canCancel}
                  onChanged={onChanged}
                />
              )}

              {/* REVALLE (v.61): "A lançar" / "Lançada", depois da aprovação */}
              {singleNote?.launch && (
                <InvoiceLaunchCard
                  envelopeId={view.id}
                  envelopeItemId={singleNote.envelopeItemId}
                  launch={singleNote.launch}
                  onChanged={onChanged}
                />
              )}
            </>
          )}

          {/* REVALLE (Fase 9): os boletos do envio e a conferência com as notas */}
          {view.boletos.length > 0 && <InvoiceBoletos boletos={view.boletos} notes={view.documents} />}

          {(finance.previous || finance.next) && (
            <InvoiceCard title={<Trans>Versões</Trans>}>
              {finance.previous && (
                <Link
                  to={invoiceViewPath(finance.previous.id)}
                  className="flex min-h-11 items-center break-words font-semibold text-brand-text hover:underline"
                  data-testid="invoice-view-previous"
                >
                  <Trans>Versão anterior: {finance.previous.title}</Trans>
                </Link>
              )}
              {finance.next && (
                <Link
                  to={invoiceViewPath(finance.next.id)}
                  className="flex min-h-11 items-center break-words font-semibold text-brand-text hover:underline"
                  data-testid="invoice-view-next"
                >
                  <Trans>Nova versão: {finance.next.title}</Trans>
                </Link>
              )}
            </InvoiceCard>
          )}

          <InvoiceCard title={<Trans>Informações</Trans>}>
            <InvoiceRows>
              <InvoiceRow label={<Trans>Sender</Trans>} stacked>
                {view.sender.name} <span className="font-normal text-muted-foreground">({view.sender.email})</span>
              </InvoiceRow>
              <InvoiceRow label={<Trans>Created</Trans>}>{formatRevalleDateTime(view.createdAt)}</InvoiceRow>
              {view.completedAt && (
                <InvoiceRow label={<Trans>Completed</Trans>}>{formatRevalleDateTime(view.completedAt)}</InvoiceRow>
              )}
            </InvoiceRows>
          </InvoiceCard>
        </div>
      </div>
    </div>
  );
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  const errorCode = isRouteErrorResponse(error) ? error.status : 500;

  return (
    <GenericErrorLayout
      errorCode={errorCode}
      errorCodeMap={{
        404: {
          heading: msg`Nota fiscal não encontrada`,
          subHeading: msg`Erro 404`,
          message: msg`Esta nota fiscal não existe ou você não tem acesso a ela.`,
        },
      }}
      secondaryButton={null}
      primaryButton={
        <Button asChild>
          <Link to="/notas-fiscais">
            <Trans>Voltar para Notas fiscais</Trans>
          </Link>
        </Button>
      }
    />
  );
}
