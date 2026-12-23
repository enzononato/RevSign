import { REVALLE_FORM_KIND_LABELS, type RevalleFormKind } from '@documenso/lib/revalle/forms/types';
import { Trans } from '@lingui/react/macro';

import { InvoiceStatePill } from '~/components/revalle/invoice/invoice-ui';

// REVALLE (v.57): aba Formulários. Endereços e pedaços pequenos usados pela lista, pelo construtor e pelos resultados.

export const FORMS_PATH = '/formularios';

export const formPath = (formId: string) => `${FORMS_PATH}/${encodeURIComponent(formId)}`;

export const formEditPath = (formId: string) => `${formPath(formId)}/editar`;

export const formCsvPath = (formId: string) => `${formPath(formId)}/csv`;

export const formSignedPath = (formId: string, responseId: string) =>
  `${formPath(formId)}/assinado/${encodeURIComponent(responseId)}`;

/** O endereço público (sem login) que o criador compartilha. */
export const publicFormUrl = (code: string) =>
  `${typeof window === 'undefined' ? '' : window.location.origin}/f/${encodeURIComponent(code)}`;

export const formKindLabel = (kind: RevalleFormKind) => REVALLE_FORM_KIND_LABELS[kind];

type FormOpenState = { closedAt: Date | string | null; closesAt: Date | string | null };

export const isFormOpenNow = (form: FormOpenState) =>
  form.closedAt === null && (form.closesAt === null || new Date(form.closesAt).getTime() > Date.now());

export const FormStatePill = ({ form }: { form: FormOpenState }) => {
  if (form.closedAt !== null) {
    return (
      <InvoiceStatePill tone="neutral" testId="form-state">
        <Trans>Encerrado</Trans>
      </InvoiceStatePill>
    );
  }

  if (!isFormOpenNow(form)) {
    return (
      <InvoiceStatePill tone="warning" testId="form-state">
        <Trans>Prazo terminou</Trans>
      </InvoiceStatePill>
    );
  }

  return (
    <InvoiceStatePill tone="success" testId="form-state">
      <Trans>Recebendo respostas</Trans>
    </InvoiceStatePill>
  );
};
