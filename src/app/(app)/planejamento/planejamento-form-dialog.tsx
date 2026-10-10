"use client";

import { Input } from "@/components/ui/input";
import { chaveDoMes, mesAtual } from "@/lib/mes";
import {
  useFormDialog,
  type PropsDialogControlado,
} from "@/lib/form-dialog";
import { CampoForm, FormDialogShell } from "@/components/form-dialog-shell";
import {
  createPlanejamento,
  updatePlanejamento,
  type PlanejamentoFormState,
} from "./actions";

export type PlanejamentoRow = {
  id: string;
  nome: string;
  mes_inicial: string;
};

type Props = PropsDialogControlado & { item?: PlanejamentoRow };

export function PlanejamentoFormDialog({
  item,
  trigger,
  defaultOpen,
  onClose,
}: Props) {
  const isEdit = Boolean(item);

  const ctrl = useFormDialog<PlanejamentoFormState>({
    action: isEdit
      ? updatePlanejamento.bind(null, item!.id)
      : createPlanejamento,
    sucesso: isEdit ? "Cenário atualizado." : "Cenário criado.",
    defaultOpen,
    onClose,
  });

  return (
    <FormDialogShell
      ctrl={ctrl}
      trigger={trigger}
      rotuloNovo="Novo cenário"
      titulo={isEdit ? "Editar cenário" : "Novo cenário"}
      descricao="O cenário mostra 12 meses a partir do mês inicial. Nada que você simular aqui mexe nas contas de verdade."
      rotuloSalvar={isEdit ? "Salvar" : "Criar"}
    >
      <CampoForm htmlFor="nome" rotulo="Nome">
        <Input
          id="nome"
          name="nome"
          required
          maxLength={80}
          defaultValue={item?.nome ?? ""}
          placeholder="Ex: Viagem de dezembro, Trocar o celular"
        />
      </CampoForm>

      <CampoForm htmlFor="mes_inicial" rotulo="Mês inicial">
        <Input
          id="mes_inicial"
          name="mes_inicial"
          type="month"
          required
          defaultValue={chaveDoMes(item?.mes_inicial ?? mesAtual().primeiroDia)}
        />
      </CampoForm>
    </FormDialogShell>
  );
}
