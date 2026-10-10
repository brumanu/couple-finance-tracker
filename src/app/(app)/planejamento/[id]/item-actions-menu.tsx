"use client";

import {
  EntityActionsMenu,
  itemExcluir,
} from "@/components/entity-actions-menu";
import { deleteItemPlanejamento } from "../actions";

type Props = { planejamentoId: string; id: string; descricao: string };

export function ItemActionsMenu({ planejamentoId, id, descricao }: Props) {
  return (
    <EntityActionsMenu
      itens={[
        itemExcluir({
          titulo: "Excluir compra simulada",
          descricao: `Tirar "${descricao}" deste cenário?`,
          acao: () => deleteItemPlanejamento(planejamentoId, id),
          sucesso: "Compra simulada excluída.",
        }),
      ]}
    />
  );
}
