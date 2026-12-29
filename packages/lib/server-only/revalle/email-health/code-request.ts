import { AppError } from '../../../errors/app-error';
import { classifyEmailFailure, EMAIL_DOWN_CODE, EMAIL_DOWN_CODE_MESSAGE } from '../../../revalle/email-health';
import { createRateLimit } from '../../rate-limit/rate-limit';

/**
 * REVALLE (v.71): o código pedido que não saiu porque o e-mail está fora do ar, na assinatura e nos Formulários. O pedido
 * volta para o limite da pessoa, mas só até este teto (por link ou CPF, e por endereço de rede): depois dele o limite de
 * sempre volta a contar, e ninguém usa a queda para pedir sem fim.
 */
const refundLimit = createRateLimit({ action: 'revalle.email-down-refund', max: 10, globalMax: 100, window: '15m' });

type UsedLimit = {
  limiter: { revalleRefund: (params: { ip: string; identifier?: string; reset: Date }) => Promise<void> };
  ip: string;
  identifier: string;
  reset: Date;
};

/** Devolve o erro com o texto para a pessoa, ou nulo quando a falha não foi de conexão (nem de senha). */
export const handleCodeEmailFailure = async (error: unknown, used: UsedLimit): Promise<AppError | null> => {
  const { kind } = classifyEmailFailure(error);

  if (kind !== 'CONNECTION' && kind !== 'AUTH') {
    return null;
  }

  const { limiter, ...params } = used;
  const refund = await refundLimit.check({ ip: params.ip, identifier: params.identifier });

  if (!refund.isLimited) {
    await limiter.revalleRefund(params);
  }

  return new AppError(EMAIL_DOWN_CODE, {
    message: EMAIL_DOWN_CODE_MESSAGE,
    userMessage: EMAIL_DOWN_CODE_MESSAGE,
    statusCode: 503,
  });
};
