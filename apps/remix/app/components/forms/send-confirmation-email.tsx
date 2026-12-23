import { authClient } from '@documenso/auth/client';
import { AppError, AppErrorCode } from '@documenso/lib/errors/app-error';
import { readUnverifiedEmail } from '@documenso/lib/revalle/unverified-email'; // REVALLE: v.56
import { zEmail } from '@documenso/lib/utils/zod';
import { cn } from '@documenso/ui/lib/utils';
import { Button } from '@documenso/ui/primitives/button';
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '@documenso/ui/primitives/form/form';
import { Input } from '@documenso/ui/primitives/input';
import { useToast } from '@documenso/ui/primitives/use-toast';
import { zodResolver } from '@hookform/resolvers/zod';
import { msg } from '@lingui/core/macro';
import { useLingui } from '@lingui/react';
import { Trans } from '@lingui/react/macro';
import { useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';

export const ZSendConfirmationEmailFormSchema = z.object({
  email: zEmail().min(1),
});

export type TSendConfirmationEmailFormSchema = z.infer<typeof ZSendConfirmationEmailFormSchema>;

export type SendConfirmationEmailFormProps = {
  className?: string;
};

export const SendConfirmationEmailForm = ({ className }: SendConfirmationEmailFormProps) => {
  const { _ } = useLingui();
  const { toast } = useToast();

  const form = useForm<TSendConfirmationEmailFormSchema>({
    defaultValues: {
      email: '',
    },
    resolver: zodResolver(ZSendConfirmationEmailFormSchema),
  });

  // REVALLE (v.56): vindo do cadastro ou do login sem confirmar, o e-mail já vem preenchido (guardado só nesta aba).
  useEffect(() => {
    const remembered = readUnverifiedEmail();

    if (remembered && !form.getValues('email')) {
      form.setValue('email', remembered);
    }
  }, [form]);

  const isSubmitting = form.formState.isSubmitting;

  const onFormSubmit = async ({ email }: TSendConfirmationEmailFormSchema) => {
    try {
      await authClient.emailPassword.resendVerifyEmail({ email });

      // REVALLE (v.56): a resposta é a mesma com ou sem conta, e o servidor manda no máximo um a cada 2 minutos.
      toast({
        title: _(msg`Pedido recebido`),
        description: _(
          msg`Se a conta existir e ainda não estiver confirmada, um e-mail novo sai em instantes (confira também o Spam). Dá para pedir outro a cada 2 minutos.`,
        ),
        duration: 8000,
      });
    } catch (err) {
      // REVALLE (v.56): muitos pedidos seguidos.
      if (AppError.parseError(err).code === AppErrorCode.TOO_MANY_REQUESTS) {
        toast({
          variant: 'destructive',
          title: _(msg`Muitos pedidos seguidos`),
          description: _(msg`Espere alguns minutos e peça de novo. O último e-mail enviado continua valendo.`),
        });

        return;
      }

      toast({
        variant: 'destructive',
        title: _(msg`An error occurred while sending your confirmation email`),
        description: _(msg`Please try again and make sure you enter the correct email address.`),
      });
    }
  };

  return (
    <Form {...form}>
      <form className={cn('mt-6 flex w-full flex-col gap-y-4', className)} onSubmit={form.handleSubmit(onFormSubmit)}>
        <fieldset className="flex w-full flex-col gap-y-4" disabled={isSubmitting}>
          <FormField
            control={form.control}
            name="email"
            render={({ field }) => (
              <FormItem>
                <FormLabel>
                  <Trans>Email address</Trans>
                </FormLabel>
                <FormControl>
                  <Input type="email" {...field} />
                </FormControl>
              </FormItem>
            )}
          />

          <FormMessage />

          <Button size="lg" type="submit" disabled={isSubmitting} loading={isSubmitting}>
            <Trans>Send confirmation email</Trans>
          </Button>
        </fieldset>
      </form>
    </Form>
  );
};
