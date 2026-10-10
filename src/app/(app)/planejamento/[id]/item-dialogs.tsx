"use client";

import dynamic from "next/dynamic";
import { criarDialogDeLista } from "@/lib/dialog-de-lista";
import type { ItemPlanejamento } from "@/lib/planejamento";
import type { CartaoDoPlanejamento } from "./item-form-dialog";

const Formulario = dynamic(() =>
  import("./item-form-dialog").then((m) => m.ItemFormDialog),
);

const { Provider, BotaoNovo, BotaoEditar } =
  criarDialogDeLista<ItemPlanejamento>({ rotuloNovo: "Adicionar compra" });

export { BotaoNovo as NovoItem, BotaoEditar as EditarItem };

export function ItemDialogs({
  planejamentoId,
  mesInicial,
  cartoes,
  children,
}: {
  planejamentoId: string;
  mesInicial: string;
  cartoes: CartaoDoPlanejamento[];
  children: React.ReactNode;
}) {
  return (
    <Provider
      render={(item, fechar) => (
        <Formulario
          key={item?.id ?? "novo"}
          planejamentoId={planejamentoId}
          mesInicial={mesInicial}
          cartoes={cartoes}
          item={item ?? undefined}
          defaultOpen
          onClose={fechar}
          trigger={null}
        />
      )}
    >
      {children}
    </Provider>
  );
}
