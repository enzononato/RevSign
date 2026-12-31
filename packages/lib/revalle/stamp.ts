import { formatRevalleDateTime } from './date-format';
import { REVALLE_STAMP_LOGO } from './stamp-logo';

export type RevalleStampInput = {
  nome: string;
  cpfMasked: string | null;
  signedAt: Date;
  verificationCode: string;
  baseUrl: string;
  /** Quem aprova sai como "Aprovado eletronicamente por". */
  isApproval?: boolean;
};

/** Linhas prontas do carimbo de um destinatário (montadas a partir da prova congelada). */
export type RevalleStamp = { lines: string[] };

export type RevalleStampBox = { x: number; y: number; width: number; height: number };

/** FULL: as 5 linhas. WITHOUT_URL: linhas 1–4 (campo minúsculo; no último caso pode passar da altura). */
export type RevalleStampLevel = 'FULL' | 'WITHOUT_URL';

/**
 * O que vai ao lado do texto. LOGO: o padrão (v.74). DRAWING: o desenho ou o nome digitado de quem concluiu antes da
 * v.74, mantido se o documento for selado de novo.
 */
export type RevalleStampSide = 'LOGO' | 'DRAWING';

export type RevalleStampLayout = {
  level: RevalleStampLevel;
  fontSize: number;
  lineHeight: number;
  lines: string[];
  /** Área do desenho (só com DRAWING). */
  drawingBox: RevalleStampBox | null;
  /** Onde a logo é desenhada, já na proporção dela (só com LOGO; nula se o campo é pequeno demais). */
  logoBox: RevalleStampBox | null;
  textBox: RevalleStampBox;
};

export type RevalleMeasureText = (text: string, size: number) => number;

export const REVALLE_STAMP_MAX_FONT_SIZE = 9;
export const REVALLE_STAMP_MIN_FONT_SIZE = 5;
export const REVALLE_STAMP_LINE_HEIGHT = 1.15;

const FONT_SIZE_STEP = 0.5;
const PADDING = 1;
const DRAWING_SHARE = 0.4;
const LOGO_SHARE = 0.25;
// Campo largo: a letra para em 9 pt, então a logo também para de crescer.
const LOGO_AREA_MAX_WIDTH = 64;
const LOGO_GAP = 4;
const NAME_LINE_INDEX = 1;

// Tamanho do campo de assinatura em % da página. Em A4, com a logo, o padrão sai em 6 pt e o mínimo em 5 pt, uma linha
// por informação (só um nome muito comprido no campo mínimo passa para a segunda linha).
export const REVALLE_SIGNATURE_FIELD_MIN = { width: 26, height: 6.5 };
export const REVALLE_SIGNATURE_FIELD_DEFAULT = { width: 30, height: 8 };

/** Tamanho (em % da página) de um campo de assinatura, nunca abaixo do mínimo do carimbo. */
export const clampRevalleSignatureFieldSize = (size: { width: number; height: number }) => ({
  width: Math.max(size.width, REVALLE_SIGNATURE_FIELD_MIN.width),
  height: Math.max(size.height, REVALLE_SIGNATURE_FIELD_MIN.height),
});

/** none: nenhuma linha quebra. name: só o nome. words: entre palavras. soft: também o endereço, em "/" e ".". */
type WrapMode = 'none' | 'name' | 'words' | 'soft';

const FONT_SIZES = Array.from(
  { length: (REVALLE_STAMP_MAX_FONT_SIZE - REVALLE_STAMP_MIN_FONT_SIZE) / FONT_SIZE_STEP + 1 },
  (_, index) => REVALLE_STAMP_MAX_FONT_SIZE - index * FONT_SIZE_STEP,
);

export const buildRevalleStampLines = ({
  nome,
  cpfMasked,
  signedAt,
  verificationCode,
  baseUrl,
  isApproval = false,
}: RevalleStampInput): string[] => [
  `${isApproval ? 'Aprovado' : 'Assinado'} eletronicamente por`,
  nome.trim().replace(/\s+/g, ' ').toLocaleUpperCase('pt-BR'),
  `${cpfMasked ? `CPF ${cpfMasked}` : 'CPF não verificado'} | ${formatRevalleDateTime(signedAt)}`,
  `Código de verificação: ${verificationCode}`,
  `Confira em ${baseUrl.replace(/^https?:\/\//, '').replace(/\/+$/, '')}/verificar`,
];

/** Divide o campo: a área ao lado (ou em cima, se o campo é mais alto que largo) e a do texto. */
const splitField = (box: { width: number; height: number }, side: RevalleStampSide | null) => {
  if (!side) {
    return { sideBox: null, textArea: { x: 0, y: 0, width: box.width, height: box.height } };
  }

  const share = side === 'LOGO' ? LOGO_SHARE : DRAWING_SHARE;

  if (box.height > box.width) {
    const sideHeight = box.height * share;

    return {
      sideBox: { x: 0, y: 0, width: box.width, height: sideHeight },
      textArea: { x: 0, y: sideHeight, width: box.width, height: box.height - sideHeight },
    };
  }

  const sideWidth = side === 'LOGO' ? Math.min(box.width * share, LOGO_AREA_MAX_WIDTH) : box.width * share;

  return {
    sideBox: { x: 0, y: 0, width: sideWidth, height: box.height },
    textArea: { x: sideWidth, y: 0, width: box.width - sideWidth, height: box.height },
  };
};

const fitLogo = (area: RevalleStampBox): RevalleStampBox => {
  const maxWidth = Math.min(area.width, LOGO_AREA_MAX_WIDTH) - PADDING - LOGO_GAP;
  const scale = Math.max(0, Math.min(maxWidth / REVALLE_STAMP_LOGO.width, area.height / REVALLE_STAMP_LOGO.height));
  const height = REVALLE_STAMP_LOGO.height * scale;

  return {
    x: area.x + PADDING,
    y: area.y + (area.height - height) / 2,
    width: REVALLE_STAMP_LOGO.width * scale,
    height,
  };
};

const inset = (box: RevalleStampBox): RevalleStampBox => ({
  x: box.x + PADDING,
  y: box.y + PADDING,
  width: Math.max(0, box.width - PADDING * 2),
  height: Math.max(0, box.height - PADDING * 2),
});

const breakWord = (word: string, maxWidth: number, size: number, measure: RevalleMeasureText) => {
  const pieces: string[] = [];
  let current = '';

  for (const char of word) {
    if (current && measure(current + char, size) > maxWidth) {
      pieces.push(current);
      current = char;
    } else {
      current += char;
    }
  }

  pieces.push(current);

  return pieces;
};

/** Quebra um token longo (o endereço) depois de "/" e "."; letra a letra só se um pedaço ainda não couber. */
const appendSoftBroken = (
  current: string,
  word: string,
  maxWidth: number,
  size: number,
  measure: RevalleMeasureText,
) => {
  const done: string[] = [];
  let line = current;
  let separator = current ? ' ' : '';

  for (const segment of word.split(/(?<=[./])/)) {
    const candidate = line + separator + segment;

    separator = '';

    if (measure(candidate, size) <= maxWidth) {
      line = candidate;
      continue;
    }

    if (line) {
      done.push(line);
    }

    if (measure(segment, size) <= maxWidth) {
      line = segment;
      continue;
    }

    const pieces = breakWord(segment, maxWidth, size, measure);

    done.push(...pieces.slice(0, -1));
    line = pieces[pieces.length - 1];
  }

  return { done, line };
};

const wrapLine = (
  line: string,
  maxWidth: number,
  size: number,
  measure: RevalleMeasureText,
  mode: WrapMode,
): string[] | null => {
  const wrapped: string[] = [];
  let current = '';

  for (const word of line.split(' ').filter(Boolean)) {
    const candidate = current ? `${current} ${word}` : word;

    if (measure(candidate, size) <= maxWidth) {
      current = candidate;
      continue;
    }

    if (measure(word, size) <= maxWidth) {
      if (current) {
        wrapped.push(current);
      }

      current = word;
      continue;
    }

    if (mode !== 'soft') {
      return null;
    }

    const { done, line: rest } = appendSoftBroken(current, word, maxWidth, size, measure);

    wrapped.push(...done);
    current = rest;
  }

  if (current) {
    wrapped.push(current);
  }

  return wrapped;
};

const wrapLines = (
  lines: string[],
  maxWidth: number,
  size: number,
  measure: RevalleMeasureText,
  mode: WrapMode,
): string[] | null => {
  const wrapped: string[] = [];

  for (const [index, line] of lines.entries()) {
    const result = wrapLine(line, maxWidth, size, measure, mode);
    const canWrap = mode === 'words' || mode === 'soft' || (mode === 'name' && index === NAME_LINE_INDEX);

    if (!result || (result.length > 1 && !canWrap)) {
      return null;
    }

    wrapped.push(...result);
  }

  return wrapped;
};

/**
 * Distribui o carimbo no campo, de 9 até 5 pt. Ordem: uma linha por informação; só o nome quebra; quebra entre
 * palavras; quebra também o endereço em "/" e ".". Se nem assim couber, a logo sai para o texto ficar; por fim, só as
 * linhas 1–4. No último caso (campo minúsculo) a altura pode passar do campo, mas o texto nunca some.
 */
export const layoutRevalleStamp = (
  lines: string[],
  box: { width: number; height: number },
  side: RevalleStampSide,
  measure: RevalleMeasureText,
): RevalleStampLayout => {
  const withoutUrl = lines.slice(0, 4);

  const attempts: Array<[RevalleStampLevel, string[], WrapMode, RevalleStampSide | null]> = [
    ['FULL', lines, 'none', side],
    ['FULL', lines, 'name', side],
    ['FULL', lines, 'words', side],
    ['FULL', lines, 'soft', side],
    // O desenho de quem assinou antes da v.74 nunca sai; a logo sai.
    ...(side === 'LOGO'
      ? ([
          ['FULL', lines, 'name', null],
          ['FULL', lines, 'soft', null],
          ['WITHOUT_URL', withoutUrl, 'soft', null],
        ] satisfies Array<[RevalleStampLevel, string[], WrapMode, null]>)
      : ([['WITHOUT_URL', withoutUrl, 'soft', side]] satisfies Array<
          [RevalleStampLevel, string[], WrapMode, RevalleStampSide]
        >)),
  ];

  const place = (placedSide: RevalleStampSide | null) => {
    const { sideBox, textArea } = splitField(box, placedSide);

    return {
      drawingBox: placedSide === 'DRAWING' ? sideBox : null,
      logoBox: placedSide === 'LOGO' && sideBox ? fitLogo(sideBox) : null,
      textBox: inset(textArea),
    };
  };

  for (const [level, candidate, mode, placedSide] of attempts) {
    const boxes = place(placedSide);

    for (const fontSize of FONT_SIZES) {
      const wrapped = wrapLines(candidate, boxes.textBox.width, fontSize, measure, mode);

      if (wrapped && wrapped.length * fontSize * REVALLE_STAMP_LINE_HEIGHT <= boxes.textBox.height) {
        return { level, fontSize, lineHeight: REVALLE_STAMP_LINE_HEIGHT, lines: wrapped, ...boxes };
      }
    }
  }

  const boxes = place(side === 'LOGO' ? null : side);

  return {
    level: 'WITHOUT_URL',
    fontSize: REVALLE_STAMP_MIN_FONT_SIZE,
    lineHeight: REVALLE_STAMP_LINE_HEIGHT,
    lines: wrapLines(withoutUrl, boxes.textBox.width, REVALLE_STAMP_MIN_FONT_SIZE, measure, 'soft') ?? withoutUrl,
    ...boxes,
  };
};

/** Rótulo neutro de uma assinatura "só carimbo" nas telas (o carimbo completo sai no PDF final). */
export const REVALLE_STAMP_ONLY_LABEL = 'Assinado eletronicamente (carimbo)';

/** O mesmo rótulo, no certificado, para quem aprova (v.74). */
export const REVALLE_APPROVAL_STAMP_ONLY_LABEL = 'Aprovado eletronicamente (carimbo)';

type StampOnlyCandidate = {
  type: string;
  inserted?: boolean;
  signature?: { signatureImageAsBase64?: string | null; typedSignature?: string | null } | null;
};

/** Campo SIGNATURE inserido sem desenho nem texto: a marca dele no PDF é só o carimbo. */
export const isRevalleStampOnlySignature = (field: StampOnlyCandidate) =>
  field.type === 'SIGNATURE' &&
  Boolean(field.inserted) &&
  Boolean(field.signature) &&
  !field.signature?.signatureImageAsBase64 &&
  !field.signature?.typedSignature?.trim();
