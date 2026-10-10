"use client";

import { useRouter } from "next/navigation";
import { CopyIcon } from "lucide-react";
import {
  EntityActionsMenu,
  itemExcluir,
} from "@/components/entity-actions-menu";
import { deletePlanejamento, duplicarPlanejamento } from "./actions";

type Props = {
  id: string;
  nome: string;
  /** Na tela do próprio cenário, excluir precisa voltar pra lista. */
  voltarAoExcluir?: boolean;
};

export function PlanejamentoActionsMenu({ id, nome, voltarAoExcluir }: Props) {
  const router = useRouter();
  return (
    <EntityActionsMenu
      size="sm"
      itens={[
        {
          rotulo: "Duplicar",
          icone: CopyIcon,
          acao: () => duplicarPlanejamento(id),
          sucesso: "Cenário duplicado.",
        },
        itemExcluir({
          titulo: "Excluir cenário",
          descricao: `Excluir "${nome}" e todas as compras simuladas nele? Nada do que é real muda.`,
          acao: async () => {
            const r = await deletePlanejamento(id);
            if (!r?.error && voltarAoExcluir) router.push("/planejamento");
            return r;
          },
          sucesso: "Cenário excluído.",
        }),
      ]}
    />
  );
}
