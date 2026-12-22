import type { ReactNode } from 'react';

import { BrandBand, hairlineGridStyle } from '~/components/general/background';
import { PublicLegalLinks } from '~/components/general/public-legal-links';
import { RevsignWordmark } from '~/components/revalle/shell/revsign-wordmark';

/**
 * REVALLE (v.53): moldura da tela "Confirme seus dados", igual à das telas de acesso (painel azul à esquerda no
 * computador, faixa azul no topo no celular). Fica fora do AppShell: a conta ainda não é de quem está na tela, então
 * nada de menu, seletor de time ou nome da conta (que seria o do dono anterior).
 */
export const OwnerCheckLayout = ({ children }: { children: ReactNode }) => {
  return (
    <main className="min-h-[calc(100vh-3rem)] bg-background lg:flex lg:min-h-screen" data-testid="owner-check-layout">
      <aside
        className="fixed inset-y-0 left-0 hidden w-[44%] flex-col justify-between bg-shell p-14 text-shell-foreground lg:flex xl:p-16"
        style={hairlineGridStyle}
      >
        <RevsignWordmark variant="onBrand" size="xl" withTagline />

        <p className="max-w-md font-semibold text-[20px] text-white leading-snug">
          Assinaturas e notas fiscais da Revalle, com prova de quem assinou.
        </p>
      </aside>

      <div className="flex flex-1 flex-col lg:ml-[44%]">
        <BrandBand className="lg:hidden">
          <RevsignWordmark variant="onBrand" size="lg" withTagline />
        </BrandBand>

        <div className="flex flex-1 flex-col items-center justify-center px-4 py-8 lg:px-12 lg:py-16">
          <div className="w-full max-w-[440px] rounded-[24px] bg-card p-6 shadow-card sm:p-8">{children}</div>

          <PublicLegalLinks className="mt-8" />
        </div>
      </div>
    </main>
  );
};
