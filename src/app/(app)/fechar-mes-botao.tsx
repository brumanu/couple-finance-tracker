"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { CheckCheckIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { fecharMes } from "./fechar-mes-actions";

type Props = {
  chave: string; // YYYY-MM do mês sendo fechado
  label: string; // "Agosto 2026"
  proximoLabel: string;
};

export function FecharMesBotao({ chave, label, proximoLabel }: Props) {
  const router = useRouter();
  const [aberto, setAberto] = useState(false);

  return (
    <>
      <Button variant="outline" size="sm" onClick={() => setAberto(true)}>
        <CheckCheckIcon className="size-4" strokeWidth={2.75} />
        Fechar mês
      </Button>
      <ConfirmDialog
        open={aberto}
        onOpenChange={setAberto}
        title={`Fechar ${label}`}
        description={`Isso marca ${label} como todo pago e passa a mostrar ${proximoLabel} por padrão. Você ainda consegue ver ${label} pelas setas do mês.`}
        confirmLabel="Fechar mês"
        onConfirm={async () => {
          const r = await fecharMes(chave);
          if (r.error) {
            toast.error(r.error);
            return;
          }
          toast.success(`${label} fechado. Agora em ${proximoLabel}.`);
          // Tira o ?mes= da URL pra cair no novo mês aberto.
          router.push("/");
          router.refresh();
        }}
      />
    </>
  );
}
